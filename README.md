# BriefReady — Clarify before you create (Phase 1 + Phase 2)

BriefReady turns vague client messages, emails, and chat threads into an editable, quote-verified draft project brief before you quote or build.

## Tech Stack
- **Backend**: Python 3.11 + Flask + SQLAlchemy (SQLite locally, PostgreSQL in production via `DATABASE_URL`)
- **Frontend**: Plain HTML, CSS, and JavaScript (no build step; `localStorage` for guest mode, autosaved DB workspace for signed-in users)
- **Analysis Engine**: Deterministic rule-based engine with optional LLM enhancement (OpenAI-compatible or Gemini) and automatic fallback
- **Production WSGI**: Gunicorn (`Procfile` included)

## Completed Features

### Phase 1 (Core Analysis)
- `POST /api/analyse` returning `{ summary, confirmed, unclear, missing, checklist, questions, dependencies, readiness, readiness_counts }`
- Rule-based clause splitter, deliverable detector, vague-term flagger (`modern`, `simple`, `ASAP`, `like X`, etc.), and 12-point missing-essentials audit
- Server-side exact-substring quote verification (drops any confirmed/unclear item without a verbatim quote)
- Optional LLM mode via `OPENAI_API_KEY` or `GEMINI_API_KEY` with automatic rule-engine fallback
- Edge-case handling for empty, too-short, too-long (>15,000 chars), and non-project inputs

### Phase 2 (Dependencies, Readiness, Accounts & Workspace)
- **Landing Page**: Clear value proposition, interactive classification preview, `"Try without an account"` primary CTA, and Sign up / Log in
- **Accounts & Security**: Email/password signup & login with Werkzeug password hashing, HttpOnly/SameSite/Secure session cookies, CSRF token verification, login rate limiting (5 attempts/min), and strict per-user project isolation
- **Guest Mode & Import**: Full workflow in browser `localStorage` without an account, plus one-click offer to import the guest draft upon signup/login
- **Skippable Onboarding**: Name, role, skills/stack, and preferred explanation level
- **Dashboard & Autosave Workspace**: Create, search, reopen, rename, delete (with confirmation), and autosave (`Saving...` / `Saved`)
- **Dependencies**: Surfaces supporting features a requested feature may need (e.g., online ordering -> catalogue, cart, checkout, payment), labeled `possible` with a reason and `Accept` / `Dismiss` / `Ask client` actions (never auto-confirmed)
- **Readiness**: Marks each item `Ready to plan`, `Needs clarification`, or `Blocked` with blocker details, sorted by priority, updating live as questions are answered (real counts, no invented score)
- **Brief Document & Export**: Structured brief view with Copy Markdown, Download `.md`, Print to PDF, and Copy Client Questions

### Phase 3 (Message Check)
- **Live Spelling & Grammar Check (`POST /api/check`)**: Powered locally by SymSpell + targeted grammar/meaning-safety rules (no API key required), with optional LLM context ranking and clear external-AI notice when used
- **Visual Underlines & Suggestion Card**: Different underline styles for spelling, grammar, and meaning-sensitive (`Check with client`) issues; inline popover card (bottom sheet on mobile) with Apply, Ignore, Add to my dictionary, and Add to client questions
- **Side Panel & Safe Fixes**: Live issue count, Prev/Next navigation, Undo, and `"Apply all safe fixes"` (high-confidence spelling & capitalisation only)
- **Meaning Safety & Safe-List**: Protects `now`/`not`, `ony`/`only`/`any`, numbers, prices, dates, emails, URLs, brand names, technical terms (`Flask`, `Razorpay`, `UPI`, etc.), Hinglish, and emoji
- **Original / Corrected Mapping**: Preserves the client's original text unchanged, maps quotes from corrected text back to exact substrings of the original, provides an `Original / Corrected` toggle, and supports `Re-analyse` while preserving manual edits

## Local Setup

```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env   # optional; SQLite + rule engine work out of the box
python app.py
```

Open `http://127.0.0.1:5000` in your browser.

## Run Tests

```bash
pytest -v
```

## Deploy on Render (with PostgreSQL + Gunicorn)

1. Create a **PostgreSQL** database in Render and copy its **Internal Database URL**.
2. Create a **Web Service** connected to this repository:
   - **Environment**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --timeout 30`
   - **Health Check Path**: `/health`
3. Under **Environment Variables**, set:
   - `DATABASE_URL` = your Render PostgreSQL URL (projects will persist across redeploys)
   - `SECRET_KEY` = a strong random secret string
   - *(Optional)* `OPENAI_API_KEY` or `GEMINI_API_KEY`
4. Click **Create Web Service**.
