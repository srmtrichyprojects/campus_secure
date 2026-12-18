import sys
import os
import shutil
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../backend")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from app.main import app
from app.core.database import Base, get_db
from app.models.user_device import UserDeviceSession

client = TestClient(app)


@pytest.fixture(autouse=True, scope="module")
def _isolated_auth_db(tmp_path_factory):
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
    src_db = os.path.join(root_dir, "campus_secure_dev.db")
    tmp_dir = tmp_path_factory.mktemp("auth_db")
    test_db = os.path.join(str(tmp_dir), "test_auth.db")
    if os.path.exists(src_db):
        shutil.copy2(src_db, test_db)

    engine = create_engine(
        f"sqlite:///{test_db}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    yield TestingSessionLocal
    app.dependency_overrides.clear()
    engine.dispose()


@pytest.fixture(autouse=True)
def clear_device_sessions(_isolated_auth_db):
    TestingSessionLocal = _isolated_auth_db
    with TestingSessionLocal() as db:
        db.query(UserDeviceSession).delete()
        db.commit()
    yield
    with TestingSessionLocal() as db:
        db.query(UserDeviceSession).delete()
        db.commit()


def test_login_success():
    response = client.post(
        "/api/v1/auth/login",
        json={"username": "security", "password": "12345", "device_id": "test-suite-dev"},
    )
    assert response.status_code == 200
    data = response.json()
    assert "access_token" in data
    assert data["role"] == "security"
    assert data["username"] == "security"
    client.post(
        "/api/v1/auth/logout",
        json={"device_id": "test-suite-dev"},
        headers={"Authorization": f"Bearer {data['access_token']}"},
    )


def test_login_invalid_password():
    response = client.post(
        "/api/v1/auth/login",
        json={"username": "security", "password": "wrongpassword"},
    )
    assert response.status_code == 401
    assert "detail" in response.json()


def test_get_current_user_me():
    # 1. Login
    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "supervisor", "password": "12345", "device_id": "test-suite-dev"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]

    # 2. Call /auth/me
    me_res = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert me_res.status_code == 200
    user_data = me_res.json()
    assert user_data["username"] == "supervisor"
    assert user_data["role"] == "supervisor"
    client.post(
        "/api/v1/auth/logout",
        json={"device_id": "test-suite-dev"},
        headers={"Authorization": f"Bearer {token}"},
    )


def test_protected_route_without_token():
    res = client.get("/api/v1/auth/me")
    assert res.status_code == 401


@pytest.mark.parametrize(
    "phone,expected_role",
    [
        ("1234567890", "security"),
        ("1234567891", "supervisor"),
        ("1234567892", "cso"),
        ("1234567893", "manager"),
        ("1234567894", "admin"),
        ("1234567896", "staff"),
        ("1234567897", "access-supervisor"),
        ("1234567807", "access-supervisor"),
    ],
)
def test_login_with_official_mobile_number(phone, expected_role):
    response = client.post(
        "/api/v1/auth/login",
        json={"username": phone, "password": "12345", "device_id": "test-suite-dev"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["role"] == expected_role
    assert data["phone"] == phone
    client.post(
        "/api/v1/auth/logout",
        json={"device_id": "test-suite-dev"},
        headers={"Authorization": f"Bearer {data['access_token']}"},
    )


@pytest.mark.parametrize("removed_identifier", ["1234567895", "1234567898", "1234567899", "warden", "welfare", "students"])
def test_removed_roles_cannot_login(removed_identifier):
    response = client.post(
        "/api/v1/auth/login",
        json={"username": removed_identifier, "password": "12345", "device_id": "test-suite-dev"},
    )
    assert response.status_code == 401


def test_single_device_login_enforcement_and_logout_handoff():
    # Log in account from device 1 -> succeeds
    res1 = client.post(
        "/api/v1/auth/login",
        json={"username": "1234567890", "password": "12345", "device_id": "test-dev-1"},
    )
    assert res1.status_code == 200
    token1 = res1.json()["access_token"]

    # Re-login on the SAME device succeeds
    res1_dup = client.post(
        "/api/v1/auth/login",
        json={"username": "1234567890", "password": "12345", "device_id": "test-dev-1"},
    )
    assert res1_dup.status_code == 200

    # Attempt login on a DIFFERENT device while device 1 is active -> blocked (403)
    res2_blocked = client.post(
        "/api/v1/auth/login",
        json={"username": "1234567890", "password": "12345", "device_id": "test-dev-2"},
    )
    assert res2_blocked.status_code == 403
    assert "another device" in res2_blocked.json()["detail"].lower()

    # Log out device 1
    out1 = client.post(
        "/api/v1/auth/logout",
        json={"device_id": "test-dev-1"},
        headers={"Authorization": f"Bearer {token1}"},
    )
    assert out1.status_code == 200

    # Token from logged-out device is now rejected
    me_after_logout = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token1}"})
    assert me_after_logout.status_code == 401

    # Now device 2 can log in cleanly
    res2_ok = client.post(
        "/api/v1/auth/login",
        json={"username": "1234567890", "password": "12345", "device_id": "test-dev-2"},
    )
    assert res2_ok.status_code == 200
    token2 = res2_ok.json()["access_token"]

    # Clean up session
    out2 = client.post(
        "/api/v1/auth/logout",
        json={"device_id": "test-dev-2"},
        headers={"Authorization": f"Bearer {token2}"},
    )
    assert out2.status_code == 200


def test_localhost_allows_multiple_devices_while_hosted_enforces():
    # Device 1 logs in
    res1 = client.post(
        "/api/v1/auth/login",
        json={"username": "1234567891", "password": "12345", "device_id": "local-dev-1"},
        headers={"Host": "127.0.0.1:8000"},
    )
    assert res1.status_code == 200

    # Device 2 on localhost is allowed without 403
    res2 = client.post(
        "/api/v1/auth/login",
        json={"username": "1234567891", "password": "12345", "device_id": "local-dev-2"},
        headers={"Host": "localhost:8000"},
    )
    assert res2.status_code == 200

    # Device 3 targeting production/hosted host while sessions are active is blocked (403)
    res3_prod = client.post(
        "/api/v1/auth/login",
        json={"username": "1234567891", "password": "12345", "device_id": "prod-dev-3"},
        headers={"Host": "backend-production-19f741ab.up.railway.app"},
    )
    assert res3_prod.status_code == 403
    assert "another device" in res3_prod.json()["detail"].lower()


def test_admin_can_change_portal_user_password():
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"username": "admin", "password": "12345", "device_id": "admin-dev-pw"},
    )
    assert admin_login.status_code == 200
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

    create_res = client.post(
        "/api/v1/users/",
        json={
            "username": "pw_change_guard",
            "full_name": "Password Test Guard",
            "role": "security",
            "phone": "9000012345",
            "institution_id": 1,
            "is_active": True,
            "password": "OldPassword123",
        },
        headers=admin_headers,
    )
    assert create_res.status_code == 200
    target_user_id = create_res.json()["id"]

    # Blank spaces password must be rejected cleanly
    ws_res = client.patch(
        f"/api/v1/users/{target_user_id}",
        json={"password": "   "},
        headers=admin_headers,
    )
    assert ws_res.status_code == 400

    # Target logs in with initial password first
    first_login = client.post(
        "/api/v1/auth/login",
        json={"username": "9000012345", "password": "OldPassword123", "device_id": "guard-dev-1"},
    )
    assert first_login.status_code == 200
    old_token = first_login.json()["access_token"]

    # Admin updates user's password
    patch_res = client.patch(
        f"/api/v1/users/{target_user_id}",
        json={"password": "NewPassword456"},
        headers=admin_headers,
    )
    assert patch_res.status_code == 200

    # Previous device token is invalidated and old password fails
    me_old = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"})
    assert me_old.status_code == 401

    old_pw_login = client.post(
        "/api/v1/auth/login",
        json={"username": "9000012345", "password": "OldPassword123", "device_id": "guard-dev-1"},
    )
    assert old_pw_login.status_code == 401

    # Editing user details without specifying password keeps new password intact
    no_pw_patch = client.patch(
        f"/api/v1/users/{target_user_id}",
        json={"full_name": "Password Test Guard Updated"},
        headers=admin_headers,
    )
    assert no_pw_patch.status_code == 200

    new_pw_login = client.post(
        "/api/v1/auth/login",
        json={"username": "9000012345", "password": "NewPassword456", "device_id": "guard-dev-2"},
    )
    assert new_pw_login.status_code == 200
