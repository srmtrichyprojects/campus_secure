import base64
import io
from typing import Dict, List, Optional
from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.schemas.student import (
    StudentOut,
    StudentCreate,
    StudentUpdate,
    StudentBulkImportRequest,
    StudentBulkImportResponse,
    BulkImportHistoryBatchOut,
    AccommodationUpdateRequest,
    StudentAccommodationOut,
)
from app.services.student_service import (
    get_student_by_register_number,
    search_students,
    create_student,
    update_student_record,
    bulk_import_students_with_training,
    get_bulk_import_history,
    get_student_accommodation,
    update_student_accommodation,
)
from app.api.deps import get_current_user
from app.api.v1.admin_settings import (
    DEFAULT_MANAGER_EDIT_PERMISSIONS,
    KEY_MANAGER_PERMISSIONS,
    get_permission_config,
)
from app.models.user import User

router = APIRouter(prefix="/students", tags=["Students"])

MAX_EXCEL_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB cap


def _forbid_cso(current_user: Optional[User]) -> None:
    if current_user and current_user.role == "cso":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CSO cannot access student data.",
        )


def _ensure_student_write_role(current_user: User) -> None:
    _forbid_cso(current_user)
    if current_user.role not in ("admin", "manager", "welfare", "students", "supervisor"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not permitted to modify student records.",
        )


@router.get("/", response_model=List[StudentOut])
def list_students_endpoint(
    query: Optional[str] = Query(None),
    department: Optional[str] = Query(None),
    residence_type: Optional[str] = Query(None),
    institution_id: Optional[int] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _forbid_cso(current_user)
    scoped_inst_id = institution_id
    if current_user.role == "manager" and current_user.institution_id:
        scoped_inst_id = int(current_user.institution_id)
    return search_students(
        db,
        query=query,
        department=department,
        residence_type=residence_type,
        institution_id=scoped_inst_id,
        skip=skip,
        limit=limit,
    )


@router.get("/accommodation/{register_number}", response_model=StudentAccommodationOut)
def get_accommodation_endpoint(
    register_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _forbid_cso(current_user)
    res = get_student_accommodation(db, register_number)
    if not res:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Student with register number '{register_number}' not found.",
        )
    return res


@router.put("/accommodation/{register_number}", response_model=StudentAccommodationOut)
@router.post("/accommodation/{register_number}", response_model=StudentAccommodationOut)
def update_accommodation_endpoint(
    register_number: str,
    payload: AccommodationUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _ensure_student_write_role(current_user)
    try:
        updated_by = payload.updated_by
        if current_user and current_user.full_name:
            updated_by = current_user.full_name
        elif not updated_by:
            updated_by = "Institute Manager"
        payload.updated_by = updated_by
        return update_student_accommodation(db, register_number, payload)
    except ValueError as ve:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update student accommodation details.",
        )


@router.post("/bulk-import", response_model=StudentBulkImportResponse)
def bulk_import_students_endpoint(
    payload: StudentBulkImportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _forbid_cso(current_user)
    if current_user.role not in ("admin", "manager", "welfare", "students"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not permitted to bulk import students.")
    actor_name = (current_user.full_name or payload.updated_by or "A. Balaji").strip()
    actor_username = current_user.username if current_user else actor_name
    actor_role = "Super admin" if (not current_user or current_user.role == "admin") else current_user.role
    return bulk_import_students_with_training(
        db,
        payload.records,
        upsert_existing=payload.upsert_existing,
        updated_by=actor_name,
        file_name=payload.file_name,
        comments=payload.comments,
        import_batch_id=payload.import_batch_id,
        actor_username=actor_username,
        actor_role=actor_role,
    )


@router.get("/bulk-import-history", response_model=List[BulkImportHistoryBatchOut])
def get_bulk_import_history_endpoint(
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _forbid_cso(current_user)
    if current_user.role in ("security", "staff"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not permitted to view bulk import history.")
    return get_bulk_import_history(db, limit=limit)


@router.post("/extract-excel-photos")
async def extract_excel_embedded_photos(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    """Extract embedded images anchored in Excel rows (0-based Excel row index -> data URI)."""
    _forbid_cso(current_user)
    if current_user.role not in ("admin", "manager", "welfare", "students"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not permitted to process student Excel files.")
    if not (file.filename or "").lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please upload a valid .xlsx workbook.")

    content = await file.read(MAX_EXCEL_UPLOAD_BYTES + 1)
    if len(content) > MAX_EXCEL_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Workbook exceeds 15 MB limit.")

    row_images: Dict[int, str] = {}
    try:
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
        ws = wb.active
        for img in getattr(ws, "_images", []):
            try:
                anchor = getattr(img, "anchor", None)
                from_marker = getattr(anchor, "_from", None)
                if from_marker is None:
                    continue
                row_idx_zero_based = int(from_marker.row)
                raw_bytes = img._data()
                if not raw_bytes:
                    continue
                mime = "image/png"
                img_fmt = (getattr(img, "format", None) or "").lower()
                if img_fmt in ("jpg", "jpeg"):
                    mime = "image/jpeg"
                elif img_fmt == "webp":
                    mime = "image/webp"
                b64 = base64.b64encode(raw_bytes).decode("ascii")
                row_images[row_idx_zero_based] = f"data:{mime};base64,{b64}"
            except Exception:
                continue
    except Exception:
        pass
    return {"row_images": row_images}


@router.get("/by-register/{register_number}", response_model=StudentOut)
def get_student_by_register_endpoint(
    register_number: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _forbid_cso(current_user)
    student = get_student_by_register_number(db, register_number)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    return student


@router.post("/", response_model=StudentOut)
def create_student_endpoint(
    student_in: StudentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _forbid_cso(current_user)
    if current_user.role not in ("admin", "manager", "welfare", "students"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not permitted to enroll students.")
    if current_user.role == "manager" and current_user.institution_id and not student_in.institution_id:
        student_in.institution_id = int(current_user.institution_id)
    existing = get_student_by_register_number(db, student_in.register_number)
    if existing:
        raise HTTPException(status_code=400, detail="Student register number already exists.")
    try:
        return create_student(db, student_in)
    except ValueError as ve:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))


@router.put("/{register_number}", response_model=StudentOut)
@router.patch("/{register_number}", response_model=StudentOut)
def update_student_endpoint(
    register_number: str,
    payload: StudentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _forbid_cso(current_user)
    if current_user.role not in ("admin", "manager", "welfare", "students"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not permitted to update student records.")
    if current_user.role == "manager":
        perm_cfg, _ = get_permission_config(db, KEY_MANAGER_PERMISSIONS, DEFAULT_MANAGER_EDIT_PERMISSIONS)
        existing_student = get_student_by_register_number(db, register_number)
        if not existing_student:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found.")

        def _norm_cmp(key: str, val: Optional[str]) -> str:
            s = (val or "").strip()
            if key == "residence_type" and s.lower() in ("hostel", "hosteller", "hosteler"):
                return "Hosteller"
            if key == "residence_type" and s.lower() in ("day scholar", "dayscholar"):
                return "Day Scholar"
            return s

        perm_to_field = (
            ("name", "name", "Student Name"),
            ("department", "department", "Department"),
            ("year", "year_roman", "Year of Study"),
            ("batch", "batch", "Batch"),
            ("accommodationType", "residence_type", "Accommodation Type"),
            ("hostelName", "hostel_name", "Hostel Name"),
            ("roomNumber", "room_number", "Room Number"),
            ("transportationType", "transportation_type", "Mode of Transport"),
            ("residentialLocation", "residential_address", "Location"),
            ("boardingPoint", "bus_boarding_point", "Bus Boarding Point"),
            ("routeNumber", "bus_route", "Bus Route Number"),
        )
        sent = payload.model_dump(exclude_unset=True)
        accomm_switched = (
            perm_cfg.get("accommodationType", True)
            and "residence_type" in sent
            and _norm_cmp("residence_type", sent.get("residence_type"))
            != _norm_cmp("residence_type", existing_student.residence_type)
        )
        switch_cleared_fields = {
            "hostel_name",
            "room_number",
            "transportation_type",
            "residential_address",
            "vehicle_number",
            "bus_boarding_point",
            "bus_route",
        }
        for perm_key, col_name, label in perm_to_field:
            if not perm_cfg.get(perm_key, True) and col_name in sent:
                new_cmp = _norm_cmp(col_name, sent.get(col_name))
                old_cmp = _norm_cmp(col_name, getattr(existing_student, col_name, None))
                if accomm_switched and col_name in switch_cleared_fields and new_cmp == "":
                    continue
                if new_cmp != old_cmp:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Field '{label}' is locked by Super admin.",
                    )
    if current_user.full_name and not payload.updated_by:
        payload.updated_by = current_user.full_name
    try:
        updated = update_student_record(db, register_number, payload)
    except ValueError as ve:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found.")
    return updated


@router.post("/{register_number}/enroll-face", response_model=StudentOut)
def enroll_student_face_endpoint(
    register_number: str,
    photo_url: str = Body(..., embed=True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _ensure_student_write_role(current_user)
    from app.services.face_enrollment_service import enroll_student_biometrics

    student = get_student_by_register_number(db, register_number)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found.")
    try:
        enroll_student_biometrics(db, student, photo_input=photo_url, strict=True)
        db.commit()
        db.refresh(student)
        return student
    except ValueError as ve:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))
