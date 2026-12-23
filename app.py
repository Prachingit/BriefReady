"""BriefReady Flask application (Phase 1 + Phase 2).

Single service serving both the static frontend and the API:
- Phase 1: /api/analyse
- Phase 2: Accounts, onboarding, project CRUD + autosave, dependencies & readiness
"""

from __future__ import annotations

import hmac
import os
import re
import secrets
import time
from collections import defaultdict
from functools import wraps
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory, session
from werkzeug.security import check_password_hash, generate_password_hash

from analyser import InputValidationError, analyse_request, compute_readiness
from checker import check_message
from models import Project, User, db

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
LOGIN_WINDOW_SECONDS = 60
LOGIN_MAX_ATTEMPTS = 5
_login_attempts: dict[str, list[float]] = defaultdict(list)


def _normalize_db_url(raw_url: str | None) -> str:
    if not raw_url:
        return f"sqlite:///{(BASE_DIR / 'briefready.db').as_posix()}"
    if raw_url.startswith("postgres://"):
        return raw_url.replace("postgres://", "postgresql://", 1)
    return raw_url


def create_app(test_config: dict[str, Any] | None = None) -> Flask:
    flask_app = Flask(__name__, static_folder=str(STATIC_DIR), static_url_path="/static")

    is_prod = bool(os.environ.get("RENDER") or os.environ.get("FLASK_ENV") == "production")
    flask_app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY") or "dev-briefready-change-in-production"
    flask_app.config["SQLALCHEMY_DATABASE_URI"] = _normalize_db_url(os.environ.get("DATABASE_URL"))
    flask_app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    flask_app.config["SESSION_COOKIE_HTTPONLY"] = True
    flask_app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
    flask_app.config["SESSION_COOKIE_SECURE"] = is_prod or os.environ.get("SESSION_COOKIE_SECURE") == "1"

    if test_config:
        flask_app.config.update(test_config)

    db.init_app(flask_app)
    with flask_app.app_context():
        db.create_all()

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

    # --- Phase 1 Core Analysis (unchanged contract + Phase 2 dependencies/readiness) ---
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
            user.name = str(payload.get("name") or "").strip()[:120]
            user.role = str(payload.get("role") or "").strip()[:120]
            user.skills = str(payload.get("skills") or "").strip()[:300]
            level = str(payload.get("explanation_level") or "concise").strip().lower()
            if level in ("concise", "detailed", "client_friendly"):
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
        title = str(payload.get("title") or "Untitled Project").strip()[:200] or "Untitled Project"
        original_text = str(payload.get("original_text") or "")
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
            new_title = str(payload.get("title") or "").strip()[:200]
            if new_title:
                project.title = new_title
        if "original_text" in payload:
            project.original_text = str(payload.get("original_text") or "")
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

    return flask_app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)
