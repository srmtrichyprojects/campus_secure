import base64
import io
import ipaddress
import json
import os
import re
import socket
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps
from sqlalchemy.orm import Session

# Ensure repository root is importable for ai/ modules
_REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from ai.detector import FaceDetector
from ai.embedder import FaceEmbedder
from ai.matcher import FaceMatcher
from app.core.config import settings
from app.models.biometric import BiometricTemplate
from app.models.student import Student
from app.services.media_utils import persist_captured_photo

_detector: Optional[FaceDetector] = None
_embedder: Optional[FaceEmbedder] = None


def _get_models() -> Tuple[FaceDetector, FaceEmbedder]:
    """Lazily initialize singleton YuNet detector and SFace embedder."""
    global _detector, _embedder
    if _detector is None:
        _detector = FaceDetector(model_path=settings.FACE_DETECTION_MODEL_PATH)
    if _embedder is None:
        _embedder = FaceEmbedder(model_path=settings.FACE_RECOGNITION_MODEL_PATH)
    return _detector, _embedder


def _resolve_repo_path(*parts: str) -> str:
    return os.path.abspath(os.path.join(_REPO_ROOT, *parts))


def _is_within_dir(base_dir: str, target_path: str) -> bool:
    try:
        base_real = os.path.realpath(base_dir)
        target_real = os.path.realpath(target_path)
        return os.path.commonpath([base_real, target_real]) == base_real
    except Exception:
        return False


def _is_safe_public_url(url: str) -> bool:
    """Block SSRF against loopback, private, link-local (AWS metadata), and reserved IP ranges."""
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme.lower() not in ("http", "https"):
            return False
        host = (parsed.hostname or "").strip().lower()
        if not host or host in {"localhost", "ip6-localhost", "metadata.google.internal"}:
            return False
        try:
            ip_literal = ipaddress.ip_address(host)
            return not (
                ip_literal.is_private
                or ip_literal.is_loopback
                or ip_literal.is_link_local
                or ip_literal.is_multicast
                or ip_literal.is_reserved
                or ip_literal.is_unspecified
            )
        except ValueError:
            pass

        addr_infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
        if not addr_infos:
            return False
        for info in addr_infos:
            resolved_ip = info[4][0]
            ip_obj = ipaddress.ip_address(resolved_ip.split("%", 1)[0])
            if (
                ip_obj.is_private
                or ip_obj.is_loopback
                or ip_obj.is_link_local
                or ip_obj.is_multicast
                or ip_obj.is_reserved
                or ip_obj.is_unspecified
            ):
                return False
        return True
    except Exception:
        return False


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not _is_safe_public_url(newurl):
            raise urllib.error.URLError("Blocked unsafe redirect target")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_SAFE_URL_OPENER = urllib.request.build_opener(_SafeRedirectHandler)


def _decode_image_bytes(img_bytes: bytes) -> Optional[np.ndarray]:
    if not img_bytes:
        return None
    try:
        # Use PIL first when available so EXIF orientation (e.g. phone photos) is corrected cleanly
        with Image.open(io.BytesIO(img_bytes)) as pil_img:
            pil_img = ImageOps.exif_transpose(pil_img)
            if pil_img.mode in ("RGBA", "LA", "P"):
                pil_img = pil_img.convert("RGB")
            elif pil_img.mode != "RGB":
                pil_img = pil_img.convert("RGB")
            rgb = np.array(pil_img)
            return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except Exception:
        pass
    try:
        nparr = np.frombuffer(img_bytes, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        return img
    except Exception:
        return None


def _extract_google_drive_file_id(url: str) -> Optional[str]:
    raw = (url or "").strip()
    if not raw:
        return None
    if "," in raw and not raw.lower().startswith("data:"):
        raw = raw.split(",", 1)[0].strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{24,64}", raw):
        return raw
    drive_match = re.search(r"drive\.google\.com/file/d/([^/?#]+)", raw, re.IGNORECASE)
    if drive_match:
        return drive_match.group(1)
    parsed = urllib.parse.urlparse(raw)
    host = parsed.netloc.lower()
    if "drive.google.com" in host or "drive.usercontent.google.com" in host or "docs.google.com" in host:
        qs = urllib.parse.parse_qs(parsed.query)
        cand = (qs.get("id") or [None])[0]
        if cand:
            return cand.strip()
    return None


def _candidate_remote_image_urls(url: str) -> List[str]:
    """Return ordered remote URLs, expanding Google Drive share/upload links into direct download candidates."""
    raw = url.strip()
    file_id = _extract_google_drive_file_id(raw)
    if file_id:
        return [
            f"https://drive.google.com/uc?export=download&confirm=t&id={file_id}",
            f"https://drive.usercontent.google.com/download?id={file_id}&export=download&confirm=t",
            f"https://drive.google.com/thumbnail?id={file_id}&sz=w1200",
            f"https://lh3.googleusercontent.com/d/{file_id}=s1024",
            f"https://drive.google.com/uc?export=download&id={file_id}",
        ]
    return [raw]


def decode_student_photo(photo_str: Optional[str]) -> Optional[np.ndarray]:
    """
    Decode a student's photo from:
      - http(s):// remote URLs (including Google Drive upload/share links)
      - bare Google Drive file IDs
      - /faces/... or /media/... static paths
      - bare filenames or relative paths under public/faces/ or uploads/
      - data:image/... base64 URIs or raw base64 payloads
    into an EXIF-corrected BGR OpenCV image.
    """
    if not photo_str or not isinstance(photo_str, str):
        return None
    raw = photo_str.strip()
    if not raw:
        return None
    if "," in raw and not raw.lower().startswith("data:"):
        raw = raw.split(",", 1)[0].strip()

    # 1. Remote HTTP(S) image URLs or bare Google Drive File IDs (from Google Form uploads)
    drive_file_id = _extract_google_drive_file_id(raw)
    if raw.lower().startswith(("http://", "https://")) or drive_file_id:
        for fetch_url in _candidate_remote_image_urls(raw):
            if not _is_safe_public_url(fetch_url):
                print(f"[FaceEnrollment] Blocked unsafe remote photo URL: '{fetch_url}'")
                continue
            try:
                req = urllib.request.Request(
                    fetch_url,
                    headers={
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) CampusSecure/1.0",
                        "Accept": "image/*,*/*;q=0.8",
                    },
                )
                with _SAFE_URL_OPENER.open(req, timeout=15) as resp:
                    ctype = (resp.headers.get("Content-Type") or "").lower()
                    img_bytes = resp.read(15 * 1024 * 1024 + 1)
                    if len(img_bytes) > 15 * 1024 * 1024:
                        continue
                    if "text/html" in ctype or img_bytes.lstrip().startswith((b"<!DOCTYPE", b"<html")):
                        continue
                    decoded = _decode_image_bytes(img_bytes)
                    if decoded is not None:
                        return decoded
            except Exception as exc:
                print(f"[FaceEnrollment] Failed downloading remote photo '{fetch_url}': {exc}")
        return None

    # 2. Local /faces/... or /media/... relative asset paths (strict containment against path traversal)
    if raw.startswith("/faces/"):
        rel = raw.lstrip("/")
        public_faces_dir = _resolve_repo_path("public", "faces")
        local_path = _resolve_repo_path("public", rel)
        if _is_within_dir(public_faces_dir, local_path) and os.path.isfile(local_path):
            with open(local_path, "rb") as f:
                return _decode_image_bytes(f.read())
        return None

    if raw.startswith("/media/"):
        rel = raw[len("/media/"):].lstrip("/")
        local_path = os.path.join(settings.LOCAL_STORAGE_DIR, rel)
        if _is_within_dir(settings.LOCAL_STORAGE_DIR, local_path) and os.path.isfile(local_path):
            with open(local_path, "rb") as f:
                return _decode_image_bytes(f.read())
        return None

    # 3. Data URL or raw base64 image
    if raw.startswith("data:"):
        if "," not in raw:
            return None
        header, b64_part = raw.split(",", 1)
        if not header.lower().startswith("data:image/"):
            return None
        if len(b64_part) > 20 * 1024 * 1024:
            return None
        try:
            return _decode_image_bytes(base64.b64decode(b64_part))
        except Exception:
            return None

    # 4. Relative path or filename from spreadsheet (e.g. "sur_crop.jpg" or "photos/ananya.jpg")
    if not re.match(r"^[A-Za-z0-9+/=\s]{64,}$", raw):
        base_name = os.path.basename(raw.replace("\\", "/"))
        public_faces_dir = _resolve_repo_path("public", "faces")
        candidates = [
            (public_faces_dir, _resolve_repo_path("public", raw.lstrip("/"))),
            (public_faces_dir, _resolve_repo_path("public", "faces", raw.lstrip("/"))),
            (public_faces_dir, _resolve_repo_path("public", "faces", base_name)),
            (public_faces_dir, _resolve_repo_path("public", "faces", "enrolled", base_name)),
            (public_faces_dir, _resolve_repo_path("public", "faces", "student_details", base_name)),
            (settings.LOCAL_STORAGE_DIR, os.path.join(settings.LOCAL_STORAGE_DIR, raw.lstrip("/"))),
            (settings.LOCAL_STORAGE_DIR, os.path.join(settings.LOCAL_STORAGE_DIR, "student_photos", base_name)),
        ]
        for allowed_root, cand in candidates:
            if _is_within_dir(allowed_root, cand) and os.path.isfile(cand):
                try:
                    with open(cand, "rb") as f:
                        return _decode_image_bytes(f.read())
                except Exception:
                    continue

    # 5. Raw base64 fallback
    if len(raw) > 20 * 1024 * 1024:
        return None
    try:
        img_bytes = base64.b64decode(raw, validate=True)
        return _decode_image_bytes(img_bytes)
    except Exception:
        return None


def _extract_primary_face_embedding(
    img: np.ndarray,
    detector: FaceDetector,
    embedder: FaceEmbedder,
    strict_quality: bool = False,
) -> Optional[List[float]]:
    if img is None or img.size == 0:
        return None
    faces = detector.detect_faces(img)
    work = img
    if not faces:
        # Tightly cropped passport/ID headshots sometimes have ears/forehead right at edges; pad 25% border and retry
        ih, iw = img.shape[:2]
        pad_y, pad_x = max(24, ih // 4), max(24, iw // 4)
        padded = cv2.copyMakeBorder(img, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_REPLICATE)
        faces = detector.detect_faces(padded)
        if faces:
            work = padded
    if not faces:
        return None
    sig_faces = [f for f in faces if f["box"][2] >= 30 and f["box"][3] >= 30]
    candidates = sig_faces if sig_faces else faces
    if strict_quality and len(candidates) > 1:
        raise ValueError("Multiple faces detected in the student photo. Please provide a single-person photo.")
    candidates.sort(key=lambda f: f["box"][2] * f["box"][3], reverse=True)
    primary = candidates[0]
    if len(primary.get("landmarks", [])) < 2:
        return None
    aligned = detector.align_face(work, primary)
    gray = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
    blur_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if strict_quality and blur_var < 20.0:
        raise ValueError("Student photo is too blurry for reliable face enrollment. Please upload a clearer photo.")
    vec = embedder.extract_embedding(work, primary)
    return vec.tolist() if hasattr(vec, "tolist") else list(vec)


def extract_enrollment_embeddings(
    image_bgr: np.ndarray,
    strict: bool = True,
) -> List[List[float]]:
    """
    Extract SFace 128-d face embeddings for both the original orientation
    and horizontally flipped orientation so camera mirroring matches accurately.
    """
    if image_bgr is None or image_bgr.size == 0:
        if strict:
            raise ValueError("Uploaded student photo could not be read as a valid image.")
        return []

    detector, embedder = _get_models()

    # Downscale ultra-high-res phone photos slightly if huge so YuNet detects reliably
    h, w = image_bgr.shape[:2]
    work_img = image_bgr
    if max(h, w) > 1280:
        scale = 1280.0 / max(h, w)
        work_img = cv2.resize(image_bgr, (int(w * scale), int(h * scale)))

    primary_emb = _extract_primary_face_embedding(work_img, detector, embedder, strict_quality=strict)
    if primary_emb is None:
        if strict:
            raise ValueError(
                "No clear face detected in the student photo. Please upload or capture a clear front-facing photo."
            )
        return []

    embeddings: List[List[float]] = [primary_emb]

    flipped_img = cv2.flip(work_img, 1)
    flipped_emb = _extract_primary_face_embedding(flipped_img, detector, embedder, strict_quality=False)
    if flipped_emb is not None:
        embeddings.append(flipped_emb)

    return embeddings


def save_enrolled_photo_file(register_number: str, image_bgr: np.ndarray) -> str:
    """Save an enrolled student's photo cleanly on disk (or compact data URI on Vercel)."""
    safe_reg = re.sub(r"[^A-Za-z0-9_-]+", "_", register_number.strip().upper()) or "student"
    filename = f"{safe_reg}.jpg"
    return (
        persist_captured_photo(
            image_bgr=image_bgr,
            upload_subdir="student_photos",
            public_subdir="enrolled",
            filename=filename,
        )
        or f"/faces/enrolled/{filename}"
    )


def _sync_enrolled_embeddings_json(
    register_number: str,
    name: str,
    embeddings: List[List[float]],
) -> None:
    emb_file = _resolve_repo_path("public", "faces", "enrolled_embeddings.json")
    try:
        all_embs: dict[str, Any] = {}
        if os.path.exists(emb_file):
            with open(emb_file, "r", encoding="utf-8") as f:
                loaded = json.load(f)
                if isinstance(loaded, dict):
                    all_embs = loaded
        all_embs[register_number.strip().upper()] = embeddings
        if name and name.strip():
            all_embs[name.strip()] = embeddings
        with open(emb_file, "w", encoding="utf-8") as f:
            json.dump(all_embs, f, indent=2)
    except Exception as exc:
        print(f"[FaceEnrollment] Could not sync enrolled_embeddings.json: {exc}")


def enroll_student_biometrics(
    db: Session,
    student: Student,
    photo_input: Optional[str] = None,
    strict: bool = True,
) -> bool:
    """
    Detect face, extract SFace 128-d embeddings, store photo file cleanly, and persist
    embeddings to Student, BiometricTemplate, and enrolled_embeddings.json.
    """
    source_photo = photo_input if photo_input is not None else student.photo_url
    if not source_photo:
        return False

    img = decode_student_photo(source_photo)
    if img is None:
        if strict:
            if _extract_google_drive_file_id(source_photo):
                raise ValueError(
                    "Could not download uploaded Google Form image — set the Drive 'File responses' folder sharing to 'Anyone with the link -> Viewer' (or run the Apps Script sync) and retry."
                )
            raise ValueError("Could not decode the uploaded student photo.")
        return False

    embeddings = extract_enrollment_embeddings(img, strict=strict)
    if not embeddings:
        return False

    # Replace oversized base64 data URIs with a short static file path on disk
    if source_photo.strip().startswith("data:") or (
        not source_photo.strip().startswith("/faces/")
        and not source_photo.strip().startswith("/media/")
    ):
        student.photo_url = save_enrolled_photo_file(student.register_number, img)

    serialized = json.dumps(embeddings)
    student.face_embedding = serialized

    reg_clean = student.register_number.strip().upper()
    bt = (
        db.query(BiometricTemplate)
        .filter(BiometricTemplate.person_identifier == reg_clean)
        .first()
    )
    if bt:
        bt.embedding_data = serialized
        bt.enrolled_at = datetime.now(timezone.utc)
        bt.is_active = True
    else:
        db.add(
            BiometricTemplate(
                person_type="student",
                person_identifier=reg_clean,
                embedding_data=serialized,
                model_version="sface-yunet-v1",
                is_active=True,
            )
        )

    _sync_enrolled_embeddings_json(reg_clean, student.name, embeddings)
    print(
        f"[FaceEnrollment] Enrolled {len(embeddings)} embedding(s) for register_number={reg_clean}, "
        f"name={student.name}, photo_url={student.photo_url}"
    )
    return True


def _parse_raw_embeddings(raw_data: Any) -> List[List[float]]:
    if not raw_data:
        return []
    try:
        data = json.loads(raw_data) if isinstance(raw_data, str) else raw_data
        if isinstance(data, list) and data:
            if isinstance(data[0], (int, float)):
                return [[float(x) for x in data]]
            if isinstance(data[0], list):
                return [[float(x) for x in row] for row in data if isinstance(row, list) and row]
    except Exception:
        pass
    return []


def append_verified_face_embedding(
    db: Session,
    target_obj: Any,
    is_student: bool,
    probe_img: np.ndarray,
    reg_clean: str,
) -> Tuple[bool, Optional[str]]:
    """
    Safely adds a verified camera face embedding for a member confirmed via Register No.
    Preserves existing photo_url and existing embeddings; rejects blurry or mismatched faces.
    """
    detector, embedder = _get_models()
    faces = detector.detect_faces(probe_img)
    sig_faces = [f for f in faces if f["box"][2] >= 40 and f["box"][3] >= 40]
    if len(sig_faces) != 1:
        print(f"[FaceEnrollment] Skipped extra reference for {reg_clean}: detected {len(sig_faces)} significant face(s).")
        return False, getattr(target_obj, "photo_url", None)

    primary_face = sig_faces[0]
    if len(primary_face.get("landmarks", [])) < 2:
        return False, getattr(target_obj, "photo_url", None)

    aligned = detector.align_face(probe_img, primary_face)
    gray = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
    blur_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if blur_var < 35.0:
        print(f"[FaceEnrollment] Skipped blurry reference for {reg_clean} (blur_var={blur_var:.1f}).")
        return False, getattr(target_obj, "photo_url", None)

    new_embedding = embedder.extract_embedding(probe_img, primary_face)
    new_emb_list = new_embedding.tolist() if hasattr(new_embedding, "tolist") else [float(x) for x in new_embedding]

    bt = db.query(BiometricTemplate).filter(BiometricTemplate.person_identifier == reg_clean).first()
    existing_embs = _parse_raw_embeddings(getattr(target_obj, "face_embedding", None))
    if not existing_embs and bt:
        existing_embs = _parse_raw_embeddings(bt.embedding_data)

    if existing_embs:
        sims = [FaceMatcher.cosine_similarity(np.array(new_emb_list, dtype=np.float32), np.array(e, dtype=np.float32)) for e in existing_embs]
        max_sim = max(sims)
        if max_sim < 0.36:
            print(f"[FaceEnrollment] Rejected reference append for {reg_clean}: raw cosine {max_sim:.3f} does not match existing enrolled face.")
            return False, getattr(target_obj, "photo_url", None)
        if max_sim >= 0.985:
            print(f"[FaceEnrollment] Skipped duplicate reference for {reg_clean} (raw cosine {max_sim:.3f}).")
            return False, getattr(target_obj, "photo_url", None)

    # Preserve existing primary enrolled photo_url; only populate if missing
    saved_photo_url = getattr(target_obj, "photo_url", None)
    if not saved_photo_url:
        ts_str = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        filename = f"{reg_clean}_{ts_str}.jpg"
        saved_photo_url = persist_captured_photo(
            image_bgr=probe_img,
            upload_subdir="captured_faces",
            public_subdir="captured",
            filename=filename,
        )
        if saved_photo_url:
            target_obj.photo_url = saved_photo_url

    # Cap total stored embeddings at 6 (preserving the first 2 original enrolled embeddings)
    updated_embs = list(existing_embs)
    if len(updated_embs) >= 6:
        updated_embs = updated_embs[:2] + updated_embs[-(6 - 3):]
    updated_embs.append(new_emb_list)

    serialized = json.dumps(updated_embs)
    target_obj.face_embedding = serialized
    if bt:
        bt.embedding_data = serialized
        bt.enrolled_at = datetime.now(timezone.utc)
        bt.is_active = True
    else:
        db.add(
            BiometricTemplate(
                person_type="student" if is_student else "staff",
                person_identifier=reg_clean,
                embedding_data=serialized,
                model_version="sface-yunet-v1",
                is_active=True,
            )
        )

    _sync_enrolled_embeddings_json(reg_clean, getattr(target_obj, "name", ""), updated_embs)
    db.commit()
    print(f"[FaceEnrollment] Added verified face reference for {reg_clean} (total_embeddings={len(updated_embs)}).")
    return True, saved_photo_url


def backfill_missing_student_embeddings(db: Session) -> int:
    """
    Enroll biometrics for any existing DB student record that has a photo_url
    but missing face_embedding (e.g. records created before backend enrollment).
    """
    candidates = (
        db.query(Student)
        .filter((Student.face_embedding.is_(None)) | (Student.face_embedding == ""))
        .all()
    )
    updated = 0
    for student in candidates:
        if not student.photo_url:
            continue
        try:
            if enroll_student_biometrics(db, student, photo_input=student.photo_url, strict=False):
                updated += 1
        except Exception as exc:
            print(f"[FaceEnrollment] Backfill failed for {student.register_number}: {exc}")
    if updated > 0:
        db.commit()
        print(f"[FaceEnrollment] Backfilled face embeddings for {updated} student(s).")
    return updated
