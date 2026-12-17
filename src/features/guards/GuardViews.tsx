import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import * as XLSX from "xlsx";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleUserRound,
  Clock3,
  DoorOpen,
  Download,
  Eye,
  FileClock,
  FileSpreadsheet,
  FileText,
  Filter,
  HeartHandshake,
  History,
  Home,
  IdCard,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Mic,
  MoreVertical,
  Pencil,
  PieChart,
  Plus,
  QrCode,
  RefreshCw,
  ScanFace,
  ScanLine,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TicketCheck,
  Trash2,
  TrendingUp,
  Upload,
  UploadCloud,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { API_BASE_URL } from "@/core/api/apiConfig";
import { apiFetch } from "@/core/api/httpClient";
import { MAX_EXCEL_FILE_BYTES } from "@/core/security/excelSafe";
import { getStoredSession } from "@/core/auth/authSession";
import { institutions, roleMeta } from "@/core/auth/roleMeta";
import { DEFAULT_INSTITUTION, INSTITUTION_BLOCKS, normalizeInstitutionName, type CampusLocationItem } from "@/core/config/institutions";
import { saveOrShareBlob } from "@/core/platform/mobileDownloads";
import { translateEmploymentType, translateStatusText, useLanguage } from "@/core/i18n/i18n";
import { getLocalIsoDate, nowLocalAuditTimestamps } from "@/core/utils/timeUtils";
import type { Screen } from "@/core/types";
import { Button, Field, Status, TopBar } from "@/core/ui/primitives";
import type { AuditLogItem } from "@/features/admin/managerAdminComponents";
import { VoiceCommentField } from "@/features/voice/voiceToText";

export function Assignments({
  go,
  onAddAuditLog,
  editorName = "Meera Nair",
  editorRole = "Campus Supervisor",
  institutionName,
}: {
  go: (screen: Screen) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
  editorName?: string;
  editorRole?: AuditLogItem["editorRole"];
  institutionName?: string;
}) {
  const { tr } = useLanguage();
  const isCsoScope = editorRole === "CSO";
  const csoInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const [editing, setEditing] = useState<number | null>(null);
  const [selectedOfficer, setSelectedOfficer] = useState("");
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("16:00");
  const [reassignReason, setReassignReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [officerNames, setOfficerNames] = useState<string[]>([]);
  type CsoAssignmentRow = {
    id?: number;
    name: string;
    phone: string;
    institution: string;
    block: string;
    shift: string;
    shiftTiming: string;
    status: "Active" | "Inactive";
  };

  const inferShiftFromTime = (startStr: string) => {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec((startStr || "").trim());
    if (!m) return "General Shift";
    let hour = Number(m[1]);
    const meridiem = (m[3] || "").toUpperCase();
    if (meridiem === "PM" && hour < 12) hour += 12;
    if (meridiem === "AM" && hour === 12) hour = 0;
    if (hour >= 5 && hour < 12) return "Morning";
    if (hour >= 12 && hour < 18) return "Evening";
    return "Night";
  };

  const [guards, setGuards] = useState<string[][]>([]);
  const [csoAssignments, setCsoAssignments] = useState<CsoAssignmentRow[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      const session = await getStoredSession();
      const headers: Record<string, string> = session?.token
        ? { Authorization: `Bearer ${session.token}` }
        : {};
      try {
        const endpoint = isCsoScope ? "/api/v1/guards/" : "/api/v1/guards/assigned";
        const res = await fetch(`${API_BASE_URL}${endpoint}`, { headers });
        if (!active || !res.ok) return;
        const rawRows = await res.json();
        if (Array.isArray(rawRows)) {
          const rows = isCsoScope
            ? rawRows.filter((r: any) => normalizeInstitutionName(r?.institution || DEFAULT_INSTITUTION) === csoInstitution)
            : rawRows;
          const names = rows.map((r: any) => String(r?.name || "").trim()).filter(Boolean);
          setOfficerNames(Array.from(new Set(names)));
          const mapped: CsoAssignmentRow[] = rows.map((r: any) => {
            const start = String(r?.shift_start || "08:00 AM").trim();
            const end = String(r?.shift_end || "04:00 PM").trim();
            const shiftName = String(r?.shift_name || "").trim();
            const activeFlag = r?.is_active !== false && String(r?.status || "Active").toLowerCase() !== "inactive";
            return {
              id: typeof r?.id === "number" ? r.id : undefined,
              name: String(r?.name || "Security Officer").trim(),
              phone: String(r?.phone || "—").trim() || "—",
              institution: normalizeInstitutionName(r?.institution || DEFAULT_INSTITUTION),
              block: String(r?.current_gate || "Main Gate").trim(),
              shift: shiftName && shiftName !== "General Shift" ? shiftName : inferShiftFromTime(start),
              shiftTiming: `${start} - ${end}`,
              status: activeFlag ? "Active" : "Inactive",
            };
          });
          setCsoAssignments(mapped);
          setGuards(mapped.map(m => [m.block, m.name, m.shiftTiming]));
        }
      } catch {
        // leave empty when backend is offline
      }
    })();
    return () => {
      active = false;
    };
  }, [isCsoScope, csoInstitution]);

  const reassign = async (index: number) => {
    if (!reassignReason.trim()) {
      setReasonError(tr("Please enter a comment or reason for reassignment.", "மறு ஒதுக்கீட்டிற்கான கருத்து அல்லது காரணத்தை உள்ளிடவும்."));
      return;
    }
    const nextShiftTiming = `${startTime}–${endTime}`;
    if (isCsoScope) {
      const prevRow = csoAssignments[index];
      const nextShift = inferShiftFromTime(startTime);
      if (prevRow?.id) {
        try {
          const session = await getStoredSession();
          if (session?.token) {
            await fetch(`${API_BASE_URL}/api/v1/guards/${prevRow.id}`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${session.token}`,
              },
              body: JSON.stringify({
                name: selectedOfficer,
                shift_name: nextShift,
                shift_start: startTime,
                shift_end: endTime,
              }),
            });
          }
        } catch {
          // retain optimistic UI update on offline mode
        }
      }
      setCsoAssignments(current =>
        current.map((row, idx) =>
          idx === index
            ? { ...row, name: selectedOfficer, shift: nextShift, shiftTiming: nextShiftTiming }
            : row,
        ),
      );
      if (onAddAuditLog && prevRow) {
        const { timestamp, dateTime } = nowLocalAuditTimestamps();
        onAddAuditLog({
          id: `AUD-ASG-${Date.now()}`,
          timestamp,
          dateTime,
          editedBy: editorName,
          editorRole,
          action: "Security Assignment Updated",
          institution: prevRow.institution || DEFAULT_INSTITUTION,
          block: prevRow.block,
          actionDetails: `Reassigned ${prevRow.block} from ${prevRow.name} to ${selectedOfficer} (${nextShiftTiming})`,
          comments: reassignReason.trim(),
          changes: [
            { field: "Assigned Officer", oldVal: prevRow.name, newVal: selectedOfficer },
            { field: "Shift Timing", oldVal: prevRow.shiftTiming, newVal: nextShiftTiming },
          ],
        });
      }
    } else {
      const prev = guards[index];
      setGuards(current => current.map((guard, guardIndex) => guardIndex === index ? [guard[0], selectedOfficer, nextShiftTiming] : guard));
      if (onAddAuditLog) {
        const { timestamp, dateTime } = nowLocalAuditTimestamps();
        onAddAuditLog({
          id: `AUD-ASG-${Date.now()}`,
          timestamp,
          dateTime,
          editedBy: editorName,
          editorRole,
          action: "Security Assignment Updated",
          institution: DEFAULT_INSTITUTION,
          block: prev[0],
          actionDetails: `Reassigned ${prev[0]} from ${prev[1]} to ${selectedOfficer} (${nextShiftTiming})`,
          comments: reassignReason.trim(),
          changes: [
            { field: "Assigned Officer", oldVal: prev[1], newVal: selectedOfficer },
            { field: "Shift Timing", oldVal: prev[2], newVal: nextShiftTiming },
          ],
        });
      }
    }
    setEditing(null);
    setReassignReason("");
    setReasonError("");
  };
  const toggleReassignment = (index: number) => {
    if (editing === index) {
      setEditing(null);
      setReassignReason("");
      setReasonError("");
      return;
    }
    const rawTiming = isCsoScope ? (csoAssignments[index]?.shiftTiming || "08:00–16:00") : guards[index][2];
    const [currentStart = "08:00", currentEnd = "16:00"] = rawTiming.split(/[–-]/).map(s => s.trim());
    setSelectedOfficer((isCsoScope ? csoAssignments[index]?.name : officerNames[0]) || officerNames[0] || "");
    setStartTime(currentStart);
    setEndTime(currentEnd);
    setReassignReason("");
    setReasonError("");
    setEditing(index);
  };
  return <>
    {!isCsoScope && (
      <TopBar
        title={tr("Security assignments", "பாதுகாப்பு ஒதுக்கீடுகள்")}
        subtitle={tr("SRM Institute of Science and Technology · 5 blocks", "SRM அறிவியல் மற்றும் தொழில்நுட்ப நிறுவனம் · 5 தொகுதிகள்")}
        back={() => go("home")}
      />
    )}
    <div className="page-content">
      {isCsoScope ? (
        <div className="cso-web-page">
          <div className="cso-directory-table-wrap">
            <table className="cso-directory-table cso-assignments-table">
              <thead>
                <tr>
                  <th>{tr("S.No", "வ.எண்")}</th>
                  <th>{tr("Name", "பெயர்")}</th>
                  <th>{tr("Contact Number", "தொலைபேசி எண்")}</th>
                  <th>{tr("Institution", "நிறுவனம்")}</th>
                  <th>{tr("Block", "தொகுதி")}</th>
                  <th>{tr("Shift", "ஷிப்ட்")}</th>
                  <th>{tr("Shift Timing", "ஷிப்ட் நேரம்")}</th>
                  <th>{tr("Status", "நிலை")}</th>
                  <th className="cso-action-col">{tr("Action", "செயல்")}</th>
                </tr>
              </thead>
              <tbody>
                {csoAssignments.map((row, index) => (
                  <tr key={`${row.name}-${row.block}-${index}`}>
                    <td style={{ textAlign: "center", width: "54px", fontWeight: 700, color: "#64748b" }}>{index + 1}</td>
                    <td><strong>{row.name}</strong></td>
                    <td>{row.phone}</td>
                    <td>{row.institution}</td>
                    <td className="cso-emp-id">{row.block}</td>
                    <td>{row.shift}</td>
                    <td>{row.shiftTiming}</td>
                    <td>
                      <Status tone={row.status === "Active" ? "green" : "red"}>
                        {row.status}
                      </Status>
                    </td>
                    <td className="cso-action-col">
                      <button
                        type="button"
                        className="cso-bulk-toggle-btn"
                        style={{ height: "32px", padding: "0 14px", fontSize: "12px" }}
                        onClick={() => toggleReassignment(index)}
                      >
                        {tr("Reassign", "மறு ஒதுக்கீடு")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : guards.length > 0 ? (
        <div className="assignment-list">{guards.map(guard => <section key={`${guard[0]}-${guard[1]}`}><div className="block-icon"><Building2 size={20} /></div><div><span>{guard[0]}</span><strong>{guard[1]}</strong><small>{guard[2]} · {tr("On duty", "பணியில்")}</small></div></section>)}</div>
      ) : (
        <div className="empty-state"><Users size={25} /><strong>{tr("No block assignments yet", "தொகுதி ஒதுக்கீடுகள் இல்லை")}</strong><span>{tr("Security guards created by CSO will appear here.", "CSO உருவாக்கிய காவலர்கள் இங்கே தோன்றும்.")}</span></div>
      )}
    </div>

    {isCsoScope && editing !== null && csoAssignments[editing] && (
      <div className="dialog-backdrop" role="presentation" onClick={() => setEditing(null)}>
        <section
          className="confirm-dialog cso-detail-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cso-reassign-title"
          onClick={e => e.stopPropagation()}
        >
          <div className="cso-modal-head">
            <div>
              <span className="overline">{tr("BLOCK REASSIGNMENT", "தொகுதி மறு ஒதுக்கீடு")}</span>
              <h2 id="cso-reassign-title">{csoAssignments[editing].block}</h2>
            </div>
            <button type="button" className="icon-btn" aria-label={tr("Close", "மூடு")} onClick={() => setEditing(null)}>
              <X size={17} />
            </button>
          </div>
          <div className="form-stack cso-edit-form">
            <label className="field">
              <span>{tr("Available security officer", "கிடைக்கும் பாதுகாப்பு அதிகாரி")}</span>
              <select value={selectedOfficer} onChange={e => setSelectedOfficer(e.target.value)}>
                {officerNames.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
            <div className="two-fields">
              <label className="field">
                <span>{tr("Start Time", "தொடக்க நேரம்")}</span>
                <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
              </label>
              <label className="field">
                <span>{tr("End Time", "முடிவு நேரம்")}</span>
                <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} />
              </label>
            </div>
            <label className="field">
              <span>{tr("Comment / Reason for Edit", "மாற்றத்திற்கான கருத்து / காரணம்")} <b>*</b></span>
              <VoiceCommentField
                fieldId={`cso-reassign-reason-${editing}`}
                rows={2}
                value={reassignReason}
                onChangeValue={val => {
                  setReassignReason(val);
                  if (val.trim()) setReasonError("");
                }}
                placeholder={tr("Enter reason for security reassignment...", "பாதுகாப்பு மறு ஒதுக்கீட்டுக்கான காரணத்தை உள்ளிடவும்...")}
              />
              {reasonError && <small className="field-error">{reasonError}</small>}
            </label>
          </div>
          <div className="dialog-actions">
            <Button variant="secondary" onClick={() => setEditing(null)}>{tr("Cancel", "ரத்து செய்")}</Button>
            <Button onClick={() => reassign(editing)}>{tr("Confirm", "உறுதி செய்")}</Button>
          </div>
        </section>
      </div>
    )}
  </>;
}


type SecurityDirectoryItem = {
  id?: number;
  guardCode: string;
  name: string;
  phone: string;
  institution: string;
  currentGate: string;
  shiftName: string;
  shiftStart: string;
  shiftEnd: string;
  status: string;
  isActive: boolean;
};

type SupervisorDirectoryItem = {
  id?: number;
  supervisorCode: string;
  name: string;
  department: string;
  assignedZone: string;
  institution: string;
  phone: string;
  isActive: boolean;
};

const defaultSecurityDirectory: SecurityDirectoryItem[] = [];

const defaultSupervisorDirectory: SupervisorDirectoryItem[] = [];

type BulkParsedSecurityRow = {
  rowNum: number;
  guard_code: string;
  name: string;
  phone: string;
  institution: string;
  current_gate: string;
  shift_name: string;
  shift_start: string;
  shift_end: string;
  status: string;
  is_active: boolean;
  error?: string;
};

type BulkParsedSupervisorRow = {
  rowNum: number;
  supervisor_code: string;
  name: string;
  phone: string;
  institution: string;
  department: string;
  assigned_zone: string;
  is_active: boolean;
  error?: string;
};

function normalizeSheetKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pickSheetCell(row: Record<string, unknown>, aliases: string[]): string {
  const normalizedEntries = Object.entries(row).map(([k, v]) => [normalizeSheetKey(k), v] as const);
  for (const alias of aliases) {
    const match = normalizedEntries.find(([k]) => k === alias);
    if (match && match[1] !== undefined && match[1] !== null) {
      const str = String(match[1]).trim();
      if (str !== "") return str;
    }
  }
  return "";
}

function parseActiveCell(value: string): boolean {
  if (!value) return true;
  const lowered = value.trim().toLowerCase();
  return !["false", "0", "no", "inactive", "disabled", "n"].includes(lowered);
}

const csoDummySecurities: SecurityDirectoryItem[] = [];

const csoDummySupervisors: SupervisorDirectoryItem[] = [];

const EMPTY_SECURITY_DRAFT: SecurityDirectoryItem = {
  guardCode: "",
  name: "",
  phone: "",
  institution: DEFAULT_INSTITUTION,
  currentGate: "",
  shiftName: "Full-time",
  shiftStart: "08:00 AM",
  shiftEnd: "04:00 PM",
  status: "On Duty",
  isActive: true,
};

const EMPTY_SUPERVISOR_DRAFT: SupervisorDirectoryItem = {
  supervisorCode: "",
  name: "",
  department: "Campus Security & Safety",
  assignedZone: "",
  institution: DEFAULT_INSTITUTION,
  phone: "",
  isActive: true,
};

export function CreateGuard({
  go,
  onAddAuditLog,
  editorName = "Rohan Mehta",
  editorRole = "CSO",
  accountType = "security",
  backScreen = "home",
  institutionName,
  liveLocations = [],
}: {
  go: (screen: Screen) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
  editorName?: string;
  editorRole?: AuditLogItem["editorRole"];
  accountType?: "security" | "supervisor";
  backScreen?: Screen;
  institutionName?: string;
  liveLocations?: CampusLocationItem[];
}) {
  const { isTamil, tr } = useLanguage();
  const isCsoScope = editorRole === "CSO";
  const csoInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const institutionChoices = isCsoScope ? [csoInstitution] : institutions;
  const [selectedType, setSelectedType] = useState<"security" | "supervisor">(accountType);
  const isSupervisor = selectedType === "supervisor";
  const [creating, setCreating] = useState(false);
  const [createMode, setCreateMode] = useState<"single" | "bulk">("single");
  const [created, setCreated] = useState(false);
  const [dirQuery, setDirQuery] = useState("");
  const [dirInstitution, setDirInstitution] = useState("All institutions");
  const [securities, setSecurities] = useState<SecurityDirectoryItem[]>(() =>
    isCsoScope ? csoDummySecurities : defaultSecurityDirectory,
  );
  const [supervisors, setSupervisors] = useState<SupervisorDirectoryItem[]>(() =>
    isCsoScope ? csoDummySupervisors : defaultSupervisorDirectory,
  );
  const [viewingSecurity, setViewingSecurity] = useState<SecurityDirectoryItem | null>(null);
  const [viewingSupervisor, setViewingSupervisor] = useState<SupervisorDirectoryItem | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [secDraft, setSecDraft] = useState<SecurityDirectoryItem>(EMPTY_SECURITY_DRAFT);
  const [supDraft, setSupDraft] = useState<SupervisorDirectoryItem>(EMPTY_SUPERVISOR_DRAFT);
  const [editComment, setEditComment] = useState("");
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [createError, setCreateError] = useState("");
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Bulk import state (used inside the Create New User -> Bulk Creation mode)
  const [bulkFileName, setBulkFileName] = useState("");
  const [bulkSecRows, setBulkSecRows] = useState<BulkParsedSecurityRow[]>([]);
  const [bulkSupRows, setBulkSupRows] = useState<BulkParsedSupervisorRow[]>([]);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const [bulkSummary, setBulkSummary] = useState("");
  const bulkInputRef = useRef<HTMLInputElement | null>(null);

  const [guardName, setGuardName] = useState(accountType === "supervisor" ? "Sanjay Kumar" : "Vikram Das");
  const [guardId, setGuardId] = useState(accountType === "supervisor" ? "SUP-02" : "SG-105");
  const [mobileNumber, setMobileNumber] = useState("9876543210");
  const [guardInstitution, setGuardInstitution] = useState<string>(csoInstitution);

  useEffect(() => {
    setGuardInstitution(csoInstitution);
  }, [csoInstitution]);
  const [employmentType, setEmploymentType] = useState("Full-time");
  const [guardAddress, setGuardAddress] = useState("");
  const [assignedPost, setAssignedPost] = useState(
    accountType === "supervisor" ? "Main Gate & Perimeter" : "Block A · Relief duty",
  );
  const [shiftStart, setShiftStart] = useState("08:00");
  const [shiftEnd, setShiftEnd] = useState("16:00");
  const [supervisorNotes, setSupervisorNotes] = useState(
    accountType === "supervisor"
      ? "Campus supervisor onboarding and block coverage."
      : "Relief coverage for Block A.",
  );

  const mapGuardRecord = (g: any): SecurityDirectoryItem => ({
    id: g.id,
    guardCode: g.guard_code,
    name: g.name,
    phone: g.phone || "",
    institution: normalizeInstitutionName(g.institution || DEFAULT_INSTITUTION),
    currentGate: g.current_gate || "Gate 1 Main Entrance",
    shiftName: g.shift_name || "General Shift",
    shiftStart: g.shift_start || "08:00 AM",
    shiftEnd: g.shift_end || "04:00 PM",
    status: g.status || "On Duty",
    isActive: g.is_active !== false,
  });

  const mapSupervisorRecord = (s: any): SupervisorDirectoryItem => ({
    id: s.id,
    supervisorCode: s.supervisor_code,
    name: s.name,
    department: s.department || "Campus Security & Safety",
    assignedZone: s.assigned_zone || "Main Campus Zone",
    institution: normalizeInstitutionName(s.institution || DEFAULT_INSTITUTION),
    phone: s.phone || "",
    isActive: s.is_active !== false,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      const session = await getStoredSession();
      const headers: Record<string, string> = session?.token
        ? { Authorization: `Bearer ${session.token}` }
        : {};
      try {
        const [guardRes, supRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/v1/guards/`, { headers }),
          fetch(`${API_BASE_URL}/api/v1/guards/supervisors`, { headers }),
        ]);
        if (!active) return;
        if (guardRes.ok) {
          const guardRows = await guardRes.json();
          if (Array.isArray(guardRows)) {
            const mapped = guardRows.map(mapGuardRecord);
            setSecurities(isCsoScope ? mapped.filter(g => g.institution === csoInstitution) : mapped);
          }
        }
        if (supRes.ok) {
          const supRows = await supRes.json();
          if (Array.isArray(supRows)) {
            const mapped = supRows.map(mapSupervisorRecord);
            setSupervisors(isCsoScope ? mapped.filter(s => s.institution === csoInstitution) : mapped);
          }
        }
      } catch {
        // retain default local lists when offline
      }
    })();
    return () => {
      active = false;
    };
  }, [isCsoScope, csoInstitution]);

  const nextSecurityCode = () => `SG-${String(101 + securities.length)}`;
  const nextSupervisorCode = () => `SUP-${String(supervisors.length + 1).padStart(2, "0")}`;

  const resetBulkState = () => {
    setBulkFileName("");
    setBulkSecRows([]);
    setBulkSupRows([]);
    setBulkError("");
    setBulkSummary("");
    if (bulkInputRef.current) bulkInputRef.current.value = "";
  };

  const prepareCreateDefaults = (targetType: "security" | "supervisor") => {
    setSelectedType(targetType);
    setCreateError("");
    setGuardInstitution(csoInstitution);
    if (targetType === "supervisor") {
      setGuardName("");
      setGuardId(nextSupervisorCode());
      setEmploymentType("Full-time");
      setAssignedPost("");
      setMobileNumber("");
      setSupervisorNotes("");
    } else {
      setGuardName("");
      setGuardId(nextSecurityCode());
      setEmploymentType("Full-time");
      setAssignedPost("");
      setMobileNumber("");
      setSupervisorNotes("");
    }
  };

  const openCreateForm = (targetType: "security" | "supervisor", mode: "single" | "bulk" = "single") => {
    setViewingSecurity(null);
    setViewingSupervisor(null);
    setEditingKey(null);
    setEditError("");
    setCreated(false);
    setCreateMode(mode);
    resetBulkState();
    prepareCreateDefaults(targetType);
    setCreating(true);
    window.scrollTo(0, 0);
  };

  const handleSelectTab = (nextType: "security" | "supervisor") => {
    setSelectedType(nextType);
    setViewingSecurity(null);
    setViewingSupervisor(null);
    setEditingKey(null);
    setEditError("");
    resetBulkState();
  };

  const handleSelectTypeInForm = (nextType: "security" | "supervisor") => {
    if (nextType === selectedType) return;
    resetBulkState();
    prepareCreateDefaults(nextType);
  };

  const CSO_BULK_TEMPLATE_HEADERS = [
    "Name",
    "ID/No",
    "Employment Type",
    "Date of Joining",
    "Emergency Contact Number",
    "Official Phone Number",
    "Institution",
    "Block",
    "Address",
  ] as const;

  const handleDownloadBulkTemplate = async (targetType: "security" | "supervisor") => {
    const sampleRows = isCsoScope
      ? targetType === "supervisor"
        ? [
            {
              Name: "K. Karthik",
              "ID/No": "SUP-201",
              "Employment Type": "Full-time",
              "Date of Joining": "2024-01-10",
              "Emergency Contact Number": "9876501234",
              "Official Phone Number": "9876543215",
              Institution: csoInstitution,
              Block: "Main Gate & North Campus",
              Address: "Chennai Address",
            },
            {
              Name: "S. Priya",
              "ID/No": "SUP-202",
              "Employment Type": "Full-time",
              "Date of Joining": "2024-02-15",
              "Emergency Contact Number": "9876501235",
              "Official Phone Number": "9876543216",
              Institution: csoInstitution,
              Block: "Academic & Hostel Blocks",
              Address: "Chennai Address",
            },
          ]
        : [
            {
              Name: "R. Karthick",
              "ID/No": "SG-201",
              "Employment Type": "Full-time",
              "Date of Joining": "2024-01-10",
              "Emergency Contact Number": "9876501234",
              "Official Phone Number": "9876543210",
              Institution: csoInstitution,
              Block: "Gate 1 Main",
              Address: "Chennai Address",
            },
            {
              Name: "M. Deepak",
              "ID/No": "SG-202",
              "Employment Type": "Full-time",
              "Date of Joining": "2024-02-15",
              "Emergency Contact Number": "9876501235",
              "Official Phone Number": "9876543211",
              Institution: csoInstitution,
              Block: "Block A",
              Address: "Chennai Address",
            },
          ]
      : targetType === "supervisor"
        ? [
            {
              "Full Name": "K. Karthik",
              "Supervisor ID": "SUP-10",
              Phone: "9876543215",
              Institution: DEFAULT_INSTITUTION,
              Department: "Campus Security & Safety",
              "Assigned Zone": "Main Gate & North Campus",
              Active: "Active",
            },
            {
              "Full Name": "S. Priya",
              "Supervisor ID": "SUP-11",
              Phone: "9876543216",
              Institution: "SRM TRP Engineering College",
              Department: "Campus Security & Safety",
              "Assigned Zone": "Academic & Hostel Blocks",
              Active: "Active",
            },
          ]
        : [
            {
              "Full Name": "R. Karthick",
              "Security ID": "SG-201",
              Phone: "9876543230",
              Institution: DEFAULT_INSTITUTION,
              Location: "Gate 1 Main Entrance",
              Shift: "Morning Shift",
              Status: "On Duty",
              Active: "Active",
            },
            {
              "Full Name": "M. Deepak",
              "Security ID": "SG-202",
              Phone: "9876543231",
              Institution: "TSRMMCHRC",
              Location: "Hospital Gate",
              Shift: "Evening Shift",
              Status: "On Duty",
              Active: "Active",
            },
          ];

    const worksheet = isCsoScope
      ? XLSX.utils.json_to_sheet(sampleRows, { header: [...CSO_BULK_TEMPLATE_HEADERS] })
      : XLSX.utils.json_to_sheet(sampleRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      targetType === "supervisor" ? "Supervisors" : "Securities",
    );
    const wbOut = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const blob = new Blob([wbOut], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const filename =
      targetType === "supervisor"
        ? "supervisor_bulk_import_template.xlsx"
        : "security_bulk_import_template.xlsx";
    await saveOrShareBlob(blob, filename);
  };

  const handleBulkSpreadsheetUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkFileName(file.name);
    setBulkError("");
    setBulkSummary("");

    try {
      const buffer = await file.arrayBuffer();
      if (file.size > MAX_EXCEL_FILE_BYTES) { throw new Error("Excel file exceeds 15 MB maximum limit."); }
      const workbook = XLSX.read(buffer, { type: "array", cellFormula: false, cellHTML: false });
      const firstSheetName = workbook.SheetNames[0];
      const firstSheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;
      if (!firstSheet) {
        setBulkError(tr("The uploaded spreadsheet is empty.", "பதிவேற்றப்பட்ட அட்டவணையில் தரவு இல்லை."));
        setBulkSecRows([]);
        setBulkSupRows([]);
        return;
      }

      const headerMatrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: "" });
      const headerRowIdx = headerMatrix.findIndex(
        r => Array.isArray(r) && r.some(cell => String(cell ?? "").trim() !== ""),
      );
      if (headerRowIdx < 0) {
        setBulkError(tr("The uploaded spreadsheet is empty.", "பதிவேற்றப்பட்ட அட்டவணையில் தரவு இல்லை."));
        setBulkSecRows([]);
        setBulkSupRows([]);
        return;
      }

      const actualHeaders = (headerMatrix[headerRowIdx] || []).map(h => String(h ?? "").trim());
      const normalizedHeaders = new Set(actualHeaders.map(normalizeSheetKey).filter(Boolean));
      const nameAliases = isSupervisor
        ? ["fullname", "name", "supervisorname"]
        : ["fullname", "name", "securityname", "guardname"];
      const idAliases = isSupervisor
        ? ["idno", "supervisorid", "supervisorcode", "employeeid", "empid", "id", "code"]
        : ["idno", "securityid", "guardcode", "guardid", "employeeid", "empid", "id", "code"];

      if (
        !nameAliases.some(alias => normalizedHeaders.has(alias)) ||
        !idAliases.some(alias => normalizedHeaders.has(alias))
      ) {
        setBulkError(
          isCsoScope
            ? `Invalid template headings. Ensure columns include Name and ID/No (template: ${CSO_BULK_TEMPLATE_HEADERS.join(", ")}).`
            : tr(
                "Invalid spreadsheet headings. Ensure Name and ID columns are present.",
                "தவறான அட்டவணை தலைப்புகள். பெயர் மற்றும் அடையாள எண் நெடுவரிசைகள் உள்ளதா எனச் சரிபார்க்கவும்.",
              ),
        );
        setBulkSecRows([]);
        setBulkSupRows([]);
        return;
      }

      const rawRowsAll = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: "",
        range: headerRowIdx,
      });
      const rawRows = rawRowsAll.filter(row =>
        Object.values(row).some(v => String(v ?? "").trim() !== ""),
      );
      if (!rawRows || rawRows.length === 0) {
        setBulkError(tr("The uploaded spreadsheet is empty.", "பதிவேற்றப்பட்ட அட்டவணையில் தரவு இல்லை."));
        setBulkSecRows([]);
        setBulkSupRows([]);
        return;
      }

      const seenCodes = new Set<string>();
      if (isSupervisor) {
        const existingCodes = new Set(supervisors.map(s => s.supervisorCode.trim().toLowerCase()));
        const parsed: BulkParsedSupervisorRow[] = rawRows.map((row, idx) => {
          const name = pickSheetCell(row, ["fullname", "name", "supervisorname"]);
          const supervisorCode = pickSheetCell(row, ["idno", "supervisorid", "supervisorcode", "employeeid", "empid", "id", "code"]);
          const phone = pickSheetCell(row, ["officialphonenumber", "phone", "phonenumber", "mobile", "mobilenumber", "contact"]);
          const rawInst = pickSheetCell(row, ["institution", "campus", "institute"]);
          const institution = isCsoScope
            ? csoInstitution
            : normalizeInstitutionName(rawInst || DEFAULT_INSTITUTION);
          const department = pickSheetCell(row, ["department", "dept"]) || "Campus Security & Safety";
          const assignedZone = pickSheetCell(row, ["block", "assignedzone", "zone", "assignedcampus", "scope", "assignedpost"]) || "Main Campus Zone";
          const isActive = parseActiveCell(pickSheetCell(row, ["active", "isactive", "accountstatus", "status"]));

          const codeLower = supervisorCode.toLowerCase();
          let error: string | undefined;
          if (!name || !supervisorCode) {
            error = "Missing Full Name or Supervisor ID";
          } else if (isCsoScope && rawInst && normalizeInstitutionName(rawInst) !== csoInstitution) {
            error = `Institution must be ${csoInstitution}`;
          } else if (seenCodes.has(codeLower)) {
            error = `Duplicate ID in sheet (${supervisorCode})`;
          } else if (existingCodes.has(codeLower)) {
            error = `Already exists (${supervisorCode}) — will be skipped`;
          }
          if (supervisorCode) seenCodes.add(codeLower);

          return {
            rowNum: headerRowIdx + idx + 2,
            supervisor_code: supervisorCode,
            name,
            phone: phone || "9876543210",
            institution,
            department,
            assigned_zone: assignedZone,
            is_active: isActive,
            error,
          };
        });
        setBulkSupRows(parsed);
        setBulkSecRows([]);
      } else {
        const existingCodes = new Set(securities.map(s => s.guardCode.trim().toLowerCase()));
        const parsed: BulkParsedSecurityRow[] = rawRows.map((row, idx) => {
          const name = pickSheetCell(row, ["fullname", "name", "securityname", "guardname"]);
          const guardCode = pickSheetCell(row, ["idno", "securityid", "guardcode", "guardid", "employeeid", "empid", "id", "code"]);
          const phone = pickSheetCell(row, ["officialphonenumber", "phone", "phonenumber", "mobile", "mobilenumber", "contact"]);
          const rawInst = pickSheetCell(row, ["institution", "campus", "institute"]);
          const institution = isCsoScope
            ? csoInstitution
            : normalizeInstitutionName(rawInst || DEFAULT_INSTITUTION);
          const currentGate = pickSheetCell(row, ["block", "location", "assignedpost", "currentgate", "gate", "assignedgate", "post"]) || "Gate 1 Main Entrance";
          const shiftName = pickSheetCell(row, ["shifttiming", "shift", "shiftname", "employmenttype"]) || "Morning Shift";
          const shiftLower = shiftName.toLowerCase();
          const defaultShiftStart = shiftLower.includes("evening")
            ? "04:00 PM"
            : shiftLower.includes("night")
            ? "10:00 PM"
            : "08:00 AM";
          const defaultShiftEnd = shiftLower.includes("evening")
            ? "12:00 AM"
            : shiftLower.includes("night")
            ? "06:00 AM"
            : "04:00 PM";
          const shiftStartCell = pickSheetCell(row, ["shiftstart", "starttime"]) || defaultShiftStart;
          const shiftEndCell = pickSheetCell(row, ["shiftend", "endtime"]) || defaultShiftEnd;
          const statusCell = pickSheetCell(row, ["status", "dutystatus"]) || "On Duty";
          const isActive = parseActiveCell(pickSheetCell(row, ["active", "isactive", "accountstatus"]));

          const codeLower = guardCode.toLowerCase();
          let error: string | undefined;
          if (!name || !guardCode) {
            error = "Missing Full Name or Security ID";
          } else if (isCsoScope && rawInst && normalizeInstitutionName(rawInst) !== csoInstitution) {
            error = `Institution must be ${csoInstitution}`;
          } else if (seenCodes.has(codeLower)) {
            error = `Duplicate ID in sheet (${guardCode})`;
          } else if (existingCodes.has(codeLower)) {
            error = `Already exists (${guardCode}) — will be skipped`;
          }
          if (guardCode) seenCodes.add(codeLower);

          return {
            rowNum: headerRowIdx + idx + 2,
            guard_code: guardCode,
            name,
            phone: phone || "9876543210",
            institution,
            current_gate: currentGate,
            shift_name: shiftName,
            shift_start: shiftStartCell,
            shift_end: shiftEndCell,
            status: statusCell,
            is_active: isActive,
            error,
          };
        });
        setBulkSecRows(parsed);
        setBulkSupRows([]);
      }
    } catch {
      setBulkError(tr("Could not read spreadsheet. Upload a valid .xlsx, .xls, or .csv file matching the template.", "அட்டவணையைப் படிக்க முடியவில்லை. சரியான .xlsx, .xls, அல்லது .csv கோப்பைப் பதிவேற்றவும்."));
    } finally {
      e.target.value = "";
    }
  };

  const handleConfirmBulkImport = async () => {
    setBulkImporting(true);
    setBulkError("");
    setBulkSummary("");

    try {
      const session = await getStoredSession();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      };

      if (isSupervisor) {
        const validRows = bulkSupRows.filter(r => !r.error);
        if (validRows.length === 0) {
          setBulkError(tr("No valid new supervisor rows to import.", "இறக்குமதி செய்ய புதிய மேற்பார்வையாளர் பதிவுகள் இல்லை."));
          setBulkImporting(false);
          return;
        }
        const payload = validRows.map(({ rowNum: _r, error: _e, ...rest }) => rest);
        let createdList: SupervisorDirectoryItem[] = [];
        let skippedCodes: string[] = [];

        if (session?.token) {
          const res = await fetch(`${API_BASE_URL}/api/v1/guards/supervisors/bulk`, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setBulkError(errData?.detail || tr("Bulk supervisor import failed.", "மொத்த மேற்பார்வையாளர் இறக்குமதி தோல்வியடைந்தது."));
            setBulkImporting(false);
            return;
          }
          const data = await res.json();
          createdList = Array.isArray(data.created_records) ? data.created_records.map(mapSupervisorRecord) : [];
          skippedCodes = Array.isArray(data.skipped_codes) ? data.skipped_codes : [];
        } else {
          createdList = payload.map(item => ({
            supervisorCode: item.supervisor_code,
            name: item.name,
            department: item.department,
            assignedZone: item.assigned_zone,
            institution: item.institution,
            phone: item.phone,
            isActive: item.is_active,
          }));
        }

        if (createdList.length > 0) {
          setSupervisors(prev => [...prev, ...createdList]);
        }
        if (onAddAuditLog && createdList.length > 0) {
          const { timestamp, dateTime } = nowLocalAuditTimestamps();
          onAddAuditLog({
            id: `AUD-SUP-BULK-${Date.now()}`,
            timestamp,
            dateTime,
            editedBy: editorName,
            editorRole,
            action: "User Created",
            institution: isCsoScope ? csoInstitution : "All institutions",
            block: isCsoScope ? `${csoInstitution} directory` : "Multi-institution directory",
            actionDetails: `Bulk imported ${createdList.length} supervisor account(s)`,
            comments: `Spreadsheet import from ${bulkFileName || "template"}`,
            changes: createdList.slice(0, 5).map(item => ({
              field: item.supervisorCode,
              oldVal: "(New Supervisor)",
              newVal: `${item.name} · ${item.institution}`,
            })),
          });
        }

        setBulkSummary(
          `Imported ${createdList.length} supervisor account(s)` +
            (skippedCodes.length > 0 ? ` (${skippedCodes.length} skipped: ${skippedCodes.join(", ")})` : "."),
        );
        setBulkSupRows([]);
        setBulkFileName("");
        if (bulkInputRef.current) bulkInputRef.current.value = "";
      } else {
        const validRows = bulkSecRows.filter(r => !r.error);
        if (validRows.length === 0) {
          setBulkError(tr("No valid new security rows to import.", "இறக்குமதி செய்ய புதிய பாதுகாப்பு பதிவுகள் இல்லை."));
          setBulkImporting(false);
          return;
        }
        const payload = validRows.map(({ rowNum: _r, error: _e, ...rest }) => rest);
        let createdList: SecurityDirectoryItem[] = [];
        let skippedCodes: string[] = [];

        if (session?.token) {
          const res = await fetch(`${API_BASE_URL}/api/v1/guards/bulk`, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setBulkError(errData?.detail || tr("Bulk security import failed.", "மொத்த பாதுகாப்பு இறக்குமதி தோல்வியடைந்தது."));
            setBulkImporting(false);
            return;
          }
          const data = await res.json();
          createdList = Array.isArray(data.created_records) ? data.created_records.map(mapGuardRecord) : [];
          skippedCodes = Array.isArray(data.skipped_codes) ? data.skipped_codes : [];
        } else {
          createdList = payload.map(item => ({
            guardCode: item.guard_code,
            name: item.name,
            phone: item.phone,
            institution: item.institution,
            currentGate: item.current_gate,
            shiftName: item.shift_name,
            shiftStart: item.shift_start,
            shiftEnd: item.shift_end,
            status: item.status,
            isActive: item.is_active,
          }));
        }

        if (createdList.length > 0) {
          setSecurities(prev => [...prev, ...createdList]);
        }
        if (onAddAuditLog && createdList.length > 0) {
          const { timestamp, dateTime } = nowLocalAuditTimestamps();
          onAddAuditLog({
            id: `AUD-GRD-BULK-${Date.now()}`,
            timestamp,
            dateTime,
            editedBy: editorName,
            editorRole,
            action: "User Created",
            institution: isCsoScope ? csoInstitution : "All institutions",
            block: isCsoScope ? `${csoInstitution} directory` : "Multi-institution directory",
            actionDetails: `Bulk imported ${createdList.length} security account(s)`,
            comments: `Spreadsheet import from ${bulkFileName || "template"}`,
            changes: createdList.slice(0, 5).map(item => ({
              field: item.guardCode,
              oldVal: "(New Security)",
              newVal: `${item.name} · ${item.institution}`,
            })),
          });
        }

        setBulkSummary(
          `Imported ${createdList.length} security account(s)` +
            (skippedCodes.length > 0 ? ` (${skippedCodes.length} skipped: ${skippedCodes.join(", ")})` : "."),
        );
        setBulkSecRows([]);
        setBulkFileName("");
        if (bulkInputRef.current) bulkInputRef.current.value = "";
      }
    } catch {
      setBulkError(tr("Failed to complete bulk import.", "மொத்த இறக்குமதியை முடிக்க முடியவில்லை."));
    } finally {
      setBulkImporting(false);
    }
  };

  const scopedLocNames = liveLocations
    .filter(l => l.is_active && normalizeInstitutionName(l.institution_name) === csoInstitution)
    .map(l => l.name.trim())
    .filter(Boolean);
  const instBlocks =
    scopedLocNames.length > 0
      ? scopedLocNames
      : INSTITUTION_BLOCKS[csoInstitution] || INSTITUTION_BLOCKS[DEFAULT_INSTITUTION];
  const postOptions = isSupervisor
    ? Array.from(
        new Set([
          ...instBlocks,
          "Main Gate & Perimeter",
          "All Campus Zones",
        ]),
      )
    : Array.from(
        new Set([
          ...instBlocks,
          ...instBlocks.map(b => `${b} · Relief duty`),
        ]),
      );

  const startEditSecurity = (item: SecurityDirectoryItem) => {
    const key = `sec:${item.guardCode}`;
    setViewingSecurity(null);
    setViewingSupervisor(null);
    if (editingKey === key) {
      setEditingKey(null);
      setEditError("");
      return;
    }
    setEditingKey(key);
    setSecDraft({ ...item });
    setEditComment("");
    setEditError("");
  };

  const startEditSupervisor = (item: SupervisorDirectoryItem) => {
    const key = `sup:${item.supervisorCode}`;
    setViewingSecurity(null);
    setViewingSupervisor(null);
    if (editingKey === key) {
      setEditingKey(null);
      setEditError("");
      return;
    }
    setEditingKey(key);
    setSupDraft({ ...item });
    setEditComment("");
    setEditError("");
  };

  const saveSecurityEdit = async (original: SecurityDirectoryItem) => {
    if (!secDraft.name.trim() || !secDraft.guardCode.trim() || !secDraft.phone.trim()) {
      setEditError(tr("Name, ID and phone number are required.", "பெயர், எண் மற்றும் கைபேசி எண் அவசியம்."));
      return;
    }
    setSavingEdit(true);
    setEditError("");
    let updated: SecurityDirectoryItem = {
      ...secDraft,
      name: secDraft.name.trim(),
      guardCode: secDraft.guardCode.trim(),
      phone: secDraft.phone.trim(),
      institution: isCsoScope
        ? csoInstitution
        : normalizeInstitutionName(secDraft.institution.trim() || DEFAULT_INSTITUTION),
      currentGate: secDraft.currentGate.trim() || "Gate 1 Main Entrance",
      shiftName: secDraft.shiftName.trim() || "General Shift",
      shiftStart: secDraft.shiftStart.trim() || "08:00 AM",
      shiftEnd: secDraft.shiftEnd.trim() || "04:00 PM",
      isActive: secDraft.isActive,
    };

    try {
      if (original.id) {
        const session = await getStoredSession();
        if (session?.token) {
          const res = await fetch(`${API_BASE_URL}/api/v1/guards/${original.id}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              guard_code: updated.guardCode,
              name: updated.name,
              phone: updated.phone,
              institution: updated.institution,
              current_gate: updated.currentGate,
              shift_name: updated.shiftName,
              shift_start: updated.shiftStart,
              shift_end: updated.shiftEnd,
              status: updated.status,
              is_active: updated.isActive,
            }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setEditError(errData?.detail || tr("Failed to update security details.", "பாதுகாப்பு விவரங்களைப் புதுப்பிக்க முடியவில்லை."));
            setSavingEdit(false);
            return;
          }
          const saved = await res.json();
          updated = mapGuardRecord(saved);
        }
      }
    } catch {
      // keep optimistic local update if backend unreachable
    }

    setSecurities(prev =>
      prev.map(item =>
        (original.id ? item.id === original.id : item.guardCode === original.guardCode) ? updated : item,
      ),
    );

    if (onAddAuditLog) {
      const changes: { field: string; oldVal: string; newVal: string }[] = [];
      if (original.name !== updated.name) changes.push({ field: "Full Name", oldVal: original.name, newVal: updated.name });
      if (original.guardCode !== updated.guardCode) changes.push({ field: "Security ID", oldVal: original.guardCode, newVal: updated.guardCode });
      if (original.phone !== updated.phone) changes.push({ field: "Phone", oldVal: original.phone, newVal: updated.phone });
      if (original.institution !== updated.institution) changes.push({ field: "Institution", oldVal: original.institution, newVal: updated.institution });
      if (original.currentGate !== updated.currentGate) changes.push({ field: "Assigned Post", oldVal: original.currentGate, newVal: updated.currentGate });
      if (original.shiftName !== updated.shiftName) changes.push({ field: "Shift", oldVal: original.shiftName, newVal: updated.shiftName });
      if (original.status !== updated.status) changes.push({ field: "Status", oldVal: original.status, newVal: updated.status });
      if (original.isActive !== updated.isActive) {
        changes.push({
          field: "Account Status",
          oldVal: original.isActive ? "Active" : "Inactive",
          newVal: updated.isActive ? "Active" : "Inactive",
        });
      }
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      onAddAuditLog({
        id: `AUD-GRD-EDIT-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: editorName,
        editorRole,
        action: original.isActive !== updated.isActive ? "User Status Changed" : "Security Assignment Updated",
        institution: isCsoScope ? csoInstitution : (updated.institution || "All institutions"),
        block: updated.currentGate,
        actionDetails: `Updated security details for ${updated.name} (${updated.guardCode})`,
        comments: editComment.trim() || "Security officer details updated via CSO portal.",
        changes: changes.length > 0 ? changes : [{ field: "Security Record", oldVal: original.name, newVal: updated.name }],
      });
    }

    setSavingEdit(false);
    setEditingKey(null);
    setEditComment("");
  };

  const saveSupervisorEdit = async (original: SupervisorDirectoryItem) => {
    if (!supDraft.name.trim() || !supDraft.supervisorCode.trim()) {
      setEditError(tr("Name and supervisor ID are required.", "பெயர் மற்றும் மேற்பார்வையாளர் எண் அவசியம்."));
      return;
    }
    setSavingEdit(true);
    setEditError("");
    let updated: SupervisorDirectoryItem = {
      ...supDraft,
      name: supDraft.name.trim(),
      supervisorCode: supDraft.supervisorCode.trim(),
      department: supDraft.department.trim() || "Campus Security & Safety",
      assignedZone: supDraft.assignedZone.trim() || "Main Campus Zone",
      institution: isCsoScope
        ? csoInstitution
        : normalizeInstitutionName(supDraft.institution.trim() || DEFAULT_INSTITUTION),
      phone: supDraft.phone.trim(),
      isActive: supDraft.isActive,
    };

    try {
      if (original.id) {
        const session = await getStoredSession();
        if (session?.token) {
          const res = await fetch(`${API_BASE_URL}/api/v1/guards/supervisors/${original.id}`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.token}`,
            },
            body: JSON.stringify({
              supervisor_code: updated.supervisorCode,
              name: updated.name,
              department: updated.department,
              assigned_zone: updated.assignedZone,
              institution: updated.institution,
              phone: updated.phone,
              is_active: updated.isActive,
            }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setEditError(errData?.detail || tr("Failed to update supervisor details.", "மேற்பார்வையாளர் விவரங்களைப் புதுப்பிக்க முடியவில்லை."));
            setSavingEdit(false);
            return;
          }
          const saved = await res.json();
          updated = mapSupervisorRecord(saved);
        }
      }
    } catch {
      // keep optimistic local update if backend unreachable
    }

    setSupervisors(prev =>
      prev.map(item =>
        (original.id ? item.id === original.id : item.supervisorCode === original.supervisorCode) ? updated : item,
      ),
    );

    if (onAddAuditLog) {
      const changes: { field: string; oldVal: string; newVal: string }[] = [];
      if (original.name !== updated.name) changes.push({ field: "Full Name", oldVal: original.name, newVal: updated.name });
      if (original.supervisorCode !== updated.supervisorCode) changes.push({ field: "Supervisor ID", oldVal: original.supervisorCode, newVal: updated.supervisorCode });
      if (original.phone !== updated.phone) changes.push({ field: "Phone", oldVal: original.phone, newVal: updated.phone });
      if (original.institution !== updated.institution) changes.push({ field: "Institution", oldVal: original.institution, newVal: updated.institution });
      if (original.department !== updated.department) changes.push({ field: "Department", oldVal: original.department, newVal: updated.department });
      if (original.assignedZone !== updated.assignedZone) changes.push({ field: "Assigned Zone", oldVal: original.assignedZone, newVal: updated.assignedZone });
      if (original.isActive !== updated.isActive) {
        changes.push({
          field: "Account Status",
          oldVal: original.isActive ? "Active" : "Inactive",
          newVal: updated.isActive ? "Active" : "Inactive",
        });
      }
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      onAddAuditLog({
        id: `AUD-SUP-EDIT-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: editorName,
        editorRole,
        action: original.isActive !== updated.isActive ? "User Status Changed" : "User Details Updated",
        institution: isCsoScope ? csoInstitution : (updated.institution || "All institutions"),
        block: updated.assignedZone,
        actionDetails: `Updated supervisor details for ${updated.name} (${updated.supervisorCode})`,
        comments: editComment.trim() || "Campus supervisor details updated via CSO portal.",
        changes: changes.length > 0 ? changes : [{ field: "Supervisor Record", oldVal: original.name, newVal: updated.name }],
      });
    }

    setSavingEdit(false);
    setEditingKey(null);
    setEditComment("");
  };

  const handleCreateGuard = async (event: FormEvent) => {
    event.preventDefault();
    setCreateError("");
    setSubmittingCreate(true);
    const targetInstitution = isCsoScope ? csoInstitution : guardInstitution;

    try {
      const session = await getStoredSession();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      };

      if (isSupervisor) {
        let createdSup: SupervisorDirectoryItem = {
          supervisorCode: guardId.trim(),
          name: guardName.trim(),
          department: "Campus Security & Safety",
          assignedZone: assignedPost,
          institution: targetInstitution,
          phone: mobileNumber.trim(),
          isActive: true,
        };
        if (session?.token) {
          const res = await fetch(`${API_BASE_URL}/api/v1/guards/supervisors`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              supervisor_code: createdSup.supervisorCode,
              name: createdSup.name,
              department: createdSup.department,
              assigned_zone: createdSup.assignedZone,
              institution: createdSup.institution,
              phone: createdSup.phone,
              is_active: true,
            }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setCreateError(errData?.detail || tr("Could not create supervisor account.", "மேற்பார்வையாளர் கணக்கை உருவாக்க முடியவில்லை."));
            setSubmittingCreate(false);
            return;
          }
          const saved = await res.json();
          createdSup = mapSupervisorRecord(saved);
        }
        setSupervisors(prev => [...prev, createdSup]);
      } else {
        let createdSec: SecurityDirectoryItem = {
          guardCode: guardId.trim(),
          name: guardName.trim(),
          phone: mobileNumber.trim(),
          institution: targetInstitution,
          currentGate: assignedPost,
          shiftName: employmentType,
          shiftStart,
          shiftEnd,
          status: "On Duty",
          isActive: true,
        };
        if (session?.token) {
          const res = await fetch(`${API_BASE_URL}/api/v1/guards/`, {
            method: "POST",
            headers,
            body: JSON.stringify({
              guard_code: createdSec.guardCode,
              name: createdSec.name,
              phone: createdSec.phone,
              institution: createdSec.institution,
              current_gate: createdSec.currentGate,
              shift_name: createdSec.shiftName,
              shift_start: createdSec.shiftStart,
              shift_end: createdSec.shiftEnd,
              status: createdSec.status,
              is_active: true,
            }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            setCreateError(errData?.detail || tr("Could not create security account.", "பாதுகாப்பு கணக்கை உருவாக்க முடியவில்லை."));
            setSubmittingCreate(false);
            return;
          }
          const saved = await res.json();
          createdSec = mapGuardRecord(saved);
        }
        setSecurities(prev => [...prev, createdSec]);
      }
    } catch {
      if (isSupervisor) {
        setSupervisors(prev => [
          ...prev,
          {
            supervisorCode: guardId.trim(),
            name: guardName.trim(),
            department: "Campus Security & Safety",
            assignedZone: assignedPost,
            institution: targetInstitution,
            phone: mobileNumber.trim(),
            isActive: true,
          },
        ]);
      } else {
        setSecurities(prev => [
          ...prev,
          {
            guardCode: guardId.trim(),
            name: guardName.trim(),
            phone: mobileNumber.trim(),
            institution: targetInstitution,
            currentGate: assignedPost,
            shiftName: employmentType,
            shiftStart,
            shiftEnd,
            status: "On Duty",
            isActive: true,
          },
        ]);
      }
    }

    if (onAddAuditLog) {
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      onAddAuditLog({
        id: `AUD-${isSupervisor ? "SUP" : "GRD"}-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: editorName,
        editorRole,
        action: "User Created",
        institution: targetInstitution,
        block: assignedPost,
        actionDetails: isSupervisor
          ? `Created supervisor account ${guardName} (${guardId}) for ${assignedPost}`
          : `Created security account ${guardName} (${guardId}) at ${assignedPost}`,
        comments:
          supervisorNotes.trim() ||
          (isSupervisor
            ? "New campus supervisor account onboarding and scope assignment."
            : "New security account onboarding and shift allocation."),
        changes: [
          { field: "Full Name", oldVal: "(New Account)", newVal: guardName },
          { field: "Role", oldVal: "(New Account)", newVal: isSupervisor ? "Campus Supervisor" : "Security" },
          { field: "Employee ID", oldVal: "(New Account)", newVal: guardId },
          { field: "Institution", oldVal: "(New Account)", newVal: targetInstitution },
          { field: isSupervisor ? "Assigned Scope" : "Assigned Post", oldVal: "(New Account)", newVal: assignedPost },
          { field: "Shift", oldVal: "(New Account)", newVal: `${shiftStart}–${shiftEnd}` },
        ],
      });
    }
    setSubmittingCreate(false);
    setCreated(true);
    window.scrollTo(0, 0);
  };

  if (created) return <div className="success-page">
    <div className="success-symbol"><UserCheck size={38} /></div>
    <Status tone="green">
      {isSupervisor
        ? tr("SUPERVISOR ACCOUNT CREATED", "மேற்பார்வையாளர் கணக்கு உருவாக்கப்பட்டது")
        : tr("SECURITY ACCOUNT CREATED", "பாதுகாப்பு கணக்கு உருவாக்கப்பட்டது")}
    </Status>
    <h1>
      {isSupervisor
        ? tr("Supervisor user added", "மேற்பார்வையாளர் பயனர் சேர்க்கப்பட்டார்")
        : tr("Security user added", "பாதுகாப்புப் பயனர் சேர்க்கப்பட்டார்")}
    </h1>
    <p>
      {isSupervisor
        ? tr(`${guardName} can now sign in as Campus Supervisor. The assignment has been added to the audit logs.`, `${guardName} இப்போது வளாக மேற்பார்வையாளராக உள்நுழையலாம். ஒதுக்கீடு தணிக்கைப் பதிவில் சேர்க்கப்பட்டது.`)
        : tr(`${guardName} can now sign in. The duty assignment has been added to the audit logs.`, `${guardName} இப்போது உள்நுழையலாம். பணி ஒதுக்கீடு தணிக்கைப் பதிவில் சேர்க்கப்பட்டது.`)}
    </p>
    <section className="success-receipt">
      <div><span>{isSupervisor ? tr("Campus Supervisor", "வளாக மேற்பார்வையாளர்") : tr("Security officer", "பாதுகாப்பு அதிகாரி")}</span><strong>{guardName}</strong></div>
      <div><span>{isSupervisor ? tr("Supervisor employee ID", "மேற்பார்வையாளர் பணியாளர் எண்") : tr("Security employee ID", "பாதுகாப்பு பணியாளர் எண்")}</span><strong>{guardId}</strong></div>
      <div><span>{tr("Institution", "நிறுவனம்")}</span><strong>{isCsoScope ? csoInstitution : guardInstitution}</strong></div>
      <div><span>{isSupervisor ? tr("Assigned scope", "ஒதுக்கப்பட்ட வரம்பு") : tr("Assigned post", "ஒதுக்கப்பட்ட பணி")}</span><strong>{assignedPost}</strong></div>
      <div><span>{tr("Shift", "ஷிப்ட்")}</span><strong>{shiftStart}–{shiftEnd}</strong></div>
    </section>
    <Button onClick={() => { setCreated(false); setCreating(false); }}>
      {tr("Back to Securities & Supervisors", "பாதுகாப்பு & மேற்பார்வையாளர் பட்டியலுக்குத் திரும்பு")}
    </Button>
    <Button variant="secondary" onClick={() => openCreateForm(selectedType)}>
      {isSupervisor
        ? tr("Create another supervisor", "மற்றொரு மேற்பார்வையாளரை உருவாக்கு")
        : tr("Create another security user", "மற்றொரு பாதுகாப்பு பயனரை உருவாக்கு")}
    </Button>
  </div>;

  const activeBulkRows = isSupervisor ? bulkSupRows : bulkSecRows;
  const validBulkCount = activeBulkRows.filter(r => !r.error).length;

  if (!creating) {
    const editedSecurity =
      editingKey && editingKey.startsWith("sec:")
        ? securities.find(item => `sec:${item.guardCode}` === editingKey) || null
        : null;
    const editedSupervisor =
      editingKey && editingKey.startsWith("sup:")
        ? supervisors.find(item => `sup:${item.supervisorCode}` === editingKey) || null
        : null;

    const scopedSecurities = isCsoScope
      ? securities.filter(item => item.institution === csoInstitution)
      : securities;
    const scopedSupervisors = isCsoScope
      ? supervisors.filter(item => item.institution === csoInstitution)
      : supervisors;
    const queryLower = dirQuery.trim().toLowerCase();
    const filteredSecurities = scopedSecurities.filter(item => {
      if (!isCsoScope && dirInstitution !== "All institutions" && item.institution !== dirInstitution) return false;
      if (!queryLower) return true;
      return `${item.guardCode} ${item.name} ${item.phone} ${item.institution} ${item.currentGate}`
        .toLowerCase()
        .includes(queryLower);
    });
    const filteredSupervisors = scopedSupervisors.filter(item => {
      if (!isCsoScope && dirInstitution !== "All institutions" && item.institution !== dirInstitution) return false;
      if (!queryLower) return true;
      return `${item.supervisorCode} ${item.name} ${item.phone} ${item.institution} ${item.assignedZone} ${item.department}`
        .toLowerCase()
        .includes(queryLower);
    });

    return <>
      {!isCsoScope && (
        <TopBar
          title={tr("Securities & Supervisors", "பாதுகாப்பு & மேற்பார்வையாளர்கள்")}
          subtitle={tr(`${csoInstitution} · ${editorRole} directory`, `${csoInstitution} · ${editorRole} பட்டியல்`)}
          back={() => go(backScreen)}
          action={
            <button
              type="button"
              className="cso-plus-btn"
              onClick={() => openCreateForm(selectedType)}
              title={tr("Create new user", "புதிய பயனரை உருவாக்கு")}
              aria-label={tr("Create new user", "புதிய பயனரை உருவாக்கு")}
            >
              <Plus size={16} />
            </button>
          }
        />
      )}
      <div className="page-content">
        <div className="cso-web-page">
          <div className="cso-web-toolbar-card cso-dir-toolbar">
            <div
              className="report-classification-row"
              role="tablist"
              aria-label={tr("Securities and supervisors", "பாதுகாப்பு மற்றும் மேற்பார்வையாளர்கள்")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={!isSupervisor}
                className={`report-class-pill ${!isSupervisor ? "active auth" : ""}`}
                onClick={() => handleSelectTab("security")}
              >
                <ShieldCheck size={15} />
                {tr("Security", "பாதுகாப்பு")} ({scopedSecurities.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isSupervisor}
                className={`report-class-pill ${isSupervisor ? "active auth" : ""}`}
                onClick={() => handleSelectTab("supervisor")}
              >
                <UserCheck size={15} />
                {tr("Campus Supervisor", "வளாக மேற்பார்வையாளர்")} ({scopedSupervisors.length})
              </button>
            </div>
            <div className="cso-dir-controls">
              <div className="cso-inline-search">
                <Search size={15} />
                <input
                  value={dirQuery}
                  onChange={e => setDirQuery(e.target.value)}
                  placeholder={tr("Search ID, name, mobile, or block...", "எண், பெயர், கைபேசி, தொகுதி தேடு...")}
                />
                {dirQuery && (
                  <button type="button" onClick={() => setDirQuery("")} aria-label={tr("Clear search", "அழி")}>
                    <X size={13} />
                  </button>
                )}
              </div>

              <button
                type="button"
                className="cso-bulk-toggle-btn"
                onClick={() => openCreateForm(selectedType, "bulk")}
              >
                <UploadCloud size={15} />
                {tr("Bulk Import", "மொத்த இறக்குமதி")}
              </button>
              <button
                type="button"
                className="cso-primary-toolbar-btn"
                onClick={() => openCreateForm(selectedType, "single")}
              >
                <Plus size={15} />
                {isSupervisor ? tr("Add Supervisor", "மேற்பார்வையாளர் சேர்") : tr("Add Security", "பாதுகாப்பு சேர்")}
              </button>
            </div>
          </div>

          <div className="cso-directory-table-wrap">
            <table className="cso-directory-table">
              <thead>
                <tr>
                  <th>{tr("Emp ID", "பணியாளர் எண்")}</th>
                  <th>{tr("Name", "பெயர்")}</th>
                  <th>{tr("Mobile No", "கைபேசி எண்")}</th>
                  <th>{tr("Institute", "நிறுவனம்")}</th>
                  <th>{tr("Assigned Block", "ஒதுக்கப்பட்ட தொகுதி")}</th>
                  <th>{tr("Status", "நிலை")}</th>
                  <th className="cso-action-col">{tr("Action", "செயல்")}</th>
                </tr>
              </thead>
              <tbody>
                {!isSupervisor ? (
                  filteredSecurities.map(item => (
                    <tr key={item.id ?? item.guardCode}>
                      <td className="cso-emp-id">{item.guardCode}</td>
                      <td><strong>{item.name}</strong></td>
                      <td>{item.phone || "—"}</td>
                      <td>{item.institution}</td>
                      <td>{item.currentGate}</td>
                      <td>
                        <Status tone={!item.isActive ? "red" : item.status === "Break" ? "amber" : "green"}>
                          {!item.isActive ? tr("Inactive", "செயலற்றது") : tr(item.status || "Active", item.status === "Break" ? "இடைவேளை" : "செயலில்")}
                        </Status>
                      </td>
                      <td className="cso-action-col">
                        <div className="cso-row-actions">
                          <button
                            type="button"
                            className="cso-icon-action view"
                            onClick={() => {
                              setEditingKey(null);
                              setViewingSupervisor(null);
                              setViewingSecurity(item);
                            }}
                            title={tr("View security details", "பாதுகாப்பு விவரங்களைப் பார்")}
                            aria-label={`View ${item.name}`}
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            className="cso-icon-action edit"
                            onClick={() => startEditSecurity(item)}
                            title={tr("Edit security details", "பாதுகாப்பு விவரங்களைத் திருத்து")}
                            aria-label={`Edit ${item.name}`}
                          >
                            <Pencil size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  filteredSupervisors.map(item => (
                    <tr key={item.id ?? item.supervisorCode}>
                      <td className="cso-emp-id">{item.supervisorCode}</td>
                      <td><strong>{item.name}</strong></td>
                      <td>{item.phone || "—"}</td>
                      <td>{item.institution}</td>
                      <td>{item.assignedZone}</td>
                      <td>
                        <Status tone={item.isActive ? "green" : "red"}>
                          {item.isActive ? tr("Active", "செயலில்") : tr("Inactive", "செயலற்றது")}
                        </Status>
                      </td>
                      <td className="cso-action-col">
                        <div className="cso-row-actions">
                          <button
                            type="button"
                            className="cso-icon-action view"
                            onClick={() => {
                              setEditingKey(null);
                              setViewingSecurity(null);
                              setViewingSupervisor(item);
                            }}
                            title={tr("View supervisor details", "மேற்பார்வையாளர் விவரங்களைப் பார்")}
                            aria-label={`View ${item.name}`}
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            className="cso-icon-action edit"
                            onClick={() => startEditSupervisor(item)}
                            title={tr("Edit supervisor details", "மேற்பார்வையாளர் விவரங்களைத் திருத்து")}
                            aria-label={`Edit ${item.name}`}
                          >
                            <Pencil size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
                {((!isSupervisor && filteredSecurities.length === 0) || (isSupervisor && filteredSupervisors.length === 0)) && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: "24px", color: "#64748b" }}>
                      {tr("No matching personnel found.", "பொருந்தும் பணியாளர்கள் இல்லை.")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {(viewingSecurity || viewingSupervisor) && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onClick={() => {
            setViewingSecurity(null);
            setViewingSupervisor(null);
          }}
        >
          <section
            className="confirm-dialog cso-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cso-view-title"
            onClick={e => e.stopPropagation()}
          >
            <div className="cso-modal-head">
              <div>
                <span className="overline">
                  {viewingSecurity ? tr("SECURITY PROFILE", "பாதுகாப்பு விவரம்") : tr("SUPERVISOR PROFILE", "மேற்பார்வையாளர் விவரம்")}
                </span>
                <h2 id="cso-view-title">{viewingSecurity ? viewingSecurity.name : viewingSupervisor?.name}</h2>
              </div>
              <Status
                tone={
                  viewingSecurity
                    ? !viewingSecurity.isActive
                      ? "red"
                      : viewingSecurity.status === "On Duty"
                      ? "green"
                      : viewingSecurity.status === "Break"
                      ? "amber"
                      : "red"
                    : viewingSupervisor?.isActive
                    ? "green"
                    : "red"
                }
              >
                {viewingSecurity
                  ? !viewingSecurity.isActive
                    ? tr("Inactive", "செயலற்றது")
                    : viewingSecurity.status
                  : viewingSupervisor?.isActive
                  ? tr("Active", "செயலில்")
                  : tr("Inactive", "செயலற்றது")}
              </Status>
            </div>
            <dl className="cso-detail-grid">
              <div>
                <dt>{tr("Emp ID", "பணியாளர் எண்")}</dt>
                <dd>{viewingSecurity ? viewingSecurity.guardCode : viewingSupervisor?.supervisorCode}</dd>
              </div>
              <div>
                <dt>{tr("Name", "பெயர்")}</dt>
                <dd>{viewingSecurity ? viewingSecurity.name : viewingSupervisor?.name}</dd>
              </div>
              <div>
                <dt>{tr("Mobile No", "கைபேசி எண்")}</dt>
                <dd>{(viewingSecurity ? viewingSecurity.phone : viewingSupervisor?.phone) || "—"}</dd>
              </div>
              <div>
                <dt>{tr("Institute", "நிறுவனம்")}</dt>
                <dd>{viewingSecurity ? viewingSecurity.institution : viewingSupervisor?.institution}</dd>
              </div>
              <div>
                <dt>{tr("Assigned Block", "ஒதுக்கப்பட்ட தொகுதி")}</dt>
                <dd>{viewingSecurity ? viewingSecurity.currentGate : viewingSupervisor?.assignedZone}</dd>
              </div>
              {viewingSecurity ? (
                <>
                  <div>
                    <dt>{tr("Shift", "ஷிப்ட்")}</dt>
                    <dd>{viewingSecurity.shiftName} ({viewingSecurity.shiftStart}–{viewingSecurity.shiftEnd})</dd>
                  </div>
                  <div>
                    <dt>{tr("Account status", "கணக்கு நிலை")}</dt>
                    <dd>{viewingSecurity.isActive ? tr("Active", "செயலில்") : tr("Inactive", "செயலற்றது")}</dd>
                  </div>
                </>
              ) : (
                <div>
                  <dt>{tr("Department", "துறை")}</dt>
                  <dd>{viewingSupervisor?.department}</dd>
                </div>
              )}
            </dl>
            <div className="dialog-actions">
              <Button
                variant="secondary"
                onClick={() => {
                  setViewingSecurity(null);
                  setViewingSupervisor(null);
                }}
              >
                {tr("Close", "மூடு")}
              </Button>
              <Button
                icon={<Pencil size={15} />}
                onClick={() => {
                  if (viewingSecurity) {
                    const target = viewingSecurity;
                    setViewingSecurity(null);
                    startEditSecurity(target);
                  } else if (viewingSupervisor) {
                    const target = viewingSupervisor;
                    setViewingSupervisor(null);
                    startEditSupervisor(target);
                  }
                }}
              >
                {tr("Edit details", "விவரங்களைத் திருத்து")}
              </Button>
            </div>
          </section>
        </div>
      )}

      {(editedSecurity || editedSupervisor) && (
        <div className="dialog-backdrop" role="presentation" onClick={() => setEditingKey(null)}>
          <section
            className="confirm-dialog cso-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cso-edit-title"
            onClick={e => e.stopPropagation()}
          >
            <div className="cso-modal-head">
              <div>
                <span className="overline">
                  {editedSecurity ? tr("EDIT SECURITY DETAILS", "பாதுகாப்பு விவரங்களைத் திருத்து") : tr("EDIT SUPERVISOR DETAILS", "மேற்பார்வையாளர் விவரங்களைத் திருத்து")}
                </span>
                <h2 id="cso-edit-title">{editedSecurity ? editedSecurity.name : editedSupervisor?.name}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={tr("Close", "மூடு")}
                onClick={() => setEditingKey(null)}
              >
                <X size={17} />
              </button>
            </div>

            {editedSecurity ? (
              <div className="form-stack cso-edit-form cso-edit-form-grid">
                <label className="field">
                  <span>{tr("Full name", "முழுப் பெயர்")}</span>
                  <input value={secDraft.name} onChange={e => setSecDraft(cur => ({ ...cur, name: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Security employee ID", "பாதுகாப்பு பணியாளர் எண்")}</span>
                  <input value={secDraft.guardCode} onChange={e => setSecDraft(cur => ({ ...cur, guardCode: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Official mobile number", "கைபேசி எண்")}</span>
                  <input type="tel" value={secDraft.phone} onChange={e => setSecDraft(cur => ({ ...cur, phone: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Institution", "நிறுவனம்")}</span>
                  {isCsoScope ? (
                    <input value={csoInstitution} readOnly />
                  ) : (
                    <select value={secDraft.institution} onChange={e => setSecDraft(cur => ({ ...cur, institution: e.target.value }))}>
                      {institutionChoices.map(inst => <option key={inst} value={inst}>{inst}</option>)}
                    </select>
                  )}
                </label>
                <label className="field">
                  <span>{tr("Assigned block or gate", "ஒதுக்கப்பட்ட தொகுதி அல்லது வாயில்")}</span>
                  <input value={secDraft.currentGate} onChange={e => setSecDraft(cur => ({ ...cur, currentGate: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Shift name", "ஷிப்ட் பெயர்")}</span>
                  <input value={secDraft.shiftName} onChange={e => setSecDraft(cur => ({ ...cur, shiftName: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Shift starts", "ஷிப்ட் தொடக்கம்")}</span>
                  <input value={secDraft.shiftStart} onChange={e => setSecDraft(cur => ({ ...cur, shiftStart: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Shift ends", "ஷிப்ட் முடிவு")}</span>
                  <input value={secDraft.shiftEnd} onChange={e => setSecDraft(cur => ({ ...cur, shiftEnd: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Duty status", "பணி நிலை")}</span>
                  <select value={secDraft.status} onChange={e => setSecDraft(cur => ({ ...cur, status: e.target.value }))}>
                    <option value="On Duty">On Duty</option>
                    <option value="Break">Break</option>
                    <option value="Off Duty">Off Duty</option>
                  </select>
                </label>
                <div className={`account-status-control ${secDraft.isActive ? "active" : "disabled"}`}>
                  <div>
                    <strong>{tr("Account status", "கணக்கு நிலை")}</strong>
                    <span>{secDraft.isActive ? tr("Active", "செயலில்") : tr("Inactive", "செயலற்றது")}</span>
                  </div>
                  <button
                    type="button"
                    className="status-switch"
                    role="switch"
                    aria-checked={secDraft.isActive}
                    aria-label={`Set security account ${secDraft.isActive ? "inactive" : "active"}`}
                    onClick={() => setSecDraft(cur => ({ ...cur, isActive: !cur.isActive }))}
                  >
                    <i />
                  </button>
                </div>
                <label className="field cso-edit-full">
                  <span>{tr("Comment / Reason for Edit", "மாற்றத்திற்கான காரணம்")}</span>
                  <textarea rows={2} value={editComment} onChange={e => setEditComment(e.target.value)} placeholder={tr("Optional reason or assignment update note...", "விருப்பக் குறிப்பு...")} />
                </label>
                {editError && <small className="field-error cso-edit-full">{editError}</small>}
              </div>
            ) : (
              <div className="form-stack cso-edit-form cso-edit-form-grid">
                <label className="field">
                  <span>{tr("Full name", "முழுப் பெயர்")}</span>
                  <input value={supDraft.name} onChange={e => setSupDraft(cur => ({ ...cur, name: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Supervisor employee ID", "மேற்பார்வையாளர் பணியாளர் எண்")}</span>
                  <input value={supDraft.supervisorCode} onChange={e => setSupDraft(cur => ({ ...cur, supervisorCode: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Phone number", "கைபேசி எண்")}</span>
                  <input type="tel" value={supDraft.phone} onChange={e => setSupDraft(cur => ({ ...cur, phone: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Institution", "நிறுவனம்")}</span>
                  {isCsoScope ? (
                    <input value={csoInstitution} readOnly />
                  ) : (
                    <select value={supDraft.institution} onChange={e => setSupDraft(cur => ({ ...cur, institution: e.target.value }))}>
                      {institutionChoices.map(inst => <option key={inst} value={inst}>{inst}</option>)}
                    </select>
                  )}
                </label>
                <label className="field">
                  <span>{tr("Department", "துறை")}</span>
                  <input value={supDraft.department} onChange={e => setSupDraft(cur => ({ ...cur, department: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{tr("Assigned campus / zone", "ஒதுக்கப்பட்ட வளாகம் / மண்டலம்")}</span>
                  <input value={supDraft.assignedZone} onChange={e => setSupDraft(cur => ({ ...cur, assignedZone: e.target.value }))} />
                </label>
                <div className={`account-status-control cso-edit-full ${supDraft.isActive ? "active" : "disabled"}`}>
                  <div>
                    <strong>{tr("Account status", "கணக்கு நிலை")}</strong>
                    <span>{supDraft.isActive ? tr("Active", "செயலில்") : tr("Inactive", "செயலற்றது")}</span>
                  </div>
                  <button
                    type="button"
                    className="status-switch"
                    role="switch"
                    aria-checked={supDraft.isActive}
                    aria-label={`Set supervisor account ${supDraft.isActive ? "inactive" : "active"}`}
                    onClick={() => setSupDraft(cur => ({ ...cur, isActive: !cur.isActive }))}
                  >
                    <i />
                  </button>
                </div>
                <label className="field cso-edit-full">
                  <span>{tr("Comment / Reason for Edit", "மாற்றத்திற்கான காரணம்")}</span>
                  <textarea rows={2} value={editComment} onChange={e => setEditComment(e.target.value)} placeholder={tr("Optional reason or scope update note...", "விருப்பக் குறிப்பு...")} />
                </label>
                {editError && <small className="field-error cso-edit-full">{editError}</small>}
              </div>
            )}

            <div className="dialog-actions">
              <Button variant="secondary" onClick={() => setEditingKey(null)}>{tr("Cancel", "ரத்து செய்")}</Button>
              <Button
                disabled={savingEdit}
                onClick={() => {
                  if (editedSecurity) void saveSecurityEdit(editedSecurity);
                  else if (editedSupervisor) void saveSupervisorEdit(editedSupervisor);
                }}
              >
                {savingEdit ? tr("Saving...", "சேமிக்கிறது...") : tr("Save changes", "மாற்றங்களைச் சேமி")}
              </Button>
            </div>
          </section>
        </div>
      )}
    </>;
  }

  return <>
    {isCsoScope ? (
      <div className="cso-web-toolbar-card" style={{ marginBottom: "16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <button
            type="button"
            className="cso-bulk-toggle-btn"
            onClick={() => setCreating(false)}
          >
            <ArrowLeft size={15} />
            {tr("Back to Directory", "பட்டியலுக்குத் திரும்பு")}
          </button>
          <div className="cso-toolbar-copy">
            <strong>
              {createMode === "bulk"
                ? tr("Bulk Import Officers", "மொத்த பணியாளர் இறக்குமதி")
                : isSupervisor
                ? tr("Add Supervisor", "மேற்பார்வையாளரைச் சேர்")
                : tr("Add Security", "பாதுகாப்பு அதிகாரியைச் சேர்")}
            </strong>
            <span>{tr(`${csoInstitution} · CSO directory`, `${csoInstitution} · CSO பட்டியல்`)}</span>
          </div>
        </div>
        <button
          type="button"
          className="cso-primary-toolbar-btn"
          onClick={() => {
            if (createMode === "single") {
              setCreateMode("bulk");
              setCreateError("");
            } else {
              setCreateMode("single");
              setBulkError("");
              setBulkSummary("");
            }
          }}
        >
          {createMode === "single" ? <UploadCloud size={15} /> : <UserPlus size={15} />}
          {createMode === "single" ? tr("Bulk Creation", "மொத்த உருவாக்கம்") : tr("Create Single", "தனிப் பயனர்")}
        </button>
      </div>
    ) : (
      <TopBar
        title={tr("Create new user", "புதிய பயனரை உருவாக்கு")}
        subtitle={tr("Securities & Supervisors", "பாதுகாப்பு & மேற்பார்வையாளர்கள்")}
        back={() => setCreating(false)}
        action={
          <button
            type="button"
            className="cso-bulk-toggle-btn"
            onClick={() => {
              if (createMode === "single") {
                setCreateMode("bulk");
                setCreateError("");
              } else {
                setCreateMode("single");
                setBulkError("");
                setBulkSummary("");
              }
            }}
          >
            {createMode === "single" ? <UploadCloud size={15} /> : <UserPlus size={15} />}
            {createMode === "single" ? tr("Bulk Creation", "மொத்த உருவாக்கம்") : tr("Create Single", "தனிப் பயனர்")}
          </button>
        }
      />
    )}
    <div className="page-content form-page">
      <div className="form-section-title"><span>1</span><div><strong>{tr("Select user role", "பயனர் பதவியைத் தேர்ந்தெடுக்கவும்")}</strong></div></div>
      <div className="form-stack guard-form" style={{ marginBottom: "14px" }}>
        <label className="field" style={{ gridColumn: "1 / -1" }}>
          <span>{tr("Employment Type", "வேலை வகை")} <b>*</b></span>
          <div className="report-classification-row" role="group" aria-label={tr("Employment Type", "வேலை வகை")}>
            <button
              type="button"
              className={`report-class-pill ${selectedType === "security" ? "active auth" : ""}`}
              onClick={() => handleSelectTypeInForm("security")}
            >
              <ShieldCheck size={15} />
              {tr("Security", "பாதுகாப்பு")}
            </button>
            <button
              type="button"
              className={`report-class-pill ${selectedType === "supervisor" ? "active auth" : ""}`}
              onClick={() => handleSelectTypeInForm("supervisor")}
            >
              <UserCheck size={15} />
              {tr("Campus Supervisor", "வளாக மேற்பார்வையாளர்")}
            </button>
          </div>
        </label>
      </div>

      {createMode === "single" ? (
        isCsoScope ? (
          <form onSubmit={handleCreateGuard}>
            <div className="form-section-title">
              <span>2</span>
              <div><strong>{isSupervisor ? tr("Add Supervisor", "மேற்பார்வையாளரைச் சேர்") : tr("Add Security", "பாதுகாப்பு அதிகாரியைச் சேர்")}</strong></div>
            </div>
            <div className="form-stack guard-form">
              <label className="field"><span>{tr("Name", "பெயர்")} <b>*</b></span><input required placeholder={tr("Enter full name", "முழுப் பெயரை உள்ளிடவும்")} value={guardName} onChange={e => setGuardName(e.target.value)} /></label>
              <label className="field"><span>{tr("ID/No", "அடையாள எண்")} <b>*</b></span><input required placeholder={isSupervisor ? "e.g. SUP-02" : "e.g. SG-105"} value={guardId} onChange={e => setGuardId(e.target.value)} /></label>
              <label className="field"><span>{tr("Date of Joining", "சேர்ந்த தேதி")} <b>*</b></span><input required type="date" defaultValue={getLocalIsoDate()} /></label>
              <label className="field">
                <span>{tr("Employment Type", "வேலை வகை")} <b>*</b></span>
                <select required value={employmentType} onChange={e => setEmploymentType(e.target.value)}>
                  <option value="Full-time">{tr("Full-time", "முழு நேரம்")}</option>
                  <option value="Part-time">{tr("Part-time", "பகுதி நேரம்")}</option>
                  <option value="Contract">{tr("Contract", "ஒப்பந்தம்")}</option>
                </select>
              </label>
              <label className="field"><span>{tr("Emergency Contact Number", "அவசர தொடர்பு எண்")} <b>*</b></span><input required type="tel" placeholder={tr("Enter emergency contact number", "அவசர தொடர்பு எண்ணை உள்ளிடவும்")} defaultValue="" /></label>
              <label className="field"><span>{tr("Official Phone Number", "அதிகாரப்பூர்வ கைபேசி எண்")} <b>*</b></span><input required type="tel" placeholder={tr("Enter 10-digit mobile number", "10 இலக்க கைபேசி எண்ணை உள்ளிடவும்")} value={mobileNumber} onChange={e => setMobileNumber(e.target.value)} /></label>
            </div>
            <div className="form-section-title"><span>3</span><div><strong>{tr("Duty & Assignments", "பணி & ஒதுக்கீடுகள்")}</strong></div></div>
            <div className="form-stack guard-form">
              <label className="field">
                <span>{tr("Institution", "நிறுவனம்")} <b>*</b></span>
                <input required value={csoInstitution} readOnly />
              </label>
              <label className="field"><span>{tr("Block", "தொகுதி")} ({tr("Block / Gate", "தொகுதி / வாயில்")}) <b>*</b></span><select required value={assignedPost} onChange={e => setAssignedPost(e.target.value)}><option value="">{tr("Select Block / Gate", "தொகுதி / வாயிலைத் தேர்ந்தெடுக்கவும்")}</option>{postOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}</select></label>
              <label className="field" style={{ gridColumn: "1 / -1" }}><span>{tr("Address", "முகவரி")}</span><textarea rows={2} placeholder={tr("Enter residential address", "வீட்டு முகவரியை உள்ளிடவும்")} value={guardAddress} onChange={e => setGuardAddress(e.target.value)} /></label>
            </div>
            {createError && <div className="login-error" style={{ marginBottom: "10px" }}><AlertTriangle size={14} />{createError}</div>}
            <div className="dialog-actions" style={{ marginTop: "14px", justifyContent: "flex-end" }}>
              <Button variant="secondary" type="button" onClick={() => setCreating(false)} disabled={submittingCreate}>
                {tr("Cancel", "ரத்து செய்")}
              </Button>
              <Button type="submit" disabled={submittingCreate} icon={<UserPlus size={17} />}>
                {submittingCreate ? tr("Saving...", "சேமிக்கிறது...") : tr("Save Personnel", "பணியாளரைச் சேமி")}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCreateGuard}>
            <div className="form-section-title"><span>2</span><div><strong>{isSupervisor ? tr("Supervisor identity", "மேற்பார்வையாளர் அடையாளம்") : tr("Security identity", "பாதுகாப்பு அடையாளம்")}</strong></div></div>
            <div className="form-stack guard-form">
              <label className="field"><span>{tr("Full name", "முழுப் பெயர்")} <b>*</b></span><input required placeholder={tr("Enter the officer's legal name", "அதிகாரியின் முழுப் பெயரை உள்ளிடவும்")} value={guardName} onChange={e => setGuardName(e.target.value)} /></label>
              <label className="field"><span>{isSupervisor ? tr("Supervisor employee ID", "மேற்பார்வையாளர் பணியாளர் எண்") : tr("Security employee ID", "பாதுகாப்பு பணியாளர் எண்")} <b>*</b></span><input required placeholder={isSupervisor ? "e.g. SUP-02" : "e.g. SG-105"} value={guardId} onChange={e => setGuardId(e.target.value)} /></label>
              <label className="field"><span>{tr("Employment type", "வேலை வகை")} <b>*</b></span><select required value={employmentType} onChange={e => setEmploymentType(e.target.value)}><option value="Full-time">{translateEmploymentType(isTamil, "Full-time")}</option><option value="Contract">{translateEmploymentType(isTamil, "Contract")}</option>{!isSupervisor && <option value="Relief security">{translateEmploymentType(isTamil, "Relief security")}</option>}</select></label>
              <label className="field"><span>{tr("Date of joining", "சேர்ந்த தேதி")} <b>*</b></span><input required type="date" defaultValue={getLocalIsoDate()} /></label>
            </div>
            <div className="form-section-title"><span>3</span><div><strong>{tr("Contact and sign-in", "தொடர்பு & உள்நுழைவு")}</strong></div></div>
            <div className="form-stack guard-form">
              <label className="field"><span>{tr("Official mobile number", "அதிகாரப்பூர்வ கைபேசி எண்")} <b>*</b></span><input required type="tel" placeholder={tr("Enter 10-digit mobile number", "10 இலக்க கைபேசி எண்ணை உள்ளிடவும்")} value={mobileNumber} onChange={e => setMobileNumber(e.target.value)} /></label>
              <label className="field"><span>{tr("Emergency contact", "அவசர தொடர்பு")} <b>*</b></span><input required type="tel" placeholder={tr("Enter emergency contact number", "அவசர தொடர்பு எண்ணை உள்ளிடவும்")} defaultValue="" /></label>
            </div>
            <div className="form-section-title"><span>4</span><div><strong>{isSupervisor ? tr("Supervisor scope & shift", "மேற்பார்வையாளர் வரம்பு & ஷிப்ட்") : tr("Duty assignment", "பணி ஒதுக்கீடு")}</strong></div></div>
            <div className="form-stack guard-form">
              <label className="field">
                <span>{tr("Institution", "நிறுவனம்")} <b>*</b></span>
                <input required value={DEFAULT_INSTITUTION} readOnly />
              </label>
              <label className="field"><span>{isSupervisor ? tr("Assigned campus / block", "ஒதுக்கப்பட்ட வளாகம் / தொகுதி") : tr("Assigned block or gate", "ஒதுக்கப்பட்ட தொகுதி அல்லது வாயில்")} <b>*</b></span><select required value={assignedPost} onChange={e => setAssignedPost(e.target.value)}>{postOptions.map(opt => <option key={opt}>{opt}</option>)}</select></label>
              <div className="two-fields">
                <label className="field"><span>{tr("Shift starts", "ஷிப்ட் தொடக்கம்")} <b>*</b></span><input required type="time" value={shiftStart} onChange={e => setShiftStart(e.target.value)} /></label>
                <label className="field"><span>{tr("Shift ends", "ஷிப்ட் முடிவு")} <b>*</b></span><input required type="time" value={shiftEnd} onChange={e => setShiftEnd(e.target.value)} /></label>
              </div>
              <label className="field"><span>{tr("Comments / Reason", "கருத்துகள் / காரணம்")}</span><textarea rows={3} placeholder={tr("Optional onboarding or assignment notes", "விருப்ப பணி ஒதுக்கீட்டு குறிப்புகள்")} value={supervisorNotes} onChange={e => setSupervisorNotes(e.target.value)} /></label>
            </div>
            {createError && <div className="login-error" style={{ marginBottom: "10px" }}><AlertTriangle size={14} />{createError}</div>}
            <label className="confirmation-check"><input required type="checkbox" defaultChecked /><span>{tr("I confirm that the employment details and initial duty assignment are correct.", "பணி விவரங்கள் மற்றும் ஆரம்பப் பணி ஒதுக்கீடு சரியானவை என உறுதிப்படுத்துகிறேன்.")} <b>*</b></span></label>
            <Button type="submit" disabled={submittingCreate} icon={<UserPlus size={17} />}>{submittingCreate ? tr("Creating...", "உருவாக்கப்படுகிறது...") : isSupervisor ? tr("Create supervisor account", "மேற்பார்வையாளர் கணக்கை உருவாக்கு") : tr("Create security account", "பாதுகாப்பு கணக்கை உருவாக்கு")}</Button>
          </form>
        )
      ) : (
        <div className="cso-bulk-panel">
          <div className="form-section-title">
            <span>2</span>
            <div>
              <strong>
                {isSupervisor
                  ? tr("Bulk import supervisors", "மேற்பார்வையாளர்களை மொத்தமாக இறக்குமதி செய்")
                  : tr("Bulk import securities", "பாதுகாப்பு அதிகாரிகளை மொத்தமாக இறக்குமதி செய்")}
              </strong>
            </div>
          </div>
          <p className="cso-bulk-hint">
            {isSupervisor
              ? tr("Download the supervisor spreadsheet template, fill in details, and upload to create multiple supervisor accounts.", "மேற்பார்வையாளர் அட்டவணை மாதிரியைப் பதிவிறக்கி விவரங்களை நிரப்பி பதிவேற்றவும்.")
              : tr("Download the security spreadsheet template, fill in details, and upload to create multiple security accounts.", "பாதுகாப்பு அட்டவணை மாதிரியைப் பதிவிறக்கி விவரங்களை நிரப்பி பதிவேற்றவும்.")}
          </p>
          <div className="cso-bulk-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => void handleDownloadBulkTemplate(selectedType)}
            >
              <Download size={15} />
              {isCsoScope
                ? isSupervisor
                  ? tr("Download Supervisor template (.xlsx)", "மேற்பார்வையாளர் மாதிரியைப் பதிவிறக்கு (.xlsx)")
                  : tr("Download Security template (.xlsx)", "பாதுகாப்பு மாதிரியைப் பதிவிறக்கு (.xlsx)")
                : isSupervisor
                ? tr("Supervisor template (.xlsx)", "மேற்பார்வையாளர் மாதிரி (.xlsx)")
                : tr("Security template (.xlsx)", "பாதுகாப்பு மாதிரி (.xlsx)")}
            </button>
            <label className="btn primary cso-upload-label">
              <Upload size={15} />
              {tr("Upload spreadsheet", "அட்டவணை பதிவேற்று")}
              <input
                ref={bulkInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: "none" }}
                onChange={handleBulkSpreadsheetUpload}
              />
            </label>
          </div>

          {bulkFileName && (
            <div className="cso-bulk-meta">
              <FileSpreadsheet size={15} />
              <span>File: {bulkFileName} · {activeBulkRows.length} row(s) detected ({validBulkCount} ready)</span>
            </div>
          )}

          {bulkError && (
            <div className="login-error">
              <AlertTriangle size={14} />
              {bulkError}
            </div>
          )}

          {bulkSummary && (
            <div className="cso-bulk-success">
              <CheckCircle2 size={15} />
              <span>{bulkSummary}</span>
            </div>
          )}

          {activeBulkRows.length > 0 && (
            <div className="bulk-preview-table-wrap">
              <table className="cso-directory-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Emp ID</th>
                    <th>Name</th>
                    <th>Institute</th>
                    <th>Active</th>
                    <th>Check</th>
                  </tr>
                </thead>
                <tbody>
                  {activeBulkRows.map(row => (
                    <tr key={`${row.rowNum}-${isSupervisor ? (row as BulkParsedSupervisorRow).supervisor_code : (row as BulkParsedSecurityRow).guard_code}`}>
                      <td>{row.rowNum}</td>
                      <td className="cso-emp-id">
                        {isSupervisor ? (row as BulkParsedSupervisorRow).supervisor_code || "—" : (row as BulkParsedSecurityRow).guard_code || "—"}
                      </td>
                      <td>{row.name || "—"}</td>
                      <td>{row.institution}</td>
                      <td>{row.is_active ? "Active" : "Inactive"}</td>
                      <td style={{ color: row.error ? "#b91c1c" : "#047857", fontWeight: 600 }}>
                        {row.error || "Ready"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="cso-bulk-footer">
            {activeBulkRows.length > 0 && (
              <Button
                type="button"
                disabled={bulkImporting || validBulkCount === 0}
                onClick={() => void handleConfirmBulkImport()}
              >
                {bulkImporting
                  ? tr("Importing accounts...", "கணக்குகள் இறக்குமதி செய்யப்படுகின்றன...")
                  : isSupervisor
                    ? tr(`Import ${validBulkCount} supervisor(s)`, `${validBulkCount} மேற்பார்வையாளர்களை இறக்குமதி செய்`)
                    : tr(`Import ${validBulkCount} security account(s)`, `${validBulkCount} பாதுகாப்பு கணக்குகளை இறக்குமதி செய்`)}
              </Button>
            )}
            <Button variant="secondary" type="button" onClick={() => setCreating(false)}>
              {tr("Back to Securities & Supervisors", "பாதுகாப்பு & மேற்பார்வையாளர் பட்டியலுக்குத் திரும்பு")}
            </Button>
          </div>
        </div>
      )}
    </div>
  </>;
}


export function AssignSupervisor({
  go,
  onAddAuditLog,
}: {
  go: (screen: Screen) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
}) {
  const supervisors: string[] = [];
  const blocksByInstitution: Record<string, string[]> = INSTITUTION_BLOCKS;
  const [supervisor, setSupervisor] = useState(supervisors[0] || "");
  const [institution, setInstitution] = useState(institutions[0]);
  const [block, setBlock] = useState(blocksByInstitution[institutions[0]][0]);
  const [days, setDays] = useState("30");
  const [assignComment, setAssignComment] = useState("");
  const [done, setDone] = useState(false);
  const changeInstitution = (nextInstitution: string) => {
    setInstitution(nextInstitution);
    setBlock(blocksByInstitution[nextInstitution][0]);
  };
  const handleAssignSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (onAddAuditLog) {
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      onAddAuditLog({
        id: `AUD-SUP-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: "Avery Williams",
        editorRole: "Super admin",
        action: "Security Assignment Updated",
        institution,
        block,
        actionDetails: `Assigned supervisor ${supervisor} to ${block} (${days} days)`,
        comments: assignComment.trim() || `Campus supervisor rotation scheduled for ${days} days.`,
        changes: [
          { field: "Supervisor", oldVal: "(Previous Roster)", newVal: supervisor },
          { field: "Institution", oldVal: "—", newVal: institution },
          { field: "Assigned Block", oldVal: "—", newVal: block },
          { field: "Duration", oldVal: "—", newVal: `${days} days` },
        ],
      });
    }
    setDone(true);
  };
  if (done) return <div className="success-page"><div className="success-symbol"><UserCheck size={38} /></div><Status tone="green">ASSIGNED</Status><h1>Campus Supervisor assigned</h1><p>{supervisor} now supervises {block} in {institution}.</p><section className="success-receipt"><div><span>Campus Supervisor</span><strong>{supervisor}</strong></div><div><span>Institution</span><strong>{institution}</strong></div><div><span>Block</span><strong>{block}</strong></div><div><span>Duration</span><strong>{days} {Number(days) === 1 ? "day" : "days"}</strong></div></section><Button onClick={() => { setDone(false); setAssignComment(""); go("home"); }}>Back to overview</Button></div>;
  return <>
    <TopBar title="Assign Campus Supervisor" subtitle="Super admin action" back={() => go("home")} />
    <form className="page-content form-page" onSubmit={handleAssignSubmit}>
      <div className="form-stack guard-form">
        <Field label="Campus Supervisor *"><select value={supervisor} onChange={event => setSupervisor(event.target.value)}>{supervisors.map(item => <option key={item}>{item}</option>)}</select></Field>
        <Field label="Institution *"><select value={institution} onChange={event => changeInstitution(event.target.value)}>{institutions.map(item => <option key={item}>{item}</option>)}</select></Field>
        <Field label="Block *"><select value={block} onChange={event => setBlock(event.target.value)}>{blocksByInstitution[institution].map(item => <option key={item}>{item}</option>)}</select></Field>
        <label className="field"><span>Duration (days) <b>*</b></span><input required type="number" min={1} step={1} inputMode="numeric" value={days} onChange={event => setDays(event.target.value)} placeholder="e.g. 30" /></label>
        <label className="field"><span>Comments / Reason</span><textarea rows={2} value={assignComment} onChange={event => setAssignComment(event.target.value)} placeholder="Reason or notes for assigning this supervisor..." /></label>
      </div>
      <Button type="submit" icon={<Check size={17} />}>Assign Campus Supervisor</Button>
    </form>
  </>;
}

