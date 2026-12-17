import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileText,
  Flag,
  MapPin,
  Mic,
  Phone,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { API_BASE_URL } from "@/core/api/apiConfig";
import { getStoredSession } from "@/core/auth/authSession";
import { translateStatusText, useLanguage } from "@/core/i18n/i18n";
import { getPhotoDeviationClass } from "@/core/config/photoTheme";
import { parseBackendUtcDate } from "@/core/utils/timeUtils";
import {
  CAMPUS_LOCATION_OPTIONS,
  ProofPhotoPicker,
  VoiceCommentField,
  VoiceNoteRecorder,
} from "@/features/voice/voiceToText";

export type ReportClassification = "AUTHORISED" | "UNAUTHORISED";
export type ReportCaseType = "UNAUTHORISED" | "MISBEHAVE";
export type ReportStatus =
  | "REPORTED"
  | "PENDING REVIEW"
  | "UNDER INVESTIGATION"
  | "INVESTIGATION COMPLETED"
  | "ESCALATED TO CSO"
  | "ACTION TAKEN"
  | "CLOSED"
  | "REVOKED";

export interface InvestigationQuestionnaire {
  person_name?: string;
  contact_number?: string;
  address?: string;
  purpose?: string;
  incident_location?: string;
  visited_location?: boolean;
  findings: string;
  submitted_by?: string;
  submitted_at?: string;
}

export interface ReportHistoryEntry {
  id: number;
  report_id: string;
  action_type: string;
  actor_user_id?: number | null;
  actor_name: string;
  actor_role: string;
  actor_identifier?: string | null;
  comments: string;
  previous_status?: string | null;
  new_status: string;
  action_timestamp: string;
}

export interface SecurityReport {
  id: number;
  report_id: string;
  client_submission_id?: string | null;
  classification: ReportClassification;
  case_type?: string | null;
  person_name: string;
  mobile_number: string;
  register_number?: string | null;
  authorisation_details?: Record<string, any> | null;
  location_block: string;
  security_comments: string;
  proof_photo?: string | null;
  voice_note?: string | null;
  reported_by_user_id?: number | null;
  reported_by_name: string;
  reported_by_username: string;
  reported_by_role: string;
  reported_by_identifier?: string | null;
  status: ReportStatus;
  maintenance_comments?: string | null;
  maintenance_by_name?: string | null;
  maintenance_by_id?: string | null;
  maintenance_at?: string | null;
  supervisor_comments?: string | null;
  supervisor_name?: string | null;
  supervisor_id?: string | null;
  escalated_at?: string | null;
  cso_comments?: string | null;
  cso_name?: string | null;
  cso_id?: string | null;
  action_taken_at?: string | null;
  investigation_questionnaire?: InvestigationQuestionnaire | null;
  cso_notes?: string | null;
  cso_notes_by_name?: string | null;
  cso_notes_at?: string | null;
  revocation_reason?: string | null;
  revoked_by_name?: string | null;
  revoked_by_role?: string | null;
  revoked_at?: string | null;
  is_flagged?: boolean;
  flag_label?: string | null;
  flagged_at?: string | null;
  retention_until?: string | null;
  institution_id?: number | null;
  institution_name?: string | null;
  created_at: string;
  updated_at?: string | null;
  history: ReportHistoryEntry[];
}

export function isMisbehaveReport(report: SecurityReport): boolean {
  const raw = String(report.case_type || report.authorisation_details?.case_type || "").toUpperCase();
  if (raw === "MISBEHAVE" || raw === "MISBEHAVIOUR") return true;
  if (raw === "UNAUTHORISED" || raw === "UNAUTHORIZED") return false;
  return report.classification === "AUTHORISED";
}

export function isClosedReportStatus(status?: string | null): boolean {
  const upper = String(status || "").trim().toUpperCase();
  return upper === "ACTION TAKEN" || upper === "CLOSED" || upper === "REVOKED";
}

export function isInvestigationCompletedStatus(status?: string | null): boolean {
  const upper = String(status || "").trim().toUpperCase();
  return upper === "INVESTIGATION COMPLETED" || upper === "ESCALATED TO CSO";
}

export interface AuthorisedLookupResult {
  classification: "AUTHORISED";
  person_name: string;
  register_number: string;
  mobile_number: string;
  authorisation_details: Record<string, any>;
}

async function getAuthToken(): Promise<string> {
  try {
    const stored = await getStoredSession();
    if (stored?.token) return stored.token;
  } catch {
    // fallback below
  }
  try {
    return localStorage.getItem("campus_token") || "";
  } catch {
    return "";
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getAuthToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") {
        detail = body.detail;
      } else if (Array.isArray(body?.detail) && body.detail[0]?.msg) {
        detail = body.detail[0].msg;
      }
    } catch {
      // keep default status message
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<T>;
}

export function fetchReports(statusFilter?: string): Promise<SecurityReport[]> {
  const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
  return apiRequest<SecurityReport[]>(`/api/v1/reports/${qs}`);
}

export function lookupAuthorisedPerson(identifier: string): Promise<AuthorisedLookupResult> {
  return apiRequest<AuthorisedLookupResult>(`/api/v1/reports/lookup/${encodeURIComponent(identifier.trim())}`);
}

export function resolveReportMediaSrc(src?: string | null): string {
  if (!src || !src.trim()) return "";
  const cleaned = src.trim();
  if (cleaned.startsWith("/media/")) {
    const host = typeof window !== "undefined" ? window.location.hostname : "";
    if (host === "localhost" || host === "127.0.0.1") {
      return `http://127.0.0.1:8000${cleaned}`;
    }
    return `${API_BASE_URL}${cleaned}`;
  }
  return cleaned;
}

const KNOWN_REPORT_PHOTO_BY_REG: Record<string, string> = {};

export function resolveReportScanPhoto(report: SecurityReport): string {
  const details = (report.authorisation_details || {}) as Record<string, any>;
  const reg = (report.register_number || "").trim().toUpperCase();
  const raw =
    details.scan_photo ||
    report.proof_photo ||
    details.photo_url ||
    (reg ? KNOWN_REPORT_PHOTO_BY_REG[reg] : "") ||
    "";
  return resolveReportMediaSrc(raw);
}

export function submitSecurityReport(payload: {
  classification: ReportClassification;
  case_type?: ReportCaseType;
  person_name?: string;
  mobile_number?: string;
  register_number?: string;
  location_block?: string;
  comments?: string;
  proof_photo?: string;
  scan_photo?: string;
  voice_note?: string;
  notify_cso?: boolean;
  client_submission_id?: string;
  access_log_id?: string;
}): Promise<SecurityReport> {
  return apiRequest<SecurityReport>("/api/v1/reports/", {
    method: "POST",
    body: JSON.stringify({ ...payload, comments: payload.comments ?? "" }),
  });
}

export function submitDirectActionReport(payload: {
  classification?: ReportClassification;
  case_type?: ReportCaseType;
  person_name?: string;
  mobile_number?: string;
  register_number?: string;
  location_block?: string;
  action_taken: string;
  notes?: string;
  cso_notes?: string;
  close_case?: boolean;
  questionnaire?: InvestigationQuestionnaire;
  proof_photo?: string;
  scan_photo?: string;
  voice_note?: string;
  client_submission_id?: string;
}): Promise<SecurityReport> {
  return apiRequest<SecurityReport>("/api/v1/reports/action-report", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function recordMaintenanceAction(
  reportId: string,
  comments: string,
  proofPhoto?: string,
  voiceNote?: string,
): Promise<SecurityReport> {
  return apiRequest<SecurityReport>(`/api/v1/reports/${encodeURIComponent(reportId)}/maintenance`, {
    method: "POST",
    body: JSON.stringify({
      comments,
      proof_photo: proofPhoto || undefined,
      voice_note: voiceNote || undefined,
    }),
  });
}

export function toggleMisbehaveReportFlag(reportId: string): Promise<SecurityReport> {
  return apiRequest<SecurityReport>(`/api/v1/reports/${encodeURIComponent(reportId)}/flag`, {
    method: "POST",
  });
}

export function escalateSecurityReport(
  reportId: string,
  comments: string,
  proofPhoto?: string,
  voiceNote?: string,
  questionnaire?: InvestigationQuestionnaire,
): Promise<SecurityReport> {
  return apiRequest<SecurityReport>(`/api/v1/reports/${encodeURIComponent(reportId)}/escalate`, {
    method: "POST",
    body: JSON.stringify({
      comments,
      proof_photo: proofPhoto || undefined,
      voice_note: voiceNote || undefined,
      questionnaire: questionnaire || undefined,
    }),
  });
}

export function saveCsoReportNotes(reportId: string, comments: string): Promise<SecurityReport> {
  return apiRequest<SecurityReport>(`/api/v1/reports/${encodeURIComponent(reportId)}/cso-notes`, {
    method: "POST",
    body: JSON.stringify({ comments }),
  });
}

export function takeCsoReportAction(
  reportId: string,
  comments: string,
  csoNotes?: string,
  closeCase = false,
): Promise<SecurityReport> {
  return apiRequest<SecurityReport>(`/api/v1/reports/${encodeURIComponent(reportId)}/action`, {
    method: "POST",
    body: JSON.stringify({
      comments,
      cso_notes: csoNotes?.trim() || undefined,
      close_case: closeCase,
    }),
  });
}

export function closeSecurityReport(reportId: string): Promise<SecurityReport> {
  return apiRequest<SecurityReport>(`/api/v1/reports/${encodeURIComponent(reportId)}/close`, {
    method: "POST",
  });
}

export function revokeSecurityReport(reportId: string, reason: string): Promise<SecurityReport> {
  return apiRequest<SecurityReport>(`/api/v1/reports/${encodeURIComponent(reportId)}/revoke`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function formatReportTimestamp(iso?: string | null): string {
  if (!iso) return "—";
  const date = parseBackendUtcDate(iso);
  if (!date) return iso.replace("T", " ").slice(0, 19);
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function reportStatusTone(status: string): "amber" | "blue" | "green" | "red" {
  switch (String(status || "").toUpperCase()) {
    case "UNDER INVESTIGATION":
    case "INVESTIGATION COMPLETED":
    case "ESCALATED TO CSO":
      return "blue";
    case "ACTION TAKEN":
    case "CLOSED":
      return "green";
    case "REVOKED":
      return "red";
    default:
      return "amber";
  }
}

export function generateClientSubmissionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rpt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatAuthDetailLabel(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function hasRealDetailValue(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  const text = String(val).trim();
  if (!text) return false;
  const lower = text.toLowerCase();
  return !["not on record", "not available", "n/a", "none", "null", "—", "-"].includes(lower);
}

export function ReportFormModal({
  isOpen,
  onClose,
  initialClassification,
  authorisedRegisterNumber,
  authorisedFallback,
  defaultLocation = "Main Gate",
  onSubmitted,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialClassification: ReportClassification;
  authorisedRegisterNumber?: string | null;
  authorisedFallback?: {
    name?: string;
    registerNumber?: string;
    mobileNumber?: string;
    authorisationDetails?: Record<string, any>;
  } | null;
  defaultLocation?: string;
  onSubmitted?: (report: SecurityReport) => void;
}) {
  const { tr } = useLanguage();
  const [classification, setClassification] = useState<ReportClassification>(initialClassification);
  const [personName, setPersonName] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [registerInput, setRegisterInput] = useState(authorisedRegisterNumber || "");
  const [comments, setComments] = useState("");
  const [lookupData, setLookupData] = useState<AuthorisedLookupResult | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedReport, setSubmittedReport] = useState<SecurityReport | null>(null);
  const [clientSubmissionId, setClientSubmissionId] = useState(generateClientSubmissionId);

  const performLookup = async (reg: string) => {
    const cleaned = reg.trim();
    if (!cleaned) {
      setLookupError(tr("Enter a Register Number / ID to fetch details.", "விவரங்களைப் பெற பதிவு எண் / அடையாள எண்ணை உள்ளிடவும்."));
      return;
    }
    setLookupLoading(true);
    setLookupError("");
    try {
      const data = await lookupAuthorisedPerson(cleaned);
      setLookupData(data);
    } catch (err: any) {
      setLookupData(null);
      setLookupError(err?.message || tr("Unable to fetch person record from database.", "தரவுத்தளத்திலிருந்து நபர் விவரங்களைப் பெற முடியவில்லை."));
    } finally {
      setLookupLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setClassification(initialClassification);
    setPersonName("");
    setMobileNumber("");
    setRegisterInput(authorisedRegisterNumber || "");
    setComments("");
    setLookupData(null);
    setLookupError("");
    setSubmitError("");
    setIsSubmitting(false);
    setSubmittedReport(null);
    setClientSubmissionId(generateClientSubmissionId());

    if (initialClassification === "AUTHORISED" && authorisedRegisterNumber) {
      void performLookup(authorisedRegisterNumber);
    }
  }, [isOpen, initialClassification, authorisedRegisterNumber]);

  if (!isOpen) return null;

  const activeAuthRecord = lookupData
    ? lookupData
    : authorisedFallback && authorisedRegisterNumber && registerInput.trim().toLowerCase() === authorisedRegisterNumber.trim().toLowerCase()
    ? {
        classification: "AUTHORISED" as const,
        person_name: authorisedFallback.name || "",
        register_number: authorisedFallback.registerNumber || authorisedRegisterNumber,
        mobile_number: authorisedFallback.mobileNumber || tr("Fetching from record...", "பதிவிலிருந்து பெறப்படுகிறது..."),
        authorisation_details: authorisedFallback.authorisationDetails || {},
      }
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitError("");

    const trimmedComments = comments.trim();
    if (!trimmedComments) {
      setSubmitError(tr("Comments / description is mandatory and cannot be empty.", "கருத்துகள் / விளக்கம் கட்டாயம்; காலியாக விட முடியாது."));
      return;
    }

    if (classification === "UNAUTHORISED") {
      const trimmedName = personName.trim();
      const trimmedMobile = mobileNumber.trim();
      if (!trimmedName) {
        setSubmitError(tr("Name is mandatory for an unauthorised person.", "அனுமதியற்ற நபருக்கு பெயர் கட்டாயம்."));
        return;
      }
      if (!trimmedMobile || trimmedMobile.replace(/\D/g, "").length < 7) {
        setSubmitError(tr("Please enter a valid mobile number.", "சரியான கைபேசி எண்ணை உள்ளிடவும்."));
        return;
      }

      setIsSubmitting(true);
      try {
        const created = await submitSecurityReport({
          classification: "UNAUTHORISED",
          person_name: trimmedName,
          mobile_number: trimmedMobile,
          location_block: defaultLocation,
          comments: trimmedComments,
          client_submission_id: clientSubmissionId,
        });
        setSubmittedReport(created);
        onSubmitted?.(created);
      } catch (err: any) {
        setSubmitError(err?.message || tr("Failed to submit report.", "அறிக்கையை சமர்ப்பிக்க முடியவில்லை."));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // CASE B: AUTHORISED
    const targetReg = (lookupData?.register_number || registerInput).trim();
    if (!targetReg) {
      setSubmitError(tr("Register Number / ID is required to fetch authorised person details.", "அங்கீகரிக்கப்பட்ட நபரின் விவரங்களைப் பெற பதிவு எண் / ID கட்டாயம்."));
      return;
    }
    if (!lookupData) {
      setSubmitError(tr("Please fetch and verify a valid database record before submitting.", "சமர்ப்பிக்கும் முன் தரவுத்தள பதிவைப் பெற்று சரிபார்க்கவும்."));
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await submitSecurityReport({
        classification: "AUTHORISED",
        register_number: targetReg,
        location_block: defaultLocation,
        comments: trimmedComments,
        client_submission_id: clientSubmissionId,
      });
      setSubmittedReport(created);
      onSubmitted?.(created);
    } catch (err: any) {
      setSubmitError(err?.message || tr("Failed to submit report.", "அறிக்கையை சமர்ப்பிக்க முடியவில்லை."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="dialog-backdrop report-modal-backdrop" role="presentation" onClick={() => !isSubmitting && onClose()}>
      <section
        className="dialog-card report-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-report-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="report-modal-header">
          <div className="report-modal-title-group">
            <span className="report-modal-icon">
              <ShieldAlert size={18} />
            </span>
            <div>
              <h3 id="security-report-modal-title">{tr("Submit Security Report", "பாதுகாப்பு அறிக்கை சமர்ப்பி")}</h3>
              <p>{tr("Direct routing to Supervisor & CSO Portals", "மேற்பார்வையாளர் & CSO தளங்களுக்கு நேரடி அனுப்புதல்")}</p>
            </div>
          </div>
          <button
            type="button"
            className="report-modal-close"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label={tr("Close", "மூடு")}
          >
            <X size={18} />
          </button>
        </div>

        {submittedReport ? (
          <div className="report-submit-success">
            <div className="report-success-banner">
              <CheckCircle2 size={24} />
              <div>
                <strong>{tr("Report Submitted Successfully", "அறிக்கை வெற்றிகரமாக சமர்ப்பிக்கப்பட்டது")}</strong>
                <p>{tr("Routed directly to both CSO Portal and Supervisor Portal.", "CSO தளம் மற்றும் மேற்பார்வையாளர் தளம் இரண்டிலும் நேரடியாகப் பகிரப்பட்டது.")}</p>
              </div>
            </div>
            <dl className="report-kv-grid">
              <div>
                <dt>{tr("Report ID", "அறிக்கை எண்")}</dt>
                <dd><strong>{submittedReport.report_id}</strong></dd>
              </div>
              <div>
                <dt>{tr("Status", "நிலை")}</dt>
                <dd><span className="status amber">{submittedReport.status}</span></dd>
              </div>
              <div>
                <dt>{tr("Classification", "வகைப்பாடு")}</dt>
                <dd>{submittedReport.classification}</dd>
              </div>
              <div>
                <dt>{tr("Person", "நபர்")}</dt>
                <dd>{submittedReport.person_name}</dd>
              </div>
              {submittedReport.register_number && (
                <div>
                  <dt>{tr("Register Number / ID", "பதிவு எண் / ID")}</dt>
                  <dd>{submittedReport.register_number}</dd>
                </div>
              )}
              <div>
                <dt>{tr("Mobile Number", "கைபேசி எண்")}</dt>
                <dd>{submittedReport.mobile_number}</dd>
              </div>
              <div className="full-span">
                <dt>{tr("Security Comments", "பாதுகாப்பு கருத்துகள்")}</dt>
                <dd>{submittedReport.security_comments}</dd>
              </div>
            </dl>
            <div className="dialog-actions">
              <button type="button" className="btn btn-primary" onClick={onClose}>
                {tr("Done", "முடிந்தது")}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="report-form-body">
            <div className="report-classification-row" role="group" aria-label={tr("Person Status", "நபர் நிலை")}>
              <button
                type="button"
                className={`report-class-pill ${classification === "AUTHORISED" ? "active auth" : ""}`}
                onClick={() => {
                  setClassification("AUTHORISED");
                  setSubmitError("");
                  if (registerInput.trim() && !lookupData) {
                    void performLookup(registerInput);
                  }
                }}
              >
                <UserCheck size={15} />
                {tr("AUTHORISED PERSON", "அங்கீகரிக்கப்பட்ட நபர்")}
              </button>
              <button
                type="button"
                className={`report-class-pill ${classification === "UNAUTHORISED" ? "active unauth" : ""}`}
                onClick={() => {
                  setClassification("UNAUTHORISED");
                  setSubmitError("");
                }}
              >
                <ShieldAlert size={15} />
                {tr("UNAUTHORISED PERSON", "அனுமதியற்ற நபர்")}
              </button>
            </div>

            {classification === "UNAUTHORISED" ? (
              <div className="report-fields-stack">
                <label className="field">
                  <span>{tr("Person Name", "நபரின் பெயர்")} *</span>
                  <VoiceCommentField
                    fieldId="security-report-person-name"
                    as="input"
                    value={personName}
                    onChangeValue={setPersonName}
                    placeholder={tr("Enter full name", "முழு பெயரை உள்ளிடவும்")}
                    required
                  />
                </label>
                <label className="field">
                  <span>{tr("Mobile Number", "கைபேசி எண்")} *</span>
                  <VoiceCommentField
                    fieldId="security-report-mobile-number"
                    as="input"
                    inputType="tel"
                    value={mobileNumber}
                    onChangeValue={setMobileNumber}
                    placeholder={tr("e.g. +91 98765 43210", "எ.கா. +91 98765 43210")}
                    required
                  />
                </label>
              </div>
            ) : (
              <div className="report-authorised-box">
                {!authorisedRegisterNumber && (
                  <div className="report-lookup-row">
                    <label className="field" style={{ flex: 1 }}>
                      <span>{tr("Register Number / Staff ID", "பதிவு எண் / பணியாளர் ID")} *</span>
                      <VoiceCommentField
                        fieldId="security-report-register-lookup"
                        as="input"
                        autoCapitalize="characters"
                        value={registerInput}
                        onChangeValue={setRegisterInput}
                        placeholder={tr("e.g. 22MBBS041", "எ.கா. 22MBBS041")}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary report-lookup-btn"
                      onClick={() => void performLookup(registerInput)}
                      disabled={lookupLoading}
                    >
                      <Search size={15} />
                      {lookupLoading ? tr("Fetching...", "பெறப்படுகிறது...") : tr("Fetch", "பெறு")}
                    </button>
                  </div>
                )}

                {lookupLoading && (
                  <div className="report-info-note">
                    {tr("Fetching verified details from database...", "தரவுத்தளத்திலிருந்து சரிபார்க்கப்பட்ட விவரங்கள் பெறப்படுகின்றன...")}
                  </div>
                )}

                {lookupError && (
                  <div className="report-error-banner">
                    <AlertTriangle size={15} />
                    <span>{lookupError}</span>
                  </div>
                )}

                {activeAuthRecord && (
                  <div className="report-verified-card">
                    <div className="report-verified-badge">
                      <ShieldCheck size={15} />
                      <span>{tr("Verified Database Record (Read-Only)", "சரிபார்க்கப்பட்ட தரவுத்தள பதிவு")}</span>
                    </div>
                    <dl className="report-kv-grid">
                      <div>
                        <dt>{tr("Name", "பெயர்")}</dt>
                        <dd><strong>{activeAuthRecord.person_name}</strong></dd>
                      </div>
                      <div>
                        <dt>{tr("Register Number / ID", "பதிவு எண் / ID")}</dt>
                        <dd>{activeAuthRecord.register_number}</dd>
                      </div>
                      <div>
                        <dt>{tr("Mobile Number", "கைபேசி எண்")}</dt>
                        <dd>{activeAuthRecord.mobile_number}</dd>
                      </div>
                      {Object.entries(activeAuthRecord.authorisation_details || {}).map(([key, val]) => {
                        if (val === null || val === undefined || val === "") return null;
                        if (key === "register_number" || key === "authorisation_status") return null;
                        return (
                          <div key={key}>
                            <dt>{formatAuthDetailLabel(key)}</dt>
                            <dd>{String(val)}</dd>
                          </div>
                        );
                      })}
                    </dl>
                  </div>
                )}
              </div>
            )}

            <label className="field">
              <span>{tr("Comments / Description", "கருத்துகள் / விளக்கம்")} *</span>
              <VoiceCommentField
                fieldId="security-report-comments"
                value={comments}
                onChangeValue={(val) => {
                  setComments(val);
                  if (val.trim()) setSubmitError("");
                }}
                rows={3}
                placeholder={tr(
                  "Describe the incident or observation (English or தமிழ் speech supported)...",
                  "சம்பவம் அல்லது கவனிக்கப்பட்டதை விவரிக்கவும் (தமிழ் அல்லது ஆங்கிலம் பேசலாம்)..."
                )}
              />
            </label>

            {submitError && (
              <div className="report-error-banner">
                <AlertTriangle size={15} />
                <span>{submitError}</span>
              </div>
            )}

            <div className="dialog-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={isSubmitting}>
                {tr("Cancel", "ரத்து செய்")}
              </button>
              <button type="submit" className="btn btn-report-red" disabled={isSubmitting || (classification === "AUTHORISED" && lookupLoading)}>
                <Send size={15} />
                {isSubmitting ? tr("Submitting...", "சமர்ப்பிக்கப்படுகிறது...") : tr("Submit", "சமர்ப்பி")}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

export function ReportDetailModal({
  report,
  role,
  onClose,
  onReportUpdated,
}: {
  report: SecurityReport;
  role: "security" | "supervisor" | "cso" | "manager" | "admin";
  onClose: () => void;
  onReportUpdated: (updated: SecurityReport) => void;
}) {
  const { isTamil, tr } = useLanguage();
  const [actionMode, setActionMode] = useState<"escalate" | "action" | "revoke" | "notes" | "cso_notes" | null>(null);
  const [actionText, setActionText] = useState("");
  const [csoNotesDraft, setCsoNotesDraft] = useState("");
  const [closeOnAction, setCloseOnAction] = useState(true);
  const [qPersonName, setQPersonName] = useState(report.person_name || "");
  const [qContactNumber, setQContactNumber] = useState(report.mobile_number || "");
  const [qAddress, setQAddress] = useState("");
  const [qPurpose, setQPurpose] = useState("");
  const [qLocation, setQLocation] = useState(report.location_block || "Main Gate");
  const [qVisitedLocation, setQVisitedLocation] = useState(true);
  const [escalateProofPhoto, setEscalateProofPhoto] = useState<string | null>(null);
  const [escalateVoiceNote, setEscalateVoiceNote] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFlagging, setIsFlagging] = useState(false);

  const isRevoked = report.status === "REVOKED";
  const isClosedFinal = report.status === "CLOSED";
  const isActionTaken = report.status === "ACTION TAKEN";
  const isClosed = isRevoked || isActionTaken || isClosedFinal;
  const isInvestigationDone = isInvestigationCompletedStatus(report.status);
  const existingQ = (report.investigation_questionnaire ||
    report.authorisation_details?.investigation_questionnaire ||
    null) as InvestigationQuestionnaire | null;

  useEffect(() => {
    const canSupervisorInvestigateNow =
      role === "supervisor" && !isClosed && !isInvestigationDone;
    setActionMode(canSupervisorInvestigateNow ? "escalate" : null);
    setActionText(canSupervisorInvestigateNow ? (report.maintenance_comments || "") : "");
    setCsoNotesDraft(report.cso_notes || report.authorisation_details?.cso_notes || "");
    setCloseOnAction(true);
    setQPersonName(existingQ?.person_name || report.person_name || "");
    setQContactNumber(existingQ?.contact_number || (report.mobile_number === "Not provided" ? "" : report.mobile_number || ""));
    setQAddress(existingQ?.address || "");
    setQPurpose(existingQ?.purpose || "");
    setQLocation(existingQ?.incident_location || report.location_block || "Main Gate");
    setQVisitedLocation(existingQ?.visited_location !== false);
    setEscalateProofPhoto(null);
    setEscalateVoiceNote(null);
    setActionError("");
    setIsSubmitting(false);
  }, [report.report_id, report.status, role]);

  const canSupervisorEscalate = role === "supervisor" && !isClosed && !isInvestigationDone;
  const canSupervisorAddNotes = role === "supervisor" && !isClosed && !isInvestigationDone;
  const canCsoAddNotes = role === "cso" && !isClosed;
  const canCsoAct = role === "cso" && !isClosed;
  const canCsoRevoke = role === "cso" && !isClosed;
  const canCsoClose = role === "cso" && isActionTaken;

  const submitWorkflowAction = async () => {
    if (!actionMode || isSubmitting) return;
    const cleaned = actionText.trim();
    if (!cleaned) {
      setActionError(
        actionMode === "revoke"
          ? tr("A mandatory revocation reason is required.", "ரத்து செய்வதற்கான காரணம் கட்டாயம்.")
          : actionMode === "notes" || actionMode === "cso_notes"
          ? tr("Please enter notes/comments before saving.", "சேமிக்கும் முன் குறிப்புகளை உள்ளிடவும்.")
          : actionMode === "action"
          ? tr("Please enter the action taken details.", "எடுக்கப்பட்ட நடவடிக்கை விவரங்களை உள்ளிடவும்.")
          : tr("Please complete the investigation findings before submitting.", "சமர்ப்பிக்கும் முன் விசாரணை முடிவுகளை உள்ளிடவும்.")
      );
      return;
    }

    setIsSubmitting(true);
    setActionError("");
    try {
      let updated: SecurityReport;
      if (actionMode === "escalate") {
        updated = await escalateSecurityReport(
          report.report_id,
          cleaned,
          escalateProofPhoto || undefined,
          escalateVoiceNote || undefined,
          {
            person_name: qPersonName.trim() || report.person_name,
            contact_number: qContactNumber.trim() || report.mobile_number,
            address: qAddress.trim() || undefined,
            purpose: qPurpose.trim() || undefined,
            incident_location: qLocation.trim() || report.location_block,
            visited_location: qVisitedLocation,
            findings: cleaned,
          },
        );
      } else if (actionMode === "notes") {
        updated = await recordMaintenanceAction(
          report.report_id,
          cleaned,
          escalateProofPhoto || undefined,
          escalateVoiceNote || undefined,
        );
      } else if (actionMode === "cso_notes") {
        updated = await saveCsoReportNotes(report.report_id, cleaned);
      } else if (actionMode === "action") {
        updated = await takeCsoReportAction(report.report_id, cleaned, csoNotesDraft, closeOnAction);
      } else {
        updated = await revokeSecurityReport(report.report_id, cleaned);
      }
      setActionMode(null);
      setActionText("");
      setEscalateProofPhoto(null);
      setEscalateVoiceNote(null);
      onReportUpdated(updated);
    } catch (err: any) {
      setActionError(err?.message || tr("Action failed. Please try again.", "செயல் தோல்வியடைந்தது. மீண்டும் முயற்சிக்கவும்."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const isMisbehave = isMisbehaveReport(report);
  const isStaffRecord = isMisbehave && report.authorisation_details?.person_type === "Staff";
  const authDetails = report.authorisation_details || {};

  const resolveReportMediaUrl = (raw?: string | null) => {
    const src = (raw || "").trim();
    if (!src) return "";
    if (src.startsWith("data:") || src.startsWith("http://") || src.startsWith("https://")) return src;
    if (src.startsWith("/media/")) {
      const host = typeof window !== "undefined" ? window.location.hostname : "";
      if (host === "localhost" || host === "127.0.0.1") {
        return `http://127.0.0.1:8000${src}`;
      }
      return `${API_BASE_URL}${src}`;
    }
    return src;
  };
  const resolvedReportVoiceNote = resolveReportMediaSrc(report.voice_note);
  const regKey = (report.register_number || "").trim().toUpperCase();
  const resolvedScanPhoto = resolveReportMediaSrc(
    authDetails.scan_photo ||
      authDetails.photo_url ||
      (regKey ? KNOWN_REPORT_PHOTO_BY_REG[regKey] : "") ||
      null,
  );
  const resolvedReportProofPhoto = resolveReportMediaSrc(report.proof_photo);
  const resolvedSupervisorVoiceNote = resolveReportMediaSrc(authDetails.supervisor_voice_note);
  const resolvedSupervisorProofPhoto = resolveReportMediaSrc(authDetails.supervisor_proof_photo);
  const showSeparateProofPhoto =
    Boolean(resolvedReportProofPhoto) && resolvedReportProofPhoto !== resolvedScanPhoto;

  const primaryNotesAvailable = Boolean(
    report.security_comments.trim() ||
    report.voice_note ||
    resolvedScanPhoto ||
    resolvedReportProofPhoto ||
    report.maintenance_comments ||
    report.supervisor_comments ||
    report.cso_comments ||
    report.revocation_reason
  );

  const personDetailRows: Array<{ label: string; value: string; bold?: boolean }> = [];
  if (isStaffRecord) {
    if (hasRealDetailValue(report.person_name)) personDetailRows.push({ label: tr("Name", "பெயர்"), value: report.person_name, bold: true });
    if (hasRealDetailValue(report.register_number || authDetails.employee_id)) personDetailRows.push({ label: tr("Employee ID", "பணியாளர் எண்"), value: String(report.register_number || authDetails.employee_id) });
    if (hasRealDetailValue(authDetails.designation)) personDetailRows.push({ label: tr("Designation", "பதவி"), value: String(authDetails.designation) });
    if (hasRealDetailValue(authDetails.department)) personDetailRows.push({ label: tr("Department", "துறை"), value: String(authDetails.department) });
    if (hasRealDetailValue(report.mobile_number)) personDetailRows.push({ label: tr("Mobile Number", "கைபேசி எண்"), value: report.mobile_number });
  } else if (isMisbehave) {
    if (hasRealDetailValue(report.person_name)) personDetailRows.push({ label: tr("Name", "பெயர்"), value: report.person_name, bold: true });
    if (hasRealDetailValue(report.register_number)) personDetailRows.push({ label: tr("Register Number", "பதிவு எண்"), value: String(report.register_number) });
    if (hasRealDetailValue(authDetails.department)) personDetailRows.push({ label: tr("Department", "துறை"), value: String(authDetails.department) });
    if (hasRealDetailValue(authDetails.year)) personDetailRows.push({ label: tr("Year", "ஆண்டு"), value: String(authDetails.year) });
    if (hasRealDetailValue(authDetails.batch)) personDetailRows.push({ label: tr("Batch", "தொகுதி"), value: String(authDetails.batch) });
    if (hasRealDetailValue(authDetails.residence_type)) {
      const normalizedAccomm =
        String(authDetails.residence_type).trim() === "Hostel"
          ? "Hosteller"
          : String(authDetails.residence_type);
      personDetailRows.push({ label: tr("Accommodation Type", "தங்குமிட வகை"), value: normalizedAccomm });
    }
    if (hasRealDetailValue(authDetails.hostel_name)) personDetailRows.push({ label: tr("Hostel Name", "விடுதி பெயர்"), value: String(authDetails.hostel_name) });
    if (hasRealDetailValue(authDetails.room_number)) personDetailRows.push({ label: tr("Room Number", "அறை எண்"), value: String(authDetails.room_number) });
    if (hasRealDetailValue(authDetails.bus_route)) personDetailRows.push({ label: tr("Bus Route", "பேருந்து வழி"), value: String(authDetails.bus_route) });
    if (hasRealDetailValue(authDetails.bus_boarding_point)) personDetailRows.push({ label: tr("Boarding Point", "ஏறும் இடம்"), value: String(authDetails.bus_boarding_point) });
  } else {
    if (hasRealDetailValue(report.person_name)) personDetailRows.push({ label: tr("Person's Name", "நபரின் பெயர்"), value: report.person_name, bold: true });
    if (hasRealDetailValue(report.mobile_number)) personDetailRows.push({ label: tr("Mobile Number", "கைபேசி எண்"), value: report.mobile_number });
    if (hasRealDetailValue(report.register_number)) personDetailRows.push({ label: tr("Register Number", "பதிவு எண்"), value: String(report.register_number) });
  }

  return (
    <div className="dialog-backdrop report-modal-backdrop" role="presentation" onClick={() => !isSubmitting && onClose()}>
      <section
        className="dialog-card report-modal-card report-detail-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-detail-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="report-modal-header">
          <div className="report-modal-title-group">
            <span className="report-modal-icon">
              <FileText size={18} />
            </span>
            <div>
              <h3 id="report-detail-title">
                {isMisbehave ? tr("Misbehave", "தவறான நடத்தை") : tr("Unauthorised", "அனுமதியற்றது")}
              </h3>
              <p>
                {report.report_id} · {formatReportTimestamp(report.created_at)}
              </p>
            </div>
          </div>
          <button type="button" className="report-modal-close" onClick={onClose} disabled={isSubmitting} aria-label={tr("Close", "மூடு")}>
            <X size={18} />
          </button>
        </div>

        <div className="report-detail-scroll">
          <div className="report-status-bar">
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              {role === "cso" && isMisbehave && (
                <button
                  type="button"
                  disabled={isFlagging || isSubmitting}
                  aria-pressed={Boolean(report.is_flagged)}
                  aria-label={report.is_flagged ? "Unflag CVRT HIGH" : "Flag as CVRT HIGH"}
                  title={report.is_flagged ? "Flagged [CVRT HIGH] — Click to unflag" : "Flag as [CVRT HIGH] (Retain for 2 months)"}
                  onClick={async () => {
                    if (isFlagging || isSubmitting) return;
                    setIsFlagging(true);
                    setActionError("");
                    try {
                      const updated = await toggleMisbehaveReportFlag(report.report_id);
                      onReportUpdated(updated);
                    } catch (err: any) {
                      setActionError(err?.message || tr("Failed to update flag.", "கொடியைப் புதுப்பிக்க முடியவில்லை."));
                    } finally {
                      setIsFlagging(false);
                    }
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "4px 8px",
                    borderRadius: "8px",
                    border: "1px solid #991b1b",
                    background: report.is_flagged ? "#fef2f2" : "#ffffff",
                    color: "#8b0000",
                    fontSize: "12px",
                    fontWeight: 800,
                    cursor: isFlagging ? "wait" : "pointer",
                  }}
                >
                  <Flag
                    size={15}
                    color="#8b0000"
                    fill={report.is_flagged ? "#8b0000" : "none"}
                  />
                </button>
              )}
              <span className={`status ${reportStatusTone(report.status)}`}>{translateStatusText(isTamil, report.status)}</span>
            </div>
            <span className={`report-class-tag ${isMisbehave ? "misbehave" : "unauth"}`}>
              {isMisbehave ? tr("MISBEHAVE", "தவறான நடத்தை") : tr("UNAUTHORISED", "அனுமதியற்றது")}
            </span>
          </div>

          <div className="report-section-box report-primary-box">
            <h4>{tr("Reported Details & Evidence", "புகார் விவரங்கள் & ஆதாரங்கள்")}</h4>
            <dl className="report-kv-grid">
              <div>
                <dt>{tr("Location", "இடம்")}</dt>
                <dd>{report.location_block}</dd>
              </div>
              <div>
                <dt>{tr("Date & Time", "தேதி & நேரம்")}</dt>
                <dd>{formatReportTimestamp(report.created_at)}</dd>
              </div>
              <div className="full-span">
                <dt>{tr("Reported By", "அறிக்கை அளித்தவர்")}</dt>
                <dd>{report.reported_by_name}</dd>
              </div>
            </dl>

            {report.security_comments.trim() && (
              <div className="report-sub-block">
                <span className="report-sub-label">{tr("Notes / Observation", "குறிப்புகள் / விளக்கம்")}</span>
                <p className="report-comment-text">{report.security_comments}</p>
              </div>
            )}

            {resolvedReportVoiceNote && (
              <div className="report-sub-block report-voice-note-box">
                <strong>
                  <Mic size={13} />
                  {tr("Voice Note", "குரல் குறிப்பு")}
                </strong>
                <audio
                  controls
                  preload="metadata"
                  src={resolvedReportVoiceNote}
                  className="report-voice-audio"
                />
              </div>
            )}

            {resolvedScanPhoto && (
              <div className="report-sub-block">
                <span className="report-sub-label">{tr("Scan Photo", "ஸ்கேன் போது எடுக்கப்பட்ட புகைப்படம்")}</span>
                <div className="report-media-grid">
                  <div className="report-media-item">
                    <img
                      src={resolvedScanPhoto}
                      alt={`${report.person_name} scan capture`}
                      className={`report-media-img ${getPhotoDeviationClass({
                        isUnauthorized: report.classification === "UNAUTHORISED",
                        accommodationType: authDetails.residence_type,
                        routeNumber: authDetails.bus_route,
                        transportationType: authDetails.bus_route ? "College Bus" : undefined,
                      })}`}
                    />
                  </div>
                </div>
              </div>
            )}

            {showSeparateProofPhoto && (
              <div className="report-sub-block">
                <span className="report-sub-label">{tr("Attached Image", "இணைக்கப்பட்ட படம்")}</span>
                <div className="report-media-grid">
                  <div className="report-media-item">
                    <img
                      src={resolvedReportProofPhoto}
                      alt="Reported proof"
                      className={`report-media-img ${getPhotoDeviationClass({
                        isUnauthorized: report.classification === "UNAUTHORISED",
                        accommodationType: authDetails.residence_type,
                        routeNumber: authDetails.bus_route,
                        transportationType: authDetails.bus_route ? "College Bus" : undefined,
                      })}`}
                    />
                  </div>
                </div>
              </div>
            )}

            {!primaryNotesAvailable && (
              <p className="report-empty-note">{tr("No notes, voice note, or image attached.", "குறிப்புகள், குரல் குறிப்பு அல்லது படம் எதுவும் இணைக்கப்படவில்லை.")}</p>
            )}
          </div>

          {report.maintenance_comments && (
            <div className="report-section-box report-box-blue">
              <h4>
                {isMisbehave
                  ? tr("Supervisor Notes", "மேற்பார்வையாளர் குறிப்புகள்")
                  : tr("Maintenance Query / Comments", "பராமரிப்பு கேள்வி / கருத்துகள்")}
              </h4>
              <p className="report-comment-text">{report.maintenance_comments}</p>
              {resolvedSupervisorVoiceNote && resolvedSupervisorVoiceNote !== resolvedReportVoiceNote && (
                <div className="report-sub-block report-voice-note-box">
                  <strong>
                    <Mic size={13} />
                    {tr("Voice Note", "குரல் குறிப்பு")}
                  </strong>
                  <audio
                    controls
                    preload="metadata"
                    src={resolvedSupervisorVoiceNote}
                    className="report-voice-audio"
                  />
                </div>
              )}
              {resolvedSupervisorProofPhoto && resolvedSupervisorProofPhoto !== resolvedReportProofPhoto && (
                <div className="report-sub-block">
                  <span className="report-sub-label">{tr("Attached Image", "இணைக்கப்பட்ட படம்")}</span>
                  <div className="report-media-grid">
                    <div className="report-media-item">
                      <img
                        src={resolvedSupervisorProofPhoto}
                        alt="Supervisor attached proof"
                        className="report-media-img"
                      />
                    </div>
                  </div>
                </div>
              )}
              <small>
                {report.maintenance_by_name} ({report.maintenance_by_id}) · {formatReportTimestamp(report.maintenance_at)}
              </small>
            </div>
          )}

          {report.supervisor_comments && role !== "security" && (
            <div className="report-section-box report-box-blue">
              <h4>
                {tr("Supervisor Investigation Details", "மேற்பார்வையாளர் விசாரணை விவரங்கள்")}
              </h4>
              <p className="report-comment-text">{report.supervisor_comments}</p>
              {existingQ && (
                <dl className="report-kv-grid" style={{ marginTop: 10 }}>
                  {existingQ.visited_location !== undefined && (
                    <div>
                      <dt>{tr("Visited Location", "இடத்தைப் பார்வையிட்டாரா")}</dt>
                      <dd>{existingQ.visited_location ? tr("Yes", "ஆம்") : tr("No", "இல்லை")}</dd>
                    </div>
                  )}
                  {existingQ.incident_location && (
                    <div>
                      <dt>{tr("Verified Location", "சரிபார்க்கப்பட்ட இடம்")}</dt>
                      <dd>{existingQ.incident_location}</dd>
                    </div>
                  )}
                  {existingQ.person_name && (
                    <div>
                      <dt>{tr("Verified Name", "சரிபார்க்கப்பட்ட பெயர்")}</dt>
                      <dd>{existingQ.person_name}</dd>
                    </div>
                  )}
                  {existingQ.contact_number && existingQ.contact_number !== "Not provided" && (
                    <div>
                      <dt>{tr("Contact Number", "தொடர்பு எண்")}</dt>
                      <dd>{existingQ.contact_number}</dd>
                    </div>
                  )}
                  {existingQ.address && (
                    <div>
                      <dt>{tr("Address", "முகவரி")}</dt>
                      <dd>{existingQ.address}</dd>
                    </div>
                  )}
                  {existingQ.purpose && (
                    <div>
                      <dt>{tr("Purpose / Context", "நோக்கம் / விவரம்")}</dt>
                      <dd>{existingQ.purpose}</dd>
                    </div>
                  )}
                </dl>
              )}
              <small>
                {report.supervisor_name} ({report.supervisor_id}) · {formatReportTimestamp(report.escalated_at || report.action_taken_at)}
              </small>
            </div>
          )}

          {(report.cso_notes || authDetails.cso_notes) && (role === "cso" || role === "admin" || role === "manager") && (
            <div className="report-section-box report-box-blue">
              <h4>{tr("CSO Notes", "CSO குறிப்புகள்")}</h4>
              <p className="report-comment-text">{report.cso_notes || authDetails.cso_notes}</p>
              {(report.cso_notes_by_name || authDetails.cso_notes_by_name) && (
                <small>
                  {report.cso_notes_by_name || authDetails.cso_notes_by_name} · {formatReportTimestamp(report.cso_notes_at || authDetails.cso_notes_at)}
                </small>
              )}
            </div>
          )}

          {report.cso_comments && role !== "security" && (
            <div className="report-section-box report-box-green">
              <h4>{tr("Final Action Taken", "எடுக்கப்பட்ட இறுதி நடவடிக்கை")}</h4>
              <p className="report-comment-text">{report.cso_comments}</p>
              <small>
                {report.cso_name} ({report.cso_id}) · {formatReportTimestamp(report.action_taken_at)}
              </small>
            </div>
          )}

          {report.revocation_reason && role !== "security" && (
            <div className="report-section-box report-box-red">
              <h4>{tr("Revocation Reason", "ரத்து செய்வதற்கான காரணம்")}</h4>
              <p className="report-comment-text">{report.revocation_reason}</p>
              <small>
                {report.revoked_by_name} ({report.revoked_by_role?.toUpperCase()}) · {formatReportTimestamp(report.revoked_at)}
              </small>
            </div>
          )}

          {personDetailRows.length > 0 && (
            <div className="report-section-box">
              <h4>
                {isStaffRecord
                  ? tr("Staff Details", "பணியாளர் விவரங்கள்")
                  : isMisbehave
                  ? tr("Student Details", "மாணவர் விவரங்கள்")
                  : tr("Person Details", "நபர் விவரங்கள்")}
              </h4>
              <dl className="report-kv-grid">
                {personDetailRows.map((item) => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>{item.bold ? <strong>{item.value}</strong> : item.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {isClosed && (
            <div className="report-closed-notice">
              <XCircle size={15} />
              <span>
                {isRevoked
                  ? tr("This report is REVOKED. No further escalation or action is permitted.", "இந்த அறிக்கை ரத்து செய்யப்பட்டது. மேலும் எந்த நடவடிக்கையும் அனுமதிக்கப்படாது.")
                  : report.status === "CLOSED"
                  ? tr("This case is CLOSED. No further modification is permitted.", "இந்த வழக்கு மூடப்பட்டது. இனி மாற்றம் செய்ய இயலாது.")
                  : tr("Final Action Taken recorded by CSO.", "CSO மூலம் இறுதி நடவடிக்கை பதிவு செய்யப்பட்டது.")}
              </span>
            </div>
          )}

          {actionMode && (
            <div className="report-action-editor">
              {actionMode === "escalate" && role === "supervisor" && (
                <div className="report-fields-stack" style={{ marginBottom: 10 }}>
                  <label className="field">
                    <span>{tr("Visited Incident Location?", "சம்பவ இடத்தைப் பார்வையிட்டீர்களா?")}</span>
                    <select
                      value={qVisitedLocation ? "yes" : "no"}
                      onChange={(e) => setQVisitedLocation(e.target.value === "yes")}
                      disabled={isSubmitting}
                    >
                      <option value="yes">{tr("Yes · Visited location & investigated", "ஆம் · இடத்தைப் பார்வையிட்டு விசாரித்தேன்")}</option>
                      <option value="no">{tr("No · Verified remotely", "இல்லை · தொலைவிலிருந்து சரிபார்த்தேன்")}</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>{tr("Incident Location", "சம்பவ இடம்")}</span>
                    <select
                      value={qLocation}
                      onChange={(e) => setQLocation(e.target.value)}
                      disabled={isSubmitting}
                    >
                      {Array.from(new Set([qLocation, ...CAMPUS_LOCATION_OPTIONS].filter(Boolean))).map((loc) => (
                        <option key={loc} value={loc}>{loc}</option>
                      ))}
                    </select>
                  </label>
                  {!isMisbehave && (
                    <>
                      <label className="field">
                        <span>{tr("Person Name", "நபரின் பெயர்")}</span>
                        <VoiceCommentField
                          fieldId={`q-person-${report.report_id}`}
                          as="input"
                          value={qPersonName}
                          onChangeValue={setQPersonName}
                          placeholder={tr("Enter verified name", "சரிபார்க்கப்பட்ட பெயரை உள்ளிடவும்")}
                        />
                      </label>
                      <label className="field">
                        <span>{tr("Contact Number", "தொடர்பு எண்")}</span>
                        <VoiceCommentField
                          fieldId={`q-contact-${report.report_id}`}
                          as="input"
                          inputType="tel"
                          value={qContactNumber}
                          onChangeValue={setQContactNumber}
                          placeholder={tr("Enter mobile number", "கைபேசி எண்ணை உள்ளிடவும்")}
                        />
                      </label>
                      <label className="field">
                        <span>{tr("Address", "முகவரி")}</span>
                        <VoiceCommentField
                          fieldId={`q-address-${report.report_id}`}
                          value={qAddress}
                          onChangeValue={setQAddress}
                          rows={2}
                          placeholder={tr("Enter address or hostel/department details", "முகவரி அல்லது துறை விவரங்களை உள்ளிடவும்")}
                        />
                      </label>
                    </>
                  )}
                  <label className="field">
                    <span>{tr("Purpose / Incident Context", "நோக்கம் / சம்பவ விவரம்")}</span>
                    <VoiceCommentField
                      fieldId={`q-purpose-${report.report_id}`}
                      as="input"
                      value={qPurpose}
                      onChangeValue={setQPurpose}
                      placeholder={tr("Reason for entry / incident context", "வருகையின் நோக்கம் / சம்பவ சூழல்")}
                    />
                  </label>
                </div>
              )}

              <label className="field">
                <span>
                  {actionMode === "escalate"
                    ? tr("Supervisor Investigation Findings & Notes", "மேற்பார்வையாளர் விசாரணை முடிவுகள் & குறிப்புகள்")
                    : actionMode === "notes"
                    ? tr("Investigation Notes", "விசாரணைக் குறிப்புகள்")
                    : actionMode === "cso_notes"
                    ? tr("CSO Notes", "CSO குறிப்புகள்")
                    : actionMode === "action"
                    ? tr("Final Action Taken", "எடுக்கப்பட்ட இறுதி நடவடிக்கை")
                    : tr("Why is this report / restriction being revoked?", "இந்த அறிக்கை / கட்டுப்பாடு ஏன் ரத்து செய்யப்படுகிறது?")}{" "}
                  *
                </span>
                <VoiceCommentField
                  fieldId={`report-action-voice-${report.report_id}-${actionMode}`}
                  value={actionText}
                  onChangeValue={(val) => {
                    setActionText(val);
                    if (val.trim()) setActionError("");
                  }}
                  rows={3}
                  placeholder={
                    actionMode === "revoke"
                      ? tr("Enter mandatory revocation reason (English or தமிழ்)...", "ரத்து செய்வதற்கான காரணத்தை உள்ளிடவும் (தமிழ் அல்லது ஆங்கிலம்)...")
                      : actionMode === "notes"
                      ? tr("Enter investigation notes (English or தமிழ் speech supported)...", "விசாரணைக் குறிப்புகளை உள்ளிடவும்...")
                      : actionMode === "cso_notes"
                      ? tr("Enter CSO notes (English or தமிழ் speech supported)...", "CSO குறிப்புகளை உள்ளிடவும்...")
                      : actionMode === "action"
                      ? tr("Enter final action taken (English or தமிழ் speech supported)...", "எடுக்கப்பட்ட இறுதி நடவடிக்கையை உள்ளிடவும்...")
                      : tr("Summarize investigation findings before forwarding to CSO...", "CSO-வுக்கு அனுப்பும் முன் விசாரணை முடிவுகளை உள்ளிடவும்...")
                  }
                />
              </label>

              {actionMode === "action" && role === "cso" && (
                <label className="bulk-row-select" style={{ marginTop: 8, display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={closeOnAction}
                    onChange={(e) => setCloseOnAction(e.target.checked)}
                    disabled={isSubmitting}
                  />
                  <span>{tr("Close case immediately after submitting Action Taken", "நடவடிக்கை சமர்ப்பித்தவுடன் வழக்கை மூடு")}</span>
                </label>
              )}

              {(actionMode === "escalate" || actionMode === "notes") && role === "supervisor" && (
                <>
                  <VoiceNoteRecorder
                    value={escalateVoiceNote}
                    onChangeValue={setEscalateVoiceNote}
                    disabled={isSubmitting}
                  />
                  <ProofPhotoPicker
                    photo={escalateProofPhoto}
                    onChangePhoto={setEscalateProofPhoto}
                  />
                </>
              )}
              {actionError && (
                <div className="report-error-banner">
                  <AlertTriangle size={15} />
                  <span>{actionError}</span>
                </div>
              )}
              <div className="dialog-actions">
                {!(actionMode === "escalate" && role === "supervisor") && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={isSubmitting}
                    onClick={() => {
                      setActionMode(null);
                      setActionText("");
                      setEscalateProofPhoto(null);
                      setEscalateVoiceNote(null);
                      setActionError("");
                    }}
                  >
                    {tr("Cancel", "ரத்து செய்")}
                  </button>
                )}
                {actionMode === "escalate" && role === "supervisor" && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={isSubmitting}
                    onClick={async () => {
                      const cleaned = actionText.trim();
                      if (!cleaned) {
                        setActionError(tr("Please enter investigation notes before saving.", "சேமிக்கும் முன் விசாரணைக் குறிப்புகளை உள்ளிடவும்."));
                        return;
                      }
                      setIsSubmitting(true);
                      setActionError("");
                      try {
                        const updated = await recordMaintenanceAction(
                          report.report_id,
                          cleaned,
                          escalateProofPhoto || undefined,
                          escalateVoiceNote || undefined,
                        );
                        onReportUpdated(updated);
                      } catch (err: any) {
                        setActionError(err?.message || tr("Failed to save notes.", "குறிப்புகளைச் சேமிக்க முடியவில்லை."));
                      } finally {
                        setIsSubmitting(false);
                      }
                    }}
                  >
                    {tr("Save Notes (Under Investigation)", "குறிப்புகளைச் சேமி")}
                  </button>
                )}
                <button
                  type="button"
                  className={`btn ${actionMode === "revoke" ? "btn-report-red" : actionMode === "action" ? "btn-success" : "btn-primary"}`}
                  disabled={isSubmitting}
                  onClick={() => void submitWorkflowAction()}
                >
                  {isSubmitting
                    ? tr("Saving...", "சேமிக்கப்படுகிறது...")
                    : actionMode === "escalate"
                    ? tr("Submit", "சமர்ப்பி")
                    : actionMode === "action"
                    ? tr("Submit Final Action", "இறுதி நடவடிக்கையைச் சமர்ப்பி")
                    : tr("Confirm", "உறுதி செய்")}
                </button>
              </div>
            </div>
          )}
        </div>

        {!actionMode && (canSupervisorEscalate || canSupervisorAddNotes || canCsoAct || canCsoClose || canCsoRevoke) && (
          <div className="dialog-actions">
            {canSupervisorEscalate && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setActionMode("escalate");
                  setActionText(report.maintenance_comments || "");
                  setActionError("");
                }}
              >
                {tr("Open Investigation Questionnaire", "விசாரணைப் படிவத்தைத் திற")}
              </button>
            )}
            {canCsoAct && (
              <button
                type="button"
                className="btn btn-success"
                onClick={() => {
                  setActionMode("action");
                  setActionText("");
                  setActionError("");
                }}
              >
                {tr("Enter Action Taken", "நடவடிக்கையைப் பதிவு செய்")}
              </button>
            )}
            {canCsoClose && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={isSubmitting}
                onClick={async () => {
                  setIsSubmitting(true);
                  setActionError("");
                  try {
                    const updated = await closeSecurityReport(report.report_id);
                    onReportUpdated(updated);
                  } catch (err: any) {
                    setActionError(err?.message || tr("Failed to close case.", "வழக்கை மூட முடியவில்லை."));
                  } finally {
                    setIsSubmitting(false);
                  }
                }}
              >
                {tr("Close Case", "வழக்கை மூடு")}
              </button>
            )}
            {canCsoRevoke && (
              <button
                type="button"
                className="btn btn-report-red"
                onClick={() => {
                  setActionMode("revoke");
                  setActionText("");
                  setActionError("");
                }}
              >
                {tr("REVOKE", "ரத்து செய்")}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export function ReportAlertCard({
  report,
  onOpen,
}: {
  report: SecurityReport;
  onOpen: (report: SecurityReport) => void;
}) {
  const { isTamil, tr } = useLanguage();
  const isClosed = isClosedReportStatus(report.status);
  const isMisbehave = isMisbehaveReport(report);
  const tone = reportStatusTone(report.status);
  const scanPhoto = resolveReportScanPhoto(report);
  const hasPhoto = Boolean(scanPhoto);
  const previewText =
    report.cso_comments?.trim() ||
    report.supervisor_comments?.trim() ||
    report.security_comments?.trim() ||
    report.maintenance_comments?.trim() ||
    tr("Misbehave alert sent to Supervisor", "மேற்பார்வையாளருக்கு அனுப்பப்பட்ட தவறான நடத்தை எச்சரிக்கை");

  return (
    <article
      className={`alert-card ${isMisbehave ? "misbehave-theme high" : "unauthorized-theme"} ${isClosed ? "muted" : "unread"} ${hasPhoto ? "with-intruder-photo" : ""}`}
      onClick={() => onOpen(report)}
      style={{ cursor: "pointer" }}
    >
      {hasPhoto ? (
        <div className={`alert-intruder-col ${isMisbehave ? "photo-ring-authorised" : "photo-ring-unauthorised"}`}>
          <img
            src={scanPhoto}
            alt={report.person_name}
            className="alert-intruder-photo"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        </div>
      ) : (
        <div className="alert-symbol">
          {report.classification === "AUTHORISED" ? <UserCheck size={20} /> : <ShieldAlert size={20} />}
        </div>
      )}
      <div className="alert-card-body">
        <div className="alert-heading-row">
          {hasPhoto && (
            <div className="alert-symbol-mini">
              {report.classification === "AUTHORISED" ? <UserCheck size={12} /> : <ShieldAlert size={12} />}
            </div>
          )}
          <span>
            {report.report_id} ·{" "}
            {isMisbehave
              ? tr("MISBEHAVE", "தவறான நடத்தை")
              : tr("UNAUTHORISED", "அனுமதியற்றது")}
          </span>
        </div>
        <h3>{report.person_name}{report.register_number ? ` (${report.register_number})` : ""}</h3>
        <p className="report-alert-phone-row">
          <Phone size={11} />
          <span>{report.mobile_number} · {tr("Reported by", "அறிக்கை அளித்தவர்")}: {report.reported_by_name}</span>
        </p>
        <p className="report-card-comment">"{previewText}"</p>
        <div className="notification-location">
          <MapPin size={12} />
          <span>{report.location_block}</span>
          {report.voice_note && (
            <span className="report-voice-note-pill">
              <Mic size={11} />
              {tr("Voice note", "குரல் குறிப்பு")}
            </span>
          )}
        </div>
        <div className="alert-meta">
          <b><Clock3 size={11} /><span>{formatReportTimestamp(report.created_at)}</span></b>
          <span className={`status ${tone}`}>{translateStatusText(isTamil, report.status)}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(report);
            }}
          >
            {tr("Open", "திற")}
          </button>
        </div>
      </div>
    </article>
  );
}

export function ActionReportModal({
  isOpen,
  onClose,
  role,
  initialClassification = "UNAUTHORISED",
  caseType,
  initialPersonName = "",
  initialRegisterNumber = "",
  initialMobileNumber = "",
  defaultLocation = "Main Gate",
  capturedPhoto,
  onSubmitted,
}: {
  isOpen: boolean;
  onClose: () => void;
  role: "cso" | "supervisor";
  initialClassification?: ReportClassification;
  caseType?: ReportCaseType;
  initialPersonName?: string;
  initialRegisterNumber?: string;
  initialMobileNumber?: string;
  defaultLocation?: string;
  capturedPhoto?: string | null;
  onSubmitted?: (report: SecurityReport) => void;
}) {
  const { tr } = useLanguage();
  const resolvedCaseType: ReportCaseType =
    caseType || (initialClassification === "AUTHORISED" ? "MISBEHAVE" : "UNAUTHORISED");
  const isMisbehaveCase = resolvedCaseType === "MISBEHAVE";
  const [personName, setPersonName] = useState(initialPersonName);
  const [registerNumber, setRegisterNumber] = useState(initialRegisterNumber);
  const [mobileNumber, setMobileNumber] = useState(initialMobileNumber);
  const [address, setAddress] = useState("");
  const [purpose, setPurpose] = useState("");
  const [visitedLocation, setVisitedLocation] = useState(true);
  const [locationBlock, setLocationBlock] = useState(defaultLocation);
  const [actionTaken, setActionTaken] = useState("");
  const [csoNotes, setCsoNotes] = useState("");
  const [closeCaseOnSubmit, setCloseCaseOnSubmit] = useState(true);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [proofPhoto, setProofPhoto] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionId, setSubmissionId] = useState(generateClientSubmissionId);

  const locationOptions = Array.from(
    new Set([defaultLocation, ...CAMPUS_LOCATION_OPTIONS].filter(Boolean))
  );

  useEffect(() => {
    if (!isOpen) return;
    setPersonName(initialPersonName);
    setRegisterNumber(initialRegisterNumber);
    setMobileNumber(initialMobileNumber);
    setAddress("");
    setPurpose("");
    setVisitedLocation(true);
    setLocationBlock(defaultLocation);
    setActionTaken("");
    setCsoNotes("");
    setCloseCaseOnSubmit(true);
    setVoiceNote(null);
    setProofPhoto(null);
    setSubmitError("");
    setIsSubmitting(false);
    setSubmissionId(generateClientSubmissionId());
  }, [isOpen, initialPersonName, initialRegisterNumber, initialMobileNumber, defaultLocation]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const cleanedAction = actionTaken.trim();
    if (!cleanedAction) {
      setSubmitError(
        role === "cso"
          ? tr("Please enter the action taken details before submitting.", "சமர்ப்பிக்கும் முன் எடுக்கப்பட்ட நடவடிக்கை விவரங்களை உள்ளிடவும்.")
          : tr("Please enter your investigation findings before submitting.", "சமர்ப்பிக்கும் முன் விசாரணை முடிவுகளை உள்ளிடவும்.")
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitError("");
    try {
      const created = await submitDirectActionReport({
        classification: initialClassification,
        case_type: resolvedCaseType,
        person_name: personName.trim() || "External Visitor",
        register_number: registerNumber.trim() || undefined,
        mobile_number: mobileNumber.trim() || "Not provided",
        location_block: locationBlock.trim() || defaultLocation,
        action_taken: cleanedAction,
        cso_notes: role === "cso" ? (csoNotes.trim() || undefined) : undefined,
        close_case: role === "cso" ? closeCaseOnSubmit : false,
        questionnaire:
          role === "supervisor"
            ? {
                person_name: personName.trim() || "External Visitor",
                contact_number: mobileNumber.trim() || "Not provided",
                address: address.trim() || undefined,
                purpose: purpose.trim() || undefined,
                incident_location: locationBlock.trim() || defaultLocation,
                visited_location: visitedLocation,
                findings: cleanedAction,
              }
            : undefined,
        proof_photo: proofPhoto || undefined,
        scan_photo: capturedPhoto || undefined,
        voice_note: voiceNote || undefined,
        client_submission_id: submissionId,
      });
      if (onSubmitted) {
        onSubmitted(created);
      } else {
        onClose();
      }
    } catch (err: any) {
      setSubmitError(err?.message || tr("Failed to store case report.", "வழக்கு அறிக்கையை சேமிக்க முடியவில்லை."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="dialog-backdrop report-modal-backdrop" role="presentation" onClick={() => !isSubmitting && onClose()}>
      <section
        className="dialog-card report-modal-card report-detail-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="action-report-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="report-modal-header">
          <div className="report-modal-title-group">
            <span className="report-modal-icon">
              <FileText size={18} />
            </span>
            <div>
              <h3 id="action-report-modal-title">
                {isMisbehaveCase ? tr("Misbehave", "தவறான நடத்தை") : tr("Unauthorised", "அனுமதியற்றது")}
              </h3>
              <p>
                {role === "cso"
                  ? isMisbehaveCase
                    ? tr("CSO Direct Misbehaviour Case · Final Action", "CSO நேரடி தவறான நடத்தை வழக்கு · இறுதி நடவடிக்கை")
                    : tr("CSO Direct Unauthorised Case · Final Action", "CSO நேரடி அனுமதியற்ற வழக்கு · இறுதி நடவடிக்கை")
                  : isMisbehaveCase
                  ? tr("Supervisor Investigation Questionnaire · Misbehaviour", "மேற்பார்வையாளர் விசாரணைப் படிவம் · தவறான நடத்தை")
                  : tr("Supervisor Investigation Questionnaire · Unauthorised", "மேற்பார்வையாளர் விசாரணைப் படிவம் · அனுமதியற்றது")}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="report-modal-close"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label={tr("Close", "மூடு")}
          >
            <X size={18} />
          </button>
        </div>

        <div className="report-detail-scroll">
          <form id={`action-report-form-${role}`} onSubmit={handleSubmit} className="report-form-body">
              <div className="report-fields-stack">
                {role === "supervisor" && (
                  <label className="field">
                    <span>{tr("Visited Incident Location?", "சம்பவ இடத்தைப் பார்வையிட்டீர்களா?")}</span>
                    <select
                      value={visitedLocation ? "yes" : "no"}
                      onChange={(e) => setVisitedLocation(e.target.value === "yes")}
                      disabled={isSubmitting}
                    >
                      <option value="yes">{tr("Yes · Inspected on site", "ஆம் · நேரில் ஆய்வு செய்தேன்")}</option>
                      <option value="no">{tr("No · Verified remotely", "இல்லை · தொலைவிலிருந்து சரிபார்த்தேன்")}</option>
                    </select>
                  </label>
                )}
                <label className="field">
                  <span>{tr("Location / Gate", "இடம் / வாயில்")}</span>
                  <select
                    value={locationBlock}
                    onChange={(e) => setLocationBlock(e.target.value)}
                    disabled={isSubmitting}
                  >
                    {locationOptions.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </label>
                {!isMisbehaveCase && (
                  <>
                    <label className="field">
                      <span>{tr("Person Name", "நபரின் பெயர்")}</span>
                      <VoiceCommentField
                        fieldId={`action-report-name-${role}`}
                        as="input"
                        value={personName}
                        onChangeValue={setPersonName}
                        placeholder={tr("Enter person name", "நபரின் பெயரை உள்ளிடவும்")}
                      />
                    </label>
                    <label className="field">
                      <span>{tr("Contact Number", "தொடர்பு எண்")}</span>
                      <VoiceCommentField
                        fieldId={`action-report-phone-${role}`}
                        as="input"
                        inputType="tel"
                        value={mobileNumber}
                        onChangeValue={setMobileNumber}
                        placeholder={tr("Enter phone number", "தொலைபேசி எண்ணை உள்ளிடவும்")}
                      />
                    </label>
                    {role === "supervisor" && (
                      <label className="field">
                        <span>{tr("Address", "முகவரி")}</span>
                        <VoiceCommentField
                          fieldId={`action-report-address-${role}`}
                          value={address}
                          onChangeValue={setAddress}
                          rows={2}
                          placeholder={tr("Enter address details", "முகவரி விவரங்களை உள்ளிடவும்")}
                        />
                      </label>
                    )}
                    <label className="field">
                      <span>{tr("Purpose / Context", "நோக்கம் / விவரம்")}</span>
                      <VoiceCommentField
                        fieldId={`action-report-purpose-${role}`}
                        as="input"
                        value={purpose}
                        onChangeValue={setPurpose}
                        placeholder={tr("Reason for entry / incident context", "வருகையின் நோக்கம் / சூழல்")}
                      />
                    </label>
                  </>
                )}
                <label className="field">
                  <span>
                    {role === "cso"
                      ? tr("Final Action Taken", "எடுக்கப்பட்ட இறுதி நடவடிக்கை")
                      : tr("Supervisor Investigation Findings & Notes", "மேற்பார்வையாளர் விசாரணை முடிவுகள் & குறிப்புகள்")}{" "}
                    *
                  </span>
                  <VoiceCommentField
                    fieldId={`action-report-taken-${role}`}
                    rows={3}
                    value={actionTaken}
                    onChangeValue={(val) => {
                      setActionTaken(val);
                      if (val.trim()) setSubmitError("");
                    }}
                    placeholder={
                      role === "cso"
                        ? tr("Enter the action taken details...", "எடுக்கப்பட்ட நடவடிக்கை விவரங்களை உள்ளிடவும்...")
                        : tr("Enter investigation findings to forward to CSO...", "CSO-வுக்கு அனுப்ப வேண்டிய விசாரணை முடிவுகளை உள்ளிடவும்...")
                    }
                    required
                  />
                </label>
                {role === "cso" && (
                  <label className="bulk-row-select" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={closeCaseOnSubmit}
                      onChange={(e) => setCloseCaseOnSubmit(e.target.checked)}
                      disabled={isSubmitting}
                    />
                    <span>{tr("Mark case as Closed upon submitting", "சமர்ப்பித்தவுடன் வழக்கை மூடியதாகக் குறிக்கவும்")}</span>
                  </label>
                )}
                {role === "supervisor" && (
                  <VoiceNoteRecorder
                    value={voiceNote}
                    onChangeValue={setVoiceNote}
                    disabled={isSubmitting}
                  />
                )}
                <ProofPhotoPicker photo={proofPhoto} onChangePhoto={setProofPhoto} />
              </div>

              {submitError && (
                <div className="report-error-banner">
                  <AlertTriangle size={15} />
                  <span>{submitError}</span>
                </div>
              )}
            </form>
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={isSubmitting}>
            {tr("Cancel", "ரத்து செய்")}
          </button>
          <button
            type="submit"
            form={`action-report-form-${role}`}
            className="btn btn-report-red"
            disabled={isSubmitting}
          >
            <Send size={15} />
            {isSubmitting
              ? tr("Submitting...", "சமர்ப்பிக்கப்படுகிறது...")
              : role === "cso"
              ? tr("Submit Final Action", "இறுதி நடவடிக்கையைச் சமர்ப்பி")
              : tr("Submit", "சமர்ப்பி")}
          </button>
        </div>
      </section>
    </div>
  );
}
