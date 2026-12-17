import base64
import os
import sys

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../backend")))

from app.core.bootstrap import seed_default_users_if_empty
from app.core.database import Base, get_db
from app.main import app
from app.models.access_log import AccessLog
from app.models.biometric import BiometricTemplate
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User
from app.core.security import get_password_hash
from app.core.institutions import CANONICAL_INSTITUTIONS

client = TestClient(app)


@pytest.fixture(autouse=True, scope="module")
def _isolated_enrollment_db(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("enroll_db")
    db_path = os.path.join(str(tmp_dir), "enroll_test.db")
    engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        for spec in CANONICAL_INSTITUTIONS:
            db.add(
                Institution(
                    id=spec["id"],
                    name=spec["name"],
                    short_code=spec["short_code"],
                    campus_code=spec["campus_code"],
                    address=spec["address"],
                    is_active=True,
                )
            )
        db.add(
            User(
                username="manager",
                full_name="Dr. M. Senthil",
                role="manager",
                email="manager@srmtrichy.edu.in",
                phone="1234567893",
                hashed_password=get_password_hash("12345"),
                institution_id=1,
                is_active=True,
            )
        )
        db.commit()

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


def _login_manager() -> str:
    res = client.post(
        "/api/v1/auth/login",
        json={"username": "manager@srmtrichy.edu.in", "password": "12345"},
    )
    assert res.status_code == 200
    return res.json()["access_token"]


def test_manager_student_enrollment_extracts_embedding_and_recognizes_on_scan(_isolated_enrollment_db):
    token = _login_manager()
    reg_no = "TESTFACE2026"

    src_img = cv2.imread("public/faces/enrolled/310625205287.jpg")
    assert src_img is not None
    ok, enc = cv2.imencode(".jpg", src_img)
    assert ok
    data_uri = "data:image/jpeg;base64," + base64.b64encode(enc).decode("utf-8")

    emb_json_path = "public/faces/enrolled_embeddings.json"
    orig_emb_json = None
    if os.path.exists(emb_json_path):
        with open(emb_json_path, "r", encoding="utf-8") as f:
            orig_emb_json = f.read()

    try:
        # 1. Manager creates new student with photo
        create_res = client.post(
            "/api/v1/students/",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "register_number": reg_no,
                "name": "Enrollment Test Student",
                "department": "Information Technology",
                "year_roman": "II",
                "batch": "2023-2027",
                "residence_type": "Day Scholar",
                "photo_url": data_uri,
                "institution_id": 1,
            },
        )
        assert create_res.status_code == 200, create_res.text
        created = create_res.json()
        assert created["photo_url"] == f"/faces/enrolled/{reg_no}.jpg"

        # 2. Verify SQLite/DB actually stored face_embedding and BiometricTemplate
        with _isolated_enrollment_db() as db:
            st = db.query(Student).filter(Student.register_number == reg_no).first()
            assert st is not None
            assert st.face_embedding is not None and len(st.face_embedding) > 100
            bt = db.query(BiometricTemplate).filter(BiometricTemplate.person_identifier == reg_no).first()
            assert bt is not None
            assert bt.embedding_data == st.face_embedding

        # 3. Verify scanning a mirrored webcam frame of the same person recognizes cleanly
        flipped = cv2.flip(src_img, 1)
        ok2, enc2 = cv2.imencode(".jpg", flipped)
        assert ok2
        probe_b64 = "data:image/jpeg;base64," + base64.b64encode(enc2).decode("utf-8")

        scan_res = client.post(
            "/api/v1/ai/verify-face",
            json={"image_base64": probe_b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
        )
        assert scan_res.status_code == 200
        scan_data = scan_res.json()
        assert scan_data["is_recognized"] is True
        assert scan_data["verification_status"] == "Authorized"
        assert scan_data["similarity_score"] >= 0.90

        # 4. Verify faceless uploaded photo fails validation cleanly (400)
        blank = np.zeros((240, 240, 3), dtype=np.uint8)
        _, blank_enc = cv2.imencode(".jpg", blank)
        blank_uri = "data:image/jpeg;base64," + base64.b64encode(blank_enc).decode("utf-8")
        bad_res = client.post(
            "/api/v1/students/",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "register_number": "TESTBADFACE2026",
                "name": "Bad Photo Student",
                "department": "IT",
                "year_roman": "II",
                "batch": "2023-2027",
                "photo_url": blank_uri,
                "institution_id": 1,
            },
        )
        assert bad_res.status_code == 400
        assert "face detected" in bad_res.json()["detail"].lower()
    finally:
        enrolled_file = f"public/faces/enrolled/{reg_no}.jpg"
        if os.path.exists(enrolled_file):
            os.remove(enrolled_file)
        if orig_emb_json is not None:
            with open(emb_json_path, "w", encoding="utf-8") as f:
                f.write(orig_emb_json)
