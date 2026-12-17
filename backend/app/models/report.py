from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, Integer, String, DateTime, ForeignKey, Text, JSON
from sqlalchemy.orm import relationship
from app.core.database import Base


class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    report_id = Column(String(64), unique=True, index=True, nullable=False)
    client_submission_id = Column(String(128), unique=True, index=True, nullable=True)

    classification = Column(String(32), nullable=False, index=True)  # AUTHORISED | UNAUTHORISED
    person_name = Column(String(255), nullable=False)
    mobile_number = Column(String(50), nullable=False)
    register_number = Column(String(100), nullable=True, index=True)
    authorisation_details = Column(JSON, nullable=True)
    location_block = Column(String(150), nullable=False, default="Main Gate")
    security_comments = Column(Text, nullable=False, default="")
    proof_photo = Column(Text, nullable=True)
    voice_note = Column(Text, nullable=True)

    reported_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reported_by_name = Column(String(150), nullable=False)
    reported_by_username = Column(String(100), nullable=False)
    reported_by_role = Column(String(50), nullable=False)
    reported_by_identifier = Column(String(100), nullable=True)

    status = Column(String(40), nullable=False, default="PENDING REVIEW", index=True)

    maintenance_comments = Column(Text, nullable=True)
    maintenance_by_name = Column(String(150), nullable=True)
    maintenance_by_id = Column(String(100), nullable=True)
    maintenance_at = Column(DateTime, nullable=True)

    supervisor_comments = Column(Text, nullable=True)
    supervisor_name = Column(String(150), nullable=True)
    supervisor_id = Column(String(100), nullable=True)
    escalated_at = Column(DateTime, nullable=True)

    cso_comments = Column(Text, nullable=True)
    cso_name = Column(String(150), nullable=True)
    cso_id = Column(String(100), nullable=True)
    action_taken_at = Column(DateTime, nullable=True)

    revocation_reason = Column(Text, nullable=True)
    revoked_by_name = Column(String(150), nullable=True)
    revoked_by_role = Column(String(50), nullable=True)
    revoked_at = Column(DateTime, nullable=True)

    is_flagged = Column(Boolean, nullable=False, default=False)
    flag_label = Column(String(32), nullable=True)
    flagged_at = Column(DateTime, nullable=True)
    retention_until = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), index=True)
    updated_at = Column(
        DateTime,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    history = relationship(
        "ReportHistory",
        back_populates="report",
        cascade="all, delete-orphan",
        order_by="ReportHistory.id.asc()",
    )

    @property
    def case_type(self) -> str:
        details = self.authorisation_details or {}
        raw = str(details.get("case_type") or "").strip().upper()
        if raw in ("UNAUTHORISED", "MISBEHAVE", "MISBEHAVIOUR"):
            return "MISBEHAVE" if raw.startswith("MISBEHAV") else "UNAUTHORISED"
        return "MISBEHAVE" if self.classification == "AUTHORISED" else "UNAUTHORISED"

    @property
    def investigation_questionnaire(self):
        details = self.authorisation_details or {}
        q = details.get("investigation_questionnaire")
        return q if isinstance(q, dict) else None

    @property
    def cso_notes(self):
        details = self.authorisation_details or {}
        return details.get("cso_notes")

    @property
    def cso_notes_by_name(self):
        details = self.authorisation_details or {}
        return details.get("cso_notes_by_name")

    @property
    def cso_notes_at(self):
        details = self.authorisation_details or {}
        return details.get("cso_notes_at")


class ReportHistory(Base):
    __tablename__ = "report_history"

    id = Column(Integer, primary_key=True, index=True)
    report_pk = Column(Integer, ForeignKey("reports.id", ondelete="CASCADE"), nullable=False, index=True)
    report_id = Column(String(64), nullable=False, index=True)

    action_type = Column(String(40), nullable=False)  # SUBMITTED | ESCALATED TO CSO | ACTION TAKEN | REVOKED
    actor_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    actor_name = Column(String(150), nullable=False)
    actor_role = Column(String(50), nullable=False)
    actor_identifier = Column(String(100), nullable=True)

    comments = Column(Text, nullable=False)
    previous_status = Column(String(40), nullable=True)
    new_status = Column(String(40), nullable=False)
    action_timestamp = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

    report = relationship("Report", back_populates="history")
