import json
import os
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models.biometric import BiometricTemplate
from app.models.student import Student


def _starter_file_path() -> str:
    return os.path.abspath(
        os.path.join(os.path.dirname(__file__), "../core/starter_students.json")
    )


def seed_starter_students_if_empty(db: Session) -> int:
    """Populate starter enrolled students and biometric templates when students table is empty."""
    if db.query(Student.id).count() > 0:
        return 0

    path = _starter_file_path()
    if not os.path.exists(path):
        return 0

    with open(path, "r", encoding="utf-8") as f:
        records = json.load(f)
    if not isinstance(records, list) or not records:
        return 0

    created = 0
    for item in records:
        if not isinstance(item, dict):
            continue
        reg = str(item.get("register_number") or "").strip().upper()
        name = str(item.get("name") or "").strip()
        if not reg or not name:
            continue

        tpl_info = item.get("biometric_template") if isinstance(item.get("biometric_template"), dict) else None
        student_fields = {k: v for k, v in item.items() if k != "biometric_template"}
        student_fields["register_number"] = reg
        student_fields["is_active"] = bool(student_fields.get("is_active", True))

        db.add(Student(**student_fields))

        emb_data = (tpl_info or {}).get("embedding_data") or item.get("face_embedding")
        if emb_data:
            existing_bt = (
                db.query(BiometricTemplate)
                .filter(BiometricTemplate.person_identifier == reg)
                .first()
            )
            if not existing_bt:
                db.add(
                    BiometricTemplate(
                        person_type=(tpl_info or {}).get("person_type") or "student",
                        person_identifier=reg,
                        embedding_data=emb_data if isinstance(emb_data, str) else json.dumps(emb_data),
                        model_version=(tpl_info or {}).get("model_version") or "sface-yunet-v1",
                        is_active=True,
                        enrolled_at=datetime.now(timezone.utc),
                    )
                )
        created += 1

    if created > 0:
        db.commit()
        print(f"[Seed] Loaded {created} starter student(s) from starter_students.json.")
    return created
