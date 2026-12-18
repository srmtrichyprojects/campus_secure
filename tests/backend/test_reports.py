import os
import sys
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.core.database import Base, get_db  # noqa: E402
from app.core.security import create_access_token, get_password_hash  # noqa: E402
from app.main import app  # noqa: E402
from app.models.student import Student  # noqa: E402
from app.models.user import User  # noqa: E402


@pytest.fixture()
def client_and_tokens(tmp_path):
    db_file = tmp_path / "test_reports.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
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

    db = TestingSessionLocal()
    try:
        pw_hash = get_password_hash("12345")
        users = [
            User(
                username="sec_guard_1",
                email="security@srmtrichy.edu.in",
                full_name="Karthik Gatekeeper",
                hashed_password=pw_hash,
                role="security",
                is_active=True,
            ),
            User(
                username="sup_officer_1",
                email="supervisor@srmtrichy.edu.in",
                full_name="M. Selvam Supervisor",
                hashed_password=pw_hash,
                role="supervisor",
                is_active=True,
            ),
            User(
                username="cso_chief_1",
                email="cso@srmtrichy.edu.in",
                full_name="Dr. Ramesh CSO",
                hashed_password=pw_hash,
                role="cso",
                is_active=True,
            ),
            User(
                username="warden_1",
                email="warden@srmtrichy.edu.in",
                full_name="Valli Warden",
                hashed_password=pw_hash,
                role="warden",
                is_active=True,
            ),
            User(
                username="manager_1",
                email="manager@srmtrichy.edu.in",
                full_name="Priya Manager",
                hashed_password=pw_hash,
                role="manager",
                is_active=True,
            ),
        ]
        db.add_all(users)
        student = Student(
            register_number="22MBBS041",
            name="Aarav Krishnan",
            department="MBBS",
            year_roman="III",
            batch="2022-2027",
            residence_type="Hosteller",
            hostel_name="Cauvery Hostel",
            room_number="B-204",
            phone_number="+91 98765 12042",
            is_active=True,
        )
        db.add(student)
        db.commit()
        user_ids = {u.role: u.id for u in users}
    finally:
        db.close()

    tokens = {
        role: create_access_token(str(uid), role)
        for role, uid in user_ids.items()
    }

    with TestClient(app) as client:
        yield client, tokens

    app.dependency_overrides.clear()
    engine.dispose()


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_direct_restrict_without_comments_supervisor_routing_and_cso_isolation(client_and_tokens):
    client, tokens = client_and_tokens

    # Case A: AUTHORISED restrict requires NO comments from Security, auto-fetches from DB
    create_auth = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "AUTHORISED",
            "register_number": "22MBBS041",
            "location_block": "Main Gate",
            "client_submission_id": "restrict-auth-001",
        },
    )
    assert create_auth.status_code == 201
    r1 = create_auth.json()
    assert r1["classification"] == "AUTHORISED"
    assert r1["person_name"] == "Aarav Krishnan"
    assert r1["mobile_number"] == "+91 98765 12042"
    assert r1["register_number"] == "22MBBS041"
    assert r1["security_comments"] == ""
    assert r1["status"] == "PENDING REVIEW"
    assert r1["history"][0]["action_type"] == "RESTRICTED"

    # Idempotency check
    dup_res = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "AUTHORISED",
            "register_number": "22MBBS041",
            "location_block": "Main Gate",
            "client_submission_id": "restrict-auth-001",
        },
    )
    assert dup_res.status_code == 201
    assert dup_res.json()["report_id"] == r1["report_id"]

    # Case B: UNAUTHORISED restrict requires Name and Mobile Number ONLY (no comments)
    bad_unauth = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "UNAUTHORISED",
            "person_name": "Unknown Visitor",
            "mobile_number": "",
        },
    )
    assert bad_unauth.status_code == 422

    create_unauth = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "UNAUTHORISED",
            "person_name": "Ravi Stranger",
            "mobile_number": "9876500001",
            "location_block": "Main Gate",
        },
    )
    assert create_unauth.status_code == 201
    r2 = create_unauth.json()
    assert r2["classification"] == "UNAUTHORISED"
    assert r2["person_name"] == "Ravi Stranger"
    assert r2["mobile_number"] == "9876500001"
    assert r2["security_comments"] == ""
    assert r2["status"] == "PENDING REVIEW"

    # Supervisor sees BOTH AUTHORISED (Misbehave) and UNAUTHORISED reports
    sup_list = client.get("/api/v1/reports/", headers=_auth(tokens["supervisor"])).json()
    assert {r["report_id"] for r in sup_list} == {r1["report_id"], r2["report_id"]}
    assert client.get(f"/api/v1/reports/{r2['report_id']}", headers=_auth(tokens["supervisor"])).status_code == 200

    # Manager sees only AUTHORISED reports (NOT UNAUTHORISED)
    mgr_list = client.get("/api/v1/reports/", headers=_auth(tokens["manager"])).json()
    assert [r["report_id"] for r in mgr_list] == [r1["report_id"]]
    assert client.get(f"/api/v1/reports/{r2['report_id']}", headers=_auth(tokens["manager"])).status_code == 403

    # CSO sees UNAUTHORISED immediately, and MUST NOT see unescalated AUTHORISED yet
    cso_list = client.get("/api/v1/reports/", headers=_auth(tokens["cso"])).json()
    assert [r["report_id"] for r in cso_list] == [r2["report_id"]]
    assert client.get(f"/api/v1/reports/{r1['report_id']}", headers=_auth(tokens["cso"])).status_code == 403


def test_supervisor_maintenance_escalate_cso_action_and_cso_only_revoke(client_and_tokens):
    client, tokens = client_and_tokens

    r1 = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "AUTHORISED",
            "register_number": "22MBBS041",
            "comments": "Gate issue",
            "proof_photo": "https://example.com/proof.jpg",
        },
    ).json()
    r2 = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "AUTHORISED",
            "register_number": "22MBBS041",
        },
    ).json()

    rid1 = r1["report_id"]
    rid2 = r2["report_id"]
    assert r1["proof_photo"] == "https://example.com/proof.jpg"

    # RBAC checks
    assert client.get("/api/v1/reports/", headers=_auth(tokens["warden"])).status_code == 403
    assert client.post(f"/api/v1/reports/{rid1}/maintenance", headers=_auth(tokens["cso"]), json={"comments": "Try"}).status_code == 403
    assert client.post(f"/api/v1/reports/{rid1}/action", headers=_auth(tokens["supervisor"]), json={"comments": "Try"}).status_code == 403
    # CSO cannot take action on unescalated report
    assert client.post(f"/api/v1/reports/{rid1}/action", headers=_auth(tokens["cso"]), json={"comments": "Try"}).status_code == 409
    # Supervisor CANNOT revoke reports (CSO-only)
    assert client.post(f"/api/v1/reports/{rid2}/revoke", headers=_auth(tokens["supervisor"]), json={"reason": "Supervisor try"}).status_code == 403

    # Supervisor records MAINTENANCE note cleanly without changing PENDING REVIEW status
    maint_res = client.post(
        f"/api/v1/reports/{rid1}/maintenance",
        headers=_auth(tokens["supervisor"]),
        json={"comments": "Gate barrier sensor check requested"},
    )
    assert maint_res.status_code == 200
    assert maint_res.json()["status"] == "PENDING REVIEW"
    assert maint_res.json()["maintenance_comments"] == "Gate barrier sensor check requested"
    assert len(maint_res.json()["history"]) == 2

    # Supervisor escalates rid1 with Tamil + English comments
    esc_res = client.post(
        f"/api/v1/reports/{rid1}/escalate",
        headers=_auth(tokens["supervisor"]),
        json={"comments": "மேற்பார்வையாளர் ஆய்வு: CSO action needed"},
    )
    assert esc_res.status_code == 200
    assert esc_res.json()["status"] == "ESCALATED TO CSO"

    # Now CSO sees rid1 (and NOT rid2)
    cso_list = client.get("/api/v1/reports/", headers=_auth(tokens["cso"])).json()
    assert [r["report_id"] for r in cso_list] == [rid1]

    # CSO takes ACTION TAKEN
    act_res = client.post(
        f"/api/v1/reports/{rid1}/action",
        headers=_auth(tokens["cso"]),
        json={"comments": "Security briefing conducted and visitor escorted out."},
    )
    assert act_res.status_code == 200
    assert act_res.json()["status"] == "ACTION TAKEN"
    assert len(act_res.json()["history"]) == 4

    # Closed report cannot be revoked
    assert client.post(f"/api/v1/reports/{rid1}/revoke", headers=_auth(tokens["cso"]), json={"reason": "Late"}).status_code == 409

    # CSO revokes rid2 with Tamil reason
    rev_res = client.post(
        f"/api/v1/reports/{rid2}/revoke",
        headers=_auth(tokens["cso"]),
        json={"reason": "தவறான பதிவு - cleared at gate"},
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["status"] == "REVOKED"
    assert client.post(f"/api/v1/reports/{rid2}/escalate", headers=_auth(tokens["supervisor"]), json={"comments": "Reopen"}).status_code == 409


def test_cso_blocked_from_student_data_and_manager_student_addresses(client_and_tokens):
    client, tokens = client_and_tokens
    # CSO cannot access student endpoints
    assert client.get("/api/v1/students/", headers=_auth(tokens["cso"])).status_code == 403
    assert client.get("/api/v1/students/by-register/22MBBS041", headers=_auth(tokens["cso"])).status_code == 403

    # Manager can create student with local_address and permanent_address
    res = client.post(
        "/api/v1/students/",
        headers=_auth(tokens["manager"]),
        json={
            "register_number": "24IT999",
            "name": "Address Test Student",
            "department": "IT",
            "year_roman": "I",
            "batch": "2024-2028",
            "residence_type": "Day Scholar",
            "local_address": "10, Anna Nagar, Trichy",
            "permanent_address": "10, Anna Nagar, Trichy",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["local_address"] == "10, Anna Nagar, Trichy"
    assert body["permanent_address"] == "10, Anna Nagar, Trichy"


def test_cso_and_supervisor_direct_action_report(client_and_tokens):
    client, tokens = client_and_tokens

    # Security and Warden cannot submit direct CSO/Supervisor action reports
    assert client.post(
        "/api/v1/reports/action-report",
        headers=_auth(tokens["security"]),
        json={"action_taken": "Security should use restrict endpoint"},
    ).status_code == 403

    # Supervisor submits direct Action Report (even without prior escalation) with proof photo & voice note
    sample_audio = "data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYEC"
    sup_res = client.post(
        "/api/v1/reports/action-report",
        headers=_auth(tokens["supervisor"]),
        json={
            "classification": "AUTHORISED",
            "register_number": "22MBBS041",
            "location_block": "Main Gate",
            "action_taken": "Verified late pass and warned student.",
            "proof_photo": "https://example.com/sup-proof.jpg",
            "voice_note": sample_audio,
        },
    )
    assert sup_res.status_code == 201
    sup_body = sup_res.json()
    assert sup_body["status"] == "ESCALATED TO CSO"
    assert sup_body["person_name"] == "Aarav Krishnan"
    assert sup_body["supervisor_comments"] == "Verified late pass and warned student."
    assert sup_body["proof_photo"] == "https://example.com/sup-proof.jpg"
    assert sup_body["voice_note"] == sample_audio

    # CSO submits direct Action Report from CSO portal / post-photo
    cso_res = client.post(
        "/api/v1/reports/action-report",
        headers=_auth(tokens["cso"]),
        json={
            "classification": "UNAUTHORISED",
            "person_name": "Unknown Person",
            "location_block": "Institution B Campus",
            "action_taken": "Escorted person off campus and logged incident.",
        },
    )
    assert cso_res.status_code == 201
    cso_body = cso_res.json()
    assert cso_body["status"] == "ACTION TAKEN"
    assert cso_body["cso_comments"] == "Escorted person off campus and logged incident."

    # CSO & Supervisor feeds see both AUTHORISED and UNAUTHORISED; Manager sees only AUTHORISED
    cso_feed = client.get("/api/v1/reports/", headers=_auth(tokens["cso"])).json()
    sup_feed = client.get("/api/v1/reports/", headers=_auth(tokens["supervisor"])).json()
    mgr_feed = client.get("/api/v1/reports/", headers=_auth(tokens["manager"])).json()
    assert {r["report_id"] for r in cso_feed} == {sup_body["report_id"], cso_body["report_id"]}
    assert {r["report_id"] for r in sup_feed} == {sup_body["report_id"], cso_body["report_id"]}
    assert {r["report_id"] for r in mgr_feed} == {sup_body["report_id"]}


def test_misbehave_notify_cso_forwards_to_supervisor_and_cso(client_and_tokens):
    client, tokens = client_and_tokens

    create_res = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "AUTHORISED",
            "register_number": "22MBBS041",
            "location_block": "Main Gate",
            "notify_cso": True,
            "client_submission_id": "misbehave-fwd-001",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["status"] == "ESCALATED TO CSO"
    assert created["escalated_at"] is not None

    # Immediately visible to CSO, Manager, and Supervisor
    sup_list = client.get("/api/v1/reports/", headers=_auth(tokens["supervisor"])).json()
    mgr_list = client.get("/api/v1/reports/", headers=_auth(tokens["manager"])).json()
    cso_list = client.get("/api/v1/reports/", headers=_auth(tokens["cso"])).json()
    assert any(r["report_id"] == created["report_id"] for r in sup_list)
    assert any(r["report_id"] == created["report_id"] for r in mgr_list)
    assert any(r["report_id"] == created["report_id"] for r in cso_list)

    # CSO can directly record action taken on it
    action_res = client.post(
        f"/api/v1/reports/{created['report_id']}/action",
        headers=_auth(tokens["cso"]),
        json={"comments": "Counselled student and notified warden."},
    )
    assert action_res.status_code == 200
    assert action_res.json()["status"] == "ACTION TAKEN"


def test_misbehave_voice_note_shared_with_supervisor_and_cso(client_and_tokens):
    client, tokens = client_and_tokens
    sample_audio = "data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////FUmpZpkq17GDD0JATYCGQ2hyb21l"

    create_res = client.post(
        "/api/v1/reports/",
        headers=_auth(tokens["security"]),
        json={
            "classification": "AUTHORISED",
            "register_number": "22MBBS041",
            "location_block": "Main Gate",
            "initial_comments": "Misbehaved at gate checkpoint",
            "voice_note": sample_audio,
            "notify_cso": True,
            "client_submission_id": "misbehave-voice-001",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["voice_note"] == sample_audio
    assert created["status"] == "ESCALATED TO CSO"

    for role in ("supervisor", "cso"):
        feed = client.get("/api/v1/reports/", headers=_auth(tokens[role])).json()
        matching = [r for r in feed if r["report_id"] == created["report_id"]]
        assert len(matching) == 1
        assert matching[0]["voice_note"] == sample_audio

        detail = client.get(
            f"/api/v1/reports/{created['report_id']}",
            headers=_auth(tokens[role]),
        )
        assert detail.status_code == 200
        assert detail.json()["voice_note"] == sample_audio

