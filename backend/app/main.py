import os
import sys

# Ensure repository root is on sys.path for ai and database imports
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from app.core.config import settings
from app.core.database import Base, engine
import app.models.user_device  # noqa: F401
import app.models.admin_setting  # noqa: F401
import app.models.location  # noqa: F401
from app.api.v1.api import api_router

# Ensure local storage directory exists
os.makedirs(settings.LOCAL_STORAGE_DIR, exist_ok=True)

# Create database tables if not existing
Base.metadata.create_all(bind=engine)


def ensure_accommodation_columns():
    try:
        with engine.connect() as conn:
            new_cols = [
                ("hostel_block", "VARCHAR(100)"),
                ("hostel_address", "VARCHAR(255)"),
                ("pg_name", "VARCHAR(150)"),
                ("pg_address", "TEXT"),
                ("pg_contact", "VARCHAR(50)"),
                ("distance_from_campus", "VARCHAR(50)"),
                ("residential_address", "TEXT"),
                ("contact_number", "VARCHAR(50)"),
                ("phone_number", "VARCHAR(50)"),
                ("transportation_type", "VARCHAR(50)"),
                ("vehicle_type", "VARCHAR(50)"),
                ("transport_description", "VARCHAR(255)"),
                ("accommodation_notes", "TEXT"),
                ("residence_updated_at", "DATETIME"),
                ("residence_updated_by", "VARCHAR(100)"),
                ("local_address", "TEXT"),
                ("permanent_address", "TEXT"),
            ]
            if engine.url.drivername.startswith("sqlite"):
                res = conn.exec_driver_sql("PRAGMA table_info(students)").fetchall()
                existing_cols = {r[1] for r in res}
                for col_name, col_type in new_cols:
                    if col_name not in existing_cols:
                        conn.exec_driver_sql(f"ALTER TABLE students ADD COLUMN {col_name} {col_type}")

                rpt_cols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(reports)").fetchall()}
                for col_name, col_type in [
                    ("maintenance_comments", "TEXT"),
                    ("maintenance_by_name", "VARCHAR(150)"),
                    ("maintenance_by_id", "VARCHAR(100)"),
                    ("maintenance_at", "DATETIME"),
                    ("proof_photo", "TEXT"),
                    ("voice_note", "TEXT"),
                    ("is_flagged", "BOOLEAN DEFAULT 0"),
                    ("flag_label", "VARCHAR(32)"),
                    ("flagged_at", "DATETIME"),
                    ("retention_until", "DATETIME"),
                ]:
                    if rpt_cols and col_name not in rpt_cols:
                        conn.exec_driver_sql(f"ALTER TABLE reports ADD COLUMN {col_name} {col_type}")

                al_cols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(access_logs)").fetchall()}
                for col_name, col_type in [
                    ("proof_photo", "TEXT"),
                    ("voice_note", "TEXT"),
                ]:
                    if al_cols and col_name not in al_cols:
                        conn.exec_driver_sql(f"ALTER TABLE access_logs ADD COLUMN {col_name} {col_type}")

                guard_cols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(security_guards)").fetchall()}
                for col_name, col_type in [
                    ("institution", "VARCHAR(150) DEFAULT 'Faculty of Engineering and Technology'"),
                    ("is_active", "BOOLEAN DEFAULT 1"),
                ]:
                    if guard_cols and col_name not in guard_cols:
                        conn.exec_driver_sql(f"ALTER TABLE security_guards ADD COLUMN {col_name} {col_type}")

                sup_cols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(supervisors)").fetchall()}
                for col_name, col_type in [
                    ("institution", "VARCHAR(150) DEFAULT 'Faculty of Engineering and Technology'"),
                    ("is_active", "BOOLEAN DEFAULT 1"),
                ]:
                    if sup_cols and col_name not in sup_cols:
                        conn.exec_driver_sql(f"ALTER TABLE supervisors ADD COLUMN {col_name} {col_type}")

                usr_cols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(users)").fetchall()}
                for col_name, col_type in [
                    ("department", "VARCHAR(150)"),
                    ("notes", "TEXT"),
                ]:
                    if usr_cols and col_name not in usr_cols:
                        conn.exec_driver_sql(f"ALTER TABLE users ADD COLUMN {col_name} {col_type}")

                phone_seeds = {
                    "23MED0412": "+91 98765 12041",
                    "23AHS0185": "+91 98765 12185",
                    "22ECE0531": "+91 98765 12531",
                    "22CSE0789": "+91 98765 12789",
                    "22MBBS041": "+91 98765 12042",
                    "23ECE0721": "+91 98765 12721",
                    "22CSE1048": "+91 98765 12048",
                    "21BPT019": "+91 98765 12019",
                    "24NUR005": "+91 98765 12005",
                }
                for reg, ph in phone_seeds.items():
                    conn.exec_driver_sql(
                        f"UPDATE students SET phone_number = '{ph}' WHERE register_number = '{reg}' AND (phone_number IS NULL OR phone_number = '')"
                    )
                conn.commit()
            elif "postgres" in engine.url.drivername:
                if os.environ.get("VERCEL"):
                    has_latest = conn.exec_driver_sql(
                        "SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'department' LIMIT 1"
                    ).fetchone()
                    if has_latest:
                        return
                for col_name, col_type in new_cols:
                    try:
                        conn.exec_driver_sql(f"ALTER TABLE students ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
                    except Exception:
                        pass
                for col_name, col_type in [
                    ("maintenance_comments", "TEXT"),
                    ("maintenance_by_name", "VARCHAR(150)"),
                    ("maintenance_by_id", "VARCHAR(100)"),
                    ("maintenance_at", "TIMESTAMP"),
                    ("proof_photo", "TEXT"),
                    ("voice_note", "TEXT"),
                    ("is_flagged", "BOOLEAN DEFAULT FALSE"),
                    ("flag_label", "VARCHAR(32)"),
                    ("flagged_at", "TIMESTAMP"),
                    ("retention_until", "TIMESTAMP"),
                ]:
                    try:
                        conn.exec_driver_sql(f"ALTER TABLE reports ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
                    except Exception:
                        pass
                for col_name, col_type in [
                    ("proof_photo", "TEXT"),
                    ("voice_note", "TEXT"),
                ]:
                    try:
                        conn.exec_driver_sql(f"ALTER TABLE access_logs ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
                    except Exception:
                        pass
                for col_name, col_type in [
                    ("institution", "VARCHAR(150) DEFAULT 'SRM Institute of Science and Technology'"),
                    ("is_active", "BOOLEAN DEFAULT TRUE"),
                ]:
                    for tbl in ("security_guards", "supervisors"):
                        try:
                            conn.exec_driver_sql(f"ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
                        except Exception:
                            pass
                for col_name, col_type in [
                    ("department", "VARCHAR(150)"),
                    ("notes", "TEXT"),
                ]:
                    try:
                        conn.exec_driver_sql(f"ALTER TABLE users ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
                    except Exception:
                        pass
                phone_seeds = {
                    "23MED0412": "+91 98765 12041",
                    "23AHS0185": "+91 98765 12185",
                    "22ECE0531": "+91 98765 12531",
                    "22CSE0789": "+91 98765 12789",
                    "22MBBS041": "+91 98765 12042",
                    "23ECE0721": "+91 98765 12721",
                    "22CSE1048": "+91 98765 12048",
                    "21BPT019": "+91 98765 12019",
                    "24NUR005": "+91 98765 12005",
                }
                for reg, ph in phone_seeds.items():
                    try:
                        conn.exec_driver_sql(
                            f"UPDATE students SET phone_number = '{ph}' WHERE register_number = '{reg}' AND (phone_number IS NULL OR phone_number = '')"
                        )
                    except Exception:
                        pass
                conn.commit()
    except Exception as e:
        print(f"[Migration] Accommodation columns check: {e}")


ensure_accommodation_columns()


def seed_default_users_if_empty():
    try:
        from app.core.database import SessionLocal
        from app.core.institutions import CANONICAL_INSTITUTIONS, normalize_institution_name
        from app.models.institution import Institution
        from app.models.guard import SecurityGuard, Supervisor
        from sqlalchemy import func
        from app.models.user import User, REMOVED_PORTAL_ROLES
        from app.models.user_device import UserDeviceSession
        from app.core.security import get_password_hash

        with SessionLocal() as db:
            # Ensure exact 3 canonical institutions exist
            inst_by_id = {}
            for spec in CANONICAL_INSTITUTIONS:
                row = db.query(Institution).filter(Institution.id == spec["id"]).first()
                if not row:
                    row = Institution(
                        id=spec["id"],
                        name=spec["name"],
                        short_code=spec["short_code"],
                        campus_code=spec["campus_code"],
                        address=spec["address"],
                        is_active=True,
                    )
                    db.add(row)
                else:
                    row.name = spec["name"]
                    row.short_code = spec["short_code"]
                    row.campus_code = spec["campus_code"]
                    row.address = spec["address"]
                    row.is_active = True
                inst_by_id[int(spec["id"])] = row
            db.commit()

            inst = db.query(Institution).filter(Institution.id == 1).first()

            # Remove any stale extra institutions beyond the canonical list
            canonical_ids = [int(c["id"]) for c in CANONICAL_INSTITUTIONS]
            extra_insts = db.query(Institution).filter(Institution.id.notin_(canonical_ids)).all()
            if extra_insts:
                for ex in extra_insts:
                    db.delete(ex)
                db.commit()

            # Normalize guard & supervisor institution names cleanly
            for g in db.query(SecurityGuard).all():
                norm_g = normalize_institution_name(g.institution)
                if g.institution != norm_g:
                    g.institution = norm_g
            for s in db.query(Supervisor).all():
                norm_s = normalize_institution_name(s.institution)
                if s.institution != norm_s:
                    s.institution = norm_s
            db.commit()

            stale_users = (
                db.query(User)
                .filter(
                    func.lower(User.role).in_(REMOVED_PORTAL_ROLES)
                    | func.lower(User.username).in_(REMOVED_PORTAL_ROLES)
                )
                .all()
            )
            if stale_users:
                stale_ids = [u.id for u in stale_users]
                db.query(SecurityGuard).filter(SecurityGuard.user_id.in_(stale_ids)).update(
                    {"user_id": None}, synchronize_session=False
                )
                db.query(Supervisor).filter(Supervisor.user_id.in_(stale_ids)).update(
                    {"user_id": None}, synchronize_session=False
                )
                db.query(UserDeviceSession).filter(UserDeviceSession.user_id.in_(stale_ids)).delete(
                    synchronize_session=False
                )
                db.query(User).filter(User.id.in_(stale_ids)).delete(synchronize_session=False)
                db.commit()

            existing_users = {u.username.lower(): u for u in db.query(User).all()}
            demo_users = [
                ("admin", "A. Balaji", "admin", "admin@srmtrichy.edu.in", "1234567894"),
                ("manager", "Dr. M. Senthil", "manager", "manager@srmtrichy.edu.in", "1234567893"),
                ("security", "G. Selvam", "security", "security@srmtrichy.edu.in", "1234567890"),
                ("staff", "Prof. S. Venkatesh", "staff", "staff@srmtrichy.edu.in", "1234567896"),
                ("supervisor", "M. Rajesh", "supervisor", "supervisor@srmtrichy.edu.in", "1234567891"),
                ("access", "P. Anitha", "access-supervisor", "access@srmtrichy.edu.in", "1234567807"),
                ("access-supervisor", "P. Anitha", "access-supervisor", "access-supervisor@srmtrichy.edu.in", "1234567897"),
                ("cso", "Col. R. Sundaram", "cso", "cso@srmtrichy.edu.in", "1234567892"),
            ]
            created = 0
            hp = get_password_hash("12345")
            for u_name, f_name, r, em, ph in demo_users:
                user_inst_id = None if r == "admin" else inst.id
                if u_name not in existing_users:
                    u = User(
                        username=u_name,
                        full_name=f_name,
                        role=r,
                        email=em,
                        phone=ph,
                        hashed_password=hp,
                        institution_id=user_inst_id,
                        is_active=True,
                    )
                    db.add(u)
                    created += 1
                elif u_name in existing_users:
                    existing_user = existing_users[u_name]
                    changed = False
                    if not existing_user.phone or existing_user.phone.startswith("98765432"):
                        existing_user.phone = ph
                        changed = True
                    if r == "admin" and existing_user.institution_id is not None:
                        existing_user.institution_id = None
                        changed = True
                    if r == "cso" and existing_user.institution_id is None:
                        existing_user.institution_id = inst.id
                        changed = True
                    if changed:
                        db.commit()
            if created > 0:
                db.commit()
                print(f"[Seed] Created {created} default role accounts.")

            try:
                from app.services.guard_sync_service import sync_all_users_to_roster
                sync_all_users_to_roster(db)
            except Exception as sync_err:
                print(f"[Seed] Guard roster sync check: {sync_err}")

            try:
                from app.services.starter_seed_service import seed_starter_students_if_empty
                seed_starter_students_if_empty(db)
            except Exception as ss_err:
                print(f"[Seed] Starter students seed check: {ss_err}")

            try:
                from app.services.face_enrollment_service import backfill_missing_student_embeddings
                backfill_missing_student_embeddings(db)
            except Exception as bf_err:
                print(f"[Seed] Backfill face embeddings check: {bf_err}")
    except Exception as e:
        print(f"[Seed] Initial users seeding check: {e}")


seed_default_users_if_empty()

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    docs_url=f"{settings.API_V1_STR}/docs",
    redoc_url=f"{settings.API_V1_STR}/redoc",
    description="Campus Security Mobile Application Backend API - SRM Group of Institutions Trichy",
    version="1.0.0",
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_origin_regex=r"https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount local media storage
app.mount("/media", StaticFiles(directory=settings.LOCAL_STORAGE_DIR), name="media")

try:
    from app.services.media_utils import sync_student_photos_to_public
    sync_student_photos_to_public()
except Exception as sync_photo_err:
    print(f"[Media] Student photos sync check: {sync_photo_err}")

# Include API v1 router
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"detail": f"{type(exc).__name__}: {exc}"},
    )


@app.get("/health", tags=["Health"])
def health_check():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "database": "connected",
        "storage": settings.STORAGE_BACKEND,
        "yunet_exists": os.path.exists(settings.FACE_DETECTION_MODEL_PATH),
        "sface_exists": os.path.exists(settings.FACE_RECOGNITION_MODEL_PATH),
    }


@app.get("/", tags=["Root"])
def root_endpoint():
    return {
        "message": "Welcome to Campus Secure API",
        "institution": "Faculty of Engineering and Technology",
        "documentation": f"{settings.API_V1_STR}/docs",
    }
