# BriefReady — Clarify before you create (Phase 1)

BriefReady turns vague client messages, emails, and chat threads into an editable, quote-verified draft project brief before you quote or build.

## Tech Stack
- **Backend**: Python 3.11 + Flask (single service serving API and frontend)
- **Frontend**: Plain HTML, CSS, and JavaScript (no build step, `localStorage` persistence)
- **Analysis Engine**: Deterministic rule-based engine with optional LLM enhancement (OpenAI-compatible or Gemini) and automatic fallback
- **Production WSGI**: Gunicorn (`Procfile` included)

## Completed Phase 1 Features
- `POST /api/analyse` returning `{ summary, confirmed, unclear, missing, checklist, questions }`
- Rule-based clause splitter, deliverable detector, vague-term flagger (`modern`, `simple`, `ASAP`, `like X`, etc.), and 12-point missing-essentials audit
- Server-side exact-substring quote verification (drops any confirmed/unclear item without a verbatim quote)
- Optional LLM mode via `OPENAI_API_KEY` or `GEMINI_API_KEY` with automatic rule-engine fallback on timeout/error/invalid JSON
- Edge-case handling for empty, too-short, too-long (>15,000 chars), and non-project inputs
- Single-page workspace:
  - Input screen with live word/char count, live vague-word chips, and 3 one-click samples (Online bakery, College fest website, Gym booking app)
  - Side-by-side Original Request + Draft Brief with bidirectional hover/tap quote highlighting
  - Inline editing, add/delete (with Undo), move between Confirmed / Unclear / Missing, and tickable checklist
  - One-click **Copy brief** (Markdown) and **Copy client questions** (ready to send)
  - Full `localStorage` persistence (works in incognito with no login)

## Local Setup

```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env   # optional; works out of the box without any API key
python app.py
```

Open `http://127.0.0.1:5000` in your browser.

## Run Tests

```bash
pytest -v
```

## Deploy on Render (with Gunicorn)

1. Push this `BriefReady` folder to a GitHub/GitLab repository.
2. In the [Render Dashboard](https://dashboard.render.com/), click **New +** -> **Web Service** and connect your repository.
3. Configure the service:
   - **Environment**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --timeout 30`
   - **Health Check Path**: `/health`
4. *(Optional)* Under **Environment Variables**, add `OPENAI_API_KEY` (or `GEMINI_API_KEY`) if you want LLM-assisted analysis. Without it, BriefReady runs on the built-in rule engine.
5. Click **Create Web Service**. Render will build and serve BriefReady at your `.onrender.com` URL.
