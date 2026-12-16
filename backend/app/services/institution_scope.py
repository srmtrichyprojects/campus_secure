from typing import Dict, Iterable, List, Optional, TypeVar
from sqlalchemy.orm import Session

from app.core.institutions import get_institution_name_by_id, resolve_institution_id
from app.models.guard import SecurityGuard, Supervisor
from app.models.location import CampusLocation
from app.models.staff import Staff
from app.models.student import Student
from app.models.user import User

T = TypeVar("T")


def effective_cso_institution_id(user: Optional[User]) -> Optional[int]:
    """Return the CSO's single assigned institution_id, or None for non-CSO roles."""
    if user and getattr(user, "role", None) == "cso":
        return int(user.institution_id or 1)
    return None


def effective_cso_institution_name(user: Optional[User]) -> Optional[str]:
    inst_id = effective_cso_institution_id(user)
    if inst_id is None:
        return None
    return get_institution_name_by_id(inst_id)


class InstitutionLookupContext:
    """Preloaded institution lookup maps for resolving AccessLog & Report institution without N+1 queries."""

    def __init__(self, db: Session):
        self.guard_id_to_inst: Dict[int, int] = {}
        self.guard_name_to_inst: Dict[str, int] = {}
        self.sup_name_to_inst: Dict[str, int] = {}
        self.user_id_to_inst: Dict[int, int] = {}
        self.user_name_to_inst: Dict[str, int] = {}
        self.location_name_to_inst: Dict[str, int] = {}
        self.student_id_to_inst: Dict[int, int] = {}
        self.student_reg_to_inst: Dict[str, int] = {}
        self.staff_id_to_inst: Dict[int, int] = {}
        self.staff_emp_to_inst: Dict[str, int] = {}

        for gid, gname, ginst in db.query(
            SecurityGuard.id, SecurityGuard.name, SecurityGuard.institution
        ).all():
            inst_id = resolve_institution_id(ginst, default_id=1)
            self.guard_id_to_inst[int(gid)] = inst_id
            if gname:
                self.guard_name_to_inst[gname.strip().lower()] = inst_id

        for sname, sinst in db.query(Supervisor.name, Supervisor.institution).all():
            if sname:
                self.sup_name_to_inst[sname.strip().lower()] = resolve_institution_id(sinst, default_id=1)

        for uid, uname, ufull, uinst in db.query(
            User.id, User.username, User.full_name, User.institution_id
        ).all():
            if uinst is not None:
                inst_id = int(uinst)
                self.user_id_to_inst[int(uid)] = inst_id
                if uname:
                    self.user_name_to_inst[uname.strip().lower()] = inst_id
                if ufull:
                    self.user_name_to_inst[ufull.strip().lower()] = inst_id

        for lname, linst in db.query(CampusLocation.name, CampusLocation.institution_id).all():
            if lname and linst is not None:
                self.location_name_to_inst[lname.strip().lower()] = int(linst)

        for sid, sreg, sinst in db.query(
            Student.id, Student.register_number, Student.institution_id
        ).all():
            inst_id = int(sinst or 1)
            self.student_id_to_inst[int(sid)] = inst_id
            if sreg:
                self.student_reg_to_inst[sreg.strip().lower()] = inst_id

        for fid, femp, finst in db.query(
            Staff.id, Staff.employee_id, Staff.institution_id
        ).all():
            inst_id = int(finst or 1)
            self.staff_id_to_inst[int(fid)] = inst_id
            if femp:
                self.staff_emp_to_inst[femp.strip().lower()] = inst_id


def resolve_access_log_institution_id(ctx: InstitutionLookupContext, log_entry) -> int:
    guard_id = getattr(log_entry, "guard_id", None)
    if guard_id is not None and int(guard_id) in ctx.guard_id_to_inst:
        return ctx.guard_id_to_inst[int(guard_id)]

    guard_name = (getattr(log_entry, "guard_name", None) or "").strip().lower()
    if guard_name:
        if guard_name in ctx.guard_name_to_inst:
            return ctx.guard_name_to_inst[guard_name]
        if guard_name in ctx.sup_name_to_inst:
            return ctx.sup_name_to_inst[guard_name]
        if guard_name in ctx.user_name_to_inst:
            return ctx.user_name_to_inst[guard_name]

    loc_name = (getattr(log_entry, "location_block", None) or "").strip().lower()
    if loc_name and loc_name in ctx.location_name_to_inst:
        return ctx.location_name_to_inst[loc_name]

    student_id = getattr(log_entry, "student_id", None)
    if student_id is not None and int(student_id) in ctx.student_id_to_inst:
        return ctx.student_id_to_inst[int(student_id)]

    staff_id = getattr(log_entry, "staff_id", None)
    if staff_id is not None and int(staff_id) in ctx.staff_id_to_inst:
        return ctx.staff_id_to_inst[int(staff_id)]

    ident = (getattr(log_entry, "identifier_value", None) or "").strip().lower()
    if ident:
        if ident in ctx.student_reg_to_inst:
            return ctx.student_reg_to_inst[ident]
        if ident in ctx.staff_emp_to_inst:
            return ctx.staff_emp_to_inst[ident]

    return 1


def resolve_report_institution_id(ctx: InstitutionLookupContext, report) -> int:
    reporter_id = getattr(report, "reported_by_user_id", None)
    if reporter_id is not None and int(reporter_id) in ctx.user_id_to_inst:
        return ctx.user_id_to_inst[int(reporter_id)]

    for candidate in (
        getattr(report, "reported_by_name", None),
        getattr(report, "reported_by_username", None),
    ):
        key = (candidate or "").strip().lower()
        if not key:
            continue
        if key in ctx.guard_name_to_inst:
            return ctx.guard_name_to_inst[key]
        if key in ctx.sup_name_to_inst:
            return ctx.sup_name_to_inst[key]
        if key in ctx.user_name_to_inst:
            return ctx.user_name_to_inst[key]

    loc_name = (getattr(report, "location_block", None) or "").strip().lower()
    if loc_name and loc_name in ctx.location_name_to_inst:
        return ctx.location_name_to_inst[loc_name]

    reg_num = (getattr(report, "register_number", None) or "").strip().lower()
    if reg_num:
        if reg_num in ctx.student_reg_to_inst:
            return ctx.student_reg_to_inst[reg_num]
        if reg_num in ctx.staff_emp_to_inst:
            return ctx.staff_emp_to_inst[reg_num]

    return 1


def attach_institution_to_access_logs(
    db: Session,
    logs: Iterable[T],
    filter_inst_id: Optional[int] = None,
) -> List[T]:
    items = list(logs)
    if not items:
        return []
    ctx = InstitutionLookupContext(db)
    result: List[T] = []
    for item in items:
        inst_id = resolve_access_log_institution_id(ctx, item)
        if filter_inst_id is not None and inst_id != int(filter_inst_id):
            continue
        setattr(item, "institution_id", inst_id)
        setattr(item, "institution_name", get_institution_name_by_id(inst_id))
        result.append(item)
    return result


def attach_institution_to_reports(
    db: Session,
    reports: Iterable[T],
    filter_inst_id: Optional[int] = None,
) -> List[T]:
    items = list(reports)
    if not items:
        return []
    ctx = InstitutionLookupContext(db)
    result: List[T] = []
    for item in items:
        inst_id = resolve_report_institution_id(ctx, item)
        if filter_inst_id is not None and inst_id != int(filter_inst_id):
            continue
        setattr(item, "institution_id", inst_id)
        setattr(item, "institution_name", get_institution_name_by_id(inst_id))
        result.append(item)
    return result
