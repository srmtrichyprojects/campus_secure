import type { LogRecord, ReviewAction, ReviewRecord, ReviewStatus, Role } from "@/core/types";
import { DEFAULT_INSTITUTION, institutionNameFromId, normalizeInstitutionName } from "@/core/config/institutions";
import { saveOrShareBlob } from "@/core/platform/mobileDownloads";
import { sanitizeCsvCell } from "@/core/security/csvSanitize";
import { backendTimestampToLocal, parseBackendUtcDate } from "@/core/utils/timeUtils";
import { studentMatches } from "@/core/utils/formatters";
import type { SecurityReport } from "@/features/reports/reports";

export function formatScanDateTime(dateStr?: string): string {
  if (!dateStr) return "Just now";
  try {
    const normalized = dateStr.includes("T") ? dateStr : dateStr.replace(" ", "T");
    const d = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)
      ? new Date(normalized)
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+$/.test(normalized)
      ? (parseBackendUtcDate(normalized) || new Date(normalized))
      : new Date(normalized);
    if (isNaN(d.getTime())) return dateStr;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    let hours = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    hours = hours ? hours : 12;
    const strHours = String(hours).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${strHours}:${minutes} ${ampm}`;
  } catch {
    return dateStr;
  }
}

export function formatYearBatch(yearRaw?: string, batchRaw?: string) {
  let displayYear = "Year II";
  if (yearRaw) {
    const cleaned = yearRaw.replace(/year/gi, "").trim();
    displayYear = cleaned ? `Year ${cleaned}` : yearRaw.trim();
  }
  let displayBatch = "2023–2028";
  if (batchRaw) {
    displayBatch = batchRaw.replace(/\s*[-–—]\s*/, "–").trim();
  }
  return { displayYear, displayBatch };
}

export function formatRomanYearWithSuffix(yearRaw?: string): string {
  if (!yearRaw) return "II Year";
  const roman = yearRaw.replace(/year/gi, "").trim();
  return roman ? `${roman} Year` : yearRaw.trim();
}

export function getStudentClass(student: { department?: string; registerNumber?: string; year?: string; section?: string; classCode?: string }): string {
  if (student.classCode) return student.classCode;
  
  let deptCode = "GEN";
  const dept = (student.department || "").trim();
  const reg = (student.registerNumber || "").toUpperCase();
  
  if (/information technology|\bit\b/i.test(dept)) {
    deptCode = "IT";
  } else if (/computer science|\bcse\b/i.test(dept)) {
    deptCode = "CSE";
  } else if (/electronics|\bece\b/i.test(dept)) {
    deptCode = "ECE";
  } else if (/medicine|surgery|\bmbbs\b/i.test(dept)) {
    deptCode = "MED";
  } else if (/laboratory|technology|\bmlt\b|\bahs\b/i.test(dept)) {
    deptCode = "MLT";
  } else if (/mechanical|\bmech\b/i.test(dept)) {
    deptCode = "MECH";
  } else if (/nursing/i.test(dept)) {
    deptCode = "NUR";
  } else if (/physiotherapy|\bbpt\b/i.test(dept)) {
    deptCode = "BPT";
  } else {
    const match = reg.match(/^[0-9]{2}([A-Za-z]+)/);
    if (match && match[1]) {
      deptCode = match[1].toUpperCase();
    } else if (dept.length >= 2) {
      deptCode = dept.slice(0, 3).toUpperCase();
    }
  }

  let yr = (student.year || "II").replace(/year/gi, "").trim();
  if (yr === "1" || yr === "First") yr = "I";
  else if (yr === "2" || yr === "Second") yr = "II";
  else if (yr === "3" || yr === "Third") yr = "III";
  else if (yr === "4" || yr === "Fourth") yr = "IV";

  const sec = student.section || "C";

  return `${deptCode}-${yr}-${sec}`;
}


// Explicit mock records for development & UI testing matching required specification
export const sampleMockUnauthorizedRecords: LogRecord[] = [];

export const logRows: LogRecord[] = [];

export const assignedGuardNumbers = new Set<string>();
export const recordKey = (row: LogRecord) => row.logId ?? `${row.name}-${row.dateTime}`;

export function getDedupedAlertRows(logs: LogRecord[], role: Role): LogRecord[] {
  if (!["cso", "supervisor", "security", "admin", "warden"].includes(role)) return [];
  const scoreRow = (row: LogRecord) =>
    (row.voiceNote ? 4 : 0) +
    (row.proofPhoto ? 3 : 0) +
    (row.phoneNumber ? 2 : 0) +
    (row.name && !/unrecogni[sz]ed|unknown person|external visitor/i.test(row.name) ? 2 : 0) +
    (row.guardNotes && !row.guardNotes.startsWith("Face does not match") ? 1 : 0);
  const bySignature = new Map<string, LogRecord>();
  logs
    .filter(row => row.accessCategory === "Unauthorized")
    .forEach(row => {
      const sig =
        row.photo && (row.photo.includes("/faces/captured/") || row.photo.startsWith("data:image/"))
          ? `photo:${row.photo.trim()}`
          : `key:${recordKey(row)}`;
      const existing = bySignature.get(sig);
      if (!existing) {
        bySignature.set(sig, row);
        return;
      }
      const existingScore = scoreRow(existing);
      const nextScore = scoreRow(row);
      if (nextScore > existingScore || (nextScore === existingScore && (row.dateTime || "") > (existing.dateTime || ""))) {
        bySignature.set(sig, row);
      }
    });
  return Array.from(bySignature.values());
}

export function getDedupedPortalReports(reports: SecurityReport[], role: Role): SecurityReport[] {
  if (!["security", "supervisor", "cso", "manager", "admin"].includes(role)) return [];
  const seenIds = new Set<string>();
  const deduped = reports.filter(r => {
    if (!r?.report_id || seenIds.has(r.report_id)) return false;
    seenIds.add(r.report_id);
    return true;
  });
  return role === "manager" ? deduped.filter(r => r.classification === "AUTHORISED") : deduped;
}
export const isCsoFinalReviewAction = (action: ReviewAction): boolean => {
  const actorRole = String(action.actor_role || "").toLowerCase();
  const actorNum = String(action.actorNumber || action.supervisor_id || "").toUpperCase();
  return (
    Boolean(action.is_final_decision) ||
    action.type === "Revoked" ||
    actorRole === "cso" ||
    actorRole === "admin" ||
    actorNum.startsWith("CSO-") ||
    actorNum.startsWith("ADM-")
  );
};

export const normalizeCsoEntryStatus = (status: string): "Pending" | "Action Taken" => {
  const upper = String(status || "").trim().toUpperCase();
  if (
    upper === "ACTION TAKEN" ||
    upper === "ACTION_TAKEN" ||
    upper === "CLOSED" ||
    upper === "REVOKED" ||
    upper === "AUTHORIZED" ||
    upper === "VERIFIED"
  ) {
    return "Action Taken";
  }
  return "Pending";
};

export const hasCsoFinalDecision = (review: ReviewRecord): boolean =>
  review.status === "Revoked" || review.actions.some(isCsoFinalReviewAction);

export const hasSupervisorReviewDecision = (review: ReviewRecord): boolean =>
  review.actions.some(action => {
    if (isCsoFinalReviewAction(action)) return false;
    if (action.actorNumber === "GUARD-AUTO") return false;
    const actorRole = String(action.actor_role || "").toLowerCase();
    const actorNum = String(action.actorNumber || action.supervisor_id || "").toUpperCase();
    const isSupervisor = actorRole === "supervisor" || actorNum.startsWith("SUP-");
    return (
      isSupervisor &&
      (action.type === "Unauthorised" || action.type === "Authorised" || action.type === "Verified")
    );
  });

export const deduplicateReviewActions = (actions?: ReviewAction[]): ReviewAction[] => {
  if (!Array.isArray(actions) || actions.length === 0) return [];
  const byRoleAndType = new Map<string, ReviewAction>();
  actions.forEach(action => {
    const roleTag = isCsoFinalReviewAction(action)
      ? "cso"
      : action.actorNumber === "GUARD-AUTO"
      ? "guard-auto"
      : "supervisor";
    byRoleAndType.set(`${roleTag}:${action.type}`, action);
  });
  return Array.from(byRoleAndType.values());
};

export const reviewFor = (reviews: Record<string, ReviewRecord>, row: LogRecord): ReviewRecord => {
  const rev = reviews[recordKey(row)];
  if (rev && rev.actions && rev.actions.length > 0) {
    return { ...rev, actions: deduplicateReviewActions(rev.actions) };
  }
  if (row.reviewActions && row.reviewActions.length > 0) {
    return {
      status: (row.reviewStatus as ReviewStatus) || (row.decision === "Authorised" ? "Authorised" : "Unauthorised"),
      actions: deduplicateReviewActions(row.reviewActions),
    };
  }
  if (row.logId) {
    if (reviews[row.logId] && reviews[row.logId].actions && reviews[row.logId].actions.length > 0) {
      const r = reviews[row.logId];
      return { ...r, actions: deduplicateReviewActions(r.actions) };
    }
    const foundEntry = Object.entries(reviews).find(([k]) => k.includes(row.logId!));
    if (foundEntry && foundEntry[1]?.actions && foundEntry[1].actions.length > 0) {
      const r = foundEntry[1];
      return { ...r, actions: deduplicateReviewActions(r.actions) };
    }
  }
  return rev ?? (row.logId ? reviews[row.logId] : undefined) ?? { status: (row.reviewStatus as ReviewStatus) ?? "Pending Verification", actions: [] };
};
export const reviewTone = (status: ReviewStatus) => status === "Verified" || status === "Authorised" || status === "Revoked" ? "green" : status === "Unauthorised" ? "red" : "amber";
export const recordCategory = (reviews: Record<string, ReviewRecord>, row: LogRecord) =>
  reviewFor(reviews, row).status === "Revoked" ? "Revoked" : row.accessCategory;
export const latestRevocation = (reviews: Record<string, ReviewRecord>, row: LogRecord) =>
  [...reviewFor(reviews, row).actions].reverse().find(action => action.type === "Revoked");

export function mapBackendAccessLogToRecord(item: any): LogRecord {
  const { dateTime: dt, time: timePart } = backendTimestampToLocal(item.timestamp);
  const isDenied = item.verification_status === "Unauthorized" || item.review_status === "Unauthorised";
  const isRevoked = item.review_status === "Revoked";
  const isExit = String(item.event_type || "").toUpperCase() === "EXIT";
  const lastAction =
    Array.isArray(item.review_actions) && item.review_actions.length > 0
      ? item.review_actions[item.review_actions.length - 1]
      : undefined;
  const actionTaken = lastAction?.action_taken || lastAction?.reason;
  const address = lastAction?.address;
  const contactNumber = lastAction?.contact_number || item.phone_number;
  const loc = lastAction?.location || item.location_block;
  const matchedStudent = item.identifier_value
    ? studentMatches.find(
        s => s.registerNumber.toUpperCase() === String(item.identifier_value).trim().toUpperCase(),
      )
    : undefined;
  return {
    initials: item.name && !/unrecogni[sz]ed|unknown/i.test(item.name) ? item.name.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase() || "EV" : "EV",
    name: item.name && !/unrecogni[sz]ed|unknown/i.test(item.name) ? item.name : "External Visitor",
    id: item.identifier_value || "Not available",
    institution: normalizeInstitutionName(
      item.institution_name ||
        (typeof item.institution_id === "number" ? institutionNameFromId(item.institution_id) : undefined) ||
        matchedStudent?.institute ||
        DEFAULT_INSTITUTION,
    ),
    department: item.department || matchedStudent?.department || "Not available",
    year: matchedStudent?.year ? `Year ${matchedStudent.year}` : undefined,
    batch: matchedStudent?.batch,
    residence: matchedStudent?.accommodationType === "Hosteller" ? "Hosteller" : matchedStudent?.accommodationType ? "Day scholar" : undefined,
    hostel: matchedStudent?.hostelName,
    room: matchedStudent?.roomNumber,
    transport: matchedStudent?.transportationType === "College Bus" || matchedStudent?.transportationType === "Own Vehicle" ? matchedStudent.transportationType : undefined,
    pickup: matchedStudent?.boardingPoint,
    vehicleNumber: matchedStudent?.vehicleNumber,
    block: loc || "Main Gate",
    time: timePart,
    dateTime: dt,
    event: isDenied ? "Denied" : isExit ? "Exit" : "Entry",
    tone: isDenied ? "red" : isRevoked ? "amber" : isExit ? "gray" : "green",
    personType: item.person_type === "Unauthorized" ? "Unauthorised" : (item.person_type as any) || "Student",
    category: isDenied ? "Unauthorised visitor" : isRevoked ? "Revoked" : item.person_type === "Visitor" ? "External · Visitor Pass" : "Internal · Campus",
    accessCategory: isDenied ? "Unauthorized" : "Authorized",
    logId: item.record_identifier || (item.id ? `LOG-${item.id}` : undefined),
    phoneNumber: contactNumber || matchedStudent?.phoneNumber,
    guard: item.guard_name || "G. Selvam",
    guardNumber: item.guard_code || "SG-101",
    guardNotes: item.flag_reason || (isDenied ? "Identity could not be verified at the gate." : undefined),
    entries: 1,
    decision: isDenied ? "Denied" : "Authorised",
    photo: item.snapshot_url || matchedStudent?.photo || undefined,
    proofPhoto: item.proof_photo || undefined,
    voiceNote: item.voice_note || undefined,
    reviewActions: item.review_actions,
    reviewStatus: item.review_status,
    actionTaken,
    address: address || matchedStudent?.localAddress,
    location: loc,
  };
}

export function getActionTaken(reviews: Record<string, ReviewRecord>, row: LogRecord): string {
  const rev = reviewFor(reviews, row);
  const actions = rev.actions || [];
  const lastAction = [...actions].reverse().find(a =>
    a.type === "Unauthorised" || a.type === "Authorised" || a.type === "Verified" || a.type === "Revoked"
  );

  const status = rev.status;
  const isUnauth = status === "Unauthorised" || row.decision === "Denied" || row.event === "Denied" || row.accessCategory === "Unauthorized";
  const isAuth = status === "Authorised" || status === "Verified" || row.decision === "Authorised";

  if (isUnauth) {
    const text = lastAction?.action_taken || lastAction?.reason || row.actionTaken;
    if (text && text.trim()) {
      const lower = text.trim().toLowerCase();
      if (!lower.startsWith("flagged at entry") && !lower.includes("face recognition score")) {
        return text.trim();
      }
    }
    if (row.guardNotes && row.guardNotes.trim()) {
      const lowerNotes = row.guardNotes.trim().toLowerCase();
      if (
        !lowerNotes.includes("face recognition score") &&
        !lowerNotes.startsWith("flagged at entry gate") &&
        !lowerNotes.startsWith("identity could not be verified")
      ) {
        return row.guardNotes.trim();
      }
    }
    return "Not Available";
  }

  if (isAuth) {
    const text = lastAction?.action_taken || lastAction?.reason || row.actionTaken;
    if (text && text.trim()) {
      const lower = text.trim().toLowerCase();
      if (!lower.includes("face recognition score") && !lower.startsWith("flagged at entry")) {
        return text.trim();
      }
    }
    return "—";
  }

  if (status === "Revoked") {
    const revAction = [...actions].reverse().find(a => a.type === "Revoked");
    return revAction?.reason || "Revoked by supervisor";
  }

  return "—";
}

export function getDecisionLevel(role?: string, actorNumber?: string, actorName?: string): "L1" | "L2" | "L3" | "L4" {
  const r = (role || "").trim().toLowerCase();
  const num = (actorNumber || "").trim().toUpperCase();
  const name = (actorName || "").trim().toLowerCase();

  if (
    r.includes("cso") ||
    r.includes("chief security") ||
    num.startsWith("CSO") ||
    name.includes("rohan mehta") ||
    name.includes("sundaram")
  ) {
    return "L3";
  }
  if (
    r.includes("manager") ||
    r.includes("admin") ||
    num.startsWith("MGR") ||
    num.startsWith("ADM") ||
    num.startsWith("EMP") ||
    name.includes("priya raman") ||
    name.includes("senthil") ||
    name.includes("avery williams") ||
    name.includes("balaji")
  ) {
    return "L4";
  }
  if (
    r.includes("supervisor") ||
    num.startsWith("SUP") ||
    num.startsWith("ACS") ||
    name.includes("meera nair") ||
    name.includes("rajesh") ||
    name.includes("arun sharma")
  ) {
    return "L2";
  }
  if (
    r.includes("security") ||
    r.includes("guard") ||
    r.includes("warden") ||
    r.includes("staff") ||
    num.startsWith("GUARD") ||
    num.startsWith("GRD") ||
    num.startsWith("SG") ||
    num.startsWith("WRD") ||
    num.startsWith("STF") ||
    name.includes("selvam") ||
    name.includes("murugan") ||
    name.includes("suresh") ||
    name.includes("anbarasu") ||
    name.includes("arun kumar") ||
    name.includes("kavya rao") ||
    name.includes("lakshmi iyer") ||
    name.includes("vijay nair")
  ) {
    return "L1";
  }
  return "L2";
}

export function getDecisionDetails(reviews: Record<string, ReviewRecord>, row: LogRecord) {
  const rev = reviewFor(reviews, row);
  const actions = rev.actions || [];
  const decisionAction = [...actions].reverse().find(a =>
    a.type === "Unauthorised" || a.type === "Authorised" || a.type === "Verified" || a.type === "Revoked"
  );

  if (!decisionAction) {
    if (row.reviewedBy) {
      const role = row.reviewedByRole || "Campus Supervisor";
      const actorNumber = row.reviewedByNumber || "—";
      return {
        actor: row.reviewedBy,
        actorNumber,
        role,
        level: getDecisionLevel(role, actorNumber, row.reviewedBy),
        timestamp: row.reviewedAt || row.dateTime.replace("T", " "),
        actionTaken: getActionTaken(reviews, row),
      };
    }
    return null;
  }

  const num = decisionAction.actorNumber || decisionAction.supervisor_id || "";
  const name = decisionAction.actor || decisionAction.supervisor_name || decisionAction.decision_made_by || "Campus Supervisor";
  const level = getDecisionLevel(undefined, num, name);
  const roleTitle =
    level === "L3"
      ? "CSO"
      : level === "L4"
      ? ((num.startsWith("MGR") || name.toLowerCase().includes("manager") || name.toLowerCase().includes("priya") || name.toLowerCase().includes("senthil")) ? "Institute Manager" : "Super Admin")
      : level === "L1"
      ? ((num.startsWith("WRD") || name.toLowerCase().includes("warden") || name.toLowerCase().includes("lakshmi")) ? "Hostel Warden" : "Security")
      : "Campus Supervisor";

  return {
    actor: name,
    actorNumber: num || "—",
    role: roleTitle,
    level,
    timestamp: decisionAction.decision_timestamp || decisionAction.timestamp || "—",
    actionTaken: getActionTaken(reviews, row),
  };
}

export function formatUnauthorizedDateTime(dateTimeStr?: string): string {
  if (!dateTimeStr) return "Not Available";
  if (/^\d{2}-\d{2}-\d{4}\s+\d{2}:\d{2}\s+(AM|PM)$/i.test(dateTimeStr.trim())) {
    return dateTimeStr.trim();
  }
  try {
    const cleanStr = dateTimeStr.includes("T") ? dateTimeStr : dateTimeStr.replace(" ", "T");
    const d = new Date(cleanStr);
    if (isNaN(d.getTime())) return dateTimeStr;
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    let hours = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    hours = hours ? hours : 12;
    const strHours = String(hours).padStart(2, "0");
    return `${day}-${month}-${year} ${strHours}:${minutes} ${ampm}`;
  } catch {
    return dateTimeStr || "Not Available";
  }
}

function getUnauthorizedReviewAction(reviews: Record<string, ReviewRecord>, row: LogRecord): ReviewAction | undefined {
  const rev = reviewFor(reviews, row);
  const actions = rev.actions || [];
  return [...actions].reverse().find(a => a.type === "Unauthorised" || a.type === "Revoked" || a.type === "Authorised" || a.type === "Verified");
}

export function getUnauthorizedPurpose(row: LogRecord, reviews: Record<string, ReviewRecord>): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  return action?.purpose?.trim() || "Not Available";
}

export function getUnauthorizedAction(reviews: Record<string, ReviewRecord>, row: LogRecord): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  if (action?.action_taken && action.action_taken.trim()) return action.action_taken.trim();
  if (action?.reason && action.reason.trim()) {
    const trimmed = action.reason.trim();
    const lower = trimmed.toLowerCase();
    if (!lower.startsWith("face unrecognized") && !lower.includes("face recognition score")) {
      return trimmed;
    }
  }
  if (row.actionTaken && row.actionTaken.trim()) return row.actionTaken.trim();
  const general = getActionTaken(reviews, row);
  if (general && general !== "—" && general !== "Not Available") return general;
  return "Not Available";
}

export function getUnauthorizedName(row: LogRecord, reviews: Record<string, ReviewRecord>): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  const val = action?.full_name || row.name;
  if (!val || !val.trim() || /unrecogni[sz]ed|unknown person|unknown individual/i.test(val.trim())) {
    return "External Visitor";
  }
  return val.trim();
}

export function getUnauthorizedAddress(row: LogRecord, reviews: Record<string, ReviewRecord>): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  const val = action?.address || row.address;
  if (!val || !val.trim() || val.trim().toLowerCase() === "not available" || val.trim().toLowerCase() === "not identified") {
    return "Not Available";
  }
  return val.trim();
}

export function getUnauthorizedContact(row: LogRecord, reviews: Record<string, ReviewRecord>): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  const val = action?.contact_number || row.phoneNumber || (row as any).contactNumber;
  if (!val || !val.trim() || val.trim().toLowerCase() === "not available") {
    return "Not Available";
  }
  return val.trim();
}

export function getUnauthorizedLocation(row: LogRecord, reviews: Record<string, ReviewRecord>): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  const val = action?.location || row.block || (row as any).location;
  if (!val || !val.trim() || val.trim().toLowerCase() === "not available") {
    return "Not Available";
  }
  return val.trim();
}

export function getUnauthorizedVehicle(row: LogRecord, reviews: Record<string, ReviewRecord>): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  const val = action?.vehicle_number || row.vehicleNumber;
  if (!val || !val.trim() || val.trim() === "—" || val.trim() === "-" || val.trim().toLowerCase() === "none" || val.trim().toLowerCase() === "n/a" || val.trim().toLowerCase() === "not available") {
    return "—";
  }
  return val.trim();
}

export function getUnauthorizedDateTime(row: LogRecord, reviews: Record<string, ReviewRecord>): string {
  const action = getUnauthorizedReviewAction(reviews, row);
  const val = action?.incident_datetime || row.dateTime;
  if (!val) return "Not Available";
  return formatUnauthorizedDateTime(val);
}

export const isRowUnauthorized = (row: LogRecord, rev: ReviewRecord): boolean => {
  if (row.accessCategory === "Misbehaviour" || row.category === "Misbehaviour") return false;
  if (rev.status === "Unauthorised") return true;
  if (rev.status === "Authorised" || rev.status === "Verified" || rev.status === "Revoked") return false;
  return (
    row.accessCategory === "Unauthorized" ||
    row.personType === "Unauthorised" ||
    row.decision === "Denied" ||
    row.event === "Denied"
  );
};

export function exportRecordsToCsv(rows: LogRecord[], reviews: Record<string, ReviewRecord>, isUnauthorized = false) {
  const isUnauth = isUnauthorized;
  if (isUnauth) {
    const headers = ["S.No", "Name", "Address", "Contact Number", "Location", "Report", "Date & Time"];
    const csvRows = [headers.join(",")];
    rows.forEach((row, index) => {
      const name = getUnauthorizedName(row, reviews);
      const address = getUnauthorizedAddress(row, reviews);
      const contact = getUnauthorizedContact(row, reviews);
      const location = getUnauthorizedLocation(row, reviews);
      const actionTaken = getUnauthorizedAction(reviews, row);
      const dateTime = getUnauthorizedDateTime(row, reviews);
      const line = [
        index + 1,
        `${sanitizeCsvCell(name)}`,
        `"${address.replace(/"/g, '""')}"`,
        `"${contact.replace(/"/g, '""')}"`,
        `"${location.replace(/"/g, '""')}"`,
        `"${actionTaken.replace(/"/g, '""')}"`,
        `"${dateTime.replace(/"/g, '""')}"`,
      ];
      csvRows.push(line.join(","));
    });
    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    void saveOrShareBlob(
      blob,
      `unauthorized_records_${new Date().toISOString().slice(0, 10)}.csv`,
      "text/csv;charset=utf-8;"
    );
    return;
  }

  const headers = ["S.No", "Name", "Reg No", "Department", "Institution", "Year", "Category", "Accommodation", "Status", "Date & Time", "Location", "Security Officer", "Report", "Decision Made By", "Decision Date & Time"];
  const csvRows = [headers.join(",")];
  rows.forEach((row, index) => {
    const rev = reviewFor(reviews, row);
    const category = recordCategory(reviews, row);
    const isUnauthRow = isRowUnauthorized(row, rev);
    const actionTaken = isUnauthRow ? getUnauthorizedAction(reviews, row) : getActionTaken(reviews, row);
    const dec = getDecisionDetails(reviews, row);
    const decBy = dec ? sanitizeCsvCell(`${dec.actor}(${dec.level})`) : '"—"';
    const decTime = dec ? sanitizeCsvCell(dec.timestamp) : '"—"';
    const line = [
      index + 1,
      sanitizeCsvCell((isUnauthRow ? getUnauthorizedName(row, reviews) : row.name) || ""),
      isUnauthRow ? '""' : sanitizeCsvCell(row.id || "—"),
      isUnauthRow ? '""' : sanitizeCsvCell(row.department || "—"),
      isUnauthRow ? '""' : sanitizeCsvCell(row.institution || "—"),
      isUnauthRow ? '""' : sanitizeCsvCell(row.year || "—"),
      sanitizeCsvCell(isUnauthRow ? "Unauthorized" : category),
      isUnauthRow ? '""' : sanitizeCsvCell(accommodationOf(row) || "—"),
      sanitizeCsvCell(rev.status),
      sanitizeCsvCell(row.dateTime),
      sanitizeCsvCell(row.block || ""),
      sanitizeCsvCell(`${row.guard || ""} (${row.guardNumber || ""})`),
      sanitizeCsvCell(actionTaken),
      decBy,
      decTime,
    ];
    csvRows.push(line.join(","));
  });
  const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  void saveOrShareBlob(
    blob,
    `campus_records_${new Date().toISOString().slice(0, 10)}.csv`,
    "text/csv;charset=utf-8;"
  );
}

export const missingValues = ["", "not available", "not identified", "unknown", "n/a", "null", "undefined", "—", "-"];
export const logValue = (value?: string | null) => (value && !missingValues.includes(value.trim().toLowerCase()) ? value : "-");
export const accommodationOf = (row: LogRecord) => (row.residence === "Day scholar" ? "Day Scholar" : row.residence);

