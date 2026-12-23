"""Phase 3 tests for Message Check (/api/check) and original-to-corrected quote mapping."""

from __future__ import annotations

import time

from analyser import analyse_request
from app import app
from checker import check_message


def test_check_ony_and_pronoun_i() -> None:
    res = check_message("i need ony a login page")
    issues = res["issues"]
    by_orig = {iss["original"]: iss for iss in issues}

    assert "i" in by_orig
    assert by_orig["i"]["suggestions"] == ["I"]
    assert by_orig["i"]["type"] == "grammar"
    assert by_orig["i"]["confidence"] == "high"
    assert by_orig["i"]["affects_meaning"] is False

    assert "ony" in by_orig
    assert by_orig["ony"]["suggestions"][0] == "only"
    assert "any" in by_orig["ony"]["suggestions"]
    assert by_orig["ony"]["affects_meaning"] is True


def test_check_now_vs_not_meaning_safety() -> None:
    res = check_message("We do now want online payments on the website.")
    by_orig = {iss["original"]: iss for iss in res["issues"]}
    assert "now" in by_orig
    assert "not" in by_orig["now"]["suggestions"]
    assert by_orig["now"]["affects_meaning"] is True


def test_check_ignores_numbers_prices_emails_links() -> None:
    text = "Need 3 pages for $1,500 or ₹40,000 by 2027, see https://example.com or email hi@bakery.com."
    res = check_message(text)
    assert res["issues"] == []


def test_check_ignores_brands_and_tech_terms() -> None:
    text = "Build with Flask, React, Razorpay, UPI, Stripe, and Cult.fit or Tartine Bakery."
    res = check_message(text)
    assert res["issues"] == []


def test_check_ignores_hinglish() -> None:
    text = "Bhai website jaldi chahiye aur payment bhi hona chahiye."
    res = check_message(text)
    assert res["issues"] == []


def test_check_handles_emoji() -> None:
    text = "We need a bakery website 🥐🍰 with online ordering and a menu page!"
    res = check_message(text)
    assert res["issues"] == []


def test_check_very_long_text_fast() -> None:
    long_text = "We need a website with online ordering and a menu page. " * 250
    assert len(long_text) > 13000
    t0 = time.perf_counter()
    res = check_message(long_text)
    elapsed = time.perf_counter() - t0
    assert isinstance(res["issues"], list)
    assert elapsed < 2.0


def test_quote_mapping_preserves_original_wording() -> None:
    original = "i need a modren websit ASAP with a menu page and online ordering."
    corrected = "I need a modern website ASAP with a menu page and online ordering."
    result = analyse_request(corrected, original_text=original)

    all_items = list(result["confirmed"]) + list(result["unclear"])
    assert len(all_items) >= 1
    for item in all_items:
        assert item["quote"] in original


def test_api_check_endpoint() -> None:
    client = app.test_client()
    res = client.post("/api/check", json={"text": "i need ony a login page"})
    assert res.status_code == 200
    data = res.get_json()
    assert len(data["issues"]) >= 2
    assert data["used_llm"] is False
