"""API tests for the BriefReady Flask app."""

from __future__ import annotations

from app import app
from tests.test_analyser import BAKERY_SAMPLE, FEST_SAMPLE, GYM_SAMPLE


def test_health_and_index() -> None:
    client = app.test_client()
    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.get_json()["status"] == "ok"

    res_index = client.get("/")
    assert res_index.status_code == 200
    assert b"BriefReady" in res_index.data


def test_api_analyse_samples() -> None:
    client = app.test_client()
    for sample in (BAKERY_SAMPLE, FEST_SAMPLE, GYM_SAMPLE):
        res = client.post("/api/analyse", json={"text": sample})
        assert res.status_code == 200
        data = res.get_json()
        for key in ("summary", "confirmed", "unclear", "missing", "checklist", "questions"):
            assert key in data


def test_api_analyse_validation_errors() -> None:
    client = app.test_client()

    res_empty = client.post("/api/analyse", json={"text": ""})
    assert res_empty.status_code == 400
    assert res_empty.get_json()["code"] == "empty_input"

    res_short = client.post("/api/analyse", json={"text": "hello"})
    assert res_short.status_code == 400
    assert res_short.get_json()["code"] == "too_short"

    res_non_proj = client.post(
        "/api/analyse",
        json={"text": "Hello how are you doing today? The sun is shining."},
    )
    assert res_non_proj.status_code == 422
    assert res_non_proj.get_json()["code"] == "not_a_project"

    res_bad_json = client.post("/api/analyse", data="not json", content_type="application/json")
    assert res_bad_json.status_code == 400
    assert res_bad_json.get_json()["code"] == "invalid_json"
