import pytest
from fastapi.testclient import TestClient
from app.main import app


def test_unrecognized_history_endpoint():
    client = TestClient(app)
    resp = client.get("/api/v1/access-logs/unrecognized")
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data, list)

    # Verify every returned record is an actual unrecognized face event
    for item in data:
        assert item["verification_status"] == "Unauthorized"
        assert item["verification_method"] == "Face Recognition"
        assert isinstance(item["name"], str) and len(item["name"].strip()) > 0


def test_recognized_student_not_in_unrecognized_history():
    client = TestClient(app)
    resp = client.get("/api/v1/access-logs/unrecognized")
    assert resp.status_code == 200
    data = resp.json()
    for item in data:
        assert item["verification_status"] != "Authorized"


def test_unrecognized_history_ordering_newest_first():
    client = TestClient(app)
    resp = client.get("/api/v1/access-logs/unrecognized")
    assert resp.status_code == 200
    data = resp.json()
    if len(data) >= 2:
        ids = [item["id"] for item in data]
        assert ids == sorted(ids, reverse=True)
