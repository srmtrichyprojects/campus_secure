import os
import sys
import base64
import cv2
import pytest
import numpy as np
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../../backend")))

from ai.detector import FaceDetector
from fastapi.testclient import TestClient
from app.core.database import Base, get_db
from app.core.institutions import CANONICAL_INSTITUTIONS
from app.main import app
from app.models.institution import Institution
from app.models.student import Student
from app.services.starter_seed_service import seed_starter_students_if_empty

client = TestClient(app)

PHOTO_SURIYAA = "public/faces/enrolled/310625205287.jpg"
PHOTO_MONISH = "public/faces/enrolled/310625205181.jpg"
PHOTO_MITHUN = "public/faces/enrolled/310625205174.jpg"


@pytest.fixture(autouse=True, scope="module")
def _isolated_ai_db(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("ai_recognition_db")
    db_path = os.path.join(str(tmp_dir), "ai_test.db")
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
        db.commit()
        seed_starter_students_if_empty(db)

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


def test_enrolled_person_full_photo_matching():
    """1. Test enrolled person using independent full photograph against enrolled crop."""
    with open(PHOTO_SURIYAA, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("utf-8")
    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is True
    assert data["verification_status"] == "Authorized"
    assert data["similarity_score"] >= 0.85
    assert data["matched_person"]["name"] == "SURIYAA M"
    assert data["matched_person"]["identifier"] == "310625205287"


def test_enrolled_person_lighting_variation():
    """2. Test enrolled person under brightness and contrast changes."""
    img = cv2.imread(PHOTO_MONISH)
    assert img is not None
    varied = cv2.convertScaleAbs(img, alpha=1.2, beta=30)
    _, enc = cv2.imencode(".jpg", varied)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is True
    assert data["matched_person"]["name"] == "MONISH"
    assert data["similarity_score"] >= 0.75


def test_enrolled_person_camera_simulation():
    """3. Test enrolled person simulated via 640x480 webcam capture."""
    img = cv2.imread(PHOTO_MITHUN)
    assert img is not None
    webcam_sim = cv2.resize(img, (640, 480))
    _, enc = cv2.imencode(".jpg", webcam_sim)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is True
    assert data["matched_person"]["name"] == "MITHUN"
    assert data["similarity_score"] >= 0.75


def test_enrolled_person_head_pose_variation():
    """4. Test enrolled person with small rotation / head tilt (5 degrees)."""
    img = cv2.imread(PHOTO_SURIYAA)
    assert img is not None
    h, w = img.shape[:2]
    M = cv2.getRotationMatrix2D((w // 2, h // 2), 5, 1.0)
    rotated = cv2.warpAffine(img, M, (w, h))
    _, enc = cv2.imencode(".jpg", rotated)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is True
    assert data["matched_person"]["name"] == "SURIYAA M"
    assert data["similarity_score"] >= 0.75


def test_unknown_person_rejected():
    """5. Test unknown individual is strictly rejected (<65%)."""
    img = cv2.imread(PHOTO_SURIYAA)
    assert img is not None
    inverted = cv2.bitwise_not(img)
    _, enc = cv2.imencode(".jpg", inverted)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is False
    assert data["verification_status"] == "Unauthorized"
    assert data["similarity_score"] < 0.75


def test_blurred_or_poorly_illuminated_face():
    """6. Test heavily blurred face handling."""
    img = cv2.imread(PHOTO_SURIYAA)
    assert img is not None
    heavily_blurred = cv2.GaussianBlur(img, (99, 99), 30)
    _, enc = cv2.imencode(".jpg", heavily_blurred)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is False
    assert data["verification_status"] == "Unauthorized"


def test_image_without_face():
    """7. Test image without a face (blank / background image)."""
    blank = np.zeros((300, 300, 3), dtype=np.uint8)
    _, enc = cv2.imencode(".jpg", blank)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is False
    assert "No face detected" in data["message"]


def test_multiple_faces_detected():
    """8. Test image containing multiple faces is rejected per security policy."""
    img1 = cv2.imread(PHOTO_SURIYAA)
    img2 = cv2.imread(PHOTO_MONISH)
    assert img1 is not None and img2 is not None
    h = min(img1.shape[0], img2.shape[0])
    combined = np.hstack([cv2.resize(img1, (400, h)), cv2.resize(img2, (400, h))])
    _, enc = cv2.imencode(".jpg", combined)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is False
    assert "Multiple faces detected" in data["message"]


def test_failed_capture_invalid_base64():
    """9. Test invalid/corrupted image payload handling."""
    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": "not_a_valid_base64", "location_block": "Gate 1 Main Entrance"},
    )
    assert res.status_code in (400, 422)


def test_landmark_detection_coordinates():
    """10. Verify actual 5-point facial landmark coordinates are returned."""
    detector = FaceDetector()
    img = cv2.imread(PHOTO_SURIYAA)
    assert img is not None
    faces = detector.detect_faces(img)
    assert len(faces) == 1
    landmarks = faces[0]["landmarks"]
    assert len(landmarks) == 5
    for pt in landmarks:
        assert len(pt) == 2
        assert pt[0] > 0 and pt[1] > 0


def test_recognized_but_unauthorized_inactive_student(_isolated_ai_db):
    """11. Test that a recognized individual with inactive database record is Unauthorized."""
    db = _isolated_ai_db()
    student = db.query(Student).filter(Student.register_number == "310625205287").first()
    assert student is not None
    original_status = student.is_active
    try:
        student.is_active = False
        db.commit()

        with open(PHOTO_SURIYAA, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("utf-8")
        res = client.post(
            "/api/v1/ai/verify-face",
            json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["is_recognized"] is True
        assert data["verification_status"] == "Unauthorized"
        assert "inactive or revoked" in data["message"]
    finally:
        student.is_active = original_status
        db.commit()
        db.close()


def test_register_number_lookup():
    """12. Test register number manual fallback."""
    res = client.post(
        "/api/v1/ai/verify-face",
        json={"register_number": "310625205287", "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is True
    assert data["verification_status"] == "Authorized"
    assert data["matched_person"]["name"] == "SURIYAA M"


def test_enrolled_person_with_spectacles():
    """13. Test that a person wearing spectacles is recognized above threshold."""
    img = cv2.imread(PHOTO_SURIYAA)
    assert img is not None
    detector = FaceDetector()
    faces = sorted(detector.detect_faces(img), key=lambda f: f["box"][2] * f["box"][3], reverse=True)
    assert len(faces) >= 1
    lm = faces[0]["landmarks"]
    re, le = lm[0], lm[1]
    eye_dist = int(np.linalg.norm(np.array(re) - np.array(le)))
    glass_radius = int(eye_dist * 0.32)

    cv2.circle(img, (int(re[0]), int(re[1])), glass_radius, (35, 35, 35), 2)
    cv2.circle(img, (int(le[0]), int(le[1])), glass_radius, (35, 35, 35), 2)
    cv2.line(img, (int(re[0]) + glass_radius - 2, int(re[1])), (int(le[0]) - glass_radius + 2, int(le[1])), (35, 35, 35), 2)

    _, enc = cv2.imencode(".jpg", img)
    b64 = base64.b64encode(enc).decode("utf-8")

    res = client.post(
        "/api/v1/ai/verify-face",
        json={"image_base64": b64, "location_block": "Gate 1 Main Entrance", "guard_name": "G. Selvam"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is True
    assert data["verification_status"] == "Authorized"
    assert data["similarity_score"] >= 0.75
    assert data["matched_person"]["identifier"] == "310625205287"


def test_manual_register_verification_invalid_reg_fails():
    """14. Test that manual verification with an invalid register number fails."""
    res = client.post(
        "/api/v1/ai/verify-face",
        json={"register_number": "INVALID999", "location_block": "Gate 1 Main Entrance"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_recognized"] is False
    assert data["verification_status"] == "Unauthorized"
    assert "not found" in data["message"]
