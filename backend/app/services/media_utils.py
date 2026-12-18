import base64
import os
import shutil
import uuid
from datetime import datetime, timezone
from typing import Optional

import cv2
import numpy as np

from app.core.config import settings

_REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))


def sync_student_photos_to_public() -> int:
    """
    Ensure enrolled student photos stored in LOCAL_STORAGE_DIR/student_photos
    are also mirrored into public/faces/enrolled (and vice versa) so frontend
    /faces/enrolled/<file> requests resolve consistently across checkouts.
    """
    if is_serverless_env():
        return 0
    copied = 0
    try:
        storage_dir = os.path.join(settings.LOCAL_STORAGE_DIR, "student_photos")
        public_dir = os.path.abspath(os.path.join(_REPO_ROOT, "public", "faces", "enrolled"))
        os.makedirs(storage_dir, exist_ok=True)
        os.makedirs(public_dir, exist_ok=True)

        for fname in os.listdir(storage_dir):
            src = os.path.join(storage_dir, fname)
            dst = os.path.join(public_dir, fname)
            if os.path.isfile(src) and not fname.startswith(".") and not os.path.exists(dst):
                shutil.copy2(src, dst)
                copied += 1

        for fname in os.listdir(public_dir):
            src = os.path.join(public_dir, fname)
            dst = os.path.join(storage_dir, fname)
            if os.path.isfile(src) and not fname.startswith(".") and not os.path.exists(dst):
                shutil.copy2(src, dst)
                copied += 1
    except OSError:
        return copied
    return copied


def is_serverless_env() -> bool:
    """Return True when running in a read-only serverless runtime like Vercel."""
    return bool(os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))


def sanitize_media_ref(raw: Optional[str], *, allow_audio: bool = False) -> Optional[str]:
    """Allow only safe image/audio data URIs, relative /faces or /media paths, or http(s) URLs."""
    if not raw or not isinstance(raw, str):
        return None
    val = raw.strip()
    if not val:
        return None
    low = val.lower()
    if low.startswith("data:image/"):
        if low.startswith("data:image/svg+xml"):
            return None  # Reject SVG data URIs that can carry scripts
        return val if "," in val else None
    if allow_audio and low.startswith("data:audio/"):
        return val if "," in val else None
    if low.startswith(("/faces/", "/media/", "https://", "http://")):
        return val
    return None


def encode_bgr_to_data_uri(image_bgr: np.ndarray, max_dim: int = 640, quality: int = 82) -> Optional[str]:
    """Resize if oversized and encode an OpenCV BGR image as a compact JPEG data URI."""
    if image_bgr is None or getattr(image_bgr, "size", 0) == 0:
        return None
    img = image_bgr
    h, w = img.shape[:2]
    if max(h, w) > max_dim:
        scale = max_dim / float(max(h, w))
        img = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return None
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def encode_bytes_to_data_uri(raw_bytes: bytes, mime_type: str = "image/jpeg") -> str:
    """Encode raw image bytes as a data URI, normalizing to a compact JPEG when possible."""
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    decoded = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if decoded is not None:
        compact = encode_bgr_to_data_uri(decoded)
        if compact:
            return compact
    return f"data:{mime_type};base64,{base64.b64encode(raw_bytes).decode('ascii')}"


def persist_captured_photo(
    image_bgr: Optional[np.ndarray] = None,
    raw_bytes: Optional[bytes] = None,
    upload_subdir: str = "intruders",
    public_subdir: str = "captured",
    filename: Optional[str] = None,
    prefix: str = "intruder",
    mime_type: str = "image/jpeg",
) -> Optional[str]:
    """
    Save an image to local disk when writable (dev/Docker), or return a compact
    JPEG data URI in stateless/serverless environments so photos persist in Postgres.
    """
    if not filename:
        ts_str = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        filename = f"{prefix}_{ts_str}_{uuid.uuid4().hex[:6]}.jpg"

    if not is_serverless_env():
        try:
            upload_path = os.path.join(settings.LOCAL_STORAGE_DIR, upload_subdir, filename)
            public_path = os.path.abspath(os.path.join(_REPO_ROOT, "public", "faces", public_subdir, filename))
            os.makedirs(os.path.dirname(upload_path), exist_ok=True)
            os.makedirs(os.path.dirname(public_path), exist_ok=True)
            if image_bgr is not None:
                cv2.imwrite(upload_path, image_bgr)
                cv2.imwrite(public_path, image_bgr)
                return f"/faces/{public_subdir}/{filename}"
            if raw_bytes is not None:
                with open(upload_path, "wb") as f:
                    f.write(raw_bytes)
                with open(public_path, "wb") as f:
                    f.write(raw_bytes)
                return f"/faces/{public_subdir}/{filename}"
        except OSError:
            pass

    if image_bgr is not None:
        return encode_bgr_to_data_uri(image_bgr)
    if raw_bytes is not None:
        return encode_bytes_to_data_uri(raw_bytes, mime_type=mime_type)
    return None
