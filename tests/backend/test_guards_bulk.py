import os
import sys
import uuid
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../backend")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from app.main import app
from app.core.database import SessionLocal
from app.models.guard import SecurityGuard, Supervisor

client = TestClient(app)


@pytest.fixture
def cso_headers():
    res = client.post("/api/v1/auth/login", json={"username": "cso", "password": "12345"})
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_cso_single_institution_scope(cso_headers):
    res = client.get("/api/v1/auth/me", headers=cso_headers)
    assert res.status_code == 200
    user_data = res.json()
    assert user_data["role"] == "cso"
    assert user_data["institution_id"] == 1

    unauth_res = client.get("/api/v1/access-logs/supervisor-unauthorized", headers=cso_headers)
    assert unauth_res.status_code == 200


def test_bulk_create_guards_and_toggle_active(cso_headers):
    suffix = uuid.uuid4().hex[:6].upper()
    code_1 = f"SG-T1-{suffix}"
    code_2 = f"SG-T2-{suffix}"

    try:
        payload = [
            {
                "guard_code": code_1,
                "name": "Test Guard Alpha",
                "phone": "9876500111",
                "institution": "Faculty of Engineering and Technology",
                "current_gate": "Gate 1 North",
                "shift_name": "Morning Shift",
                "shift_start": "08:00 AM",
                "shift_end": "04:00 PM",
                "status": "On Duty",
                "is_active": True,
            },
            {
                "guard_code": code_2,
                "name": "Test Guard Beta",
                "phone": "9876500112",
                "institution": "SRM TRP Engineering College",
                "current_gate": "Gate 2 South",
                "shift_name": "Evening Shift",
                "shift_start": "04:00 PM",
                "shift_end": "12:00 AM",
                "status": "On Duty",
                "is_active": True,
            },
        ]
        res = client.post("/api/v1/guards/bulk", json=payload, headers=cso_headers)
        assert res.status_code in (200, 201)
        data = res.json()
        # CSO is scoped to Institution 1 (Faculty of Engineering and Technology); cross-institution rows are skipped
        assert data["created_count"] == 1
        assert data["skipped_count"] == 1
        assert code_2 in data["skipped_codes"]
        assert len(data["created_records"]) == 1
        created_id = data["created_records"][0]["id"]
        assert data["created_records"][0]["institution"] == "Faculty of Engineering and Technology"
        assert data["created_records"][0]["is_active"] is True

        # Duplicate upload in bulk should skip safely rather than fail whole batch
        dup_res = client.post("/api/v1/guards/bulk", json=[payload[0]], headers=cso_headers)
        assert dup_res.status_code in (200, 201)
        dup_data = dup_res.json()
        assert dup_data["created_count"] == 0
        assert dup_data["skipped_count"] == 1
        assert code_1 in dup_data["skipped_codes"]

        # Toggle Active -> Inactive -> Active
        patch_off = client.patch(
            f"/api/v1/guards/{created_id}",
            json={"is_active": False},
            headers=cso_headers,
        )
        assert patch_off.status_code == 200
        assert patch_off.json()["is_active"] is False

        patch_on = client.patch(
            f"/api/v1/guards/{created_id}",
            json={"is_active": True},
            headers=cso_headers,
        )
        assert patch_on.status_code == 200
        assert patch_on.json()["is_active"] is True
    finally:
        db = SessionLocal()
        try:
            db.query(SecurityGuard).filter(SecurityGuard.guard_code.in_([code_1, code_2])).delete(
                synchronize_session=False
            )
            db.commit()
        finally:
            db.close()


def test_bulk_create_supervisors_and_toggle_active(cso_headers):
    suffix = uuid.uuid4().hex[:6].upper()
    code_1 = f"SUP-T1-{suffix}"
    code_2 = f"SUP-T2-{suffix}"

    try:
        payload = [
            {
                "supervisor_code": code_1,
                "name": "Test Supervisor Alpha",
                "department": "Campus Security & Safety",
                "assigned_zone": "Main Gate Zone",
                "institution": "Faculty of Engineering and Technology",
                "phone": "9876500221",
                "is_active": True,
            },
            {
                "supervisor_code": code_2,
                "name": "Test Supervisor Beta",
                "department": "Campus Security & Safety",
                "assigned_zone": "Hostel & Academic Zone",
                "institution": "Institution C",
                "phone": "9876500222",
                "is_active": True,
            },
        ]
        res = client.post("/api/v1/guards/supervisors/bulk", json=payload, headers=cso_headers)
        assert res.status_code in (200, 201)
        data = res.json()
        assert data["created_count"] == 1
        assert data["skipped_count"] == 1
        assert code_2 in data["skipped_codes"]
        created_id = data["created_records"][0]["id"]
        assert data["created_records"][0]["institution"] == "Faculty of Engineering and Technology"
        assert data["created_records"][0]["is_active"] is True

        # Toggle Active -> Inactive -> Active
        patch_off = client.patch(
            f"/api/v1/guards/supervisors/{created_id}",
            json={"is_active": False},
            headers=cso_headers,
        )
        assert patch_off.status_code == 200
        assert patch_off.json()["is_active"] is False

        patch_on = client.patch(
            f"/api/v1/guards/supervisors/{created_id}",
            json={"is_active": True},
            headers=cso_headers,
        )
        assert patch_on.status_code == 200
        assert patch_on.json()["is_active"] is True
    finally:
        db = SessionLocal()
        try:
            db.query(Supervisor).filter(Supervisor.supervisor_code.in_([code_1, code_2])).delete(
                synchronize_session=False
            )
            db.commit()
        finally:
            db.close()
