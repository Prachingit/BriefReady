"""SQLAlchemy database models for BriefReady (Phase 2)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def summarize_project_progress(brief: dict[str, Any]) -> dict[str, Any]:
    """Compute human-readable status, open question count, and next action for Dashboard."""
    has_brief = bool(brief.get("summary") or brief.get("confirmed") or brief.get("unclear") or brief.get("missing"))
    if not has_brief:
        return {
            "status": "Draft",
            "status_tone": "neutral",
            "open_questions": 0,
            "total_questions": 0,
            "next_action": "Paste & analyse message",
            "next_step": "message",
        }

    counts = brief.get("readiness_counts") or {}
    ready = int(counts.get("ready", 0))
    clarify = int(counts.get("needs_clarification", 0))
    blocked = int(counts.get("blocked", 0))

    questions = brief.get("questions") or []
    answered_links: set[str] = set()
    for item in (brief.get("unclear") or []) + (brief.get("missing") or []):
        if isinstance(item, dict) and (item.get("resolved") or str(item.get("answer") or "").strip()):
            if item.get("id"):
                answered_links.add(str(item["id"]))

    total_q = len(questions)
    open_q = 0
    for q in questions:
        if not isinstance(q, dict):
            continue
        has_ans = bool(str(q.get("answer") or "").strip()) or (
            bool(q.get("linked_item_id")) and str(q.get("linked_item_id")) in answered_links
        )
        if not has_ans:
            open_q += 1

    pending_deps = [
        d for d in (brief.get("dependencies") or [])
        if isinstance(d, dict) and d.get("status") == "pending"
    ]

    if blocked > 0:
        return {
            "status": "Blocked",
            "status_tone": "red",
            "open_questions": open_q,
            "total_questions": total_q,
            "next_action": f"Resolve {blocked} blocked {'item' if blocked == 1 else 'items'}",
            "next_step": "readiness",
        }

    if clarify > 0 or open_q > 0:
        target_count = open_q if open_q > 0 else clarify
        return {
            "status": "Needs answers",
            "status_tone": "amber",
            "open_questions": open_q,
            "total_questions": total_q,
            "next_action": f"Answer {target_count} open {'question' if target_count == 1 else 'questions'}",
            "next_step": "questions" if open_q > 0 else "review",
        }

    if pending_deps:
        n_dep = len(pending_deps)
        return {
            "status": "In review",
            "status_tone": "amber",
            "open_questions": 0,
            "total_questions": total_q,
            "next_action": f"Review {n_dep} possible {'dependency' if n_dep == 1 else 'dependencies'}",
            "next_step": "readiness",
        }

    return {
        "status": "Ready to brief",
        "status_tone": "green" if ready > 0 else "neutral",
        "open_questions": 0,
        "total_questions": total_q,
        "next_action": "Review & export brief",
        "next_step": "brief",
    }


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    name = db.Column(db.String(120), nullable=False, default="")
    role = db.Column(db.String(120), nullable=False, default="")
    skills = db.Column(db.String(300), nullable=False, default="")
    explanation_level = db.Column(db.String(40), nullable=False, default="concise")
    onboarding_completed = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)

    projects = db.relationship("Project", backref="owner", lazy=True, cascade="all, delete-orphan")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "skills": self.skills,
            "explanation_level": self.explanation_level,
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
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    def get_brief(self) -> dict[str, Any]:
        try:
            data = json.loads(self.brief_json or "{}")
            return data if isinstance(data, dict) else {}
        except json.JSONDecodeError:
            return {}

    def set_brief(self, brief: dict[str, Any]) -> None:
        self.brief_json = json.dumps(brief or {})

    def to_summary_dict(self) -> dict[str, Any]:
        brief = self.get_brief()
        counts = brief.get("readiness_counts") or {}
        progress = summarize_project_progress(brief)
        return {
            "id": self.id,
            "title": self.title,
            "has_brief": bool(brief.get("summary") or brief.get("confirmed") or brief.get("unclear")),
            "readiness_counts": {
                "ready": int(counts.get("ready", 0)),
                "needs_clarification": int(counts.get("needs_clarification", 0)),
                "blocked": int(counts.get("blocked", 0)),
            },
            "status": progress["status"],
            "status_tone": progress["status_tone"],
            "open_questions": progress["open_questions"],
            "total_questions": progress["total_questions"],
            "next_action": progress["next_action"],
            "next_step": progress["next_step"],
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

    def to_detail_dict(self) -> dict[str, Any]:
        data = self.to_summary_dict()
        data["original_text"] = self.original_text
        data["brief"] = self.get_brief()
        return data
