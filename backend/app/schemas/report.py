from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

CLASSIFICATION_AUTHORISED = "AUTHORISED"
CLASSIFICATION_UNAUTHORISED = "UNAUTHORISED"

STATUS_REPORTED = "REPORTED"
STATUS_PENDING_REVIEW = "PENDING REVIEW"
STATUS_UNDER_INVESTIGATION = "UNDER INVESTIGATION"
STATUS_INVESTIGATION_COMPLETED = "INVESTIGATION COMPLETED"
STATUS_ESCALATED_TO_CSO = "ESCALATED TO CSO"
STATUS_ACTION_TAKEN = "ACTION TAKEN"
STATUS_CLOSED = "CLOSED"
STATUS_REVOKED = "REVOKED"


class InvestigationQuestionnairePayload(BaseModel):
    person_name: Optional[str] = Field(default=None, max_length=255)
    contact_number: Optional[str] = Field(default=None, max_length=50)
    address: Optional[str] = Field(default=None, max_length=500)
    purpose: Optional[str] = Field(default=None, max_length=500)
    incident_location: Optional[str] = Field(default=None, max_length=150)
    visited_location: Optional[bool] = Field(default=True)
    findings: str = Field(..., min_length=1, max_length=4000)


class ReportCreate(BaseModel):
    classification: Literal["AUTHORISED", "UNAUTHORISED"]
    case_type: Optional[Literal["UNAUTHORISED", "MISBEHAVE", "MISBEHAVIOUR"]] = None
    person_name: Optional[str] = Field(default=None, max_length=255)
    mobile_number: Optional[str] = Field(default=None, max_length=50)
    register_number: Optional[str] = Field(default=None, max_length=100)
    location_block: Optional[str] = Field(default="Main Gate", max_length=150)
    comments: Optional[str] = Field(default="", max_length=4000)
    proof_photo: Optional[str] = Field(default=None)
    scan_photo: Optional[str] = Field(default=None)
    voice_note: Optional[str] = Field(default=None)
    notify_cso: bool = Field(default=False)
    client_submission_id: Optional[str] = Field(default=None, max_length=128)
    access_log_id: Optional[str] = Field(default=None, max_length=128)

    @field_validator("comments")
    @classmethod
    def normalize_comments(cls, value: Optional[str]) -> str:
        return (value or "").strip()

    @model_validator(mode="after")
    def validate_by_classification(self) -> "ReportCreate":
        if self.classification == CLASSIFICATION_UNAUTHORISED:
            self.person_name = (self.person_name or "").strip() or "External Visitor"
            self.mobile_number = (self.mobile_number or "").strip() or "Not provided"
        else:
            if not self.register_number or not self.register_number.strip():
                raise ValueError("Register Number / ID is required for an AUTHORISED person.")
            self.register_number = self.register_number.strip()
        if self.location_block:
            self.location_block = self.location_block.strip() or "Main Gate"
        else:
            self.location_block = "Main Gate"
        if self.client_submission_id is not None:
            self.client_submission_id = self.client_submission_id.strip() or None
        if self.access_log_id is not None:
            self.access_log_id = self.access_log_id.strip() or None
        return self


class ReportCommentActionRequest(BaseModel):
    comments: str = Field(..., min_length=1, max_length=4000)
    proof_photo: Optional[str] = Field(default=None)
    voice_note: Optional[str] = Field(default=None)
    cso_notes: Optional[str] = Field(default=None, max_length=4000)
    close_case: Optional[bool] = Field(default=False)
    questionnaire: Optional[InvestigationQuestionnairePayload] = None

    @field_validator("comments")
    @classmethod
    def validate_comments_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Comments are mandatory for this action.")
        return cleaned


class DirectActionReportCreate(BaseModel):
    classification: Literal["AUTHORISED", "UNAUTHORISED"] = "UNAUTHORISED"
    case_type: Optional[Literal["UNAUTHORISED", "MISBEHAVE", "MISBEHAVIOUR"]] = None
    person_name: Optional[str] = Field(default="Campus Incident / General", max_length=255)
    mobile_number: Optional[str] = Field(default="Not provided", max_length=50)
    register_number: Optional[str] = Field(default=None, max_length=100)
    location_block: Optional[str] = Field(default="Main Gate", max_length=150)
    action_taken: str = Field(..., min_length=1, max_length=4000)
    notes: Optional[str] = Field(default="", max_length=4000)
    cso_notes: Optional[str] = Field(default=None, max_length=4000)
    close_case: Optional[bool] = Field(default=False)
    questionnaire: Optional[InvestigationQuestionnairePayload] = None
    proof_photo: Optional[str] = Field(default=None)
    scan_photo: Optional[str] = Field(default=None)
    voice_note: Optional[str] = Field(default=None)
    client_submission_id: Optional[str] = Field(default=None, max_length=128)

    @field_validator("action_taken")
    @classmethod
    def validate_action_taken_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Action taken details are mandatory.")
        return cleaned

    @model_validator(mode="after")
    def normalize_fields(self) -> "DirectActionReportCreate":
        self.person_name = (self.person_name or "").strip() or "Campus Incident / General"
        self.mobile_number = (self.mobile_number or "").strip() or "Not provided"
        self.register_number = (self.register_number or "").strip() or None
        self.location_block = (self.location_block or "").strip() or "Main Gate"
        self.notes = (self.notes or "").strip()
        self.client_submission_id = (self.client_submission_id or "").strip() or None
        return self


class ReportRevokeRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=4000)
    comments: Optional[str] = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def validate_reason_non_empty(self) -> "ReportRevokeRequest":
        text = (self.reason if self.reason is not None else self.comments) or ""
        cleaned = text.strip()
        if not cleaned:
            raise ValueError("Revocation reason is mandatory.")
        self.reason = cleaned
        return self


class ReportHistoryOut(BaseModel):
    id: int
    report_id: str
    action_type: str
    actor_user_id: Optional[int] = None
    actor_name: str
    actor_role: str
    actor_identifier: Optional[str] = None
    comments: str
    previous_status: Optional[str] = None
    new_status: str
    action_timestamp: datetime

    model_config = ConfigDict(from_attributes=True)


class ReportOut(BaseModel):
    id: int
    report_id: str
    client_submission_id: Optional[str] = None
    classification: str
    person_name: str
    mobile_number: str
    register_number: Optional[str] = None
    authorisation_details: Optional[Dict[str, Any]] = None
    location_block: str
    security_comments: str
    proof_photo: Optional[str] = None
    voice_note: Optional[str] = None

    reported_by_user_id: Optional[int] = None
    reported_by_name: str
    reported_by_username: str
    reported_by_role: str
    reported_by_identifier: Optional[str] = None

    status: str

    maintenance_comments: Optional[str] = None
    maintenance_by_name: Optional[str] = None
    maintenance_by_id: Optional[str] = None
    maintenance_at: Optional[datetime] = None

    supervisor_comments: Optional[str] = None
    supervisor_name: Optional[str] = None
    supervisor_id: Optional[str] = None
    escalated_at: Optional[datetime] = None

    cso_comments: Optional[str] = None
    cso_name: Optional[str] = None
    cso_id: Optional[str] = None
    action_taken_at: Optional[datetime] = None

    revocation_reason: Optional[str] = None
    revoked_by_name: Optional[str] = None
    revoked_by_role: Optional[str] = None
    revoked_at: Optional[datetime] = None
    is_flagged: bool = False
    flag_label: Optional[str] = None
    flagged_at: Optional[datetime] = None
    retention_until: Optional[datetime] = None
    institution_id: Optional[int] = None
    institution_name: Optional[str] = None

    created_at: datetime
    updated_at: Optional[datetime] = None
    case_type: str = "UNAUTHORISED"
    investigation_questionnaire: Optional[Dict[str, Any]] = None
    cso_notes: Optional[str] = None
    cso_notes_by_name: Optional[str] = None
    cso_notes_at: Optional[str] = None
    history: List[ReportHistoryOut] = []

    model_config = ConfigDict(from_attributes=True)


class ReportAuthorisedLookupOut(BaseModel):
    classification: str = CLASSIFICATION_AUTHORISED
    person_name: str
    register_number: str
    mobile_number: str
    authorisation_details: Dict[str, Any]
