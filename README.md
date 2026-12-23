# BriefReady — Clarify before you create

BriefReady turns messy, incomplete client messages, emails, and chat threads into an editable, quote-verified project brief before you commit to scope, timeline, or price. Every claim stays anchored to the client's exact words — assumptions are never presented as facts.

---

## Tech Stack

- **Backend**: Python 3.11 + Flask 3.1 + Flask-SQLAlchemy / SQLAlchemy 2.0
- **Database**: SQLite locally out of the box; PostgreSQL in production via `DATABASE_URL` (`psycopg2-binary`)
- **Frontend**: Plain HTML5, CSS3, and vanilla JavaScript (no frontend build step; Web Animations API + SVG for the interactive landing desk; `localStorage` for guest drafts and preferences)
- **Analysis & Writing Engines**:
  - Deterministic rule-based scope & vague-word analyser (`analyser.py`) with optional LLM enhancement (`OPENAI_API_KEY` or `GEMINI_API_KEY`) and automatic rule fallback
  - Local SymSpell (`symspellpy`) + grammar & meaning-safety message checker (`checker.py`)
  - Curated 87-term offline plain-language technical glossary (`glossary.py`) with optional AI project context (explicitly labelled `AI-written`)
- **Production WSGI**: Gunicorn (`Procfile` and `render.yaml` included)
- **Automated Tests**: `pytest` (35 tests across analysis, quote verification, dependencies, readiness, auth/CSRF/rate-limiting, message check, term help, and client review links)

---

## Completed Features (Verified & Working)

### Core PPT Features (1–7)
1. **Confirmed / Unclear / Missing Classification**: Splits client requests into Confirmed scope, Unclear wording (vague adjectives/timelines like `modern`, `ASAP`, `affordable`, `like X`), and Missing essentials audited across 12 project dimensions (budget, deadline, pages, features, content ownership, design references, platform, hosting, payments, user accounts, maintenance, approver).
2. **Verbatim Client Quote Evidence**: Server-side character-for-character substring check drops any unverified Confirmed/Unclear claim. Bidirectional hover/tap links highlight the exact quote in the original message and jump to its requirement card (with `Original / Corrected` toggle).
3. **Possible Feature Dependencies**: Detects supporting features a request may imply (e.g., online ordering -> catalogue, shopping cart, checkout, payment gateway). Always labelled `Possible` with a reason and `Accept` / `Ask client` / `Dismiss` actions — never marked `Confirmed` automatically.
4. **Project Readiness & Prioritisation**: Marks every item `Blocked`, `Needs clarification`, or `Ready to plan` with explicit blocker text, sorted by priority, showing real item counts (never an invented score) that update live as answers are recorded.
5. **Interactive TODO Checklist**: Pre-build task checklist linked to open gaps, supporting inline task editing, adding/deleting tasks with undo, and persistent completion checkboxes.
6. **Personalised Knowledge Assistance (Term Help)**: Offline 87-term technical glossary (`POST /api/terms`) detecting terms across the message, brief, dependencies, and checklist. Adapts explanations to `Beginner`, `Intermediate`, or `Confident` levels, skips auto-highlighting terms matching the user's own onboarding skills (while keeping them available on request in the *Terms in this project* panel), and remembers `"I know this"` and `"Explain simpler"` choices.
7. **Editable, Organisable & Copyable Project Brief**: 6-step guided workspace (`01 Message > 02 Check > 03 Review > 04 Readiness > 05 Questions > 06 Brief`) with inline editing, moving cards across categories, undo after delete, clean Markdown copy, `.md` download, ready-to-send numbered client questions copy, and print-to-PDF stylesheet.

### Additional Working Capabilities
- **Meaning-Safe Spelling & Grammar Check (`POST /api/check`)**: Live debounced underlines using distinct line styles (wavy spelling, dashed grammar, double meaning-sensitive), side panel with next/previous/undo and `"Apply all safe fixes"`, custom user dictionary, and meaning protection (`ony`/`only`/`any`, `now`/`not`, numbers, prices, tech terms, brand names, Hinglish, and emoji).
- **Private Client Review & Approval Links (`/r/<token>`)**:
  - Long cryptographic random URL token (`secrets.token_urlsafe(32)`), configurable expiry, and instant `Revoke` button.
  - Client needs no login and sees **only** the sanitized shared brief (`noindex` headers & meta tag) — never raw notes, profile details, or other projects.
  - Mobile-first client page with `"X of Y questions answered"` progress bar, autosaved answers, per-item comments, and **`Approve brief`** / **`Request changes`** sign-off with client name.
  - Builder receives replies via background polling (no page reload) and explicitly clicks **`Accept`** or **`Reject`** on each reply; accepted answers update readiness without auto-promoting anything to `Confirmed`.
  - Status lifecycle (`Draft > Sent > Changes requested > Approved`) with timestamped history. Approval locks that version (`v1`); any later edit automatically creates `v2`, lists what changed since approval, and requires re-approval. Works in both signed-in and guest modes.
- **Guest Mode, Accounts, Onboarding & Dashboard**:
  - Full paste-to-share-and-export guest flow stored in `localStorage`, with one-click guest draft import on sign-up or login.
  - Slide-over authentication panel with password hashing (Werkzeug), HttpOnly/SameSite/Secure session cookies, CSRF protection (`X-CSRF-Token`), login & public review rate limits, skippable onboarding, and user-isolated project dashboard with search, rename, delete confirmation, and live autosave.

---

## Changes from the Original Plan

1. **Single-Focus 6-Step Workspace Stepper**: Instead of crowding spell-check, quote highlighting, dependencies, readiness, checklist, and export onto a single dense page, the workspace was structured into a 6-step stepper (`Message > Check > Review > Readiness > Questions > Brief`) with one primary action per step and free backward/forward navigation without losing state.
2. **Offline-First Local Engines Everywhere**: SymSpell + custom meaning-safety rules (`checker.py`), the 12-topic scope analyser (`analyser.py`), and the 87-term technical glossary (`glossary.py`) run 100% locally with zero external API keys so free-tier deployments never fail on missing or rate-limited LLM keys.
3. **Hashed-Only Client Share Tokens & Guest Manage Keys**: Rather than requiring client accounts or storing share URLs in plaintext, share tokens and guest management keys are hashed with SHA-256 before storage (`ShareLink.token_hash`, `manage_key_hash`), keeping raw tokens exclusively in the link URL and builder browser cache.
4. **Unified Editorial Visual System**: Replaced early heavy offset-shadow boxes across inner screens with the landing page's dark-ink topbar, `IBM Plex Serif` headings, warm-paper `#F1EDE3` canvas, and crisp architectural card borders.

---

## Local Setup

```bash
python -m venv .venv

# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env   # optional; SQLite + local engines work out of the box
python app.py
```

Open `http://127.0.0.1:5000` in your browser.

## Run Tests

```bash
pytest -v
```

---

## Deploy on Render (PostgreSQL + Gunicorn)

You can deploy either via the included `render.yaml` Blueprint or manually:

1. **Create PostgreSQL Database**: In Render, create a new **PostgreSQL** instance (e.g., `briefready-db`) and copy its **Internal Database URL**.
2. **Create Web Service**: Connect your `BriefReady` GitHub repository:
   - **Runtime**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --timeout 30`
   - **Health Check Path**: `/health`
3. **Environment Variables**:
   - `DATABASE_URL` = your Render PostgreSQL Internal Database URL (`postgres://` URLs are automatically normalized to `postgresql://`)
   - `SECRET_KEY` = a strong random 32+ byte secret (e.g., `python -c "import secrets; print(secrets.token_urlsafe(32))"`)
   - *(Optional)* `OPENAI_API_KEY` or `GEMINI_API_KEY` for LLM-assisted extraction and term context
4. Deploy and verify `/health` returns `{"service": "briefready", "status": "ok"}`.

---

## 3 Future Improvements

1. **Email / Webhook Alerts on Client Sign-Off**: Optional transactional email or webhook notifications (e.g., Resend or Slack) when a client answers open questions, requests changes, or approves a shared brief link.
2. **Multi-Message Thread Merging**: Allow appending follow-up WhatsApp messages, emails, or call notes into an existing project timeline while keeping per-message source timestamps and quote attribution.
3. **Side-by-Side Version Comparison View**: Expand the current post-approval change summary bullet list into a full side-by-side visual diff between `v1` and `v2` on both the builder brief screen and client review page.
