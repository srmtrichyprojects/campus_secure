import os
import uuid
import base64
import json
import cv2
import numpy as np
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.schemas.ai import (
    FaceVerifyRequest,
    FaceVerifyResponse,
    MatchedPerson,
    LivenessCheckResult,
)
from app.models.student import Student
from app.models.staff import Staff
from app.models.access_log import AccessLog
from app.models.biometric import BiometricTemplate
from app.services.access_log_service import log_access_event
from app.services.media_utils import persist_captured_photo, sanitize_media_ref
from app.schemas.access_log import AccessLogCreate
from app.api.deps import get_current_user_optional, require_roles
from app.models.user import User

from app.core.config import settings
from app.core.institutions import get_institution_name_by_id
from app.services.face_enrollment_service import append_verified_face_embedding
from ai.detector import FaceDetector
from ai.embedder import FaceEmbedder
from ai.matcher import FaceMatcher, calibrate_sface_similarity
from ai.liveness import LivenessEvaluator

router = APIRouter(prefix="/ai", tags=["AI & Biometrics"])

detector = FaceDetector(model_path=settings.FACE_DETECTION_MODEL_PATH)
embedder = FaceEmbedder(model_path=settings.FACE_RECOGNITION_MODEL_PATH)
matcher = FaceMatcher(match_threshold=settings.FACE_MATCH_THRESHOLD, uncertain_threshold=0.75)
liveness_evaluator = LivenessEvaluator()


def _compute_similarity_pct(score: float) -> int:
    return int(round(max(0.0, float(score)) * 100))


def _build_matched_person(candidate: Dict[str, Any], score: float) -> MatchedPerson:
    return MatchedPerson(
        person_type=candidate["type"],
        identifier=candidate["identifier"],
        name=candidate["name"],
        initials=candidate.get("initials"),
        department=candidate["department"],
        year_roman=candidate.get("year_roman"),
        batch=candidate.get("batch"),
        institution_id=candidate.get("institution_id"),
        institution_name=candidate.get("institution_name"),
        residence_type=candidate.get("residence_type"),
        hostel_name=candidate.get("hostel_name"),
        room_number=candidate.get("room_number"),
        transportation_type=candidate.get("transportation_type"),
        bus_route=candidate.get("bus_route"),
        bus_boarding_point=candidate.get("bus_boarding_point"),
        vehicle_number=candidate.get("vehicle_number"),
        designation=candidate.get("designation"),
        photo_url=candidate.get("photo_url"),
        similarity_score=score,
    )


def _norm_residence_label(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    low = raw.strip().lower()
    if low in ("hostel", "hosteller", "hosteler"):
        return "Hosteller"
    if low in ("day scholar", "dayscholar"):
        return "Day Scholar"
    if low == "pg":
        return "PG"
    return raw.strip()


def decode_base64_image(base64_str: str) -> np.ndarray:
    if "," in base64_str:
        base64_str = base64_str.split(",", 1)[1]
    if len(base64_str) > 15 * 1024 * 1024:
        raise ValueError("Image payload exceeds maximum allowed size.")
    img_bytes = base64.b64decode(base64_str)
    if len(img_bytes) > 10 * 1024 * 1024:
        raise ValueError("Decoded image exceeds 10 MB limit.")
    nparr = np.frombuffer(img_bytes, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    return img


def _save_scan_snapshot(image_base64: Optional[str] = None, probe_img: Optional[np.ndarray] = None) -> Optional[str]:
    try:
        if image_base64 and image_base64.strip():
            raw = image_base64.strip()
            if raw.startswith(("/", "http://", "https://")):
                return sanitize_media_ref(raw, allow_audio=False)
            if probe_img is None:
                probe_img = decode_base64_image(raw)
        if probe_img is not None and getattr(probe_img, "size", 0) > 0:
            return persist_captured_photo(
                image_bgr=probe_img,
                upload_subdir="intruders",
                public_subdir="captured",
                prefix="intruder",
            )
    except Exception:
        pass
    return None


def parse_embeddings_list(raw_data: Any) -> List[List[float]]:
    """
    Parses single or multi-reference deep face embeddings into a list of 128-d float lists.
    """
    if not raw_data:
        return []
    try:
        data = json.loads(raw_data) if isinstance(raw_data, str) else raw_data
        if isinstance(data, list):
            if len(data) == 0:
                return []
            if isinstance(data[0], (int, float)):
                return [data]
            elif isinstance(data[0], (list, np.ndarray)):
                res = []
                for item in data:
                    res.append(item.tolist() if hasattr(item, "tolist") else list(item))
                return res
        elif isinstance(data, dict):
            embs = []
            if "primary" in data and isinstance(data["primary"], list):
                embs.append(data["primary"])
            if "references" in data and isinstance(data["references"], list):
                for r in data["references"]:
                    if isinstance(r, dict) and "embedding" in r:
                        embs.append(r["embedding"])
                    elif isinstance(r, list):
                        embs.append(r)
            return embs
    except Exception:
        pass
    return []


@router.post("/verify-face", response_model=FaceVerifyResponse)
def verify_face_endpoint(
    req: FaceVerifyRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    guard_display_name = (
        (current_user.full_name if current_user and current_user.role == "security" else None)
        or req.guard_name
        or (current_user.full_name if current_user else "G. Selvam")
    )

    # =========================================================================
    # WORKFLOW A: Manual Register Number Verification & Verified Face Enrollment
    # =========================================================================
    if req.register_number:
        reg_clean = req.register_number.strip().upper()
        expected_clean = req.expected_identifier.strip().upper() if req.expected_identifier else None

        if expected_clean and reg_clean != expected_clean:
            saved_snap = _save_scan_snapshot(req.image_base64)
            created_log = log_access_event(
                db,
                AccessLogCreate(
                    person_type="Unauthorized",
                    name="External Visitor",
                    identifier_value=reg_clean,
                    department="N/A",
                    location_block=req.location_block,
                    guard_name=guard_display_name,
                    event_type="ENTRY",
                    verification_method="Register ID",
                    verification_status="Unauthorized",
                    review_status="Unauthorised",
                    flag_reason=f"Entered Register No {reg_clean} does not match identified member {expected_clean}",
                    snapshot_url=saved_snap,
                ),
            )
            print(
                f"[FaceRecognition] Register No mismatch: entered={reg_clean}, "
                f"expected={expected_clean} -> UNAUTHORISED"
            )
            return FaceVerifyResponse(
                success=False,
                is_recognized=False,
                is_live=True,
                verification_status="Unauthorized",
                similarity_score=0.0,
                snapshot_url=saved_snap,
                log_id=created_log.record_identifier,
                message="Register number does not match the identified registered member.",
            )

        student = db.query(Student).filter(Student.register_number.ilike(reg_clean)).first()
        staff = None
        if not student:
            staff = db.query(Staff).filter(Staff.employee_id.ilike(reg_clean)).first()

        if not student and not staff:
            # Register number not found in institution database records
            saved_snap = _save_scan_snapshot(req.image_base64)
            created_log = log_access_event(
                db,
                AccessLogCreate(
                    person_type="Unauthorized",
                    name="External Visitor",
                    identifier_value=reg_clean,
                    department="N/A",
                    location_block=req.location_block,
                    guard_name=guard_display_name,
                    event_type="ENTRY",
                    verification_method="Register ID",
                    verification_status="Unauthorized",
                    review_status="Unauthorised",
                    flag_reason="Register number not found in institution database records",
                    snapshot_url=saved_snap,
                ),
            )
            print(f"[FaceRecognition] Register No not found: entered={reg_clean} -> UNAUTHORISED")
            return FaceVerifyResponse(
                success=False,
                is_recognized=False,
                is_live=True,
                verification_status="Unauthorized",
                similarity_score=0.0,
                snapshot_url=saved_snap,
                log_id=created_log.record_identifier,
                message="Register number not found in institution database records.",
            )

        target_obj = student if student is not None else staff
        is_student = student is not None
        is_authorized = bool(target_obj.is_active)
        status_text = "Authorized" if is_authorized else "Unauthorized"
        review_text = "Verified" if is_authorized else "Unauthorised"

        if not is_authorized:
            saved_snap = _save_scan_snapshot(req.image_base64) or getattr(target_obj, "photo_url", None)
            log_access_event(
                db,
                AccessLogCreate(
                    person_type="Student" if is_student else "Staff",
                    name=target_obj.name,
                    identifier_value=reg_clean,
                    department=target_obj.department,
                    location_block=req.location_block,
                    guard_name=guard_display_name,
                    event_type="ENTRY",
                    verification_method="Register ID",
                    verification_status="Unauthorized",
                    review_status="Unauthorised",
                    flag_reason="Person is marked as inactive or suspended in institution records",
                    snapshot_url=saved_snap,
                    student_id=target_obj.id if is_student else None,
                    staff_id=target_obj.id if not is_student else None,
                ),
            )
            print(f"[FaceRecognition] Register No {reg_clean} is inactive -> UNAUTHORISED")
            return FaceVerifyResponse(
                success=False,
                is_recognized=True,
                is_live=True,
                verification_status="Unauthorized",
                similarity_score=1.0,
                matched_person=MatchedPerson(
                    person_type="student" if is_student else "staff",
                    identifier=reg_clean,
                    name=target_obj.name,
                    initials=getattr(target_obj, "initials", None),
                    department=target_obj.department,
                    year_roman=getattr(target_obj, "year_roman", None),
                    batch=getattr(target_obj, "batch", None),
                    institution_id=getattr(target_obj, "institution_id", None),
                    institution_name=get_institution_name_by_id(getattr(target_obj, "institution_id", None)),
                    residence_type=_norm_residence_label(getattr(target_obj, "residence_type", None)),
                    hostel_name=getattr(target_obj, "hostel_name", None),
                    room_number=getattr(target_obj, "room_number", None),
                    transportation_type=getattr(target_obj, "transportation_type", None),
                    bus_route=getattr(target_obj, "bus_route", None),
                    bus_boarding_point=getattr(target_obj, "bus_boarding_point", None),
                    vehicle_number=getattr(target_obj, "vehicle_number", None),
                    designation=getattr(target_obj, "designation", None),
                    photo_url=target_obj.photo_url,
                    similarity_score=1.0,
                ),
                message="Person is marked as inactive or suspended in institution records.",
            )

        # Active & Authorized student/staff verified by register number!
        new_ref_added = False
        newly_enrolled_photo_url = target_obj.photo_url
        if req.image_base64:
            try:
                probe_img = decode_base64_image(req.image_base64)
                if probe_img is not None and probe_img.size > 0:
                    new_ref_added, newly_enrolled_photo_url = append_verified_face_embedding(
                        db, target_obj, is_student, probe_img, reg_clean
                    )
            except Exception as e:
                print(f"[FaceRecognition] Warning during verified reference append for {reg_clean}: {e}")
                db.rollback()

        # Log access event
        method_str = "Register ID + Verified Face Reference" if new_ref_added else "Register ID"
        saved_reg_snap = _save_scan_snapshot(req.image_base64) or newly_enrolled_photo_url
        created_log = log_access_event(
            db,
            AccessLogCreate(
                person_type="Student" if is_student else "Staff",
                name=target_obj.name,
                identifier_value=reg_clean,
                department=target_obj.department,
                location_block=req.location_block,
                guard_name=guard_display_name,
                event_type="ENTRY",
                verification_method=method_str,
                verification_status=status_text,
                review_status=review_text,
                flag_reason="Authorised (Verified via Register No)",
                snapshot_url=saved_reg_snap,
                student_id=target_obj.id if is_student else None,
                staff_id=target_obj.id if not is_student else None,
            ),
        )
        print(
            f"[FaceRecognition] Register No verified: register_number={reg_clean}, "
            f"name={target_obj.name}, new_ref_added={new_ref_added} -> AUTHORISED"
        )

        return FaceVerifyResponse(
            success=True,
            is_recognized=True,
            is_live=True,
            verification_status="Authorized",
            similarity_score=1.0,
            matched_person=MatchedPerson(
                person_type="student" if is_student else "staff",
                identifier=reg_clean,
                name=target_obj.name,
                initials=getattr(target_obj, "initials", None),
                department=target_obj.department,
                year_roman=getattr(target_obj, "year_roman", None),
                batch=getattr(target_obj, "batch", None),
                institution_id=getattr(target_obj, "institution_id", None),
                institution_name=get_institution_name_by_id(getattr(target_obj, "institution_id", None)),
                residence_type=_norm_residence_label(getattr(target_obj, "residence_type", None)),
                hostel_name=getattr(target_obj, "hostel_name", None),
                room_number=getattr(target_obj, "room_number", None),
                transportation_type=getattr(target_obj, "transportation_type", None),
                bus_route=getattr(target_obj, "bus_route", None),
                bus_boarding_point=getattr(target_obj, "bus_boarding_point", None),
                vehicle_number=getattr(target_obj, "vehicle_number", None),
                designation=getattr(target_obj, "designation", None),
                photo_url=newly_enrolled_photo_url,
                similarity_score=1.0,
            ),
            candidate_scores={target_obj.name: 100.0},
            snapshot_url=saved_reg_snap,
            log_id=created_log.record_identifier,
            message="Authorised (Verified via Register No)",
        )

    # =========================================================================
    # WORKFLOW B: Live Camera Face Recognition Pipeline
    # =========================================================================
    probe_img = None
    if req.image_base64:
        try:
            probe_img = decode_base64_image(req.image_base64)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid base64 image data.")

    if probe_img is None:
        raise HTTPException(status_code=400, detail="Neither image data nor register number was provided.")

    # 1. Face detection with real facial landmarks (with tight-crop padding retry)
    detect_img = probe_img
    faces = detector.detect_faces(detect_img)
    if not faces:
        ih, iw = probe_img.shape[:2]
        pad_y, pad_x = max(24, ih // 4), max(24, iw // 4)
        padded_img = cv2.copyMakeBorder(probe_img, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_REPLICATE)
        faces = detector.detect_faces(padded_img)
        if faces:
            detect_img = padded_img
    if not faces:
        print("[FaceRecognition] Scan failed: no face detected in frame.")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=False,
            verification_status="Unauthorized",
            similarity_score=0.0,
            message="No face detected in the camera frame. Ensure face is clearly visible.",
        )

    # Filter significant faces (w >= 40, h >= 40) to eliminate tiny noise specks
    sig_faces = [f for f in faces if f["box"][2] >= 40 and f["box"][3] >= 40]
    if not sig_faces:
        print("[FaceRecognition] Scan failed: detected face too small/incomplete.")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=False,
            verification_status="Unauthorized",
            similarity_score=0.0,
            message="Face too small or incomplete in camera frame. Move closer and hold steady.",
        )

    # Error handling: Multiple faces in single scan
    if len(sig_faces) > 1:
        print(f"[FaceRecognition] Scan rejected: {len(sig_faces)} faces detected in single frame.")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=False,
            verification_status="Unauthorized",
            similarity_score=0.0,
            message="Multiple faces detected in camera frame. Only one individual permitted per security scan.",
        )

    # Primary face sorted by area descending
    sig_faces.sort(key=lambda f: f["box"][2] * f["box"][3], reverse=True)
    primary_face = sig_faces[0]
    landmarks = primary_face.get("landmarks", [])

    # Check landmark detection
    if len(landmarks) < 2:
        print("[FaceRecognition] Scan failed: facial landmarks missing.")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=False,
            verification_status="Unauthorized",
            similarity_score=0.0,
            message="Facial landmark detection failed. Ensure face is centered and facing the camera directly.",
        )

    # 2. Align face using real facial landmark coordinates
    aligned_face = detector.align_face(detect_img, primary_face)

    # 2b. Reject blurry / extremely low-quality captures before matching
    gray_aligned = cv2.cvtColor(aligned_face, cv2.COLOR_BGR2GRAY)
    blur_var = float(cv2.Laplacian(gray_aligned, cv2.CV_64F).var())
    if blur_var < 20.0:
        print(f"[FaceRecognition] Scan rejected: blurry capture (laplacian_var={blur_var:.1f}).")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=False,
            verification_status="Unauthorized",
            similarity_score=0.0,
            landmarks=landmarks,
            message="Captured image is too blurry or low-quality. Hold steady in good lighting and try again.",
        )

    # 3. Liveness Evaluation
    liveness_res = liveness_evaluator.evaluate(aligned_face)
    if not liveness_res["is_live"]:
        # Log unauthorized attempt due to presentation attack
        spoof_snap = _save_scan_snapshot(req.image_base64, probe_img)
        log_access_event(
            db,
            AccessLogCreate(
                person_type="Unauthorized",
                name="External Visitor",
                identifier_value="SPOOF-ALERT",
                department="N/A",
                location_block=req.location_block,
                guard_name=guard_display_name,
                event_type="ENTRY",
                verification_method="Face Recognition",
                verification_status="Unauthorized",
                review_status="Unauthorised",
                flag_reason="Liveness anti-spoofing check failed (possible print/screen attack)",
                snapshot_url=spoof_snap,
            ),
        )
        print(f"[FaceRecognition] Scan rejected by liveness check: {liveness_res.get('checks')}")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=False,
            verification_status="Unauthorized",
            similarity_score=0.0,
            liveness_details=LivenessCheckResult(**liveness_res),
            landmarks=landmarks,
            snapshot_url=spoof_snap,
            message="Liveness check failed. Potential presentation attack detected.",
        )

    # 4. Extract Probe Embedding using facial landmark aligned features
    probe_embedding = embedder.extract_embedding(detect_img, primary_face)

    # Invariance against mirrored camera streams (front-facing webcams / CSS scaleX(-1))
    probe_flip = cv2.flip(detect_img, 1)
    flip_faces = detector.detect_faces(probe_flip)
    flip_faces.sort(key=lambda f: f["box"][2] * f["box"][3], reverse=True)
    probe_flip_embedding = None
    if flip_faces and len(flip_faces[0].get("landmarks", [])) >= 2:
        probe_flip_embedding = embedder.extract_embedding(probe_flip, flip_faces[0])

    # 5. Build Gallery from enrolled Students, Staff, and BiometricTemplates in DB
    bt_map: Dict[str, List[List[float]]] = {}
    for bt_row in db.query(BiometricTemplate).filter(BiometricTemplate.is_active == True).all():  # noqa: E712
        bt_key = (bt_row.person_identifier or "").strip().upper()
        if bt_key:
            parsed_bt = parse_embeddings_list(bt_row.embedding_data)
            if parsed_bt:
                bt_map[bt_key] = parsed_bt

    enrolled_students = db.query(Student).all()
    gallery: List[Dict[str, Any]] = []
    for s in enrolled_students:
        reg_key = (s.register_number or "").strip().upper()
        embs = parse_embeddings_list(s.face_embedding) or bt_map.get(reg_key, [])
        if not embs:
            continue
        gallery.append({
            "type": "student",
            "id": s.id,
            "identifier": s.register_number,
            "name": s.name,
            "initials": s.initials,
            "department": s.department,
            "year_roman": s.year_roman,
            "batch": s.batch,
            "institution_id": s.institution_id,
            "institution_name": get_institution_name_by_id(s.institution_id),
            "residence_type": _norm_residence_label(s.residence_type),
            "hostel_name": s.hostel_name,
            "room_number": s.room_number,
            "transportation_type": s.transportation_type,
            "bus_route": s.bus_route,
            "bus_boarding_point": s.bus_boarding_point,
            "vehicle_number": s.vehicle_number,
            "photo_url": s.photo_url,
            "embeddings": embs,
            "embedding": embs[0],
            "is_active": s.is_active,
        })

    enrolled_staff = db.query(Staff).all()
    for st in enrolled_staff:
        emp_key = (st.employee_id or "").strip().upper()
        embs = parse_embeddings_list(st.face_embedding) or bt_map.get(emp_key, [])
        if not embs:
            continue
        gallery.append({
            "type": "staff",
            "id": st.id,
            "identifier": st.employee_id,
            "name": st.name,
            "initials": None,
            "department": st.department,
            "designation": st.designation,
            "institution_id": st.institution_id,
            "institution_name": get_institution_name_by_id(st.institution_id),
            "photo_url": st.photo_url,
            "embeddings": embs,
            "embedding": embs[0],
            "is_active": st.is_active,
        })

    total_embs = sum(len(item["embeddings"]) for item in gallery)
    print(f"[FaceRecognition] Retrieved gallery from DB: members={len(gallery)}, total_embeddings={total_embs}")

    if not gallery:
        reject_snap = _save_scan_snapshot(req.image_base64, probe_img)
        print("[FaceRecognition] No enrolled members found in DB -> UNAUTHORISED")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=True,
            verification_status="Unauthorized",
            similarity_score=0.0,
            landmarks=landmarks,
            liveness_details=LivenessCheckResult(**liveness_res),
            snapshot_url=reject_snap,
            message="Face Not Matched",
        )

    # 6. Compute candidate comparison scores across gallery (max raw cosine -> calibrated similarity)
    candidate_scores: Dict[str, float] = {}
    for item in gallery:
        target_embs = item.get("embeddings") or ([item["embedding"]] if item.get("embedding") else [])
        best_sim = 0.0
        for e in target_embs:
            ref_arr = np.array(e, dtype=np.float32)
            sim1 = matcher.cosine_similarity(probe_embedding, ref_arr)
            sim2 = matcher.cosine_similarity(probe_flip_embedding, ref_arr) if probe_flip_embedding is not None else 0.0
            sim = max(sim1, sim2)
            if sim > best_sim:
                best_sim = sim
        cal_sim = calibrate_sface_similarity(best_sim)
        sim_pct = round(max(0.0, cal_sim) * 100, 1)
        candidate_scores[item["name"]] = sim_pct
        candidate_scores[item["identifier"]] = sim_pct
        if item.get("initials"):
            candidate_scores[item["initials"]] = sim_pct

    # 7. Vector matching across multi-reference gallery (testing both probe orientations)
    best_candidate1, raw_score1, _ = matcher.find_best_match(probe_embedding, gallery)
    best_candidate2, raw_score2, _ = (None, -1.0, "NO_MATCH")
    if probe_flip_embedding is not None:
        best_candidate2, raw_score2, _ = matcher.find_best_match(probe_flip_embedding, gallery)

    if raw_score2 > raw_score1:
        best_candidate, raw_score = best_candidate2, raw_score2
    else:
        best_candidate, raw_score = best_candidate1, raw_score1

    calibrated_score = calibrate_sface_similarity(raw_score)
    similarity_pct = _compute_similarity_pct(calibrated_score)

    best_id = best_candidate["identifier"] if best_candidate else None
    print(
        f"[FaceRecognition] Match evaluation: best_member={best_id}, "
        f"raw_cosine={raw_score:.4f}, calibrated_pct={similarity_pct}%"
    )

    # 8. Decision logic:
    #    CASE 1: < 75%       -> Directly UNAUTHORISED ("Face Not Matched"), no Register No popup
    #    CASE 2: 75% to <85% -> Open Register No Verification ("Verification Required")
    #    CASE 3: >= 85%      -> Directly AUTHORISED ("Authorised - Access Granted"), save Authorized
    if best_candidate and similarity_pct >= 85:
        is_active = best_candidate.get("is_active", True)
        if not is_active:
            inactive_snap = _save_scan_snapshot(req.image_base64, probe_img) or best_candidate.get("photo_url")
            created_log = log_access_event(
                db,
                AccessLogCreate(
                    person_type=best_candidate["type"].capitalize(),
                    name=best_candidate["name"],
                    identifier_value=best_candidate["identifier"],
                    department=best_candidate["department"],
                    location_block=req.location_block,
                    guard_name=guard_display_name,
                    event_type="ENTRY",
                    verification_method="Face Recognition",
                    verification_status="Unauthorized",
                    review_status="Unauthorised",
                    flag_reason="Recognized individual is marked inactive in institution records",
                    snapshot_url=inactive_snap,
                    student_id=best_candidate["id"] if best_candidate["type"] == "student" else None,
                    staff_id=best_candidate["id"] if best_candidate["type"] == "staff" else None,
                ),
            )
            print(f"[FaceRecognition] Decision: {best_id} is inactive -> UNAUTHORISED")
            return FaceVerifyResponse(
                success=False,
                is_recognized=True,
                is_live=True,
                verification_status="Unauthorized",
                similarity_score=calibrated_score,
                matched_person=_build_matched_person(best_candidate, calibrated_score),
                candidate_scores=candidate_scores,
                landmarks=landmarks,
                snapshot_url=inactive_snap,
                log_id=created_log.record_identifier,
                message="Recognized identity is inactive or revoked in institution records.",
            )

        # CASE 3: Active and directly authorized (>= 85% threshold)
        person_type_display = "Student" if best_candidate["type"] == "student" else "Staff"
        auth_snap = _save_scan_snapshot(req.image_base64, probe_img) or best_candidate.get("photo_url")
        created_log = log_access_event(
            db,
            AccessLogCreate(
                person_type=person_type_display,
                name=best_candidate["name"],
                identifier_value=best_candidate["identifier"],
                department=best_candidate["department"],
                location_block=req.location_block,
                guard_name=guard_display_name,
                event_type="ENTRY",
                verification_method="Face Recognition",
                verification_status="Authorized",
                review_status="Verified",
                flag_reason=f"Face Matched {similarity_pct}% - Authorised - Access Granted",
                snapshot_url=auth_snap,
                student_id=best_candidate["id"] if best_candidate["type"] == "student" else None,
                staff_id=best_candidate["id"] if best_candidate["type"] == "staff" else None,
            ),
        )
        print(f"[FaceRecognition] Decision: {best_id} ({similarity_pct}% >= 85%) -> DIRECT AUTHORISED")
        return FaceVerifyResponse(
            success=True,
            is_recognized=True,
            is_live=True,
            verification_status="Authorized",
            similarity_score=calibrated_score,
            matched_person=_build_matched_person(best_candidate, calibrated_score),
            candidate_scores=candidate_scores,
            landmarks=landmarks,
            liveness_details=LivenessCheckResult(**liveness_res),
            snapshot_url=auth_snap,
            log_id=created_log.record_identifier,
            message="Authorised - Access Granted",
        )

    elif best_candidate and 75 <= similarity_pct < 85:
        # CASE 2: 75% to below 85%: require Register No verification against identified member
        is_active = best_candidate.get("is_active", True)
        if not is_active:
            inactive_snap = _save_scan_snapshot(req.image_base64, probe_img) or best_candidate.get("photo_url")
            print(f"[FaceRecognition] Decision: {best_id} inactive -> UNAUTHORISED")
            return FaceVerifyResponse(
                success=False,
                is_recognized=False,
                is_live=True,
                verification_status="Unauthorized",
                similarity_score=calibrated_score,
                matched_person=_build_matched_person(best_candidate, calibrated_score),
                candidate_scores=candidate_scores,
                landmarks=landmarks,
                liveness_details=LivenessCheckResult(**liveness_res),
                snapshot_url=inactive_snap,
                message="Face Not Matched",
            )
        low_match_snap = _save_scan_snapshot(req.image_base64, probe_img)
        print(f"[FaceRecognition] Decision: {best_id} ({similarity_pct}% in 75-84%) -> VERIFICATION REQUIRED")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=True,
            verification_status="Flagged",
            similarity_score=calibrated_score,
            matched_person=_build_matched_person(best_candidate, calibrated_score),
            candidate_scores=candidate_scores,
            landmarks=landmarks,
            liveness_details=LivenessCheckResult(**liveness_res),
            snapshot_url=low_match_snap,
            message="Verification Required",
        )

    else:
        # CASE 1: < 75%: Direct Reject — no Register No verification
        reject_snap = _save_scan_snapshot(req.image_base64, probe_img)
        print(f"[FaceRecognition] Decision: best={best_id} ({similarity_pct}% < 75%) -> DIRECT REJECT (UNAUTHORISED)")
        return FaceVerifyResponse(
            success=False,
            is_recognized=False,
            is_live=True,
            verification_status="Unauthorized",
            similarity_score=calibrated_score,
            matched_person=None,
            candidate_scores=candidate_scores,
            landmarks=landmarks,
            liveness_details=LivenessCheckResult(**liveness_res),
            snapshot_url=reject_snap,
            message="Face Not Matched",
        )


@router.post("/evaluate")
def evaluate_ai_pipeline(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "cso"])),
):
    from ai.evaluator import run_benchmark, evaluate_enrolled_dataset
    benchmarks = run_benchmark()
    eval_results = evaluate_enrolled_dataset()
    return {
        "status": "success",
        "benchmarks": benchmarks,
        "evaluation": eval_results,
    }
