"""BriefReady Flask application (Phase 1).

Single service serving both the static frontend and the /api/analyse endpoint.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory

from analyser import InputValidationError, analyse_request

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = Flask(__name__, static_folder=str(STATIC_DIR), static_url_path="/static")


@app.get("/")
def index():
    """Serve the single-page BriefReady application."""
    return send_from_directory(app.static_folder, "index.html")


@app.get("/health")
def health():
    """Health check endpoint for Render."""
    return jsonify({"status": "ok", "service": "briefready"}), 200


@app.post("/api/analyse")
def api_analyse():
    """Analyse a pasted client request into a structured draft brief."""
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
    try:
        result = analyse_request(text)
    except InputValidationError as exc:
        status = 422 if exc.code == "not_a_project" else 400
        return jsonify({"error": exc.message, "code": exc.code}), status

    return jsonify(result), 200


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)
