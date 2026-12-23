"""SQLAlchemy database models for BriefReady (Users, Projects, ShareLinks, ClientReplies)."""

from __future__ import annotations

import copy
import json
from datetime import datetime, timezone
from typing import Any

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def snapshot_for_diff(brief: dict[str, Any]) -> dict[str, Any]:
    """Extract canonical brief content fields so edits after approval can be diffed cleanly."""
    if not isinstance(brief, dict):
        return {}
    return {
        "summary": str(brief.get("summary") or "").strip(),
        "confirmed": [
            {"id": str(c.get("id") or ""), "requirement": str(c.get("requirement") or "").strip()}
            for c in (brief.get("confirmed") or [])
            if isinstance(c, dict)
        ],
        "unclear": [
            {
                "id": str(u.get("id") or ""),
                "requirement": str(u.get("requirement") or "").strip(),
                "answer": str(u.get("answer") or "").strip(),
            }
            for u in (brief.get("unclear") or [])
            if isinstance(u, dict)
        ],
        "missing": [
            {
                "id": str(m.get("id") or ""),
                "topic": str(m.get("topic") or "").strip(),
                "question": str(m.get("question") or "").strip(),
                "answer": str(m.get("answer") or "").strip(),
            }
            for m in (brief.get("missing") or [])
            if isinstance(m, dict)
        ],
        "dependencies": [
            {
                "id": str(d.get("id") or ""),
                "supporting_feature": str(d.get("supporting_feature") or "").strip(),
                "status": str(d.get("status") or "pending"),
            }
            for d in (brief.get("dependencies") or [])
            if isinstance(d, dict) and d.get("status") == "accepted"
        ],
        "questions": [
            {
                "id": str(q.get("id") or ""),
                "text": str(q.get("text") or "").strip(),
                "answer": str(q.get("answer") or "").strip(),
            }
            for q in (brief.get("questions") or [])
            if isinstance(q, dict)
        ],
    }


def compute_brief_diff(old_snap: dict[str, Any] | None, new_brief: dict[str, Any]) -> list[str]:
    """Return human-readable bullet descriptions of what changed since an approved snapshot."""
    if not isinstance(old_snap, dict) or not old_snap:
        return []
    cur = snapshot_for_diff(new_brief)
    changes: list[str] = []

    if (old_snap.get("summary") or "") != (cur.get("summary") or ""):
        changes.append("Updated project overview")

    old_conf = [c["requirement"] for c in (old_snap.get("confirmed") or []) if c.get("requirement")]
    new_conf = [c["requirement"] for c in (cur.get("confirmed") or []) if c.get("requirement")]
    added_conf = [r for r in new_conf if r not in old_conf]
    removed_conf = [r for r in old_conf if r not in new_conf]
    for r in added_conf[:3]:
        changes.append(f"Added confirmed scope: {r[:70]}")
    for r in removed_conf[:2]:
        changes.append(f"Removed confirmed scope: {r[:70]}")

    if (old_snap.get("unclear") or []) != (cur.get("unclear") or []):
        changes.append("Updated unclear items or clarifications")

    if (old_snap.get("missing") or []) != (cur.get("missing") or []):
        changes.append("Updated missing project details")

    if (old_snap.get("dependencies") or []) != (cur.get("dependencies") or []):
        changes.append("Changed accepted supporting dependencies")

    if (old_snap.get("questions") or []) != (cur.get("questions") or []):
        changes.append("Updated client questions")

    return changes


def build_client_snapshot(
    title: str,
    brief: dict[str, Any],
    version: int = 1,
    changes_since_last: list[str] | None = None,
) -> dict[str, Any]:
    """Build sanitized client-only brief view (excludes raw notes, profile, checklist, and other projects)."""
    b = brief if isinstance(brief, dict) else {}
    confirmed = []
    for c in b.get("confirmed") or []:
        if isinstance(c, dict) and str(c.get("requirement") or "").strip():
            confirmed.append(
                {
                    "id": str(c.get("id") or ""),
                    "requirement": str(c.get("requirement") or "").strip()[:500],
                    "quote": str(c.get("quote") or "").strip()[:400],
                }
            )

    open_points = []
    for u in b.get("unclear") or []:
        if isinstance(u, dict) and str(u.get("requirement") or "").strip():
            open_points.append(
                {
                    "id": str(u.get("id") or ""),
                    "kind": "Needs clarification",
                    "title": str(u.get("requirement") or "").strip()[:400],
                    "detail": str(u.get("reason") or "").strip()[:400],
                    "answer": str(u.get("answer") or "").strip()[:600],
                }
            )
    for m in b.get("missing") or []:
        if isinstance(m, dict) and str(m.get("topic") or "").strip():
            open_points.append(
                {
                    "id": str(m.get("id") or ""),
                    "kind": "To decide",
                    "title": str(m.get("topic") or "").strip()[:240],
                    "detail": str(m.get("why_it_matters") or "").strip()[:400],
                    "priority": str(m.get("priority") or "medium").lower(),
                    "answer": str(m.get("answer") or "").strip()[:600],
                }
            )

    dependencies = []
    for d in b.get("dependencies") or []:
        if isinstance(d, dict) and d.get("status") in ("accepted", "ask_client"):
            dependencies.append(
                {
                    "id": str(d.get("id") or ""),
                    "supporting_feature": str(d.get("supporting_feature") or "").strip()[:240],
                    "feature": str(d.get("feature") or "").strip()[:240],
                    "status": str(d.get("status") or ""),
                }
            )

    questions = []
    for q in b.get("questions") or []:
        if isinstance(q, dict) and str(q.get("text") or "").strip():
            questions.append(
                {
                    "id": str(q.get("id") or ""),
                    "text": str(q.get("text") or "").strip()[:500],
                    "priority": str(q.get("priority") or "medium").lower(),
                    "linked_item_id": str(q.get("linked_item_id") or ""),
                    "existing_answer": str(q.get("answer") or "").strip()[:800],
                }
            )

    return {
        "title": str(title or "Project Brief").strip()[:200] or "Project Brief",
        "version": int(version or 1),
        "changes_since_last": list(changes_since_last or [])[:12],
        "overview": str(b.get("summary") or "").strip()[:2000],
        "confirmed": confirmed,
        "open_points": open_points,
        "dependencies": dependencies,
        "questions": questions,
    }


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

    review_state = brief.get("review_state") if isinstance(brief.get("review_state"), dict) else {}
    rev_status = str(review_state.get("status") or "")
    rev_ver = int(review_state.get("version") or 1)
    if rev_status == "Approved":
        return {
            "status": "Approved",
            "status_tone": "green",
            "open_questions": open_q,
            "total_questions": total_q,
            "next_action": f"Approved (v{rev_ver}) — view brief",
            "next_step": "brief",
        }
    if rev_status == "Changes requested":
        return {
            "status": "Changes requested",
            "status_tone": "amber",
            "open_questions": open_q,
            "total_questions": total_q,
            "next_action": "Review client feedback",
            "next_step": "brief",
        }
    if rev_status == "Sent":
        return {
            "status": "Sent to client",
            "status_tone": "neutral",
            "open_questions": open_q,
            "total_questions": total_q,
            "next_action": "Check client replies",
            "next_step": "brief",
        }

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
    explanation_level = db.Column(db.String(40), nullable=False, default="beginner")
    known_terms_json = db.Column(db.Text, nullable=False, default="[]")
    onboarding_completed = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)

    projects = db.relationship("Project", backref="owner", lazy=True, cascade="all, delete-orphan")

    def get_known_terms(self) -> list[str]:
        try:
            items = json.loads(self.known_terms_json or "[]")
            return [str(x) for x in items if str(x).strip()] if isinstance(items, list) else []
        except json.JSONDecodeError:
            return []

    def set_known_terms(self, terms: list[str]) -> None:
        cleaned: list[str] = []
        seen: set[str] = set()
        for t in terms or []:
            val = str(t).strip()
            if val and val.lower() not in seen:
                seen.add(val.lower())
                cleaned.append(val[:80])
        self.known_terms_json = json.dumps(cleaned[:200])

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
        next_brief = copy.deepcopy(brief) if isinstance(brief, dict) else {}
        prev_brief = self.get_brief()
        prev_rs = prev_brief.get("review_state") if isinstance(prev_brief.get("review_state"), dict) else {}

        # Enforce server-side approval lock: any edit after an Approved version creates v(N+1) requiring re-approval
        if prev_rs.get("status") == "Approved" and prev_rs.get("locked"):
            approved_snap = prev_rs.get("approved_snapshot") or snapshot_for_diff(prev_brief)
            diffs = compute_brief_diff(approved_snap, next_brief)
            if diffs:
                old_ver = int(prev_rs.get("version") or 1)
                new_ver = old_ver + 1
                history = list(prev_rs.get("history") or [])
                history.append(
                    {
                        "status": "Draft",
                        "version": new_ver,
                        "at": _utcnow().isoformat(),
                        "actor": "Builder",
                        "note": f"Edited after v{old_ver} approval — new client approval required.",
                    }
                )
                next_brief["review_state"] = {
                    "version": new_ver,
                    "status": "Draft",
                    "locked": False,
                    "needs_reapproval": True,
                    "previous_approved_version": old_ver,
                    "approved_snapshot": approved_snap,
                    "changes_since_approved": diffs,
                    "history": history[-30:],
                    "active_share_id": prev_rs.get("active_share_id"),
                }
            elif "review_state" not in next_brief:
                next_brief["review_state"] = prev_rs
        elif prev_rs and "review_state" not in next_brief:
            next_brief["review_state"] = prev_rs

        self.brief_json = json.dumps(next_brief)

    def to_summary_dict(self) -> dict[str, Any]:
        brief = self.get_brief()
        counts = brief.get("readiness_counts") or {}
        progress = summarize_project_progress(brief)
        rs = brief.get("review_state") if isinstance(brief.get("review_state"), dict) else {}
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
            "review_status": rs.get("status", "Draft"),
            "version": int(rs.get("version") or 1),
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

    def to_detail_dict(self) -> dict[str, Any]:
        data = self.to_summary_dict()
        data["original_text"] = self.original_text
        data["brief"] = self.get_brief()
        return data


class ShareLink(db.Model):
    __tablename__ = "share_links"

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id"), nullable=True, index=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=True, index=True)
    # Security: ONLY SHA-256 hashes are stored; raw tokens and manage keys are never persisted.
    token_hash = db.Column(db.String(64), unique=True, nullable=False, index=True)
    manage_key_hash = db.Column(db.String(64), nullable=True, index=True)
    title = db.Column(db.String(200), nullable=False, default="Project Brief")
    version = db.Column(db.Integer, nullable=False, default=1)
    status = db.Column(db.String(40), nullable=False, default="Sent")
    snapshot_json = db.Column(db.Text, nullable=False, default="{}")
    history_json = db.Column(db.Text, nullable=False, default="[]")
    approved_by = db.Column(db.String(120), nullable=False, default="")
    approved_at = db.Column(db.DateTime(timezone=True), nullable=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    revoked = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    replies = db.relationship(
        "ClientReply",
        backref="share_link",
        lazy=True,
        cascade="all, delete-orphan",
        order_by="ClientReply.created_at.asc()",
    )

    def is_expired(self) -> bool:
        exp = _as_utc(self.expires_at)
        return bool(exp and _utcnow() >= exp)

    def get_snapshot(self) -> dict[str, Any]:
        try:
            data = json.loads(self.snapshot_json or "{}")
            return data if isinstance(data, dict) else {}
        except json.JSONDecodeError:
            return {}

    def set_snapshot(self, snapshot: dict[str, Any]) -> None:
        self.snapshot_json = json.dumps(snapshot or {})

    def get_history(self) -> list[dict[str, Any]]:
        try:
            items = json.loads(self.history_json or "[]")
            return items if isinstance(items, list) else []
        except json.JSONDecodeError:
            return []

    def append_history(self, status: str, actor: str, note: str = "") -> None:
        hist = self.get_history()
        hist.append(
            {
                "status": status,
                "version": self.version,
                "actor": actor[:120],
                "note": note[:300],
                "at": _utcnow().isoformat(),
            }
        )
        self.history_json = json.dumps(hist[-40:])

    def to_builder_dict(self) -> dict[str, Any]:
        replies_list = [r.to_dict() for r in self.replies]
        pending_count = sum(1 for r in replies_list if r["builder_status"] == "pending" and r["reply_type"] != "decision")
        return {
            "id": self.id,
            "project_id": self.project_id,
            "title": self.title,
            "version": self.version,
            "status": self.status,
            "approved_by": self.approved_by,
            "approved_at": self.approved_at.isoformat() if self.approved_at else None,
            "expires_at": _as_utc(self.expires_at).isoformat() if self.expires_at else None,
            "is_expired": self.is_expired(),
            "revoked": self.revoked,
            "history": self.get_history(),
            "replies": replies_list,
            "pending_replies_count": pending_count,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }

    def to_public_dict(self) -> dict[str, Any]:
        """Strictly sanitized payload for the unauthenticated client review page."""
        return {
            "title": self.title,
            "version": self.version,
            "status": self.status,
            "approved_by": self.approved_by,
            "approved_at": self.approved_at.isoformat() if self.approved_at else None,
            "expires_at": _as_utc(self.expires_at).isoformat() if self.expires_at else None,
            "brief": self.get_snapshot(),
            "replies": [r.to_public_dict() for r in self.replies if r.version == self.version],
        }


class ClientReply(db.Model):
    __tablename__ = "client_replies"

    id = db.Column(db.Integer, primary_key=True)
    share_link_id = db.Column(db.Integer, db.ForeignKey("share_links.id"), nullable=False, index=True)
    version = db.Column(db.Integer, nullable=False, default=1)
    client_name = db.Column(db.String(120), nullable=False, default="Client")
    reply_type = db.Column(db.String(30), nullable=False)  # answer | comment | decision
    target_id = db.Column(db.String(80), nullable=False, default="")
    target_label = db.Column(db.String(240), nullable=False, default="")
    body = db.Column(db.Text, nullable=False, default="")
    decision = db.Column(db.String(30), nullable=False, default="")  # approved | changes_requested | ""
    builder_status = db.Column(db.String(20), nullable=False, default="pending")  # pending | accepted | rejected
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "version": self.version,
            "client_name": self.client_name,
            "reply_type": self.reply_type,
            "target_id": self.target_id,
            "target_label": self.target_label,
            "body": self.body,
            "decision": self.decision,
            "builder_status": self.builder_status,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "version": self.version,
            "client_name": self.client_name,
            "reply_type": self.reply_type,
            "target_id": self.target_id,
            "target_label": self.target_label,
            "body": self.body,
            "decision": self.decision,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
