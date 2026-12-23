"""SQLAlchemy database models for BriefReady (Phase 2 + Phase 4)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    name = db.Column(db.String(120), nullable=False, default="")
    role = db.Column(db.String(120), nullable=False, default="")
    skills = db.Column(db.String(300), nullable=False, default="")
    explanation_level = db.Column(db.String(40), nullable=False, default="beginner")
    known_terms_json = db.Column(db.Text, nullable=False, default="[]")
    onboarding_completed = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)

    projects = db.relationship("Project", backref="owner", lazy=True, cascade="all, delete-orphan")

    def get_known_terms(self) -> list[str]:
        try:
            data = json.loads(self.known_terms_json or "[]")
            return data if isinstance(data, list) else []
        except json.JSONDecodeError:
            return []

    def set_known_terms(self, terms: list[str]) -> None:
        self.known_terms_json = json.dumps(sorted({str(t).strip() for t in terms if str(t).strip()}))

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "skills": self.skills,
            "explanation_level": self.explanation_level,
            "known_terms": self.get_known_terms(),
            "onboarding_completed": self.onboarding_completed,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class Project(db.Model):
    __tablename__ = "projects"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False, index=True)
    title = db.Column(db.String(200), nullable=False, default="Untitled Project")
    original_text = db.Column(db.Text, nullable=False, default="")
    brief_json = db.Column(db.Text, nullable=False, default="{}")
    status = db.Column(db.String(40), nullable=False, default="Draft")
    version = db.Column(db.Integer, nullable=False, default=1)
    locked = db.Column(db.Boolean, nullable=False, default=False)
    approved_snapshot_json = db.Column(db.Text, nullable=False, default="")
    status_history_json = db.Column(db.Text, nullable=False, default="[]")
    change_summary = db.Column(db.Text, nullable=False, default="")
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    shares = db.relationship("ShareLink", backref="project", lazy=True, cascade="all, delete-orphan")

    def get_brief(self) -> dict[str, Any]:
        try:
            data = json.loads(self.brief_json or "{}")
            return data if isinstance(data, dict) else {}
        except json.JSONDecodeError:
            return {}

    def set_brief(self, brief: dict[str, Any]) -> None:
        self.brief_json = json.dumps(brief or {})

    def get_status_history(self) -> list[dict[str, Any]]:
        try:
            data = json.loads(self.status_history_json or "[]")
            return data if isinstance(data, list) else []
        except json.JSONDecodeError:
            return []

    def append_history(self, status: str, actor: str, note: str = "") -> None:
        history = self.get_status_history()
        history.append(
            {
                "status": status,
                "version": self.version,
                "actor": actor,
                "note": note,
                "timestamp": _utcnow().isoformat(),
            }
        )
        self.status_history_json = json.dumps(history)

    def to_summary_dict(self) -> dict[str, Any]:
        brief = self.get_brief()
        counts = brief.get("readiness_counts") or {}
        return {
            "id": self.id,
            "title": self.title,
            "status": self.status,
            "version": self.version,
            "locked": self.locked,
            "has_brief": bool(brief.get("summary") or brief.get("confirmed") or brief.get("unclear")),
            "readiness_counts": {
                "ready": int(counts.get("ready", 0)),
                "needs_clarification": int(counts.get("needs_clarification", 0)),
                "blocked": int(counts.get("blocked", 0)),
            },
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

    def to_detail_dict(self) -> dict[str, Any]:
        data = self.to_summary_dict()
        data["original_text"] = self.original_text
        data["brief"] = self.get_brief()
        data["status_history"] = self.get_status_history()
        data["change_summary"] = self.change_summary
        return data


class ShareLink(db.Model):
    __tablename__ = "share_links"

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id"), nullable=True, index=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True, index=True)
    token_hash = db.Column(db.String(64), unique=True, nullable=False, index=True)
    manage_key_hash = db.Column(db.String(64), nullable=False, default="")
    title = db.Column(db.String(200), nullable=False, default="Shared Project Brief")
    snapshot_json = db.Column(db.Text, nullable=False, default="{}")
    version = db.Column(db.Integer, nullable=False, default=1)
    status = db.Column(db.String(40), nullable=False, default="Sent")
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    revoked = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)

    replies = db.relationship("ClientReply", backref="share_link", lazy=True, cascade="all, delete-orphan")

    def get_snapshot(self) -> dict[str, Any]:
        try:
            data = json.loads(self.snapshot_json or "{}")
            return data if isinstance(data, dict) else {}
        except json.JSONDecodeError:
            return {}

    def is_active(self) -> bool:
        if self.revoked:
            return False
        exp = self.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        return exp > _utcnow()

    def to_builder_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "project_id": self.project_id,
            "title": self.title,
            "version": self.version,
            "status": self.status,
            "revoked": self.revoked,
            "active": self.is_active(),
            "expires_at": self.expires_at.isoformat() if self.expires_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "replies": [r.to_dict() for r in sorted(self.replies, key=lambda x: x.id)],
        }


class ClientReply(db.Model):
    __tablename__ = "client_replies"

    id = db.Column(db.Integer, primary_key=True)
    share_link_id = db.Column(db.Integer, db.ForeignKey("share_links.id"), nullable=False, index=True)
    client_name = db.Column(db.String(120), nullable=False, default="Client")
    reply_type = db.Column(db.String(40), nullable=False, default="answer")  # answer | comment | decision
    target_id = db.Column(db.String(80), nullable=False, default="")
    target_label = db.Column(db.String(200), nullable=False, default="")
    body = db.Column(db.Text, nullable=False, default="")
    decision = db.Column(db.String(40), nullable=False, default="")  # approved | changes_requested | ""
    builder_status = db.Column(db.String(40), nullable=False, default="pending")  # pending | accepted | rejected
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "share_link_id": self.share_link_id,
            "client_name": self.client_name,
            "reply_type": self.reply_type,
            "target_id": self.target_id,
            "target_label": self.target_label,
            "body": self.body,
            "decision": self.decision,
            "builder_status": self.builder_status,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
