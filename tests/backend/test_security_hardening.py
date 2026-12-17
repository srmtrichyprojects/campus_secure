import os
import sys
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../backend")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from app.main import app
from app.core.rate_limit import login_rate_limiter
from app.services.face_enrollment_service import _is_safe_public_url, decode_student_photo
from app.services.media_utils import sanitize_media_ref

client = TestClient(app)


def test_security_headers_and_cors_hardening():
    res = client.get("/health", headers={"Origin": "https://evil-attacker.example.com"})
    assert res.status_code == 200
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "DENY"
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    # Disallowed third-party origin must not receive credentialed CORS echo
    assert res.headers.get("access-control-allow-origin") != "https://evil-attacker.example.com"
    assert res.headers.get("access-control-allow-origin") != "*"


def test_unauthenticated_endpoints_rejected():
    assert client.get("/api/v1/students/").status_code == 401
    assert client.get("/api/v1/access-logs/").status_code == 401
    assert client.get("/api/v1/auth/device-counts").status_code == 401
    assert client.get("/api/v1/manager-requests/").status_code == 401
    assert client.post("/api/v1/ai/evaluate").status_code == 401


def test_ssrf_and_path_traversal_blocked():
    assert _is_safe_public_url("http://169.254.169.254/latest/meta-data/") is False
    assert _is_safe_public_url("http://127.0.0.1:8000/health") is False
    assert _is_safe_public_url("http://localhost:8000/health") is False
    assert _is_safe_public_url("http://10.0.0.1/admin") is False
    assert _is_safe_public_url("file:///etc/passwd") is False

    # Traversal outside public/faces or uploads must return None
    assert decode_student_photo("/faces/../../package.json") is None
    assert decode_student_photo("/media/../../package.json") is None
    assert decode_student_photo("../../../backend/app/core/config.py") is None


def test_unsafe_media_uris_rejected():
    assert sanitize_media_ref("javascript:alert(1)") is None
    assert sanitize_media_ref("data:text/html,<script>alert(1)</script>") is None
    assert sanitize_media_ref("data:image/svg+xml,<svg onload=alert(1)>") is None
    assert sanitize_media_ref("https://example.com/photo.jpg") == "https://example.com/photo.jpg"
    assert sanitize_media_ref("/faces/enrolled/310625205287.jpg") == "/faces/enrolled/310625205287.jpg"


def test_login_rate_limiting_blocks_brute_force():
    test_ip = "203.0.113.77"
    username = "rate_limit_probe_user"
    login_rate_limiter.reset(test_ip, username)
    try:
        for _ in range(10):
            r = client.post(
                "/api/v1/auth/login",
                json={"username": username, "password": "wrong-password"},
                headers={"x-forwarded-for": test_ip},
            )
            assert r.status_code == 401
        blocked = client.post(
            "/api/v1/auth/login",
            json={"username": username, "password": "wrong-password"},
            headers={"x-forwarded-for": test_ip},
        )
        assert blocked.status_code == 429
    finally:
        login_rate_limiter.reset(test_ip, username)
