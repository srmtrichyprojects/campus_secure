from typing import List, Optional, Dict, Any
from datetime import datetime, timezone
import re
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from app.models.audit_log import AuditLog
from app.models.student import Student, AccommodationHistory
from app.schemas.student import StudentCreate, StudentUpdate, AccommodationUpdateRequest


def get_student_by_id(db: Session, student_id: int) -> Optional[Student]:
    return db.query(Student).filter(Student.id == student_id).first()


def get_student_by_register_number(db: Session, register_number: str) -> Optional[Student]:
    return db.query(Student).filter(Student.register_number.ilike(register_number.strip())).first()


def search_students(
    db: Session,
    query: Optional[str] = None,
    department: Optional[str] = None,
    residence_type: Optional[str] = None,
    institution_id: Optional[int] = None,
    skip: int = 0,
    limit: int = 100,
) -> List[Student]:
    q = db.query(Student)
    if query:
        term = f"%{query.strip()}%"
        q = q.filter((Student.name.ilike(term)) | (Student.register_number.ilike(term)))
    if department and department != "All":
        q = q.filter(Student.department == department)
    if residence_type and residence_type != "All":
        q = q.filter(Student.residence_type == residence_type)
    if institution_id:
        q = q.filter(Student.institution_id == institution_id)
    return q.offset(skip).limit(limit).all()


def _normalize_residence_type(raw_type: Optional[str]) -> str:
    raw = (raw_type or "").strip().lower()
    if raw in ("hostel", "hosteller", "hosteler"):
        return "Hosteller"
    if raw == "pg":
        return "PG"
    if raw in ("dayscholar", "day scholar"):
        return "Day Scholar"
    raise ValueError("Invalid residence type. Must be Hosteller, PG, or Day Scholar.")


def _auto_batch_from_year(year_roman: Optional[str]) -> str:
    cleaned = re.sub(r"year", "", year_roman or "", flags=re.IGNORECASE).strip().upper()
    mapping = {
        "1": "2026-2030",
        "I": "2026-2030",
        "2": "2025-2029",
        "II": "2025-2029",
        "3": "2024-2028",
        "III": "2024-2028",
        "4": "2023-2027",
        "IV": "2023-2027",
    }
    return mapping.get(cleaned, "2026-2030")


def _clean_opt(val: Optional[str]) -> Optional[str]:
    if val is None:
        return None
    stripped = val.strip()
    return stripped if stripped else None


def _snapshot_student_accommodation(student: Student) -> Dict[str, Any]:
    prev_raw = (student.residence_type or "Hosteller").strip()
    prev_type = (
        "Hosteller"
        if prev_raw.lower() in ("hostel", "hosteller", "hosteler")
        else ("PG" if prev_raw.lower() == "pg" else "Day Scholar")
    )
    return {
        "residence_type": prev_type,
        "hostel_name": student.hostel_name,
        "hostel_block": student.hostel_block,
        "room_number": student.room_number,
        "hostel_address": student.hostel_address,
        "pg_name": student.pg_name,
        "pg_address": student.pg_address,
        "pg_contact": student.pg_contact,
        "distance_from_campus": student.distance_from_campus,
        "residential_address": student.residential_address,
        "contact_number": student.contact_number,
        "phone_number": getattr(student, "phone_number", None) or student.contact_number or getattr(student, "pg_contact", None) or None,
        "transportation_type": student.transportation_type,
        "bus_route": student.bus_route,
        "bus_boarding_point": student.bus_boarding_point,
        "vehicle_type": student.vehicle_type,
        "vehicle_number": student.vehicle_number,
        "transport_description": student.transport_description,
        "accommodation_notes": student.accommodation_notes,
    }


def _apply_residence_details(
    student: Student,
    norm_type: str,
    *,
    hostel_name: Optional[str] = None,
    hostel_block: Optional[str] = None,
    room_number: Optional[str] = None,
    hostel_address: Optional[str] = None,
    pg_name: Optional[str] = None,
    pg_address: Optional[str] = None,
    pg_contact: Optional[str] = None,
    distance_from_campus: Optional[str] = None,
    residential_address: Optional[str] = None,
    contact_number: Optional[str] = None,
    transportation_type: Optional[str] = None,
    bus_route: Optional[str] = None,
    bus_boarding_point: Optional[str] = None,
    vehicle_type: Optional[str] = None,
    vehicle_number: Optional[str] = None,
    transport_description: Optional[str] = None,
) -> None:
    student.residence_type = norm_type
    if norm_type == "Hosteller":
        student.hostel_name = _clean_opt(hostel_name)
        student.hostel_block = _clean_opt(hostel_block)
        student.room_number = _clean_opt(room_number)
        student.hostel_address = _clean_opt(hostel_address)
        student.pg_name = None
        student.pg_address = None
        student.pg_contact = None
        student.distance_from_campus = None
        if _clean_opt(residential_address) is not None:
            student.residential_address = _clean_opt(residential_address)
        student.transportation_type = None
        student.bus_route = None
        student.bus_boarding_point = None
        student.vehicle_type = None
        student.vehicle_number = None
        student.transport_description = None
    elif norm_type == "PG":
        student.pg_name = _clean_opt(pg_name)
        student.pg_address = _clean_opt(pg_address)
        student.pg_contact = _clean_opt(pg_contact)
        student.distance_from_campus = _clean_opt(distance_from_campus)
        student.hostel_name = None
        student.hostel_block = None
        student.room_number = None
        student.hostel_address = None
        if _clean_opt(residential_address) is not None:
            student.residential_address = _clean_opt(residential_address)
        student.transportation_type = None
        student.bus_route = None
        student.bus_boarding_point = None
        student.vehicle_type = None
        student.vehicle_number = None
        student.transport_description = None
    elif norm_type == "Day Scholar":
        student.hostel_name = None
        student.hostel_block = None
        student.room_number = None
        student.hostel_address = None
        student.pg_name = None
        student.pg_address = None
        student.pg_contact = None
        student.distance_from_campus = None

        student.residential_address = _clean_opt(residential_address)
        if _clean_opt(contact_number):
            student.contact_number = _clean_opt(contact_number)

        clean_transport = _clean_opt(transportation_type)
        clean_route = _clean_opt(bus_route)
        clean_boarding = _clean_opt(bus_boarding_point)
        clean_vtype = _clean_opt(vehicle_type)
        clean_vnum = _clean_opt(vehicle_number)
        clean_tdesc = _clean_opt(transport_description)

        if clean_transport:
            low_transport = clean_transport.lower()
            if low_transport in {"transport", "bus", "college bus", "college transport", "transporter", "shuttle"}:
                clean_transport = "Transport"
            elif low_transport in {"own vehicle", "self", "two wheeler", "four wheeler", "bike", "car"}:
                clean_transport = "Own Vehicle"
        else:
            if clean_route or clean_boarding:
                clean_transport = "Transport"
            elif clean_vnum or clean_vtype:
                clean_transport = "Own Vehicle"
            elif clean_tdesc:
                clean_transport = "Other"

        student.transportation_type = clean_transport
        if clean_transport == "Own Vehicle":
            student.vehicle_type = clean_vtype
            student.vehicle_number = clean_vnum
            student.bus_route = None
            student.bus_boarding_point = None
            student.transport_description = None
        elif clean_transport in {"College Bus", "Transport"}:
            student.bus_route = clean_route
            student.bus_boarding_point = clean_boarding
            student.vehicle_type = None
            student.vehicle_number = None
            student.transport_description = None
        elif clean_transport == "Other":
            student.transport_description = clean_tdesc
            student.bus_route = None
            student.bus_boarding_point = None
            student.vehicle_type = None
            student.vehicle_number = None
        else:
            student.bus_route = clean_route
            student.bus_boarding_point = clean_boarding
            student.vehicle_type = clean_vtype
            student.vehicle_number = clean_vnum
            student.transport_description = clean_tdesc


def create_student(db: Session, student_in: StudentCreate) -> Student:
    from app.core.institutions import resolve_institution_id
    from app.services.face_enrollment_service import enroll_student_biometrics

    payload = student_in.model_dump()
    if payload.get("register_number"):
        payload["register_number"] = payload["register_number"].strip().upper()
    if not payload.get("institution_id"):
        payload["institution_id"] = resolve_institution_id(None, default_id=1)

    norm_type = _normalize_residence_type(payload.get("residence_type") or "Hosteller")
    student = Student(**payload)
    _apply_residence_details(
        student,
        norm_type,
        hostel_name=payload.get("hostel_name"),
        hostel_block=payload.get("hostel_block"),
        room_number=payload.get("room_number"),
        hostel_address=payload.get("hostel_address"),
        pg_name=payload.get("pg_name"),
        pg_address=payload.get("pg_address"),
        pg_contact=payload.get("pg_contact"),
        distance_from_campus=payload.get("distance_from_campus"),
        residential_address=payload.get("residential_address") or payload.get("local_address"),
        contact_number=payload.get("contact_number") or payload.get("phone_number"),
        transportation_type=payload.get("transportation_type"),
        bus_route=payload.get("bus_route"),
        bus_boarding_point=payload.get("bus_boarding_point"),
        vehicle_type=payload.get("vehicle_type"),
        vehicle_number=payload.get("vehicle_number"),
        transport_description=payload.get("transport_description"),
    )

    strict_face_check = bool(student.photo_url and student.photo_url.strip())
    enroll_student_biometrics(db, student, photo_input=student.photo_url, strict=strict_face_check)

    db.add(student)
    db.commit()
    db.refresh(student)
    return student


def get_student_accommodation(db: Session, register_number: str) -> Optional[Dict[str, Any]]:
    student = get_student_by_register_number(db, register_number)
    if not student:
        return None

    # Retrieve accommodation history
    histories = (
        db.query(AccommodationHistory)
        .filter(AccommodationHistory.student_id == student.id)
        .order_by(AccommodationHistory.id.desc())
        .all()
    )

    norm_type = student.residence_type or "Hosteller"
    if norm_type.lower() == "hostel":
        norm_type = "Hosteller"

    return {
        "register_number": student.register_number,
        "name": student.name,
        "department": student.department,
        "year_roman": student.year_roman or "II Year",
        "batch": student.batch or "2023–2028",
        "program": f"{student.department} · {student.year_roman or 'II Year'}",
        "photo_url": student.photo_url,
        "residence_type": norm_type,
        "hostel_name": student.hostel_name,
        "hostel_block": student.hostel_block,
        "room_number": student.room_number,
        "hostel_address": student.hostel_address,
        "pg_name": student.pg_name,
        "pg_address": student.pg_address,
        "pg_contact": student.pg_contact,
        "distance_from_campus": student.distance_from_campus,
        "residential_address": student.residential_address,
        "contact_number": student.contact_number,
        "phone_number": getattr(student, "phone_number", None) or student.contact_number or getattr(student, "pg_contact", None) or None,
        "transportation_type": student.transportation_type,
        "bus_route": student.bus_route,
        "bus_boarding_point": student.bus_boarding_point,
        "vehicle_type": student.vehicle_type,
        "vehicle_number": student.vehicle_number,
        "transport_description": student.transport_description,
        "accommodation_notes": student.accommodation_notes,
        "residence_updated_at": student.residence_updated_at,
        "residence_updated_by": student.residence_updated_by,
        "history": histories,
    }


def update_student_accommodation(
    db: Session,
    register_number: str,
    data: AccommodationUpdateRequest,
) -> Dict[str, Any]:
    student = get_student_by_register_number(db, register_number)
    if not student:
        raise ValueError(f"Student with register number {register_number} not found.")

    norm_type = _normalize_residence_type(data.residence_type)

    if norm_type == "Hosteller":
        if not data.hostel_name or not data.hostel_name.strip():
            raise ValueError("Hostel name is required.")
        if not data.room_number or not data.room_number.strip():
            raise ValueError("Room number is required.")
    elif norm_type == "PG":
        if not data.pg_name or not data.pg_name.strip():
            raise ValueError("PG name is required.")
        if not data.pg_address or not data.pg_address.strip():
            raise ValueError("Complete PG address is required.")
        if not data.pg_contact or not data.pg_contact.strip():
            raise ValueError("Contact number is required.")
        clean_phone = re.sub(r"[\s\-]", "", data.pg_contact.strip())
        if not (
            re.match(r"^(?:\+?91)?[6-9]\d{9}$", clean_phone)
            or re.match(r"^\+?[1-9]\d{9,14}$", clean_phone)
        ):
            raise ValueError("Please enter a valid 10-digit mobile or international contact number.")
    elif norm_type == "Day Scholar":
        if not data.residential_address or not data.residential_address.strip():
            raise ValueError("Complete residential address is required.")
        if not data.contact_number or not data.contact_number.strip():
            raise ValueError("Contact number is required.")
        clean_phone = re.sub(r"[\s\-]", "", data.contact_number.strip())
        if not (
            re.match(r"^(?:\+?91)?[6-9]\d{9}$", clean_phone)
            or re.match(r"^\+?[1-9]\d{9,14}$", clean_phone)
        ):
            raise ValueError("Please enter a valid 10-digit mobile or international contact number.")
        if not data.transportation_type or not data.transportation_type.strip():
            raise ValueError("Transportation type is required.")

    previous_details = _snapshot_student_accommodation(student)
    prev_type = previous_details["residence_type"]

    now_utc = datetime.now(timezone.utc)
    effective_date = data.effective_date or datetime.now().strftime("%d-%m-%Y")
    updated_by = data.updated_by or "Institute Manager"

    _apply_residence_details(
        student,
        norm_type,
        hostel_name=data.hostel_name,
        hostel_block=data.hostel_block,
        room_number=data.room_number,
        hostel_address=data.hostel_address,
        pg_name=data.pg_name,
        pg_address=data.pg_address,
        pg_contact=data.pg_contact,
        distance_from_campus=data.distance_from_campus,
        residential_address=data.residential_address,
        contact_number=data.contact_number,
        transportation_type=data.transportation_type,
        bus_route=data.bus_route,
        bus_boarding_point=data.bus_boarding_point,
        vehicle_type=data.vehicle_type,
        vehicle_number=data.vehicle_number,
        transport_description=data.transport_description,
    )
    if data.notes:
        student.accommodation_notes = data.notes.strip()

    student.residence_updated_at = now_utc
    student.residence_updated_by = updated_by

    new_details = _snapshot_student_accommodation(student)
    history_record = AccommodationHistory(
        student_id=student.id,
        register_number=student.register_number,
        previous_residence_type=prev_type,
        previous_details=previous_details,
        new_residence_type=norm_type,
        new_details=new_details,
        effective_date=effective_date,
        updated_by=updated_by,
        updated_timestamp=now_utc,
    )
    db.add(history_record)
    db.commit()
    db.refresh(student)

    return get_student_accommodation(db, register_number)


def update_student_record(
    db: Session,
    register_number: str,
    data: StudentUpdate,
) -> Optional[Student]:
    """Update general student profile fields and/or accommodation details from Manager/Admin portals."""
    student = get_student_by_register_number(db, register_number)
    if not student:
        return None

    previous_details = _snapshot_student_accommodation(student)
    prev_type = previous_details["residence_type"]

    update_dict = data.model_dump(exclude_unset=True)
    updated_by = update_dict.pop("updated_by", None) or "Institute Manager"

    scalar_fields = (
        "name",
        "initials",
        "date_of_birth",
        "department",
        "year_roman",
        "batch",
        "institution_id",
        "photo_url",
        "local_address",
        "permanent_address",
        "contact_number",
        "phone_number",
        "accommodation_notes",
        "is_active",
    )
    for field in scalar_fields:
        if field in update_dict:
            val = update_dict[field]
            if isinstance(val, str):
                val = val.strip() or None
            if field in ("name", "department", "batch", "year_roman") and val is None:
                continue
            setattr(student, field, val)

    if "name" in update_dict and "initials" not in update_dict and student.name:
        parts = [p[0] for p in student.name.split() if p]
        if parts:
            student.initials = "".join(parts).upper()[:4]

    if "photo_url" in update_dict and update_dict["photo_url"]:
        from app.services.face_enrollment_service import enroll_student_biometrics
        strict_face_check = str(update_dict["photo_url"]).strip().startswith("data:")
        enroll_student_biometrics(db, student, photo_input=update_dict["photo_url"], strict=strict_face_check)

    accomm_keys = {
        "residence_type",
        "hostel_name",
        "hostel_block",
        "room_number",
        "hostel_address",
        "pg_name",
        "pg_address",
        "pg_contact",
        "distance_from_campus",
        "residential_address",
        "transportation_type",
        "bus_route",
        "bus_boarding_point",
        "vehicle_type",
        "vehicle_number",
        "transport_description",
    }
    if any(k in update_dict for k in accomm_keys):
        norm_type = (
            _normalize_residence_type(update_dict["residence_type"])
            if update_dict.get("residence_type")
            else prev_type
        )
        _apply_residence_details(
            student,
            norm_type,
            hostel_name=update_dict.get("hostel_name", student.hostel_name),
            hostel_block=update_dict.get("hostel_block", student.hostel_block),
            room_number=update_dict.get("room_number", student.room_number),
            hostel_address=update_dict.get("hostel_address", student.hostel_address),
            pg_name=update_dict.get("pg_name", student.pg_name),
            pg_address=update_dict.get("pg_address", student.pg_address),
            pg_contact=update_dict.get("pg_contact", student.pg_contact),
            distance_from_campus=update_dict.get("distance_from_campus", student.distance_from_campus),
            residential_address=update_dict.get("residential_address", student.residential_address or student.local_address),
            contact_number=update_dict.get("contact_number", student.contact_number or student.phone_number),
            transportation_type=update_dict.get("transportation_type", student.transportation_type),
            bus_route=update_dict.get("bus_route", student.bus_route),
            bus_boarding_point=update_dict.get("bus_boarding_point", student.bus_boarding_point),
            vehicle_type=update_dict.get("vehicle_type", student.vehicle_type),
            vehicle_number=update_dict.get("vehicle_number", student.vehicle_number),
            transport_description=update_dict.get("transport_description", student.transport_description),
        )

        now_utc = datetime.now(timezone.utc)
        student.residence_updated_at = now_utc
        student.residence_updated_by = updated_by
        new_details = _snapshot_student_accommodation(student)
        if new_details != previous_details:
            db.add(
                AccommodationHistory(
                    student_id=student.id,
                    register_number=student.register_number,
                    previous_residence_type=prev_type,
                    previous_details=previous_details,
                    new_residence_type=norm_type,
                    new_details=new_details,
                    effective_date=datetime.now().strftime("%d-%m-%Y"),
                    updated_by=updated_by,
                    updated_timestamp=now_utc,
                )
            )

    db.commit()
    db.refresh(student)
    return student


def _utc_aware(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _serialize_bulk_history_student(
    student: Student,
    *,
    imported_at: Optional[datetime] = None,
    imported_by: Optional[str] = None,
    include_large_photo: bool = True,
) -> Dict[str, Any]:
    from app.core.institutions import get_institution_name_by_id

    inst_name = (
        get_institution_name_by_id(student.institution_id)
        if getattr(student, "institution_id", None) is not None
        else None
    )
    raw_photo = getattr(student, "photo_url", None)
    photo_val = raw_photo
    if not include_large_photo and raw_photo and len(str(raw_photo)) > 2048:
        # Large data URIs live on the Student row and are hydrated on read.
        photo_val = None
    return {
        "register_number": student.register_number,
        "name": student.name,
        "initials": student.initials,
        "department": student.department or "General",
        "year_roman": student.year_roman,
        "batch": student.batch,
        "institution_id": student.institution_id,
        "institution_name": inst_name,
        "residence_type": student.residence_type,
        "hostel_name": student.hostel_name,
        "room_number": student.room_number,
        "transportation_type": student.transportation_type,
        "bus_route": student.bus_route,
        "bus_boarding_point": student.bus_boarding_point,
        "residential_address": student.residential_address,
        "photo_url": photo_val,
        "imported_at": (imported_at or getattr(student, "residence_updated_at", None) or getattr(student, "created_at", None)),
        "imported_by": imported_by or getattr(student, "residence_updated_by", None),
    }


def _record_bulk_import_audit_log(
    db: Session,
    *,
    enrolled_students: List[Student],
    created_count: int,
    updated_count: int,
    trained_count: int,
    failed_count: int,
    updated_by: str,
    actor_username: Optional[str],
    actor_role: str,
    file_name: Optional[str],
    comments: Optional[str],
    import_batch_id: Optional[str],
) -> None:
    """Persist bulk import metadata & student snapshots in audit_logs, merging chunked batches."""
    if not enrolled_students:
        return

    now_utc = datetime.now(timezone.utc)
    clean_file = (file_name or "").strip() or "students.xlsx"
    batch_key = (import_batch_id or "").strip() or f"BULK-{int(now_utc.timestamp() * 1000)}"
    clean_comments = (comments or "").strip() or "NA"
    if clean_comments.lower().startswith("bulk spreadsheet import (") and clean_comments.endswith("and biometric face enrollment."):
        clean_comments = "NA"

    new_snapshots = [
        _serialize_bulk_history_student(
            st,
            imported_at=now_utc,
            imported_by=updated_by,
            include_large_photo=False,
        )
        for st in enrolled_students
    ]
    for snap in new_snapshots:
        if isinstance(snap.get("imported_at"), datetime):
            snap["imported_at"] = snap["imported_at"].isoformat()

    existing_log = (
        db.query(AuditLog)
        .filter(
            AuditLog.target_type == "StudentBulkImport",
            AuditLog.target_id == batch_key,
        )
        .order_by(desc(AuditLog.id))
        .first()
    )

    if existing_log:
        details = dict(existing_log.details or {})
        merged_students: List[Dict[str, Any]] = []
        seen_regs = set()
        for entry in list(details.get("students") or []) + new_snapshots:
            reg = str(entry.get("register_number") or "").strip().upper()
            if not reg or reg in seen_regs:
                continue
            seen_regs.add(reg)
            merged_students.append(entry)

        inst_names = {
            str(s.get("institution_name")).strip()
            for s in merged_students
            if s.get("institution_name")
        }
        institution_label = next(iter(inst_names)) if len(inst_names) == 1 else "All Institutions"

        prev_created = int(details.get("created_count") or 0) + created_count
        prev_updated = int(details.get("updated_count") or 0) + updated_count
        prev_trained = int(details.get("trained_count") or 0) + trained_count
        prev_failed = int(details.get("failed_count") or 0) + failed_count

        details.update(
            {
                "batch_id": batch_key,
                "file_name": details.get("file_name") or clean_file,
                "institution": institution_label,
                "imported_by": details.get("imported_by") or updated_by,
                "imported_role": details.get("imported_role") or actor_role,
                "comments": (
                    details.get("comments")
                    if details.get("comments")
                    and not (
                        str(details.get("comments")).lower().startswith("bulk spreadsheet import (")
                        and str(details.get("comments")).endswith("and biometric face enrollment.")
                    )
                    else clean_comments
                ),
                "created_count": prev_created,
                "updated_count": prev_updated,
                "trained_count": prev_trained,
                "failed_count": prev_failed,
                "student_count": len(merged_students),
                "action_details": f"Imported {len(merged_students)} student{'s' if len(merged_students) != 1 else ''}",
                "students": merged_students,
            }
        )
        existing_log.details = details
        flag_modified(existing_log, "details")
        db.commit()
        return

    inst_names = {
        str(s.get("institution_name")).strip()
        for s in new_snapshots
        if s.get("institution_name")
    }
    institution_label = next(iter(inst_names)) if len(inst_names) == 1 else "All Institutions"
    audit_entry = AuditLog(
        actor_username=(actor_username or updated_by or "admin").strip(),
        actor_role=actor_role or "Super admin",
        action="Bulk Students Imported",
        target_type="StudentBulkImport",
        target_id=batch_key,
        details={
            "batch_id": batch_key,
            "file_name": clean_file,
            "institution": institution_label,
            "imported_by": updated_by,
            "imported_role": actor_role or "Super admin",
            "comments": clean_comments,
            "created_count": created_count,
            "updated_count": updated_count,
            "trained_count": trained_count,
            "failed_count": failed_count,
            "student_count": len(new_snapshots),
            "action_details": f"Imported {len(new_snapshots)} student{'s' if len(new_snapshots) != 1 else ''}",
            "students": new_snapshots,
        },
        timestamp=now_utc,
    )
    db.add(audit_entry)
    db.commit()


def bulk_import_students_with_training(
    db: Session,
    records: List[Any],
    *,
    upsert_existing: bool = True,
    updated_by: str = "A. Balaji",
    file_name: Optional[str] = None,
    comments: Optional[str] = None,
    import_batch_id: Optional[str] = None,
    actor_username: Optional[str] = None,
    actor_role: str = "Super admin",
) -> Dict[str, Any]:
    """
    Create or update students in bulk and train YuNet/SFace face embeddings strictly
    from each student's photo_url / embedded image so live recognition predicts them immediately.
    """
    from app.core.institutions import resolve_institution_id
    from app.services.face_enrollment_service import enroll_student_biometrics

    created_count = 0
    updated_count = 0
    trained_count = 0
    enrolled_students: List[Student] = []
    errors: List[Dict[str, Any]] = []

    for item in records:
        raw_reg = (getattr(item, "register_number", None) or "").strip().upper()
        raw_name = (getattr(item, "name", None) or "").strip()
        if not raw_reg or not raw_name:
            errors.append(
                {
                    "register_number": raw_reg or "(missing)",
                    "name": raw_name or None,
                    "error": "Register number and name are required.",
                }
            )
            continue

        try:
            inst_name = getattr(item, "institution", None)
            inst_id = getattr(item, "institution_id", None) or resolve_institution_id(inst_name, default_id=1)
            norm_type = _normalize_residence_type(getattr(item, "residence_type", None) or "Day Scholar")
            existing = get_student_by_register_number(db, raw_reg)

            if existing and not upsert_existing:
                errors.append(
                    {
                        "register_number": raw_reg,
                        "name": raw_name,
                        "error": f"Student {raw_reg} already exists.",
                    }
                )
                continue

            photo_input = getattr(item, "photo_url", None)
            if not photo_input or not str(photo_input).strip():
                raise ValueError("Missing photo URL or image for biometric model training.")

            if existing:
                student = existing
                student.name = raw_name
                if getattr(item, "initials", None):
                    student.initials = str(item.initials).strip()
                student.department = (getattr(item, "department", None) or student.department or "General").strip()
                student.year_roman = (getattr(item, "year_roman", None) or student.year_roman or "I").strip()
                student.batch = (getattr(item, "batch", None) or "").strip() or _auto_batch_from_year(student.year_roman)
                student.institution_id = inst_id
                if getattr(item, "local_address", None):
                    student.local_address = item.local_address
                if getattr(item, "permanent_address", None):
                    student.permanent_address = item.permanent_address
                if getattr(item, "contact_number", None):
                    student.contact_number = item.contact_number
                if getattr(item, "phone_number", None):
                    student.phone_number = item.phone_number
            else:
                initials = getattr(item, "initials", None)
                if not initials:
                    parts = [p[0] for p in raw_name.split() if p]
                    initials = "".join(parts).upper()[:2] or "ST"
                student = Student(
                    register_number=raw_reg,
                    name=raw_name,
                    initials=initials,
                    date_of_birth=getattr(item, "date_of_birth", None),
                    department=(getattr(item, "department", None) or "General").strip(),
                    year_roman=(getattr(item, "year_roman", None) or "I").strip(),
                    batch=(getattr(item, "batch", None) or "").strip() or _auto_batch_from_year(getattr(item, "year_roman", None)),
                    institution_id=inst_id,
                    local_address=getattr(item, "local_address", None),
                    permanent_address=getattr(item, "permanent_address", None),
                    contact_number=getattr(item, "contact_number", None),
                    phone_number=getattr(item, "phone_number", None) or getattr(item, "contact_number", None),
                    photo_url=str(photo_input).strip(),
                    is_active=True,
                )

            _apply_residence_details(
                student,
                norm_type,
                hostel_name=getattr(item, "hostel_name", None),
                hostel_block=getattr(item, "hostel_block", None),
                room_number=getattr(item, "room_number", None),
                hostel_address=getattr(item, "hostel_address", None),
                pg_name=getattr(item, "pg_name", None),
                pg_address=getattr(item, "pg_address", None),
                pg_contact=getattr(item, "pg_contact", None),
                distance_from_campus=getattr(item, "distance_from_campus", None),
                residential_address=getattr(item, "residential_address", None) or getattr(item, "local_address", None),
                contact_number=getattr(item, "contact_number", None) or getattr(item, "phone_number", None),
                transportation_type=getattr(item, "transportation_type", None),
                bus_route=getattr(item, "bus_route", None),
                bus_boarding_point=getattr(item, "bus_boarding_point", None),
                vehicle_type=getattr(item, "vehicle_type", None),
                vehicle_number=getattr(item, "vehicle_number", None),
                transport_description=getattr(item, "transport_description", None),
            )
            student.residence_updated_at = datetime.now(timezone.utc)
            student.residence_updated_by = updated_by

            trained = enroll_student_biometrics(
                db,
                student,
                photo_input=str(photo_input).strip(),
                strict=True,
            )
            if not trained:
                raise ValueError("Could not extract face embedding from student image.")

            if not existing:
                db.add(student)
            db.commit()
            db.refresh(student)

            if existing:
                updated_count += 1
            else:
                created_count += 1
            trained_count += 1
            enrolled_students.append(student)
        except Exception as exc:
            db.rollback()
            errors.append(
                {
                    "register_number": raw_reg,
                    "name": raw_name,
                    "error": str(exc),
                }
            )

    try:
        _record_bulk_import_audit_log(
            db,
            enrolled_students=enrolled_students,
            created_count=created_count,
            updated_count=updated_count,
            trained_count=trained_count,
            failed_count=len(errors),
            updated_by=updated_by,
            actor_username=actor_username,
            actor_role=actor_role,
            file_name=file_name,
            comments=comments,
            import_batch_id=import_batch_id,
        )
    except Exception:
        db.rollback()

    return {
        "created_count": created_count,
        "updated_count": updated_count,
        "trained_count": trained_count,
        "failed_count": len(errors),
        "enrolled_students": enrolled_students,
        "errors": errors,
    }


def get_bulk_import_history(db: Session, limit: int = 100) -> List[Dict[str, Any]]:
    """Return bulk student import batch history backed by audit_logs and enrolled students."""
    all_students = db.query(Student).filter(Student.is_active.is_(True)).order_by(desc(Student.id)).all()
    students_by_reg: Dict[str, Student] = {
        (s.register_number or "").strip().upper(): s
        for s in all_students
        if (s.register_number or "").strip()
    }

    logs = (
        db.query(AuditLog)
        .filter(
            or_(
                AuditLog.target_type == "StudentBulkImport",
                AuditLog.action == "Bulk Students Imported",
            )
        )
        .order_by(desc(AuditLog.id))
        .limit(limit)
        .all()
    )

    batches: List[Dict[str, Any]] = []
    covered_regs = set()

    for log in logs:
        d = log.details or {}
        batch_dt = _utc_aware(log.timestamp)
        imported_by = str(d.get("imported_by") or log.actor_username or "Super admin").strip()
        batch_students: List[Dict[str, Any]] = []

        for raw_entry in d.get("students") or []:
            reg = str(raw_entry.get("register_number") or "").strip().upper()
            if not reg:
                continue
            covered_regs.add(reg)
            live_st = students_by_reg.get(reg)
            if live_st is not None:
                entry = _serialize_bulk_history_student(
                    live_st,
                    imported_at=batch_dt,
                    imported_by=imported_by,
                    include_large_photo=True,
                )
            else:
                entry = {
                    "register_number": reg,
                    "name": str(raw_entry.get("name") or reg),
                    "initials": raw_entry.get("initials"),
                    "department": str(raw_entry.get("department") or "General"),
                    "year_roman": raw_entry.get("year_roman"),
                    "batch": raw_entry.get("batch"),
                    "institution_id": raw_entry.get("institution_id"),
                    "institution_name": raw_entry.get("institution_name"),
                    "residence_type": raw_entry.get("residence_type"),
                    "hostel_name": raw_entry.get("hostel_name"),
                    "room_number": raw_entry.get("room_number"),
                    "transportation_type": raw_entry.get("transportation_type"),
                    "bus_route": raw_entry.get("bus_route"),
                    "bus_boarding_point": raw_entry.get("bus_boarding_point"),
                    "residential_address": raw_entry.get("residential_address"),
                    "photo_url": raw_entry.get("photo_url"),
                    "imported_at": batch_dt,
                    "imported_by": imported_by,
                }
            batch_students.append(entry)

        inst_names = {
            str(s.get("institution_name")).strip()
            for s in batch_students
            if s.get("institution_name")
        }
        default_inst = next(iter(inst_names)) if len(inst_names) == 1 else "All Institutions"

        raw_comment = str(d.get("comments") or "").strip()
        if (
            not raw_comment
            or raw_comment in ("—", "-")
            or (
                raw_comment.lower().startswith("bulk spreadsheet import (")
                and raw_comment.endswith("and biometric face enrollment.")
            )
        ):
            raw_comment = "NA"

        batches.append(
            {
                "id": f"AUD-BULK-{log.id}",
                "batch_id": str(d.get("batch_id") or log.target_id or f"BULK-{log.id}"),
                "file_name": str(d.get("file_name") or "Spreadsheet Import"),
                "institution": str(d.get("institution") or default_inst),
                "imported_by": imported_by,
                "imported_role": str(d.get("imported_role") or log.actor_role or "Super admin"),
                "comments": raw_comment,
                "created_count": int(d.get("created_count") or len(batch_students)),
                "updated_count": int(d.get("updated_count") or 0),
                "trained_count": int(d.get("trained_count") or len(batch_students)),
                "failed_count": int(d.get("failed_count") or 0),
                "student_count": len(batch_students),
                "imported_at": batch_dt,
                "students": batch_students,
            }
        )

    # Group any pre-existing DB students imported prior to audit log tracking cleanly by date/actor
    uncovered = [
        st for st in all_students
        if (st.register_number or "").strip().upper() not in covered_regs
    ]
    if uncovered:
        grouped: Dict[tuple, List[Student]] = {}
        for st in uncovered:
            ts = _utc_aware(st.residence_updated_at or st.created_at)
            actor = (st.residence_updated_by or "Super admin").strip()
            key = (ts.strftime("%Y-%m-%d"), actor)
            grouped.setdefault(key, []).append(st)

        for idx, ((day_key, actor), group_students) in enumerate(grouped.items(), start=1):
            newest_dt = max(_utc_aware(s.residence_updated_at or s.created_at) for s in group_students)
            serialized_group = [
                _serialize_bulk_history_student(
                    s,
                    imported_at=_utc_aware(s.residence_updated_at or s.created_at),
                    imported_by=actor,
                    include_large_photo=True,
                )
                for s in group_students
            ]
            inst_names = {
                str(s.get("institution_name")).strip()
                for s in serialized_group
                if s.get("institution_name")
            }
            inst_label = next(iter(inst_names)) if len(inst_names) == 1 else "All Institutions"
            batches.append(
                {
                    "id": f"DB-IMPORT-{day_key}-{idx}",
                    "batch_id": f"DB-IMPORT-{day_key}-{idx}",
                    "file_name": "Enrolled Student Batch (Database)",
                    "institution": inst_label,
                    "imported_by": actor,
                    "imported_role": "Super admin",
                    "comments": "NA",
                    "created_count": len(serialized_group),
                    "updated_count": 0,
                    "trained_count": len(serialized_group),
                    "failed_count": 0,
                    "student_count": len(serialized_group),
                    "imported_at": newest_dt,
                    "students": serialized_group,
                }
            )

    batches.sort(key=lambda b: _utc_aware(b["imported_at"]), reverse=True)
    return batches

