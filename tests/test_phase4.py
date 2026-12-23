"""Phase 4 tests: Personalised Term Help, Client Review & Approval, Security, Expiry, Revoke & Versioning."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from analyser import analyse_request
from app import _login_attempts, _public_rate_buckets, create_app
from glossary import GLOSSARY
from models import ShareLink, db


@pytest.fixture()
def isolated_app(tmp_path: Path):
    _login_attempts.clear()
    _public_rate_buckets.clear()
    db_file = tmp_path / "test_phase4.db"
    flask_app = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_file.as_posix()}",
            "SECRET_KEY": "test-phase4-secret",
            "SESSION_COOKIE_SECURE": False,
        }
    )
    yield flask_app


def _csrf(client) -> str:
    res = client.get("/api/me")
    assert res.status_code == 200
    return res.get_json()["csrf_token"]


def _signup_and_create_project(client, email: str = "builder@example.com"):
    csrf = _csrf(client)
    r = client.post(
        "/api/auth/signup",
        headers={"X-CSRF-Token": csrf},
        json={"email": email, "password": "strongpassword123"},
    )
    assert r.status_code == 201
    raw_msg = (
        "SECRET_INTERNAL_NOTE: client sounded rushed on call. "
        "We run Hearth & Crumb Bakery and need a modern website ASAP with online ordering, "
        "Stripe payment gateway, responsive design, and an admin dashboard."
    )
    brief = analyse_request(raw_msg)
    p = client.post(
        "/api/projects",
        headers={"X-CSRF-Token": csrf},
        json={"title": "Hearth & Crumb Bakery", "original_text": raw_msg, "brief": brief},
    )
    assert p.status_code == 201
    return csrf, p.get_json()["project"]


def test_glossary_has_at_least_80_terms_and_adapts_to_skills_and_levels(isolated_app) -> None:
    assert len(GLOSSARY) >= 80
    client = isolated_app.test_client()
    csrf = _csrf(client)

    client.post(
        "/api/auth/signup",
        headers={"X-CSRF-Token": csrf},
        json={"email": "dev@example.com", "password": "strongpassword123"},
    )
    # Onboarding sets skill "Flask" and beginner explanation level
    onb = client.post(
        "/api/onboarding",
        headers={"X-CSRF-Token": csrf},
        json={
            "name": "Dev",
            "role": "Developer",
            "skills": "Flask, Responsive",
            "explanation_level": "beginner",
        },
    )
    assert onb.status_code == 200

    sample_text = "Build a Flask web app with API integration, payment gateway, hosting, and responsive design."
    res_beg = client.post("/api/terms", json={"text": sample_text})
    assert res_beg.status_code == 200
    data_beg = res_beg.get_json()
    assert data_beg["glossary_size"] >= 80
    by_name_beg = {t["term"]: t for t in data_beg["terms"]}

    assert "API" in by_name_beg
    assert "Hosting" in by_name_beg
    assert "Flask" in by_name_beg
    assert "Responsive Design" in by_name_beg

    # User's own skills ("Flask", "Responsive") are not auto-marked, yet remain available in the list
    assert by_name_beg["Flask"]["is_user_skill"] is True
    assert by_name_beg["Flask"]["auto_mark"] is False
    assert by_name_beg["Responsive Design"]["is_user_skill"] is True
    assert by_name_beg["Responsive Design"]["auto_mark"] is False

    # Non-skill terms ARE auto-marked
    assert by_name_beg["API"]["auto_mark"] is True
    assert by_name_beg["API"]["why_it_matters"]
    assert by_name_beg["API"]["client_question"]

    # Switching to Confident level adapts active explanation
    res_conf = client.post("/api/terms", json={"text": sample_text, "level": "confident"})
    by_name_conf = {t["term"]: t for t in res_conf.get_json()["terms"]}
    assert by_name_conf["API"]["active_explanation"] != by_name_beg["API"]["active_explanation"]

    # "I know this" preference is remembered for the user
    pref_res = client.post(
        "/api/terms/preferences",
        headers={"X-CSRF-Token": csrf},
        json={"add_known_term": "API", "explanation_level": "intermediate"},
    )
    assert pref_res.status_code == 200
    assert "API" in pref_res.get_json()["user"]["known_terms"]

    res_after = client.post("/api/terms", json={"text": sample_text})
    by_name_after = {t["term"]: t for t in res_after.get_json()["terms"]}
    assert by_name_after["API"]["is_known"] is True
    assert by_name_after["API"]["auto_mark"] is False
    assert res_after.get_json()["level"] == "intermediate"


def test_share_token_hashed_noindex_and_no_raw_notes_leaked(isolated_app) -> None:
    builder = isolated_app.test_client()
    csrf, project = _signup_and_create_project(builder)

    share_res = builder.post(
        "/api/shares",
        headers={"X-CSRF-Token": csrf},
        json={"project_id": project["id"], "expiry_days": 7},
    )
    assert share_res.status_code == 201
    share_payload = share_res.get_json()
    raw_token = share_payload["token"]
    share_id = share_payload["share"]["id"]
    assert len(raw_token) >= 32

    # Verify raw token is NEVER stored in the database (only 64-char SHA-256 hex digest)
    with isolated_app.app_context():
        row = db.session.get(ShareLink, share_id)
        assert row is not None
        assert row.token_hash != raw_token
        assert len(row.token_hash) == 64
        assert raw_token not in (row.snapshot_json or "")

    # Unauthenticated client views HTML page & JSON API
    public_client = isolated_app.test_client()
    page_res = public_client.get(f"/r/{raw_token}")
    assert page_res.status_code == 200
    assert "noindex" in page_res.headers.get("X-Robots-Tag", "").lower()
    assert b'name="robots" content="noindex' in page_res.data

    api_res = public_client.get(f"/api/public/review/{raw_token}")
    assert api_res.status_code == 200
    assert "noindex" in api_res.headers.get("X-Robots-Tag", "").lower()
    pub_json_str = api_res.get_data(as_text=True)

    # Raw notes, user email, and internal checklist must NEVER appear in public payload
    assert "SECRET_INTERNAL_NOTE" not in pub_json_str
    assert "builder@example.com" not in pub_json_str
    assert "original_text" not in api_res.get_json()["review"]["brief"]


def test_client_answers_approve_builder_accept_and_version_locking(isolated_app) -> None:
    builder = isolated_app.test_client()
    csrf, project = _signup_and_create_project(builder)
    initial_confirmed_count = len(project["brief"]["confirmed"])
    initial_ready_count = project["brief"]["readiness_counts"]["ready"]
    first_question = project["brief"]["questions"][0]

    share_res = builder.post(
        "/api/shares",
        headers={"X-CSRF-Token": csrf},
        json={"project_id": project["id"], "expiry_days": 7},
    )
    token = share_res.get_json()["token"]
    share_id = share_res.get_json()["share"]["id"]

    # Client answers question, leaves a comment, and approves Version 1
    public_client = isolated_app.test_client()
    post_reply = public_client.post(
        f"/api/public/review/{token}/replies",
        json={
            "client_name": "Priya Sharma",
            "answers": [
                {
                    "target_id": first_question["id"],
                    "target_label": first_question["text"],
                    "body": "Target launch is October 15 with ₹65,000 budget.",
                }
            ],
            "comments": [
                {
                    "target_id": "overview",
                    "target_label": "Project overview",
                    "body": "Please include gift box pickup notes too.",
                }
            ],
            "decision": "approved",
            "note": "Looks clear, ready to start!",
        },
    )
    assert post_reply.status_code == 200
    assert post_reply.get_json()["review"]["status"] == "Approved"

    # Builder polls share: sees pending replies and Approved status, but Confirmed is NOT changed automatically
    polled = builder.get(f"/api/projects/{project['id']}/share").get_json()["share"]
    assert polled["status"] == "Approved"
    assert polled["approved_by"] == "Priya Sharma"
    answer_reply = next(r for r in polled["replies"] if r["reply_type"] == "answer")
    assert answer_reply["builder_status"] == "pending"

    proj_before_accept = builder.get(f"/api/projects/{project['id']}").get_json()["project"]
    assert len(proj_before_accept["brief"]["confirmed"]) == initial_confirmed_count
    assert proj_before_accept["brief"]["review_state"]["locked"] is True
    assert proj_before_accept["brief"]["review_state"]["version"] == 1

    # Builder accepts the client's answer -> updates readiness, NEVER adds to Confirmed automatically
    accept_res = builder.post(
        f"/api/shares/{share_id}/replies/{answer_reply['id']}/decision",
        headers={"X-CSRF-Token": csrf},
        json={"action": "accept"},
    )
    assert accept_res.status_code == 200
    updated_proj = accept_res.get_json()["project"]
    assert len(updated_proj["brief"]["confirmed"]) == initial_confirmed_count
    assert updated_proj["brief"]["readiness_counts"]["ready"] >= initial_ready_count + 1

    # Later edit to an Approved locked brief creates Version 2, records what changed, and requires re-approval
    edited_brief = updated_proj["brief"]
    edited_brief["summary"] = "Updated bakery scope including custom gift-box pickup workflow."
    edited_brief["confirmed"].append(
        {"id": "conf-gift", "requirement": "Custom gift-box message at checkout", "quote": ""}
    )
    patch_res = builder.patch(
        f"/api/projects/{project['id']}",
        headers={"X-CSRF-Token": csrf},
        json={"brief": edited_brief},
    )
    assert patch_res.status_code == 200
    rs_v2 = patch_res.get_json()["project"]["brief"]["review_state"]
    assert rs_v2["version"] == 2
    assert rs_v2["status"] == "Draft"
    assert rs_v2["locked"] is False
    assert rs_v2["needs_reapproval"] is True
    assert any("overview" in c.lower() for c in rs_v2["changes_since_approved"])
    assert any("confirmed scope" in c.lower() for c in rs_v2["changes_since_approved"])


def test_share_expiry_revoke_guest_manage_key_and_access_isolation(isolated_app) -> None:
    builder_a = isolated_app.test_client()
    csrf_a, proj_a = _signup_and_create_project(builder_a, "owner_a@example.com")

    builder_b = isolated_app.test_client()
    csrf_b, proj_b = _signup_and_create_project(builder_b, "owner_b@example.com")

    share_a_res = builder_a.post(
        "/api/shares",
        headers={"X-CSRF-Token": csrf_a},
        json={"project_id": proj_a["id"], "expiry_days": 7},
    )
    token_a = share_a_res.get_json()["token"]
    share_a_id = share_a_res.get_json()["share"]["id"]

    # User B cannot read or revoke User A's share link, nor create a share for User A's project
    assert builder_b.get(f"/api/shares/{share_a_id}").status_code == 403
    assert (
        builder_b.post(f"/api/shares/{share_a_id}/revoke", headers={"X-CSRF-Token": csrf_b}).status_code == 403
    )
    assert (
        builder_b.post(
            "/api/shares",
            headers={"X-CSRF-Token": csrf_b},
            json={"project_id": proj_a["id"]},
        ).status_code
        == 404
    )

    # Link A only returns Project A's title, never Project B
    public_client = isolated_app.test_client()
    rev_a = public_client.get(f"/api/public/review/{token_a}").get_json()["review"]
    assert rev_a["title"] == proj_a["title"]
    assert proj_b["id"] != proj_a["id"]

    # Revoke link A -> immediately returns 410 Gone for both GET and POST
    rev_res = builder_a.post(f"/api/shares/{share_a_id}/revoke", headers={"X-CSRF-Token": csrf_a})
    assert rev_res.status_code == 200
    assert public_client.get(f"/r/{token_a}").status_code == 410
    assert public_client.get(f"/api/public/review/{token_a}").status_code == 410
    assert (
        public_client.post(
            f"/api/public/review/{token_a}/replies",
            json={"client_name": "Priya", "decision": "approved"},
        ).status_code
        == 410
    )

    # Guest share creation + manage_key enforcement + expiry check
    guest_client = isolated_app.test_client()
    guest_csrf = _csrf(guest_client)
    guest_share = guest_client.post(
        "/api/shares",
        headers={"X-CSRF-Token": guest_csrf},
        json={
            "title": "Guest Gym App",
            "brief": {"summary": "Gym booking MVP", "confirmed": [], "unclear": [], "missing": [], "questions": []},
            "expiry_days": 3,
        },
    )
    assert guest_share.status_code == 201
    g_data = guest_share.get_json()
    g_id = g_data["share"]["id"]
    g_token = g_data["token"]
    g_key = g_data["manage_key"]
    assert len(g_key) >= 32

    # Without manage key or with wrong manage key -> 403 Forbidden
    assert guest_client.get(f"/api/shares/{g_id}").status_code == 403
    assert guest_client.get(f"/api/shares/{g_id}", headers={"X-Share-Manage-Key": "wrong-key"}).status_code == 403
    assert guest_client.get(f"/api/shares/{g_id}", headers={"X-Share-Manage-Key": g_key}).status_code == 200

    # Force expiry in DB -> returns 410 Gone (link_expired)
    with isolated_app.app_context():
        g_row = db.session.get(ShareLink, g_id)
        g_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.session.commit()

    exp_res = public_client.get(f"/api/public/review/{g_token}")
    assert exp_res.status_code == 410
    assert exp_res.get_json()["code"] == "link_expired"


def test_public_review_rate_limit(isolated_app) -> None:
    builder = isolated_app.test_client()
    csrf, project = _signup_and_create_project(builder, "ratelimit@example.com")
    token = builder.post(
        "/api/shares",
        headers={"X-CSRF-Token": csrf},
        json={"project_id": project["id"]},
    ).get_json()["token"]

    spammer = isolated_app.test_client()
    statuses = [
        spammer.post(
            f"/api/public/review/{token}/replies",
            json={"client_name": "Bot", "reply_type": "comment", "target_id": "overview", "body": f"msg {i}"},
        ).status_code
        for i in range(28)
    ]
    assert 429 in statuses
