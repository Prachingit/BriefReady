"""Phase 2 tests for dependencies, readiness, auth, CSRF, rate limiting, and data isolation."""

from __future__ import annotations

from pathlib import Path

import pytest

from analyser import analyse_request, compute_readiness, detect_dependencies
from app import _login_attempts, create_app
from models import User


@pytest.fixture()
def isolated_app(tmp_path: Path):
    _login_attempts.clear()
    db_file = tmp_path / "test_briefready.db"
    flask_app = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_file.as_posix()}",
            "SECRET_KEY": "test-secret",
            "SESSION_COOKIE_SECURE": False,
        }
    )
    yield flask_app


def _get_csrf(client) -> str:
    res = client.get("/api/me")
    assert res.status_code == 200
    return res.get_json()["csrf_token"]


def test_dependencies_detected_as_possible_never_confirmed() -> None:
    text = "We need a bakery website with online ordering for pickup and online payment."
    deps = detect_dependencies(text)
    supporting_names = [d["supporting_feature"].lower() for d in deps]

    assert any("catalogue" in s for s in supporting_names)
    assert any("cart" in s for s in supporting_names)
    assert any("checkout" in s for s in supporting_names)
    assert any("payment" in s for s in supporting_names)
    for d in deps:
        assert d["label"] == "possible"
        assert d["status"] == "pending"
        assert d["reason"]


def test_readiness_sorting_and_live_answer_update() -> None:
    brief = analyse_request(
        "We run Hearth & Crumb Bakery and need a modern website ASAP with online ordering and a menu page."
    )
    readiness = brief["readiness"]
    counts = brief["readiness_counts"]

    assert counts["ready"] + counts["needs_clarification"] + counts["blocked"] == len(readiness)
    assert counts["blocked"] >= 1
    assert counts["needs_clarification"] >= 1

    # Verify priority ordering: blocked before needs_clarification before ready
    ranks = {"blocked": 0, "needs_clarification": 1, "ready": 2}
    observed_ranks = [ranks[item["status"]] for item in readiness]
    assert observed_ranks == sorted(observed_ranks)

    # Answering an unclear item moves it to Ready to plan
    brief["unclear"][0]["answer"] = "Use clean serif typography with launch on Oct 10."
    updated_items, updated_counts = compute_readiness(brief)
    assert updated_counts["ready"] == counts["ready"] + 1
    assert updated_counts["needs_clarification"] == counts["needs_clarification"] - 1
    assert len(updated_items) == len(readiness)


def test_csrf_required_on_mutations(isolated_app) -> None:
    client = isolated_app.test_client()
    res = client.post("/api/auth/signup", json={"email": "a@example.com", "password": "password123"})
    assert res.status_code == 403
    assert res.get_json()["code"] == "csrf_invalid"


def test_auth_password_hashing_onboarding_and_rate_limit(isolated_app) -> None:
    client = isolated_app.test_client()
    csrf = _get_csrf(client)

    res_signup = client.post(
        "/api/auth/signup",
        headers={"X-CSRF-Token": csrf},
        json={"email": "alice@example.com", "password": "strongpassword1"},
    )
    assert res_signup.status_code == 201
    assert res_signup.get_json()["user"]["onboarding_completed"] is False

    # Password must be hashed, never plaintext
    with isolated_app.app_context():
        user = User.query.filter_by(email="alice@example.com").first()
        assert user is not None
        assert user.password_hash != "strongpassword1"

    # Onboarding update
    res_onb = client.post(
        "/api/onboarding",
        headers={"X-CSRF-Token": csrf},
        json={"name": "Alice", "role": "Freelancer", "skills": "Flask", "explanation_level": "detailed"},
    )
    assert res_onb.status_code == 200
    assert res_onb.get_json()["user"]["onboarding_completed"] is True
    assert res_onb.get_json()["user"]["name"] == "Alice"

    # Logout and test login rate limit
    client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    for _ in range(5):
        r = client.post(
            "/api/auth/login",
            headers={"X-CSRF-Token": csrf},
            json={"email": "alice@example.com", "password": "wrongpassword"},
        )
        assert r.status_code == 401

    r_limited = client.post(
        "/api/auth/login",
        headers={"X-CSRF-Token": csrf},
        json={"email": "alice@example.com", "password": "wrongpassword"},
    )
    assert r_limited.status_code == 429
    assert r_limited.get_json()["code"] == "rate_limited"


def test_user_data_isolation_and_guest_import(isolated_app) -> None:
    client_a = isolated_app.test_client()
    csrf_a = _get_csrf(client_a)

    # User A signs up with a guest draft
    res_a = client_a.post(
        "/api/auth/signup",
        headers={"X-CSRF-Token": csrf_a},
        json={
            "email": "usera@example.com",
            "password": "password123",
            "guest_draft": {
                "title": "User A Bakery",
                "originalText": "Need a bakery website with menu page.",
                "brief": {"summary": "Bakery brief", "confirmed": [], "unclear": [], "missing": []},
            },
        },
    )
    assert res_a.status_code == 201
    proj_id = res_a.get_json()["imported_project"]["id"]

    # User B signs up in a separate client
    client_b = isolated_app.test_client()
    csrf_b = _get_csrf(client_b)
    res_b = client_b.post(
        "/api/auth/signup",
        headers={"X-CSRF-Token": csrf_b},
        json={"email": "userb@example.com", "password": "password123"},
    )
    assert res_b.status_code == 201

    # User B cannot list, read, update, or delete User A's project
    assert client_b.get("/api/projects").get_json()["projects"] == []
    assert client_b.get(f"/api/projects/{proj_id}").status_code == 404
    assert (
        client_b.patch(
            f"/api/projects/{proj_id}",
            headers={"X-CSRF-Token": csrf_b},
            json={"title": "Hacked"},
        ).status_code
        == 404
    )
    assert (
        client_b.delete(
            f"/api/projects/{proj_id}",
            headers={"X-CSRF-Token": csrf_b},
        ).status_code
        == 404
    )

    # User A still sees and can update their own project
    res_get_a = client_a.get(f"/api/projects/{proj_id}")
    assert res_get_a.status_code == 200
    assert res_get_a.get_json()["project"]["title"] == "User A Bakery"


def test_dashboard_project_summary_fields(isolated_app) -> None:
    client = isolated_app.test_client()
    csrf = _get_csrf(client)
    client.post(
        "/api/auth/signup",
        headers={"X-CSRF-Token": csrf},
        json={"email": "dash@example.com", "password": "password123"},
    )

    brief = analyse_request(
        "We run Hearth & Crumb Bakery and need a modern website ASAP with online ordering and a menu page."
    )
    res_create = client.post(
        "/api/projects",
        headers={"X-CSRF-Token": csrf},
        json={"title": "Hearth & Crumb Bakery", "original_text": "Bakery msg", "brief": brief},
    )
    assert res_create.status_code == 201

    projects = client.get("/api/projects").get_json()["projects"]
    assert len(projects) == 1
    p = projects[0]
    assert p["status"] in ("Blocked", "Needs answers", "Ready to brief", "In review")
    assert isinstance(p["open_questions"], int) and p["open_questions"] >= 1
    assert isinstance(p["next_action"], str) and len(p["next_action"]) > 3
    assert p["next_step"] in ("message", "check", "review", "readiness", "questions", "brief")
