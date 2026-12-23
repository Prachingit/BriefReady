"""BriefReady Flask application (All Phases 1–4).

Single service serving both the static frontend and the API:
- Phase 1: /api/analyse (rule-based + optional LLM + exact quote verification)
- Phase 2: Accounts, onboarding, project CRUD + autosave, dependencies & readiness
- Phase 3: /api/check (SymSpell + grammar + meaning-safety message checker)
- Phase 4: /api/terms (personalised term glossary) & /api/shares + /r/<token> (private client review & approval)
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from flask import Flask, jsonify, make_response, request, send_from_directory, session
from sqlalchemy import inspect as sa_inspect, text as sa_text
from werkzeug.security import check_password_hash, generate_password_hash

from analyser import InputValidationError, analyse_request, compute_readiness
from checker import check_message
from glossary import (
    GLOSSARY,
    collect_project_text_blob,
    detect_terms_in_project,
    normalize_explanation_level,
)
from models import (
    ClientReply,
    Project,
    ShareLink,
    User,
    build_client_snapshot,
    db,
    snapshot_for_diff,
)

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")

LOGIN_WINDOW_SECONDS = 60
LOGIN_MAX_ATTEMPTS = 5
PUBLIC_WINDOW_SECONDS = 60
PUBLIC_READ_MAX = 45
PUBLIC_WRITE_MAX = 25

_login_attempts: dict[str, list[float]] = defaultdict(list)
_public_rate_buckets: dict[str, list[float]] = defaultdict(list)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _clean_text(val: Any, max_len: int) -> str:
    raw = str(val or "")
    cleaned = CONTROL_CHARS_RE.sub("", raw).strip()
    return cleaned[:max_len]


def _normalize_db_url(raw_url: str | None) -> str:
    if not raw_url:
        return f"sqlite:///{(BASE_DIR / 'briefready.db').as_posix()}"
    if raw_url.startswith("postgres://"):
        return raw_url.replace("postgres://", "postgresql://", 1)
    return raw_url


def _ensure_schema_columns() -> None:
    """Safely add Phase 4 columns to pre-existing SQLite/Postgres tables without dropping data."""
    inspector = sa_inspect(db.engine)
    if "users" in inspector.get_table_names():
        user_cols = {c["name"] for c in inspector.get_columns("users")}
        if "known_terms_json" not in user_cols:
            db.session.execute(
                sa_text("ALTER TABLE users ADD COLUMN known_terms_json TEXT NOT NULL DEFAULT '[]'")
            )
            db.session.commit()


def create_app(test_config: dict[str, Any] | None = None) -> Flask:
    flask_app = Flask(__name__, static_folder=str(STATIC_DIR), static_url_path="/static")

    is_prod = bool(os.environ.get("RENDER") or os.environ.get("FLASK_ENV") == "production")
    secret_key = os.environ.get("SECRET_KEY")
    if not secret_key:
        if is_prod:
            logging.warning("SECRET_KEY is not set in production! Generating an ephemeral key; set SECRET_KEY in Render.")
            secret_key = secrets.token_urlsafe(32)
        else:
            secret_key = "dev-briefready-change-in-production"

    flask_app.config["SECRET_KEY"] = secret_key
    flask_app.config["SQLALCHEMY_DATABASE_URI"] = _normalize_db_url(os.environ.get("DATABASE_URL"))
    flask_app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    flask_app.config["SESSION_COOKIE_HTTPONLY"] = True
    flask_app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
    flask_app.config["SESSION_COOKIE_SECURE"] = is_prod or os.environ.get("SESSION_COOKIE_SECURE") == "1"
    flask_app.config["MAX_CONTENT_LENGTH"] = 256 * 1024  # 256 KB max request payload

    if test_config:
        flask_app.config.update(test_config)

    db.init_app(flask_app)
    with flask_app.app_context():
        db.create_all()
        _ensure_schema_columns()

    @flask_app.after_request
    def _set_security_headers(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        resp.headers.setdefault("Referrer-Policy", "same-origin")
        if request.path.startswith("/r/") or request.path.startswith("/api/public/"):
            resp.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @flask_app.errorhandler(413)
    def _payload_too_large(_err):
        return jsonify({"error": "Request payload is too large.", "code": "payload_too_large"}), 413

    def _get_csrf_token() -> str:
        token = session.get("csrf_token")
        if not token:
            token = secrets.token_urlsafe(32)
            session["csrf_token"] = token
        return token

    def _verify_csrf() -> bool:
        expected = session.get("csrf_token")
        provided = request.headers.get("X-CSRF-Token", "")
        if not expected or not provided:
            return False
        return hmac.compare_digest(str(expected), str(provided))

    def _current_user() -> User | None:
        uid = session.get("user_id")
        if not uid:
            return None
        return db.session.get(User, uid)

    def require_csrf(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            if not _verify_csrf():
                return jsonify({"error": "Invalid or missing CSRF token.", "code": "csrf_invalid"}), 403
            return fn(*args, **kwargs)

        return wrapper

    def require_auth(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = _current_user()
            if not user:
                return jsonify({"error": "Authentication required.", "code": "unauthorized"}), 401
            return fn(user, *args, **kwargs)

        return wrapper

    def _is_rate_limited(key: str) -> bool:
        now = time.monotonic()
        recent = [t for t in _login_attempts[key] if now - t < LOGIN_WINDOW_SECONDS]
        _login_attempts[key] = recent
        return len(recent) >= LOGIN_MAX_ATTEMPTS

    def _record_failed_login(key: str) -> None:
        _login_attempts[key].append(time.monotonic())

    def _clear_failed_logins(key: str) -> None:
        _login_attempts.pop(key, None)

    def _check_public_rate_limit(bucket_prefix: str, limit: int) -> bool:
        ip = request.remote_addr or "unknown"
        key = f"{bucket_prefix}:{ip}"
        now = time.monotonic()
        recent = [t for t in _public_rate_buckets[key] if now - t < PUBLIC_WINDOW_SECONDS]
        if len(recent) >= limit:
            _public_rate_buckets[key] = recent
            return True
        recent.append(now)
        _public_rate_buckets[key] = recent
        return False

    def _authorize_share_builder(share: ShareLink) -> bool:
        """Verify builder access to a ShareLink via owner session or guest X-Share-Manage-Key."""
        user = _current_user()
        if share.user_id is not None:
            return bool(user and user.id == share.user_id)
        provided_key = request.headers.get("X-Share-Manage-Key", "").strip()
        if not provided_key or not share.manage_key_hash:
            return False
        return hmac.compare_digest(share.manage_key_hash, _hash_token(provided_key))

    def _import_guest_draft(user: User, guest_draft: Any) -> Project | None:
        if not isinstance(guest_draft, dict):
            return None
        original_text = str(guest_draft.get("originalText") or guest_draft.get("original_text") or "").strip()
        brief = guest_draft.get("brief")
        if not original_text and not isinstance(brief, dict):
            return None

        title = str(guest_draft.get("title") or "").strip()
        if not title:
            first_line = original_text.splitlines()[0] if original_text else "Imported Guest Draft"
            title = (first_line[:52].rstrip() + "...") if len(first_line) > 55 else (first_line or "Imported Guest Draft")

        proj = Project(user_id=user.id, title=title, original_text=original_text)
        if isinstance(brief, dict):
            proj.set_brief(brief)
        db.session.add(proj)
        db.session.commit()
        return proj

    @flask_app.get("/")
    def index():
        return send_from_directory(flask_app.static_folder, "index.html")

    @flask_app.get("/health")
    def health():
        return jsonify({"status": "ok", "service": "briefready"}), 200

    # --- Phase 1 Core Analysis ---
    @flask_app.post("/api/analyse")
    def api_analyse():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return (
                jsonify(
                    {
                        "error": "Invalid JSON payload. Expected {\"text\": \"...\"}.",
                        "code": "invalid_json",
                    }
                ),
                400,
            )

        text = payload.get("text", "")
        original_text = payload.get("original_text")
        if not isinstance(original_text, str):
            original_text = None
        try:
            result = analyse_request(text, original_text=original_text)
        except InputValidationError as exc:
            status = 422 if exc.code == "not_a_project" else 400
            return jsonify({"error": exc.message, "code": exc.code}), status

        return jsonify(result), 200

    # --- Phase 3 Message Check ---
    @flask_app.post("/api/check")
    def api_check():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "Invalid JSON payload.", "code": "invalid_json"}), 400
        text = payload.get("text", "")
        user_dict = payload.get("user_dictionary")
        if not isinstance(user_dict, list):
            user_dict = []
        return jsonify(check_message(text, user_dictionary=user_dict)), 200

    @flask_app.post("/api/readiness")
    def api_readiness():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or not isinstance(payload.get("brief"), dict):
            return jsonify({"error": "Expected {\"brief\": {...}}.", "code": "invalid_json"}), 400
        readiness, counts = compute_readiness(payload["brief"])
        return jsonify({"readiness": readiness, "readiness_counts": counts}), 200

    # --- Phase 4 Part A: Personalised Technical Term Help ---
    @flask_app.post("/api/terms")
    def api_terms():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "Invalid JSON payload.", "code": "invalid_json"}), 400

        user = _current_user()
        original_text = str(payload.get("text") or "")
        brief = payload.get("brief") if isinstance(payload.get("brief"), dict) else None

        level = payload.get("level")
        if not level and user:
            level = user.explanation_level
        norm_level = normalize_explanation_level(str(level or "beginner"))

        skills = payload.get("skills")
        if skills is None and user:
            skills = user.skills
        skills_str = str(skills or "")

        known_terms: list[str] = []
        if isinstance(payload.get("known_terms"), list):
            known_terms.extend(str(x) for x in payload["known_terms"])
        if user:
            known_terms.extend(user.get_known_terms())

        blob = collect_project_text_blob(original_text, brief)
        summary = str((brief or {}).get("summary") or "")
        result = detect_terms_in_project(
            blob,
            level=norm_level,
            user_skills=skills_str,
            known_terms=known_terms,
            project_summary=summary,
        )
        return jsonify(result), 200

    @flask_app.get("/api/glossary")
    def api_glossary_meta():
        return jsonify({"count": len(GLOSSARY), "terms": [g["term"] for g in GLOSSARY]}), 200

    @flask_app.post("/api/terms/preferences")
    @require_csrf
    @require_auth
    def api_term_preferences(user: User):
        payload = request.get_json(silent=True) or {}
        if "explanation_level" in payload:
            lvl = str(payload.get("explanation_level") or "").strip().lower()
            if lvl in ("beginner", "intermediate", "confident", "concise", "detailed", "client_friendly"):
                user.explanation_level = normalize_explanation_level(lvl)
        if isinstance(payload.get("known_terms"), list):
            user.set_known_terms([str(x) for x in payload["known_terms"]])
        if payload.get("add_known_term"):
            cur = user.get_known_terms()
            cur.append(str(payload["add_known_term"]))
            user.set_known_terms(cur)
        db.session.commit()
        return jsonify({"user": user.to_dict()}), 200

    # --- Phase 2: Session, Auth & Onboarding ---
    @flask_app.get("/api/me")
    def api_me():
        user = _current_user()
        return jsonify(
            {
                "user": user.to_dict() if user else None,
                "csrf_token": _get_csrf_token(),
            }
        ), 200

    @flask_app.post("/api/auth/signup")
    @require_csrf
    def api_signup():
        payload = request.get_json(silent=True) or {}
        email = str(payload.get("email") or "").strip().lower()
        password = str(payload.get("password") or "")
        guest_draft = payload.get("guest_draft")

        if not EMAIL_RE.match(email):
            return jsonify({"error": "Please enter a valid email address.", "code": "invalid_email"}), 400
        if len(password) < 8:
            return jsonify({"error": "Password must be at least 8 characters.", "code": "weak_password"}), 400

        if User.query.filter_by(email=email).first():
            return jsonify({"error": "An account with this email already exists.", "code": "email_exists"}), 409

        user = User(email=email, password_hash=generate_password_hash(password))
        db.session.add(user)
        db.session.commit()

        session["user_id"] = user.id
        imported = _import_guest_draft(user, guest_draft)

        return (
            jsonify(
                {
                    "user": user.to_dict(),
                    "imported_project": imported.to_summary_dict() if imported else None,
                    "csrf_token": _get_csrf_token(),
                }
            ),
            201,
        )

    @flask_app.post("/api/auth/login")
    @require_csrf
    def api_login():
        payload = request.get_json(silent=True) or {}
        email = str(payload.get("email") or "").strip().lower()
        password = str(payload.get("password") or "")
        guest_draft = payload.get("guest_draft")

        ip = request.remote_addr or "unknown"
        rate_key = f"{ip}:{email}"
        if _is_rate_limited(rate_key):
            return (
                jsonify(
                    {
                        "error": "Too many login attempts. Please wait 60 seconds and try again.",
                        "code": "rate_limited",
                    }
                ),
                429,
            )

        user = User.query.filter_by(email=email).first()
        if not user or not check_password_hash(user.password_hash, password):
            _record_failed_login(rate_key)
            return jsonify({"error": "Invalid email or password.", "code": "invalid_credentials"}), 401

        _clear_failed_logins(rate_key)
        session["user_id"] = user.id
        imported = _import_guest_draft(user, guest_draft)

        return (
            jsonify(
                {
                    "user": user.to_dict(),
                    "imported_project": imported.to_summary_dict() if imported else None,
                    "csrf_token": _get_csrf_token(),
                }
            ),
            200,
        )

    @flask_app.post("/api/auth/logout")
    @require_csrf
    def api_logout():
        session.pop("user_id", None)
        return jsonify({"ok": True, "csrf_token": _get_csrf_token()}), 200

    @flask_app.post("/api/onboarding")
    @require_csrf
    @require_auth
    def api_onboarding(user: User):
        payload = request.get_json(silent=True) or {}
        if not payload.get("skipped"):
            user.name = _clean_text(payload.get("name"), 120)
            user.role = _clean_text(payload.get("role"), 120)
            user.skills = _clean_text(payload.get("skills"), 300)
            level = str(payload.get("explanation_level") or "beginner").strip().lower()
            if level in ("beginner", "intermediate", "confident", "concise", "detailed", "client_friendly"):
                user.explanation_level = level
        user.onboarding_completed = True
        db.session.commit()
        return jsonify({"user": user.to_dict()}), 200

    # --- Phase 2: Projects Dashboard & Autosave Workspace (User-Isolated) ---
    @flask_app.get("/api/projects")
    @require_auth
    def api_list_projects(user: User):
        q = str(request.args.get("q") or "").strip()
        query = Project.query.filter_by(user_id=user.id)
        if q:
            query = query.filter(Project.title.ilike(f"%{q}%"))
        projects = query.order_by(Project.updated_at.desc(), Project.id.desc()).all()
        return jsonify({"projects": [p.to_summary_dict() for p in projects]}), 200

    @flask_app.post("/api/projects")
    @require_csrf
    @require_auth
    def api_create_project(user: User):
        payload = request.get_json(silent=True) or {}
        title = _clean_text(payload.get("title") or "Untitled Project", 200) or "Untitled Project"
        original_text = str(payload.get("original_text") or "")[:30000]
        brief = payload.get("brief") if isinstance(payload.get("brief"), dict) else {}

        project = Project(user_id=user.id, title=title, original_text=original_text)
        project.set_brief(brief)
        db.session.add(project)
        db.session.commit()
        return jsonify({"project": project.to_detail_dict()}), 201

    @flask_app.get("/api/projects/<int:project_id>")
    @require_auth
    def api_get_project(user: User, project_id: int):
        project = Project.query.filter_by(id=project_id, user_id=user.id).first()
        if not project:
            return jsonify({"error": "Project not found.", "code": "not_found"}), 404
        return jsonify({"project": project.to_detail_dict()}), 200

    @flask_app.patch("/api/projects/<int:project_id>")
    @require_csrf
    @require_auth
    def api_update_project(user: User, project_id: int):
        project = Project.query.filter_by(id=project_id, user_id=user.id).first()
        if not project:
            return jsonify({"error": "Project not found.", "code": "not_found"}), 404

        payload = request.get_json(silent=True) or {}
        if "title" in payload:
            new_title = _clean_text(payload.get("title"), 200)
            if new_title:
                project.title = new_title
        if "original_text" in payload:
            project.original_text = str(payload.get("original_text") or "")[:30000]
        if "brief" in payload and isinstance(payload["brief"], dict):
            project.set_brief(payload["brief"])

        db.session.commit()
        return jsonify({"project": project.to_detail_dict()}), 200

    @flask_app.delete("/api/projects/<int:project_id>")
    @require_csrf
    @require_auth
    def api_delete_project(user: User, project_id: int):
        project = Project.query.filter_by(id=project_id, user_id=user.id).first()
        if not project:
            return jsonify({"error": "Project not found.", "code": "not_found"}), 404
        db.session.delete(project)
        db.session.commit()
        return jsonify({"ok": True}), 200

    # --- Phase 4 Part B: Client Review & Approval Links (Builder Management) ---
    @flask_app.post("/api/shares")
    @require_csrf
    def api_create_or_update_share():
        payload = request.get_json(silent=True) or {}
        project_id = payload.get("project_id")
        expiry_days_raw = payload.get("expiry_days", 7)
        try:
            expiry_days = max(1, min(60, int(expiry_days_raw)))
        except (TypeError, ValueError):
            expiry_days = 7

        user = _current_user()
        project: Project | None = None

        if project_id is not None:
            if not user:
                return jsonify({"error": "Authentication required.", "code": "unauthorized"}), 401
            project = Project.query.filter_by(id=int(project_id), user_id=user.id).first()
            if not project:
                return jsonify({"error": "Project not found.", "code": "not_found"}), 404
            brief = payload.get("brief") if isinstance(payload.get("brief"), dict) else project.get_brief()
            title = _clean_text(payload.get("title") or project.title, 200) or project.title
        else:
            brief = payload.get("brief")
            if not isinstance(brief, dict):
                return jsonify({"error": "Expected brief object to share.", "code": "invalid_brief"}), 400
            title = _clean_text(payload.get("title") or "Project Brief", 200) or "Project Brief"

        rs = brief.get("review_state") if isinstance(brief.get("review_state"), dict) else {}
        version = max(1, int(payload.get("version") or rs.get("version") or 1))
        changes = rs.get("changes_since_approved") if isinstance(rs.get("changes_since_approved"), list) else []
        snapshot = build_client_snapshot(title, brief, version=version, changes_since_last=changes)

        # Check if updating an existing active share link in place (e.g. publishing v2 to the same link)
        reuse_share_id = payload.get("reuse_share_id")
        if reuse_share_id:
            existing = db.session.get(ShareLink, int(reuse_share_id))
            if existing and not existing.revoked and not existing.is_expired() and _authorize_share_builder(existing):
                existing.title = title
                existing.version = version
                existing.status = "Sent"
                existing.approved_by = ""
                existing.approved_at = None
                existing.expires_at = _utcnow() + timedelta(days=expiry_days)
                existing.set_snapshot(snapshot)
                existing.append_history("Sent", "Builder", f"Published Version {version} for client review.")

                if project:
                    p_brief = copy.deepcopy(brief) if "copy" in globals() else json.loads(json.dumps(brief))
                    p_brief["review_state"] = {
                        "version": version,
                        "status": "Sent",
                        "locked": False,
                        "needs_reapproval": False,
                        "approved_snapshot": rs.get("approved_snapshot"),
                        "changes_since_approved": changes,
                        "history": existing.get_history(),
                        "active_share_id": existing.id,
                    }
                    project.title = title
                    project.brief_json = json.dumps(p_brief)

                db.session.commit()
                return jsonify({"share": existing.to_builder_dict()}), 200

        # Revoke older active links for this signed-in project when generating a fresh token
        if project:
            for old_link in ShareLink.query.filter_by(project_id=project.id, revoked=False).all():
                old_link.revoked = True

        raw_token = secrets.token_urlsafe(32)
        token_hash = _hash_token(raw_token)
        raw_manage_key = ""
        manage_key_hash = None
        if project is None:
            raw_manage_key = secrets.token_urlsafe(32)
            manage_key_hash = _hash_token(raw_manage_key)

        share = ShareLink(
            project_id=project.id if project else None,
            user_id=user.id if (project and user) else None,
            token_hash=token_hash,
            manage_key_hash=manage_key_hash,
            title=title,
            version=version,
            status="Sent",
            expires_at=_utcnow() + timedelta(days=expiry_days),
            revoked=False,
        )
        share.set_snapshot(snapshot)
        share.history_json = json.dumps(
            [
                {
                    "status": "Draft",
                    "version": version,
                    "actor": "Builder",
                    "note": "Draft prepared.",
                    "at": _utcnow().isoformat(),
                }
            ]
        )
        share.append_history("Sent", "Builder", f"Shared Version {version} private review link.")
        db.session.add(share)
        db.session.flush()

        if project:
            p_brief = json.loads(json.dumps(brief))
            p_brief["review_state"] = {
                "version": version,
                "status": "Sent",
                "locked": False,
                "needs_reapproval": False,
                "approved_snapshot": rs.get("approved_snapshot"),
                "changes_since_approved": changes,
                "history": share.get_history(),
                "active_share_id": share.id,
            }
            project.title = title
            project.brief_json = json.dumps(p_brief)

        db.session.commit()

        share_path = f"/r/{raw_token}"
        share_url = f"{request.host_url.rstrip('/')}{share_path}"
        resp_body: dict[str, Any] = {
            "share": share.to_builder_dict(),
            "token": raw_token,
            "share_path": share_path,
            "share_url": share_url,
        }
        if raw_manage_key:
            resp_body["manage_key"] = raw_manage_key
        if project:
            resp_body["project"] = project.to_detail_dict()
        return jsonify(resp_body), 201

    @flask_app.get("/api/projects/<int:project_id>/share")
    @require_auth
    def api_get_project_share(user: User, project_id: int):
        project = Project.query.filter_by(id=project_id, user_id=user.id).first()
        if not project:
            return jsonify({"error": "Project not found.", "code": "not_found"}), 404
        share = (
            ShareLink.query.filter_by(project_id=project.id)
            .order_by(ShareLink.created_at.desc(), ShareLink.id.desc())
            .first()
        )
        return jsonify({"share": share.to_builder_dict() if share else None}), 200

    @flask_app.get("/api/shares/<int:share_id>")
    def api_get_share(share_id: int):
        share = db.session.get(ShareLink, share_id)
        if not share:
            return jsonify({"error": "Share link not found.", "code": "not_found"}), 404
        if not _authorize_share_builder(share):
            return jsonify({"error": "Forbidden.", "code": "forbidden"}), 403
        return jsonify({"share": share.to_builder_dict()}), 200

    @flask_app.post("/api/shares/<int:share_id>/revoke")
    @require_csrf
    def api_revoke_share(share_id: int):
        share = db.session.get(ShareLink, share_id)
        if not share:
            return jsonify({"error": "Share link not found.", "code": "not_found"}), 404
        if not _authorize_share_builder(share):
            return jsonify({"error": "Forbidden.", "code": "forbidden"}), 403

        share.revoked = True
        share.append_history(share.status, "Builder", "Private review link revoked.")
        db.session.commit()
        return jsonify({"share": share.to_builder_dict()}), 200

    @flask_app.post("/api/shares/<int:share_id>/replies/<int:reply_id>/decision")
    @require_csrf
    def api_decide_client_reply(share_id: int, reply_id: int):
        share = db.session.get(ShareLink, share_id)
        if not share:
            return jsonify({"error": "Share link not found.", "code": "not_found"}), 404
        if not _authorize_share_builder(share):
            return jsonify({"error": "Forbidden.", "code": "forbidden"}), 403

        reply = ClientReply.query.filter_by(id=reply_id, share_link_id=share.id).first()
        if not reply:
            return jsonify({"error": "Reply not found.", "code": "not_found"}), 404

        payload = request.get_json(silent=True) or {}
        action = str(payload.get("action") or "").strip().lower()
        if action not in ("accept", "reject"):
            return jsonify({"error": "Expected action 'accept' or 'reject'.", "code": "invalid_action"}), 400

        reply.builder_status = "accepted" if action == "accept" else "rejected"

        updated_project: Project | None = None
        if share.project_id:
            project = db.session.get(Project, share.project_id)
            if project and action == "accept":
                brief = project.get_brief()
                if reply.reply_type == "answer" and reply.target_id:
                    linked_source_id = ""
                    for q in brief.get("questions") or []:
                        if isinstance(q, dict) and str(q.get("id")) == reply.target_id:
                            q["answer"] = reply.body
                            linked_source_id = str(q.get("linked_item_id") or "")
                    target_ids = {reply.target_id}
                    if linked_source_id:
                        target_ids.add(linked_source_id)
                    for u in brief.get("unclear") or []:
                        if isinstance(u, dict) and str(u.get("id")) in target_ids:
                            u["answer"] = reply.body
                    for m in brief.get("missing") or []:
                        if isinstance(m, dict) and str(m.get("id")) in target_ids:
                            m["answer"] = reply.body
                    # Recompute readiness without ever promoting anything to Confirmed automatically
                    readiness, counts = compute_readiness(brief)
                    brief["readiness"] = readiness
                    brief["readiness_counts"] = counts
                elif reply.reply_type == "comment":
                    notes = list(brief.get("accepted_client_comments") or [])
                    notes.append(
                        {
                            "id": reply.id,
                            "client_name": reply.client_name,
                            "target_id": reply.target_id,
                            "target_label": reply.target_label,
                            "body": reply.body,
                        }
                    )
                    brief["accepted_client_comments"] = notes[-50:]

                # Persist accepted answer without triggering post-approval edit bump
                project.brief_json = json.dumps(brief)
                updated_project = project

        db.session.commit()
        resp: dict[str, Any] = {
            "reply": reply.to_dict(),
            "share": share.to_builder_dict(),
        }
        if updated_project:
            resp["project"] = updated_project.to_detail_dict()
        return jsonify(resp), 200

    # --- Phase 4 Part B: Public Client Review Routes (No Client Login, Rate-Limited, Noindex) ---
    @flask_app.get("/r/<string:token>")
    def public_review_page(token: str):
        if _check_public_rate_limit("pub_page", PUBLIC_READ_MAX):
            return make_response("Too many requests. Please wait a minute and try again.", 429)

        status_code = 200
        if len(token) < 16 or len(token) > 128:
            status_code = 404
        else:
            share = ShareLink.query.filter_by(token_hash=_hash_token(token)).first()
            if not share:
                status_code = 404
            elif share.revoked or share.is_expired():
                status_code = 410

        resp = make_response(send_from_directory(flask_app.static_folder, "client_review.html"), status_code)
        resp.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
        return resp

    @flask_app.get("/api/public/review/<string:token>")
    def api_public_get_review(token: str):
        if _check_public_rate_limit("pub_read", PUBLIC_READ_MAX):
            return jsonify({"error": "Too many requests. Please try again shortly.", "code": "rate_limited"}), 429

        if len(token) < 16 or len(token) > 128:
            return jsonify({"error": "This review link is invalid.", "code": "not_found"}), 404

        share = ShareLink.query.filter_by(token_hash=_hash_token(token)).first()
        if not share:
            return jsonify({"error": "This review link was not found.", "code": "not_found"}), 404
        if share.revoked:
            return jsonify({"error": "This review link has been revoked by the builder.", "code": "link_revoked"}), 410
        if share.is_expired():
            return jsonify({"error": "This review link has expired.", "code": "link_expired"}), 410

        return jsonify({"review": share.to_public_dict()}), 200

    @flask_app.post("/api/public/review/<string:token>/replies")
    def api_public_post_replies(token: str):
        if _check_public_rate_limit("pub_write", PUBLIC_WRITE_MAX):
            return jsonify({"error": "Too many submissions. Please wait a moment.", "code": "rate_limited"}), 429

        if request.content_length and request.content_length > 65536:
            return jsonify({"error": "Submission is too large.", "code": "payload_too_large"}), 413

        if len(token) < 16 or len(token) > 128:
            return jsonify({"error": "This review link is invalid.", "code": "not_found"}), 404

        share = ShareLink.query.filter_by(token_hash=_hash_token(token)).first()
        if not share:
            return jsonify({"error": "This review link was not found.", "code": "not_found"}), 404
        if share.revoked:
            return jsonify({"error": "This review link has been revoked by the builder.", "code": "link_revoked"}), 410
        if share.is_expired():
            return jsonify({"error": "This review link has expired.", "code": "link_expired"}), 410

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "Invalid JSON payload.", "code": "invalid_json"}), 400

        client_name = _clean_text(payload.get("client_name"), 120) or "Client"
        decision = _clean_text(payload.get("decision"), 30).lower()
        if decision and decision not in ("approved", "changes_requested"):
            return jsonify({"error": "Invalid decision value.", "code": "invalid_decision"}), 400

        if decision and not _clean_text(payload.get("client_name"), 120):
            return jsonify({"error": "Please enter your name before submitting your decision.", "code": "name_required"}), 400

        # Helper to upsert an answer or append a comment cleanly
        def _record_item(r_type: str, target_id: str, target_label: str, body: str) -> None:
            t_id = _clean_text(target_id, 80)
            t_lbl = _clean_text(target_label, 240)
            clean_body = _clean_text(body, 2000)
            if r_type == "answer" and t_id:
                existing = ClientReply.query.filter_by(
                    share_link_id=share.id,
                    version=share.version,
                    reply_type="answer",
                    target_id=t_id,
                    builder_status="pending",
                ).first()
                if not clean_body:
                    if existing:
                        db.session.delete(existing)
                    return
                if existing:
                    existing.body = clean_body
                    existing.client_name = client_name
                    if t_lbl:
                        existing.target_label = t_lbl
                    return
            if not clean_body:
                return
            if r_type == "comment" and t_id:
                existing_comment = ClientReply.query.filter_by(
                    share_link_id=share.id,
                    version=share.version,
                    reply_type="comment",
                    target_id=t_id,
                    builder_status="pending",
                ).first()
                if existing_comment:
                    existing_comment.body = clean_body
                    existing_comment.client_name = client_name
                    if t_lbl:
                        existing_comment.target_label = t_lbl
                    return
            db.session.add(
                ClientReply(
                    share_link_id=share.id,
                    version=share.version,
                    client_name=client_name,
                    reply_type=r_type,
                    target_id=t_id,
                    target_label=t_lbl,
                    body=clean_body,
                    builder_status="pending",
                )
            )

        # Single item autosave / reply
        single_type = _clean_text(payload.get("reply_type"), 30).lower()
        if single_type in ("answer", "comment"):
            _record_item(
                single_type,
                payload.get("target_id", ""),
                payload.get("target_label", ""),
                payload.get("body", ""),
            )

        # Batch answers & comments
        if isinstance(payload.get("answers"), list):
            for ans in payload["answers"][:50]:
                if isinstance(ans, dict):
                    _record_item("answer", ans.get("target_id", ""), ans.get("target_label", ""), ans.get("body", ""))

        if isinstance(payload.get("comments"), list):
            for com in payload["comments"][:50]:
                if isinstance(com, dict):
                    _record_item("comment", com.get("target_id", ""), com.get("target_label", ""), com.get("body", ""))

        # Final client decision (Approve or Request changes)
        if decision in ("approved", "changes_requested"):
            note = _clean_text(payload.get("note") or payload.get("body"), 2000)
            new_status = "Approved" if decision == "approved" else "Changes requested"
            share.status = new_status
            if decision == "approved":
                share.approved_by = client_name
                share.approved_at = _utcnow()
            else:
                share.approved_by = ""
                share.approved_at = None

            db.session.add(
                ClientReply(
                    share_link_id=share.id,
                    version=share.version,
                    client_name=client_name,
                    reply_type="decision",
                    target_id="brief",
                    target_label=f"Version {share.version} sign-off",
                    body=note,
                    decision=decision,
                    builder_status="accepted" if decision == "approved" else "pending",
                )
            )
            share.append_history(
                new_status,
                client_name,
                note or ("Approved the brief." if decision == "approved" else "Requested changes."),
            )

            # Sync approval lock / status back to the signed-in project
            if share.project_id:
                project = db.session.get(Project, share.project_id)
                if project:
                    p_brief = project.get_brief()
                    prev_rs = p_brief.get("review_state") if isinstance(p_brief.get("review_state"), dict) else {}
                    p_brief["review_state"] = {
                        "version": share.version,
                        "status": new_status,
                        "locked": decision == "approved",
                        "needs_reapproval": False,
                        "approved_by": share.approved_by,
                        "approved_at": share.approved_at.isoformat() if share.approved_at else None,
                        "approved_snapshot": snapshot_for_diff(p_brief) if decision == "approved" else prev_rs.get("approved_snapshot"),
                        "changes_since_approved": [] if decision == "approved" else prev_rs.get("changes_since_approved", []),
                        "history": share.get_history(),
                        "active_share_id": share.id,
                    }
                    project.brief_json = json.dumps(p_brief)

        db.session.commit()
        return jsonify({"ok": True, "review": share.to_public_dict()}), 200

    return flask_app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)
