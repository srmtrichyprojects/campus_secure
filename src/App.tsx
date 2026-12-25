import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import * as XLSX from "xlsx";
import { API_BASE_URL } from "./apiConfig";
import { getInitialLocalSession, getOrCreateDeviceId, getStoredSession, saveSession, clearSession, type StoredSession } from "./authSession";
import { getPhotoDeviationClass, getPhotoDeviationLabel, resolvePhotoDeviationCategory } from "./photoTheme";
import { saveOrShareBlob } from "./mobileDownloads";
import {
  isStreamFrontFacing,
  openFrontCameraStream,
  openRearCameraStream,
  releaseMediaStream,
  setStreamTorchEnabled,
} from "./cameraPermissions";
import {
  CANONICAL_INSTITUTIONS,
  DEFAULT_INSTITUTION,
  getSessionInstitution,
  INSTITUTION_BLOCKS,
  institutionIdFromName,
  institutionNameFromId,
  isManagerInstitution,
  normalizeInstitutionName,
  fetchScopedLocations,
  type CampusLocationItem,
} from "./institutions";
import {
  backendTimestampToLocal,
  getLocalIsoDate,
  nowLocalAuditTimestamps,
  parseBackendUtcDate,
} from "./timeUtils";
import {
  LanguageProvider,
  useLanguage,
  translateDesignation,
  translateEmploymentType,
  translateNavLabel,
  translatePersonCategory,
  translateRoleLabel,
  translateStatusText,
} from "./i18n";
import { CAMPUS_LOCATION_OPTIONS, LiveCameraCapture, ProofPhotoPicker, VoiceCommentField, VoiceNoteRecorder } from "./voiceToText";
import {
  ActionReportModal,
  ReportAlertCard,
  ReportDetailModal,
  fetchReports,
  generateClientSubmissionId,
  submitSecurityReport,
  type SecurityReport,
} from "./reports";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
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
  Flag,
  Flashlight,
  FlashlightOff,
  HeartHandshake,
  History,
  Home,
  IdCard,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Mail,
  Mic,
  MoreVertical,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  QrCode,
  ScanFace,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SwitchCamera,
  CheckCircle2,
  TicketCheck,
  Trash2,
  TrendingUp,
  Upload,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
  ScanLine,
  SlidersHorizontal,
  UploadCloud,
} from "lucide-react";
import { evaluateBiometrics } from "./biometrics";
import WebPortalLayout, { isWebPortalRole, type WebAlertNotification } from "./webPortalShell";
import {
  AuditLogItem,
  LogFieldVisibility,
  DEFAULT_LOG_FIELD_VISIBILITY,
  RoleFieldVisibilityMap,
  DEFAULT_ROLE_FIELD_VISIBILITY,
  VisibilityRoleKey,
  ManagerEditPermissions,
  DEFAULT_MANAGER_EDIT_PERMISSIONS,
  CsoEditPermissions,
  DEFAULT_CSO_EDIT_PERMISSIONS,
  ManualAddStudent,
  ManagerStudentDirectory,
  AdminBulkStudentImport,
  AuditLogsTable,
  AdminAccessSettings,
  AdminDbClearance,
  AdminLocationsDirectory,
  AdminSecuritiesDirectory,
} from "./managerAdminComponents";

const FRESH_RESET_EPOCH = "clean-2026-testing-v2";
try {
  if (typeof window !== "undefined" && window.localStorage) {
    if (window.localStorage.getItem("campus_secure_fresh_epoch") !== FRESH_RESET_EPOCH) {
      [
        "campus_secure_students",
        "campus_secure_audit_logs",
        "campus_secure_custom_logs",
        "campus_secure_log_field_visibility",
        "campus_secure_manager_edit_permissions",
        "campus_secure_audit_log_columns",
      ].forEach(key => window.localStorage.removeItem(key));
      window.localStorage.setItem("campus_secure_fresh_epoch", FRESH_RESET_EPOCH);
    }
  }
} catch {}

export type Role = "security" | "warden" | "staff" | "supervisor" | "access-supervisor" | "students" | "welfare" | "admin" | "cso" | "manager";
type ReviewStatus = "Pending Verification" | "Verified" | "Authorised" | "Unauthorised" | "Revoked";
type ReviewAction = {
  type: "Verified" | "Authorised" | "Unauthorised" | "Revoked";
  actor: string;
  actorNumber: string;
  timestamp: string;
  reason?: string;
  event_id?: string;
  verification_status?: string;
  decision_made_by?: string;
  supervisor_id?: string;
  supervisor_name?: string;
  action_taken?: string;
  decision_timestamp?: string;
  previous_status?: string;
  updated_status?: string;
  full_name?: string;
  address?: string;
  contact_number?: string;
  vehicle_number?: string;
  purpose?: string;
  location?: string;
  incident_date?: string;
  incident_time?: string;
  incident_datetime?: string;
  actor_role?: string;
  is_final_decision?: boolean;
};

type IncidentData = {
  fullName: string;
  address: string;
  contactNumber: string;
  vehicleNumber?: string;
  purpose?: string;
  location: string;
  dateTime: string;
  actionTaken: string;
  proofPhoto?: string;
  voiceNote?: string;
};

const defaultCampusLocations = CAMPUS_LOCATION_OPTIONS;
type ReviewRecord = {
  status: ReviewStatus;
  actions: ReviewAction[];
};
export type Screen =
  | "login"
  | "home"
  | "scan"
  | "unrecognized"
  | "identity"
  | "unauthorised"
  | "success"
  | "logs"
  | "workload"
  | "assignments"
  | "create-guard"
  | "create-supervisor"
  | "audit"
  | "alerts"
  | "users"
  | "institution-users"
  | "campus-entries"
  | "login-logs"
  | "assign-supervisor"
  | "forgot"
  | "denied"
  | "profile"
  | "visitor-pass"
  | "pass-records"
  | "bulk-pass"
  | "pass-detail"
  | "access-notifications"
  | "welfare-logs"
  | "manager-students"
  | "add-student"
  | "admin-bulk-students"
  | "admin-locations"
  | "admin-audit-logs"
  | "admin-access-settings"
  | "admin-db-clearance"
  | "admin-securities"
  | "accommodation-details";

export type AuthorizedFaceProfile = {
  id: string;
  name: string;
  registerNumber: string;
  role: "Student" | "Staff";
  department: string;
  photoUrl?: string;
  descriptor?: number[];
};

type IdentityCase = "student" | "staff";
type VerificationMethod = "face" | "register";
export type StudentMatch = {
  initials: string;
  name: string;
  registerNumber: string;
  dateOfBirth?: string;
  department: string;
  year: string;
  batch: string;
  section?: string;
  classCode?: string;
  institute: string;
  similarity: number;
  accommodationType: "Hosteller" | "Day Scholar" | "PG";
  hostelName?: string;
  hostelBlock?: string;
  roomNumber?: string;
  hostelAddress?: string;
  pgName?: string;
  pgAddress?: string;
  pgContact?: string;
  distanceFromCampus?: string;
  residentialAddress?: string;
  localAddress?: string;
  permanentAddress?: string;
  contactNumber?: string;
  phoneNumber?: string;
  transportationType?: "Transport" | "College Bus" | "Own Vehicle" | "Other";
  transport?: "Transport" | "College Bus" | "Own Vehicle";
  boardingPoint?: string;
  routeNumber?: string;
  vehicleType?: string;
  vehicleNumber?: string;
  transportDescription?: string;
  residentialLocation?: string;
  location?: string;
  areaOfResidence?: string;
  accommodationNotes?: string;
  residenceUpdatedAt?: string;
  residenceUpdatedBy?: string;
  photo?: string;
};

function normalizeAccommodationType(
  raw?: string | null,
  fallback: StudentMatch["accommodationType"] = "Day Scholar",
): StudentMatch["accommodationType"] {
  const clean = (raw || "").trim().toLowerCase();
  if (clean === "pg") return "PG";
  if (clean === "hosteller" || clean === "hosteler" || clean === "hostel" || clean.includes("hostel")) {
    return "Hosteller";
  }
  if (clean === "day scholar" || clean === "dayscholar") return "Day Scholar";
  return fallback;
}

function buildAuthoritativeStudentMatch(
  base: StudentMatch,
  mp: any,
  opts?: { similarity?: number; photoOverride?: string | null },
): StudentMatch {
  const nextAccomm = normalizeAccommodationType(mp.residence_type, base.accommodationType);
  const nextTransport: StudentMatch["transportationType"] =
    nextAccomm !== "Day Scholar"
      ? undefined
      : (mp.transportation_type as StudentMatch["transportationType"]) ||
        (mp.vehicle_number ? "Own Vehicle" : mp.bus_route || mp.bus_boarding_point ? "College Bus" : base.accommodationType === "Day Scholar" ? base.transportationType : undefined);
  return {
    ...base,
    name: mp.name || base.name,
    registerNumber: mp.identifier || mp.register_number || base.registerNumber,
    department: mp.department || base.department,
    year: mp.year_roman || base.year,
    batch: mp.batch || base.batch,
    institute: mp.institution_name ? normalizeInstitutionName(mp.institution_name) : normalizeInstitutionName(base.institute),
    similarity: opts?.similarity ?? base.similarity,
    photo: opts?.photoOverride || mp.photo_url || base.photo,
    accommodationType: nextAccomm,
    hostelName: nextAccomm === "Hosteller" ? (mp.hostel_name || undefined) : undefined,
    roomNumber: nextAccomm === "Hosteller" ? (mp.room_number || undefined) : undefined,
    transportationType: nextTransport,
    transport: nextTransport === "College Bus" || nextTransport === "Own Vehicle" ? nextTransport : undefined,
    routeNumber: nextAccomm === "Day Scholar" ? (mp.bus_route || undefined) : undefined,
    boardingPoint: nextAccomm === "Day Scholar" ? (mp.bus_boarding_point || undefined) : undefined,
    vehicleNumber: nextAccomm === "Day Scholar" ? (mp.vehicle_number || undefined) : undefined,
    residentialAddress: nextAccomm === "Day Scholar" ? (mp.residential_address || undefined) : undefined,
    residentialLocation: nextAccomm === "Day Scholar" ? (mp.residential_address || mp.local_address || base.residentialLocation) : undefined,
    localAddress: mp.local_address ?? base.localAddress,
    permanentAddress: mp.permanent_address ?? base.permanentAddress,
    phoneNumber: mp.phone_number || mp.contact_number || base.phoneNumber,
    contactNumber: mp.contact_number || mp.phone_number || base.contactNumber,
  };
}

const roleMeta: Record<Role, { label: string; name: string; initials: string; scope: string; guardNumber?: string; supervisorNumber?: string; phoneNumber?: string }> = {
  security: { label: "Security", name: "G. Selvam", initials: "GS", scope: `Main Gate · ${DEFAULT_INSTITUTION}`, guardNumber: "SG-101", phoneNumber: "1234567890" },
  warden: { label: "Warden", name: "Dr. K. Raman", initials: "KR", scope: `Bharathi Hostel · ${DEFAULT_INSTITUTION}`, guardNumber: "WRD-B-0011", phoneNumber: "1234567895" },
  staff: { label: "Staff", name: "Prof. S. Venkatesh", initials: "SV", scope: `Block A · ${DEFAULT_INSTITUTION}`, phoneNumber: "1234567896" },
  supervisor: { label: "Campus Supervisor", name: "M. Rajesh", initials: "MR", scope: DEFAULT_INSTITUTION, supervisorNumber: "SUP-B-0004", phoneNumber: "1234567891" },
  "access-supervisor": { label: "Access Supervisor", name: "P. Anitha", initials: "PA", scope: `Main Gate · ${DEFAULT_INSTITUTION}`, supervisorNumber: "ACS-B-0012", phoneNumber: "1234567897" },
  students: { label: "Student Affairs", name: "Dr. V. Meenakshi", initials: "VM", scope: `${DEFAULT_INSTITUTION} · Students`, phoneNumber: "1234567898" },
  welfare: { label: "Student Welfare", name: "Dr. R. Karthik", initials: "RK", scope: `${DEFAULT_INSTITUTION} · Blockwise student logs`, phoneNumber: "1234567899" },
  admin: { label: "Super admin", name: "A. Balaji", initials: "AB", scope: "All 12 Institutions", phoneNumber: "1234567894" },
  cso: { label: "Chief Security Officer", name: "Col. R. Sundaram", initials: "RS", scope: DEFAULT_INSTITUTION, supervisorNumber: "CSO-0001", phoneNumber: "1234567892" },
  manager: { label: "Institute Manager", name: "Dr. M. Senthil", initials: "MS", scope: DEFAULT_INSTITUTION, phoneNumber: "1234567893" },
};

const roleIcons: Record<Role, ReactNode> = {
  security: <ShieldCheck size={21} />,
  warden: <ShieldCheck size={21} />,
  staff: <IdCard size={21} />,
  supervisor: <UserCog size={21} />,
  "access-supervisor": <TicketCheck size={21} />,
  students: <Users size={21} />,
  welfare: <HeartHandshake size={21} />,
  admin: <BarChart3 size={21} />,
  cso: <ShieldAlert size={21} />,
  manager: <Building2 size={21} />,
};

const institutions: string[] = [...CANONICAL_INSTITUTIONS];
const adminPortalDesignations = ["Security", "Campus Supervisor", "CSO", "Student Welfare", "Hostel Warden", "Institute Manager"] as const;
const usesMailIdForDesignation = (designation: string) => designation !== "Security" && designation !== "Campus Supervisor";

const EMPTY_STUDENT_MATCH: StudentMatch = {
  initials: "ST",
  name: "",
  registerNumber: "",
  dateOfBirth: "",
  department: "",
  year: "I Year",
  batch: "",
  institute: DEFAULT_INSTITUTION,
  similarity: 0,
  accommodationType: "Day Scholar",
};

const FACE_MATCH_MIN_VERIFY_THRESHOLD = 75;
const FACE_MATCH_AUTH_THRESHOLD = 85;

type LowMatchScanCandidate = {
  name: string;
  registerNumber?: string;
  similarity: number;
  verificationRequired: boolean;
  photo?: string;
  department?: string;
  institute?: string;
};

const studentMatches: StudentMatch[] = [];

function Button({
  children,
  onClick,
  variant = "primary",
  icon,
  type = "button",
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "danger" | "warning" | "quiet" | "success";
  icon?: ReactNode;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  return <button type={type} className={`btn btn-${variant}`} onClick={onClick} disabled={disabled}>{icon}{children}</button>;
}

function Status({ tone, children }: { tone: "green" | "blue" | "amber" | "red" | "gray" | "purple"; children: ReactNode }) {
  return <span className={`status status-${tone}`}><i />{children}</span>;
}

function LanguageSwitcher() {
  const { language, setLanguage, isBilingualPortal } = useLanguage();
  if (!isBilingualPortal) return null;
  return (
    <div className="lang-switcher-pill" role="group" aria-label="Language switcher">
      <button
        type="button"
        className={language === "en" ? "active" : ""}
        onClick={() => setLanguage("en")}
        title="English"
      >
        EN
      </button>
      <button
        type="button"
        className={language === "ta" ? "active" : ""}
        onClick={() => setLanguage("ta")}
        title="தமிழ் (Tamil)"
      >
        தமிழ்
      </button>
    </div>
  );
}

function TopBar({ title, subtitle, back, action, collegeBrand = true }: { title: string; subtitle?: string; back?: () => void; action?: ReactNode; collegeBrand?: boolean }) {
  const { isBilingualPortal, tr } = useLanguage();
  const isBranded = collegeBrand && !back;
  return <header className={`top-bar ${isBranded ? "college-brand-bar" : ""}`}>
    {back ? (
      <button className="icon-btn" onClick={back} aria-label={tr("Back", "பின்செல்")}><ArrowLeft size={20} /></button>
    ) : (
      <div className={`college-logo ${isBranded ? "" : "mini"}`}><img src="/srm-logo.png" alt="SRM Institute of Science and Technology emblem" /></div>
    )}
    <div className="top-copy">
      {isBranded ? (
        <div className="inst-lockup">
          <span className="inst-title">{tr("SRM GROUP OF INSTITUTIONS", "எஸ்.ஆர்.எம் கல்வி நிறுவனக் குழுமம்")}</span>
          <span className="inst-sub">{tr("TRICHY", "திருச்சி")}</span>
          {subtitle && <span className="inst-portal-tag">{subtitle}</span>}
        </div>
      ) : (
        <><strong>{title}</strong>{subtitle && <span>{subtitle}</span>}</>
      )}
    </div>
    {isBilingualPortal ? (
      <div className="top-bar-right">
        <LanguageSwitcher />
        {action}
      </div>
    ) : (
      action || <div className="top-spacer" />
    )}
  </header>;
}

function ProfileHead({ role, go, session }: { role: Role; go: (screen: Screen) => void; session?: StoredSession | null }) {
  const { tr } = useLanguage();
  const meta = roleMeta[role];
  const displayName = session?.fullName?.trim() || meta.name;
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .map(w => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || meta.initials;
  const inst = session?.institutionName ? normalizeInstitutionName(session.institutionName) : DEFAULT_INSTITUTION;
  const scopeText = role === "security"
    ? tr(`Main Gate · ${inst}`, `முதன்மை வாயில் · ${inst}`)
    : role === "warden"
    ? tr(`Bharathi Hostel · ${inst}`, `பாரதி விடுதி · ${inst}`)
    : role === "supervisor"
    ? tr(inst, inst)
    : meta.scope;
  return <section className="profile-head">
    <button className="profile-avatar" onClick={() => go("profile")}>{initials}</button>
    <div><h1>{displayName}</h1><p><MapPin size={12} />{scopeText}</p></div>
    {role !== "welfare" && <button className="notification-btn" onClick={() => go("alerts")} aria-label={tr("Alerts", "எச்சரிக்கைகள்")}><Bell size={19} /><i /></button>}
  </section>;
}

function BottomNav({ role, active, go, alertCount = 0 }: { role: Role; active: Screen; go: (screen: Screen) => void; alertCount?: number }) {
  const { isTamil } = useLanguage();
  const menus: Record<Role, { screen: Screen; label: string; icon: ReactNode }[]> = {
    security: [
      { screen: "home", label: "Overview", icon: <Shield size={20} /> },
      { screen: "scan", label: "Scan", icon: <ScanFace size={20} /> },
      { screen: "alerts", label: "Alerts", icon: <Bell size={20} /> },
    ],
    warden: [
      { screen: "home", label: "Overview", icon: <Shield size={20} /> },
      { screen: "scan", label: "Scan", icon: <ScanFace size={20} /> },
      { screen: "alerts", label: "Alerts", icon: <Bell size={20} /> },
    ],
    staff: [
      { screen: "home", label: "Overview", icon: <IdCard size={20} /> },
      { screen: "scan", label: "Identify", icon: <ScanFace size={20} /> },
      { screen: "logs", label: "Entries", icon: <FileClock size={20} /> },
      { screen: "alerts", label: "Alerts", icon: <Bell size={20} /> },
    ],
    supervisor: [
      { screen: "home", label: "Overview", icon: <Shield size={20} /> },
      { screen: "assignments", label: "Security", icon: <UserCog size={20} /> },
      { screen: "scan", label: "Scan", icon: <ScanFace size={20} /> },
      { screen: "audit", label: "Records", icon: <FileClock size={20} /> },
      { screen: "alerts", label: "Alerts", icon: <Bell size={20} /> },
    ],
    "access-supervisor": [
      { screen: "home", label: "Overview", icon: <Shield size={20} /> },
      { screen: "visitor-pass", label: "Visitor Pass", icon: <TicketCheck size={20} /> },
      { screen: "pass-records", label: "Records", icon: <History size={20} /> },
    ],
    students: [
      { screen: "home", label: "Overview", icon: <Shield size={20} /> },
      { screen: "logs", label: "Records", icon: <History size={20} /> },
      { screen: "workload", label: "Workload", icon: <FileClock size={20} /> },
      { screen: "profile", label: "Profile", icon: <CircleUserRound size={20} /> },
    ],
    welfare: [
      { screen: "home", label: "Overview", icon: <HeartHandshake size={20} /> },
      { screen: "welfare-logs", label: "Student logs", icon: <Building2 size={20} /> },
      { screen: "profile", label: "Profile", icon: <CircleUserRound size={20} /> },
    ],
    admin: [
      { screen: "home", label: "Overview", icon: <BarChart3 size={20} /> },
      { screen: "campus-entries", label: "Records", icon: <DoorOpen size={20} /> },
      { screen: "admin-bulk-students", label: "Bulk Import", icon: <UploadCloud size={20} /> },
      { screen: "admin-audit-logs", label: "Audit Logs", icon: <History size={20} /> },
      { screen: "admin-access-settings", label: "Access & Fields", icon: <SlidersHorizontal size={20} /> },
    ],
    cso: [
      { screen: "home", label: "Overview", icon: <Shield size={20} /> },
      { screen: "scan", label: "Scan", icon: <ScanFace size={20} /> },
      { screen: "alerts", label: "Alerts", icon: <Bell size={20} /> },
    ],
    manager: [
      { screen: "home", label: "Overview", icon: <Building2 size={20} /> },
      { screen: "manager-students", label: "Students", icon: <Users size={20} /> },
      { screen: "campus-entries", label: "Records", icon: <FileClock size={20} /> },
      { screen: "admin-audit-logs", label: "Audit", icon: <History size={20} /> },
      { screen: "profile", label: "Profile", icon: <CircleUserRound size={20} /> },
    ],
  };
  return <nav className={`bottom-nav ${menus[role].length === 5 ? "five-items" : menus[role].length === 3 ? "three-items" : menus[role].length === 2 ? "two-items" : ""}`}>{menus[role].map(item => (
    <button key={item.screen} className={active === item.screen ? "active" : ""} onClick={() => go(item.screen)}>
      {item.icon}
      <span>{translateNavLabel(isTamil, role, item.screen, item.label)}</span>
      {item.screen === "alerts" && alertCount > 0 && <b>{alertCount > 99 ? "99+" : alertCount}</b>}
    </button>
  ))}</nav>;
}

function Page({
  children,
  nav,
  role,
  active,
  go,
  webLayout = false,
  session,
  onLogout,
  alertCount = 0,
  notifications = [],
}: {
  children: ReactNode;
  nav?: boolean;
  role: Role;
  active: Screen;
  go: (screen: Screen) => void;
  webLayout?: boolean;
  session?: StoredSession | null;
  onLogout?: () => void;
  alertCount?: number;
  notifications?: WebAlertNotification[];
}) {
  if (webLayout && isWebPortalRole(role)) {
    return (
      <WebPortalLayout
        role={role}
        active={active}
        go={go}
        session={session}
        onLogout={onLogout}
        alertCount={alertCount}
        notifications={notifications}
      >
        {children}
      </WebPortalLayout>
    );
  }
  return <main className={`phone-page ${nav ? "with-nav" : ""}`}>{children}{nav && <BottomNav role={role} active={active} go={go} alertCount={alertCount} />}</main>;
}

function Login({ enter, go, notice }: { enter: (role: Role, session?: StoredSession) => void; go: (screen: Screen) => void; notice?: string }) {
  const [mobileNumber, setMobileNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(notice || "");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (notice) setError(notice);
  }, [notice]);

  const validRoles = new Set<Role>([
    "security", "warden", "staff", "supervisor", "access-supervisor",
    "students", "welfare", "admin", "cso", "manager",
  ]);

  const signIn = async () => {
    const rawInput = mobileNumber.trim();
    const digitsOnly = rawInput.replace(/\D/g, "");
    if (!rawInput || !password) {
      setError(!rawInput ? "Mobile number is required." : "Password is required.");
      return;
    }
    if (digitsOnly.length < 10) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    const normalizedPhone = digitsOnly.slice(-10);
    const deviceId = getOrCreateDeviceId();
    setError("");
    setSubmitting(true);

    const postLoginOnce = async (): Promise<Response> => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      try {
        return await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: normalizedPhone, password, device_id: deviceId }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }
    };

    try {
      let res: Response;
      try {
        res = await postLoginOnce();
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          res = await postLoginOnce();
        }
      } catch {
        res = await postLoginOnce();
      }
      if (!res.ok) {
        let errMessage = "Incorrect mobile number or password. Please try again.";
        try {
          const errBody = await res.json();
          if (typeof errBody?.detail === "string" && errBody.detail.trim()) {
            errMessage = errBody.detail;
          }
        } catch {
          // keep default message
        }
        setError(errMessage);
        setSubmitting(false);
        return;
      }
      const data = await res.json();
      if (!data?.access_token) {
        setError("Unexpected login response from server. Please try again.");
        setSubmitting(false);
        return;
      }
      const rawRole = (data.role || "security") as Role;
      const matchedRole: Role = validRoles.has(rawRole) ? rawRole : "security";
      const nextSession: StoredSession = {
        role: matchedRole,
        username: data.username || normalizedPhone,
        email: data.email || undefined,
        phoneNumber: data.phone || normalizedPhone,
        fullName: data.full_name || roleMeta[matchedRole].name,
        institutionId: data.institution_id ?? null,
        institutionName:
          data.institution_name ||
          (typeof data.institution_id === "number" ? institutionNameFromId(data.institution_id) : undefined),
        token: data.access_token,
        refreshToken: data.refresh_token,
        deviceId: data.device_id || deviceId,
        timestamp: Date.now(),
      };
      await saveSession(nextSession);
      setSubmitting(false);
      enter(matchedRole, nextSession);
    } catch {
      setSubmitting(false);
      setError("Unable to reach server. Please check your internet connection and try again.");
    }
  };

  return <main className="phone-page login-page">
    <div className="login-responsive-grid">
      <section className="login-brand">
        <div className="login-college-emblem">
          <img src="/srm-logo.png" alt="SRM Institute of Science and Technology Emblem" />
        </div>
        <div className="login-inst-text">
          <span className="inst-badge">OFFICIAL INSTITUTION PORTAL</span>
          <h1 className="inst-title">SRM GROUP OF INSTITUTIONS</h1>
          <h2 className="inst-sub">TRICHY</h2>
          <p className="app-subtitle">Campus Secure</p>
        </div>
      </section>
      <section className="login-card">
        <span className="overline">OFFICIAL ACCESS</span><h2>Sign in</h2>
        <label className="field"><span>Mobile Number</span><input type="tel" inputMode="numeric" maxLength={15} value={mobileNumber} onChange={event => setMobileNumber(event.target.value)} onKeyDown={e => { if (e.key === "Enter") void signIn(); }} placeholder="Enter 10-digit mobile number (e.g. 1234567890)" autoCapitalize="none" autoComplete="tel" /></label>
        <label className="field"><span>Password</span><div className="password-input"><input type={showPassword ? "text" : "password"} value={password} onChange={event => setPassword(event.target.value)} onKeyDown={e => { if (e.key === "Enter") void signIn(); }} placeholder="Enter password" autoComplete="current-password" /><button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"}><Eye size={17} /></button></div></label>
        <button className="text-action forgot-link" onClick={() => go("forgot")}>Forgot password?</button>
        {error && <div className="login-error"><AlertTriangle size={14} />{error}</div>}
        <Button onClick={() => void signIn()} disabled={submitting}>{submitting ? "Signing in..." : "Sign in securely"}<ChevronRight size={17} /></Button>
      </section>
    </div>
  </main>;
}

function LevelOneHome({ role, go, session }: { role: "security" | "warden" | "staff"; go: (screen: Screen) => void; session?: StoredSession | null }) {
  const { tr } = useLanguage();
  const isSecurity = role === "security";
  const isWarden = role === "warden";
  const portalTitle = isSecurity
    ? tr("Security Portal", "பாதுகாப்பு தளம்")
    : isWarden
    ? tr("Warden Portal", "விடுதி காப்பாளர் தளம்")
    : "Staff Portal";
  const heading = tr("Verify a person", "நபரைச் சரிபார்க்கவும்");
  const actionTitle = tr("Scan person", "நபரை ஸ்கேன் செய்");
  const actionCopy = tr("Capture face and verify campus identity", "முகத்தைப் பதிவு செய்து வளாக அடையாளத்தைச் சரிபார்க்கவும்");
  return <>
    <TopBar title="Campus Secure" subtitle={portalTitle} action={<Status tone="green">{tr("On duty", "பணியில்")}</Status>} />
    <div className="page-content"><ProfileHead role={role} go={go} session={session} />
      <div className="section-heading"><div><h2>{heading}</h2></div></div>
      <div className="guard-actions">
        <button className="scan-action single-scan" onClick={() => go("scan")}><span><ScanFace size={29} /></span><div><strong>{actionTitle}</strong>{actionCopy && <small>{actionCopy}</small>}</div><ChevronRight size={18} /></button>
      </div>
      {role === "staff" && <>
        <div className="section-heading compact"><div><h2>Assigned operations</h2></div></div>
        <div className="admin-list">
          <button onClick={() => go("logs")}><span><FileClock size={21} /></span><div><strong>Entries log</strong><small>View only records within your assigned scope</small></div><ChevronRight size={18} /></button>
          <button onClick={() => go("alerts")}><span className="amber-icon"><ShieldAlert size={21} /></span><div><strong>Security alerts</strong><small>Review and raise relevant alerts</small></div><ChevronRight size={18} /></button>
        </div>
      </>}
    </div>
  </>;
}

function formatScanDateTime(dateStr?: string): string {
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

function formatYearBatch(yearRaw?: string, batchRaw?: string) {
  let displayYear = "";
  if (yearRaw && !missingValues.includes(yearRaw.trim().toLowerCase())) {
    const cleaned = yearRaw.replace(/year/gi, "").trim();
    displayYear = cleaned ? `Year ${cleaned}` : yearRaw.trim();
  }
  let displayBatch = "";
  if (batchRaw && !missingValues.includes(batchRaw.trim().toLowerCase())) {
    displayBatch = batchRaw.replace(/\s*[-–—]\s*/, "–").trim();
  }
  return { displayYear, displayBatch };
}

function formatRomanYearWithSuffix(yearRaw?: string): string {
  if (!yearRaw || missingValues.includes(yearRaw.trim().toLowerCase())) return "";
  const roman = yearRaw.replace(/year/gi, "").trim();
  return roman ? `${roman} Year` : yearRaw.trim();
}

function getStudentClass(student: { department?: string; registerNumber?: string; year?: string; section?: string; classCode?: string }): string {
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


function Logs({ role, reviews, logs }: { role: Role; reviews: Record<string, ReviewRecord>; logs?: LogRecord[] }) {
  const { tr } = useLanguage();
  const levelOneRole = role === "security" || role === "warden" || role === "staff";
  const dateOnlyFilters = levelOneRole || role === "students";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [activeType, setActiveType] = useState("All");
  const [fromDate, setFromDate] = useState(() => (dateOnlyFilters ? getLocalIsoDate() : `${getLocalIsoDate()}T00:00`));
  const [toDate, setToDate] = useState(() => (dateOnlyFilters ? new Date().toISOString().slice(0, 10) : `${new Date().toISOString().slice(0, 10)}T23:59`));
  const [category, setCategory] = useState("All Categories");
  const [institution, setInstitution] = useState("All visible institutions");
  const [department, setDepartment] = useState("All departments");
  const [academicYear, setAcademicYear] = useState("All years");
  const [locationFilter, setLocationFilter] = useState("All Locations");
  const [exported, setExported] = useState(false);
  const title = role === "security"
    ? tr("Entries Log", "நுழைவுப் பதிவுகள்")
    : role === "warden"
    ? tr("Hostel Entries Log", "விடுதி நுழைவுப் பதிவுகள்")
    : role === "staff"
    ? "Assigned Entries Log"
    : tr("Campus records", "வளாகப் பதிவுகள்");
  const types = role === "students" ? ["All", "Entry", "Exit", "Denied"] : ["All", "Entry", "Exit", "Visitor", "Denied"];
  const currentLogs = logs ?? logRows;
  const matchesRoleScope = (row: LogRecord) => {
    if (role === "security" && row.block !== "Main Gate" && row.block !== "Main Entrance") return false;
    if (role === "security" && row.personType === "External") return false;
    if (role === "warden" && (!isManagerInstitution(row.institution) || row.hostel !== "Bharathi Hostel" || row.guard !== roleMeta.warden.name)) return false;
    if (role === "staff" && (!isManagerInstitution(row.institution) || row.block !== "Block A")) return false;
    if (role === "students" && row.accessCategory === "Visitors") return false;
    return true;
  };
  const availableLocations = Array.from(
    new Set(
      currentLogs
        .filter(matchesRoleScope)
        .map(row => (isRowUnauthorized(row, reviewFor(reviews, row)) ? getUnauthorizedLocation(row, reviews) : row.block))
        .filter(loc => Boolean(loc && loc !== "Not available"))
    )
  ).sort();
  const scopedRows = currentLogs.filter(row => {
    if (!matchesRoleScope(row)) return false;
    if (activeType !== "All" && row.event !== activeType && !(activeType === "Visitor" && ["Visitor", "Internal visit"].includes(row.event))) return false;
    const comparableDate = dateOnlyFilters ? row.dateTime.slice(0, 10) : row.dateTime;
    if (comparableDate < fromDate || comparableDate > toDate) return false;
    if (levelOneRole && category !== "All Categories" && recordCategory(reviews, row) !== category) return false;
    if (role === "security" && institution !== "All visible institutions" && row.institution !== institution) return false;
    if (!levelOneRole && department !== "All departments" && row.department !== department) return false;
    if (role === "students" && academicYear !== "All years" && row.year !== academicYear) return false;
    const rowLocation = isRowUnauthorized(row, reviewFor(reviews, row)) ? getUnauthorizedLocation(row, reviews) : row.block;
    if (locationFilter !== "All Locations" && rowLocation !== locationFilter) return false;
    return true;
  });
  const resetFilters = () => {
    setActiveType("All");
    setFromDate(dateOnlyFilters ? getLocalIsoDate() : `${getLocalIsoDate()}T00:00`);
    setToDate(dateOnlyFilters ? getLocalIsoDate() : `${getLocalIsoDate()}T23:59`);
    setCategory("All Categories");
    setInstitution("All visible institutions");
    setDepartment("All departments");
    setAcademicYear("All years");
    setLocationFilter("All Locations");
  };
  return <>
    <TopBar
      title={title}
      subtitle={
        role === "security"
          ? tr("Main Gate · Assigned block only", "முதன்மை வாயில் · ஒதுக்கப்பட்ட பகுதி மட்டும்")
          : role === "warden"
          ? tr("Bharathi Hostel · Residents only", "பாரதி விடுதி · தங்கும் மாணவர்கள் மட்டும்")
          : role === "staff"
          ? "Block A · Assigned duty only"
          : tr("Organization-wide · Read-only review", "நிறுவனம் முழுவதும் · பார்வை மட்டும்")
      }
      action={levelOneRole || role === "students" ? undefined : <div className="header-actions"><button className="icon-btn" onClick={() => setExported(true)} aria-label={tr("Export visible logs", "பதிவுகளை ஏற்றுமதி செய்")}><FileClock size={18} /></button><button className={`icon-btn ${filtersOpen ? "primary" : ""}`} onClick={() => setFiltersOpen(!filtersOpen)} aria-label={tr("Toggle filters", "வடிகட்டிகளை மாற்று")}><Filter size={18} /></button></div>}
    />
    <div className="page-content">
      {exported && <div className="export-notice"><Check size={14} />{tr(`Export prepared with ${scopedRows.length} filtered records.`, `${scopedRows.length} வடிகட்டப்பட்ட பதிவுகளுடன் ஏற்றுமதி தயார்.`)}<button onClick={() => setExported(false)}>{tr("Close", "மூடு")}</button></div>}
      {levelOneRole ? <section className="filter-panel guard-log-filters"><div className="filter-panel-head"><div></div><button onClick={resetFilters}>{tr("Reset", "மீட்டமை")}</button></div><div className="filter-fields"><Field label={tr("Category", "வகை")}><select value={category} onChange={event => setCategory(event.target.value)}><option value="All Categories">{tr("All Categories", "அனைத்து வகைகளும்")}</option><option value="Authorized">{tr("Authorized", "அங்கீகரிக்கப்பட்டது")}</option><option value="Unauthorized">{tr("Unauthorized", "அனுமதியற்றது")}</option><option value="Revoked">{tr("Revoked", "ரத்து செய்யப்பட்டது")}</option></select></Field><Field label={tr("Location", "இடம்")}><select value={locationFilter} onChange={event => setLocationFilter(event.target.value)}><option value="All Locations">{tr("All Locations", "அனைத்து இடங்களும்")}</option>{availableLocations.map(item => <option key={item} value={item}>{item}</option>)}</select></Field></div><div className="date-filter"><label><CalendarDays size={15} /><span>{role === "warden" ? tr("Start Date", "தொடக்க தேதி") : tr("From Date", "முதல் தேதி")}</span><input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} /></label><span>{tr("to", "வரை")}</span><label><Clock3 size={15} /><span>{role === "warden" ? tr("End Date", "முடிவு தேதி") : tr("To Date", "இறுதி தேதி")}</span><input type="date" value={toDate} onChange={event => setToDate(event.target.value)} /></label></div></section> : role === "students" ? <section className="filter-panel student-record-filters"><div className="filter-panel-head"><div><strong>{tr("Filter records", "பதிவுகளை வடிகட்டு")}</strong><span>{tr("Choose a date range and record type.", "தேதி வரம்பு மற்றும் பதிவு வகையைத் தேர்ந்தெடுக்கவும்.")}</span></div><button onClick={resetFilters}>{tr("Reset", "மீட்டமை")}</button></div><Field label={tr("Location", "இடம்")}><select value={locationFilter} onChange={event => setLocationFilter(event.target.value)}><option value="All Locations">{tr("All Locations", "அனைத்து இடங்களும்")}</option>{availableLocations.map(item => <option key={item} value={item}>{item}</option>)}</select></Field><div className="date-filter"><label><CalendarDays size={15} /><span>{tr("From Date", "முதல் தேதி")}</span><input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} /></label><span>{tr("to", "வரை")}</span><label><Clock3 size={15} /><span>{tr("To Date", "இறுதி தேதி")}</span><input type="date" value={toDate} onChange={event => setToDate(event.target.value)} /></label></div><div className="filter-row">{types.map(type => <button key={type} className={activeType === type ? "active" : ""} onClick={() => setActiveType(type)}>{type}</button>)}</div></section> : <>
      <div className="date-filter"><label><CalendarDays size={15} /><span>From</span><input type="datetime-local" value={fromDate} onChange={event => setFromDate(event.target.value)} /></label><span>to</span><label><Clock3 size={15} /><span>To</span><input type="datetime-local" value={toDate} onChange={event => setToDate(event.target.value)} /></label></div>
      <div className="filter-row">{types.map(type => <button key={type} className={activeType === type ? "active" : ""} onClick={() => setActiveType(type)}>{type}</button>)}</div></>}
      {!levelOneRole && filtersOpen && <section className="filter-panel"><div className="filter-panel-head"><div><strong>Filter logs</strong><span>Filters are limited to your authorised scope.</span></div><button onClick={resetFilters}>Reset</button></div>
        <div className="filter-fields">
          <Field label="Record scope"><select disabled><option>All campus records</option></select></Field>
          <Field label="Department"><select value={department} onChange={event => setDepartment(event.target.value)}><option>All departments</option><option>Computer Science</option><option>Electronics</option><option>Mechanical</option></select></Field>
          <Field label="Academic year"><select value={academicYear} onChange={event => setAcademicYear(event.target.value)}><option>All years</option><option>Year I</option><option>Year II</option><option>Year III</option><option>Year IV</option></select></Field>
          <Field label="Location"><select value={locationFilter} onChange={event => setLocationFilter(event.target.value)}><option value="All Locations">All Locations</option>{(availableLocations.length > 0 ? availableLocations : ["Main Gate", "Block A", "Block B", "Library Block"]).map(item => <option key={item} value={item}>{item}</option>)}</select></Field>
        </div><Button onClick={() => setFiltersOpen(false)} icon={<Filter size={15} />}>Apply filters</Button>
      </section>}
      <div className={`log-summary ${role === "students" ? "two-column" : ""}`}>
        {levelOneRole || role === "students" ? (
          <>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setCategory(category === "Authorized" ? "All Categories" : "Authorized")}
              className={`overview-card-clickable ${category === "Authorized" ? "active-filter-green" : ""}`}
            >
              <strong>{scopedRows.filter(row => recordCategory(reviews, row) === "Authorized").length}</strong>
              <span>{tr("Authorized", "அங்கீகரிக்கப்பட்டது")}</span>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setCategory(category === "Unauthorized" ? "All Categories" : "Unauthorized")}
              className={`overview-card-clickable ${category === "Unauthorized" ? "active-filter-red" : ""}`}
            >
              <strong>{scopedRows.filter(row => recordCategory(reviews, row) === "Unauthorized").length}</strong>
              <span>{tr("Unauthorized", "அனுமதியற்றது")}</span>
            </div>
            {levelOneRole && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => setCategory(category === "Revoked" ? "All Categories" : "Revoked")}
                className={`overview-card-clickable ${category === "Revoked" ? "active-filter-red" : ""}`}
              >
                <strong>{scopedRows.filter(row => recordCategory(reviews, row) === "Revoked").length}</strong>
                <span>{tr("Revoked", "ரத்து செய்யப்பட்டது")}</span>
              </div>
            )}
          </>
        ) : (
          <>
            <div><strong>{scopedRows.filter(row => row.event === "Entry").length}</strong><span>Entries</span></div>
            <div><strong>{scopedRows.filter(row => row.event === "Exit").length}</strong><span>Exits</span></div>
            <div><strong>{scopedRows.filter(row => ["Visitor", "Internal visit"].includes(row.event)).length}</strong><span>Visits</span></div>
          </>
        )}
      </div>
      <AuditTable
        rows={scopedRows}
        reviews={reviews}
        title={role === "warden" ? "" : levelOneRole ? tr("ASSIGNED SCOPE LOG", "ஒதுக்கப்பட்ட பகுதிப் பதிவு") : "CAMPUS RECORDS"}
        plainNames={role === "students" || role === "warden"}
        isUnauthorizedOnly={category === "Unauthorized"}
      />
      {scopedRows.length === 0 && <div className="empty-state"><History size={25} /><strong>{tr("No matching records", "பொருந்தும் பதிவுகள் இல்லை")}</strong><span>{tr("Change a filter or expand the date range.", "வடிகட்டியை மாற்றவும் அல்லது தேதி வரம்பை விரிவாக்கவும்.")}</span></div>}
    </div>
  </>;
}

function extractCandidateScores(rawScores?: Record<string, unknown> | null): Record<string, number> | null {
  if (!rawScores) return null;
  const parsed: Record<string, number> = {};
  for (const [key, val] of Object.entries(rawScores)) {
    const num = Number(val);
    if (!Number.isNaN(num)) {
      parsed[key] = Math.round(num * 10) / 10;
    }
  }
  return Object.keys(parsed).length > 0 ? parsed : null;
}

function isUnusableFaceCapture(data: any): boolean {
  return Boolean(
    data &&
      data.success === false &&
      data.is_live === false &&
      !data.liveness_details &&
      !data.matched_person,
  );
}

function resolveVerifyFacePayload(
  data: any,
  fallbackPhoto: string | null,
): {
  match: StudentMatch | null;
  scores: Record<string, number> | null;
  lowMatch: LowMatchScanCandidate | null;
  logId?: string;
  snapshotUrl?: string;
} {
  const scores = extractCandidateScores(data?.candidate_scores);
  const simPct = Math.round(Math.max(0, Number(data?.similarity_score || 0)) * 100);
  const isAuth =
    Boolean(data?.is_recognized) &&
    Boolean(data?.matched_person) &&
    data?.verification_status === "Authorized" &&
    simPct >= FACE_MATCH_AUTH_THRESHOLD;

  if (isAuth) {
    const mp = data.matched_person;
    const reg = (mp.identifier || "").toUpperCase();
    const pname = (mp.name || "").toLowerCase();
    let student = studentMatches.find(
      s =>
        s.registerNumber.toUpperCase() === reg ||
        s.name.toLowerCase() === pname ||
        pname.startsWith(s.name.toLowerCase()) ||
        s.name.toLowerCase().startsWith(pname),
    );
    if (!student) {
      student = {
        initials:
          mp.initials ||
          (mp.name
            ? mp.name
                .split(" ")
                .map((w: string) => w[0])
                .join("")
                .slice(0, 2)
                .toUpperCase()
            : "ST"),
        name: mp.name,
        registerNumber: mp.identifier,
        dateOfBirth: mp.date_of_birth || "",
        department: mp.department,
        year: mp.year_roman || "",
        batch: mp.batch || "",
        institute: normalizeInstitutionName(mp.institution_name || institutionNameFromId(mp.institution_id)),
        similarity: simPct,
        accommodationType: (mp.residence_type === "PG"
          ? "PG"
          : mp.residence_type?.toLowerCase().includes("hostel")
          ? "Hosteller"
          : "Day Scholar") as any,
        hostelName: mp.hostel_name,
        roomNumber: mp.room_number,
        photo: mp.photo_url || fallbackPhoto || "",
      };
    }
    const match = buildAuthoritativeStudentMatch(student, mp, {
      similarity: simPct,
      photoOverride: fallbackPhoto || data.snapshot_url,
    });
    return {
      match,
      scores,
      lowMatch: null,
      logId: data.log_id || undefined,
      snapshotUrl: data.snapshot_url || undefined,
    };
  }

  const mp = data?.matched_person;
  const verificationRequired =
    Boolean(mp?.identifier) &&
    (data?.verification_status === "Flagged" ||
      (simPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
        simPct < FACE_MATCH_AUTH_THRESHOLD &&
        data?.verification_status !== "Unauthorized"));
  const lowMatch: LowMatchScanCandidate = {
    name: mp?.name || "",
    registerNumber: mp?.identifier || undefined,
    similarity: simPct,
    verificationRequired,
    photo: mp?.photo_url || undefined,
    department: mp?.department || undefined,
    institute: mp?.institution_name ? normalizeInstitutionName(mp.institution_name) : undefined,
  };
  return {
    match: null,
    scores,
    lowMatch,
    logId: data?.log_id || undefined,
    snapshotUrl: data?.snapshot_url || undefined,
  };
}

function LevelOneScan({ go, completeScan, role, logs, institutionName }: { go: (screen: Screen) => void; completeScan: (capturedImage: string | null, matchResult?: StudentMatch | null, scores?: Record<string, number> | null, lowMatch?: LowMatchScanCandidate | null, backendLogId?: string, snapshotUrl?: string) => void; role: "security" | "warden" | "staff" | "supervisor" | "cso"; logs?: LogRecord[]; institutionName?: string }) {
  const { tr } = useLanguage();
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [streamIsFront, setStreamIsFront] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraSessionIdRef = useRef(0);
  const isInitializingCameraRef = useRef(false);
  const autoTorchOnStartRef = useRef(true);
  const useRearFlashCamera = true;
  const mirrorPreview = cameraFacing === "user" || streamIsFront;

  const stopCameraSession = (updateState = true) => {
    cameraSessionIdRef.current += 1;
    isInitializingCameraRef.current = false;
    const activeStream = streamRef.current;
    streamRef.current = null;
    if (updateState) {
      setCameraActive(false);
      setTorchOn(false);
    }
    if (useRearFlashCamera) {
      void releaseMediaStream(activeStream, videoRef.current);
    } else {
      if (activeStream) {
        activeStream.getTracks().forEach((track) => track.stop());
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }
  };

  const handleToggleTorch = async () => {
    if (!useRearFlashCamera || cameraFacing !== "environment" || !cameraActive || !streamRef.current || scanning) {
      return;
    }
    const nextTorch = !torchOn;
    const applied = await setStreamTorchEnabled(streamRef.current, nextTorch);
    if (applied) {
      setTorchOn(nextTorch);
    } else {
      setTorchOn(false);
    }
  };

  const handleSwitchCamera = () => {
    if (!useRearFlashCamera || scanning) return;
    autoTorchOnStartRef.current = false;
    setCameraActive(false);
    setTorchOn(false);
    setCameraError(null);
    setCameraFacing((prev) => (prev === "environment" ? "user" : "environment"));
  };

  const [selectedHistoryRecord, setSelectedHistoryRecord] = useState<LogRecord | null>(null);
  const [unrecognizedHistory, setUnrecognizedHistory] = useState<LogRecord[]>(() => {
    const baseLogs = logs ?? [];
    return baseLogs.filter(r =>
      r.accessCategory === "Unauthorized" &&
      r.personType === "Unauthorised"
    );
  });

  useEffect(() => {
    let active = true;
    async function loadBackendHistory() {
      try {
        const resp = await fetch(`${API_BASE_URL}/api/v1/access-logs/unrecognized?limit=30`);
        if (resp.ok) {
          const data = await resp.json();
          if (active && Array.isArray(data) && data.length > 0) {
            const mapped: LogRecord[] = data.map((item: any) => {
              const { dateTime: dt, time: timePart } = backendTimestampToLocal(item.timestamp);
              return {
                initials: "EV",
                name: item.name && !/unrecogni[sz]ed|unknown/i.test(item.name) ? item.name : "External Visitor",
                id: item.identifier_value || "Not available",
                institution: normalizeInstitutionName(item.institution_name || item.institution || DEFAULT_INSTITUTION),
                department: item.department || "Not available",
                block: item.location_block || (role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate"),
                time: timePart,
                dateTime: dt,
                event: "Denied",
                tone: "red",
                personType: "Unauthorised",
                category: "Unauthorised visitor",
                accessCategory: "Unauthorized",
                logId: item.record_identifier,
                phoneNumber: item.phone_number,
                guard: item.guard_name || (role === "cso" ? roleMeta.cso.name : role === "supervisor" ? roleMeta.supervisor.name : "G. Selvam"),
                guardNumber: role === "cso" ? (roleMeta.cso.supervisorNumber || "CSO-0001") : role === "supervisor" ? (roleMeta.supervisor.supervisorNumber || "SUP-B-0004") : "SG-101",
                guardNotes: item.flag_reason || "Face scan unrecognized at security gate.",
                entries: 1,
                decision: "Denied",
                photo: item.snapshot_url || undefined,
              };
            });

            setUnrecognizedHistory(current => {
              const existingIds = new Set(mapped.map(m => m.logId));
              const extras = current.filter(c => c.logId && !existingIds.has(c.logId));
              return [...mapped, ...extras];
            });
          }
        }
      } catch (err) {
        console.warn("Could not load unrecognized history from backend:", err);
      }
    }
    loadBackendHistory();
    return () => { active = false; };
  }, [role]);

  const activeInst = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const location = role === "warden"
    ? tr(`Bharathi Hostel · ${activeInst}`, `பாரதி விடுதி · ${activeInst}`)
    : role === "staff"
    ? `Block A · ${activeInst}`
    : role === "cso"
    ? tr(
        `${activeInst} · Central Security Office`,
        `${activeInst} · தலைமை பாதுகாப்பு அலுவலகம்`,
      )
    : role === "supervisor"
    ? tr(`Main Campus · ${activeInst}`, `முதன்மை வளாகம் · ${activeInst}`)
    : tr(`Main Gate · ${activeInst}`, `முதன்மை வாயில் · ${activeInst}`);

  useEffect(() => {
    let mounted = true;

    async function initCamera() {
      if (isInitializingCameraRef.current || streamRef.current) {
        return;
      }
      const sessionId = ++cameraSessionIdRef.current;
      isInitializingCameraRef.current = true;
      if (mounted) {
        setCameraError(null);
      }

      try {
        if (useRearFlashCamera) {
          const stream =
            cameraFacing === "environment"
              ? await openRearCameraStream(640, 800, false)
              : await openFrontCameraStream(640, 800);
          if (!mounted || sessionId !== cameraSessionIdRef.current) {
            void releaseMediaStream(stream);
            return;
          }

          streamRef.current = stream;
          const frontDetected = isStreamFrontFacing(stream);
          setStreamIsFront(frontDetected);
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play().catch(() => {});
          }
          if (!mounted || sessionId !== cameraSessionIdRef.current) {
            streamRef.current = null;
            void releaseMediaStream(stream, videoRef.current);
            return;
          }

          setCameraActive(true);
          if (cameraFacing === "environment" && !frontDetected && autoTorchOnStartRef.current) {
            autoTorchOnStartRef.current = false;
            void setStreamTorchEnabled(stream, true).then((torchEnabled) => {
              if (!mounted || sessionId !== cameraSessionIdRef.current) {
                if (torchEnabled) void setStreamTorchEnabled(stream, false);
                return;
              }
              setTorchOn(torchEnabled);
            });
          } else {
            setTorchOn(false);
          }
          return;
        }

        const fallbackStream = await openRearCameraStream(640, 800, false);
        if (!mounted || sessionId !== cameraSessionIdRef.current) {
          void releaseMediaStream(fallbackStream);
          return;
        }
        streamRef.current = fallbackStream;
        setStreamIsFront(isStreamFrontFacing(fallbackStream));
        if (videoRef.current) {
          videoRef.current.srcObject = fallbackStream;
          videoRef.current.play().then(() => {
            if (mounted && sessionId === cameraSessionIdRef.current) setCameraActive(true);
          }).catch(() => {
            if (mounted && sessionId === cameraSessionIdRef.current) setCameraActive(true);
          });
        }
      } catch (err: any) {
        console.warn("Camera init error:", err);
        if (mounted && sessionId === cameraSessionIdRef.current) {
          setCameraActive(false);
          setTorchOn(false);
          setCameraError(err?.message || "Camera access permission was denied or device is unavailable.");
        }
      } finally {
        if (sessionId === cameraSessionIdRef.current) {
          isInitializingCameraRef.current = false;
        }
      }
    }

    void initCamera();

    const handleVisibilityChange = () => {
      if (!useRearFlashCamera) return;
      if (document.visibilityState === "hidden") {
        stopCameraSession(true);
      } else if (document.visibilityState === "visible" && mounted && !streamRef.current && !isInitializingCameraRef.current) {
        void initCamera();
      }
    };

    const handlePageHide = () => {
      if (useRearFlashCamera) {
        stopCameraSession(false);
      }
    };

    if (useRearFlashCamera) {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      window.addEventListener("pagehide", handlePageHide);
    }

    return () => {
      mounted = false;
      if (useRearFlashCamera) {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window.removeEventListener("pagehide", handlePageHide);
      }
      stopCameraSession(false);
    };
  }, [useRearFlashCamera, cameraFacing]);

  const triggerScan = async () => {
    if (scanning) return;
    setScanError(null);
    setScanning(true);

    let capturedDataUrl: string | null = null;
    let evalMatch: StudentMatch | null = null;
    let evalScores: Record<string, number> | null = null;
    let evalLowMatch: LowMatchScanCandidate | null = null;
    let evalLogId: string | undefined;
    let evalSnapshotUrl: string | undefined;

    if (videoRef.current && videoRef.current.videoWidth > 0) {
      try {
        const canvas = canvasRef.current || document.createElement("canvas");
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          if (mirrorPreview) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          capturedDataUrl = canvas.toDataURL("image/jpeg", 0.90);

          if (role === "security" || role === "warden" || role === "supervisor" || role === "cso") {
            try {
              const resp = await fetch(`${API_BASE_URL}/api/v1/ai/verify-face`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  image_base64: capturedDataUrl,
                  location_block: role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : role === "warden" ? "Bharathi Hostel" : "Gate 1 Main Entrance",
                  guard_name: role === "warden" ? roleMeta.warden.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? (roleMeta.supervisor.name || "M. Rajesh") : "G. Selvam",
                }),
              });
              if (resp.ok) {
                const data = await resp.json();
                if (isUnusableFaceCapture(data)) {
                  setScanning(false);
                  setScanError(
                    data?.message ||
                      tr(
                        "Unable to capture a usable face. Ensure only one clear face is visible and try again.",
                        "பயனுள்ள முகப் படத்தைப் பிடிக்க முடியவில்லை. தெளிவான ஒரு முகம் மட்டும் தெரியும்படி மீண்டும் முயற்சிக்கவும்.",
                      ),
                  );
                  return;
                }
                const parsed = resolveVerifyFacePayload(data, capturedDataUrl);
                evalMatch = parsed.match;
                evalScores = parsed.scores;
                evalLowMatch = parsed.lowMatch;
                evalLogId = parsed.logId;
                evalSnapshotUrl = parsed.snapshotUrl;
              }
            } catch (err) {
              console.warn("Backend face verification unavailable, using client biometric model fallback", err);
            }
          }

          if (!evalScores && !evalLowMatch) {
            // Evaluate probe with the precise biometric model
            const evaluation = evaluateBiometrics(canvas);
            evalScores = evaluation.allScores;
            const confPct = Math.round(evaluation.confidence || 0);
            const matchedStudent =
              evaluation.isRecognized && evaluation.matchedName
                ? studentMatches.find(s => s.name === evaluation.matchedName)
                : undefined;
            if (matchedStudent && confPct >= FACE_MATCH_AUTH_THRESHOLD) {
              evalMatch = { ...matchedStudent, similarity: confPct };
            } else {
              evalLowMatch = {
                name: matchedStudent?.name || evaluation.matchedName || "",
                registerNumber: matchedStudent?.registerNumber || undefined,
                similarity: confPct,
                verificationRequired:
                  Boolean(matchedStudent?.registerNumber) &&
                  confPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
                  confPct < FACE_MATCH_AUTH_THRESHOLD,
              };
            }
          }
        }
      } catch (e) {
        console.error("Frame capture error:", e);
      }
    }

    if (!capturedDataUrl) {
      setScanning(false);
      setScanError(
        tr(
          "Live camera frame could not be captured. Enable camera access or upload a face photo below to scan.",
          "நேரலை கேமரா படம் பிடிக்க முடியவில்லை. கேமரா அனுமதியை இயக்கவும் அல்லது கீழே புகைப்படத்தைப் பதிவேற்றி ஸ்கேன் செய்யவும்.",
        ),
      );
      return;
    }

    window.setTimeout(() => {
      stopCameraSession(false);
      completeScan(capturedDataUrl, evalMatch, evalScores, evalLowMatch, evalLogId, evalSnapshotUrl);
    }, 1200);
  };

  const handleTestProfile = (profile: StudentMatch) => {
    if (scanning) return;
    setScanning(true);

    window.setTimeout(() => {
      stopCameraSession(false);
      completeScan(profile.photo ?? null, { ...profile, similarity: 98 }, {
        Sur: profile.name === "Sur" ? 98 : 22,
        Mon: profile.name === "Mon" ? 98 : 20,
        Mith: profile.name === "Mith" ? 98 : 24,
        Thiru: profile.name === "Thiru" ? 98 : 21,
      });
    }, 900);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanError(null);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const dataUrl = evt.target?.result as string;
      const img = new Image();
      img.onload = async () => {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        const ctx = c.getContext("2d");
        let match: StudentMatch | null = null;
        let scores: Record<string, number> | null = null;
        let lowMatch: LowMatchScanCandidate | null = null;
        let logId: string | undefined;
        let snapshotUrl: string | undefined;

        if (role === "security" || role === "warden" || role === "supervisor" || role === "cso") {
          try {
            const resp = await fetch(`${API_BASE_URL}/api/v1/ai/verify-face`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                image_base64: dataUrl,
                location_block: role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : role === "warden" ? "Bharathi Hostel" : "Gate 1 Main Entrance",
                guard_name: role === "warden" ? roleMeta.warden.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? (roleMeta.supervisor.name || "M. Rajesh") : "G. Selvam",
              }),
            });
            if (resp.ok) {
              const data = await resp.json();
              if (isUnusableFaceCapture(data)) {
                setScanning(false);
                setScanError(
                  data?.message ||
                    tr(
                      "Unable to capture a usable face. Ensure only one clear face is visible and try again.",
                      "பயனுள்ள முகப் படத்தைப் பிடிக்க முடியவில்லை. தெளிவான ஒரு முகம் மட்டும் தெரியும்படி மீண்டும் முயற்சிக்கவும்.",
                    ),
                );
                return;
              }
              const parsed = resolveVerifyFacePayload(data, dataUrl);
              match = parsed.match;
              scores = parsed.scores;
              lowMatch = parsed.lowMatch;
              logId = parsed.logId;
              snapshotUrl = parsed.snapshotUrl;
            }
          } catch (err) {
            console.warn("Backend face verification unavailable for upload, using fallback", err);
          }
        }

        if (!scores && !lowMatch && ctx) {
          ctx.drawImage(img, 0, 0);
          const evaluation = evaluateBiometrics(c);
          scores = evaluation.allScores;
          const confPct = Math.round(evaluation.confidence || 0);
          const found =
            evaluation.isRecognized && evaluation.matchedName
              ? studentMatches.find(s => s.name === evaluation.matchedName)
              : undefined;
          if (found && confPct >= FACE_MATCH_AUTH_THRESHOLD) {
            match = { ...found, similarity: confPct };
          } else {
            lowMatch = {
              name: found?.name || evaluation.matchedName || "",
              registerNumber: found?.registerNumber || undefined,
              similarity: confPct,
              verificationRequired:
                Boolean(found?.registerNumber) &&
                confPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
                confPct < FACE_MATCH_AUTH_THRESHOLD,
            };
          }
        }

        setScanning(true);

        window.setTimeout(() => {
          stopCameraSession(false);
          completeScan(dataUrl, match ?? null, scores, lowMatch, logId, snapshotUrl);
        }, 900);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  if (selectedHistoryRecord) {
    const knownInstitution = !["Not identified", "Not available"].includes(selectedHistoryRecord.institution);
    return <>
      <TopBar title={tr("Alert details", "எச்சரிக்கை விவரங்கள்")} back={() => setSelectedHistoryRecord(null)} />
      <div className="page-content">
        <section className="alert-record-head">
          <div className="alert-symbol"><ShieldAlert size={20} /></div>
          <div><h1>{selectedHistoryRecord.name}</h1></div>
          <Status tone="red">{tr("Unrecognized", "அடையாளம் தெரியாதது")}</Status>
        </section>
        {selectedHistoryRecord.photo && (
          <section className="info-card alert-intruder-card">
            <div className="card-kicker"><Camera size={15} />{tr("CAPTURED INTRUDER PHOTOGRAPH", "பதிவு செய்யப்பட்ட நபரின் புகைப்படம்")}</div>
            <div className="alert-intruder-detail-preview">
              <img src={selectedHistoryRecord.photo} alt="Captured Intruder" className="alert-detail-photo photo-ring-unauthorised" />
              <div className="alert-detail-photo-meta">
                <Status tone="red">{tr("LIVE CAMERA CAPTURE", "நேரலை கேமரா பதிவு")}</Status>
                <p>{tr(`Captured during facial scan at ${selectedHistoryRecord.block}`, `${selectedHistoryRecord.block} பகுதியில் முக ஸ்கேன் போது எடுக்கப்பட்டது`)}</p>
              </div>
            </div>
          </section>
        )}
      </div>
    </>;
  }

  return <>
    <TopBar title={tr("Face verification", "முகச் சரிபார்ப்பு")} subtitle={location} back={() => {
      stopCameraSession(false);
      go("home");
    }} />
    <div className="camera-view">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="camera-video"
        style={mirrorPreview ? undefined : { transform: "none" }}
      />
      <canvas ref={canvasRef} style={{ display: "none" }} />
      <div className="camera-noise" />
      <div className={`face-guide ${scanning ? "scanning" : ""}`}>
        <i /><i /><i /><i />
        {scanning ? <div className="scanner-laser" /> : <ScanFace size={64} />}
      </div>
      {cameraError && (
        <div className="camera-error-message">
          <AlertTriangle size={20} className="mx-auto mb-1" />
          <strong>{tr("Camera Unavailable", "கேமரா கிடைக்கவில்லை")}</strong>
          <p className="mt-1">{cameraError}</p>
        </div>
      )}
      <div className="scan-message">
        <strong>{scanning ? tr("Extracting biometric facial features…", "முக பயோமெட்ரிக் விவரங்கள் பெறப்படுகின்றன…") : cameraActive ? tr("Position face inside the frame", "முகத்தை சட்டத்திற்குள் வைக்கவும்") : tr("Initializing camera…", "கேமரா தொடங்கப்படுகிறது…")}</strong>
        {scanning ? <span>{tr("Evaluating against enrolled facial profiles…", "பதிவுசெய்யப்பட்ட முகப் பதிவுகளுடன் ஒப்பிடப்படுகிறது…")}</span> : <span>{tr("Keep face centered · Hold steady", "முகத்தை நடுவில் அசையாமல் வைக்கவும்")}</span>}
      </div>
      <Status tone={scanning ? "blue" : cameraActive ? "green" : "amber"}>
        {scanning ? tr("Scanning", "ஸ்கேன் ஆகிறது") : cameraActive ? tr("Live Camera", "நேரலை கேமரா") : tr("Starting camera", "கேமரா தொடக்கம்")}
      </Status>
      {useRearFlashCamera && (
        <div className="camera-floating-controls">
          <button
            type="button"
            className={`camera-control-btn labeled ${torchOn && cameraFacing === "environment" && !streamIsFront ? "torch-on" : ""}`}
            onClick={() => {
              void handleToggleTorch();
            }}
            disabled={scanning || cameraFacing !== "environment" || streamIsFront || !cameraActive}
            aria-label={
              torchOn && cameraFacing === "environment"
                ? tr("Turn off flashlight", "ஃப்ளாஷ்லைட்டை அணைக்கவும்")
                : tr("Turn on flashlight", "ஃப்ளாஷ்லைட்டை இயக்கவும்")
            }
            title={
              cameraFacing !== "environment" || streamIsFront
                ? tr("Flashlight is only available with rear camera", "பின்பக்க கேமராவில் மட்டுமே ஃப்ளாஷ்லைட் கிடைக்கும்")
                : torchOn
                ? tr("Flashlight ON", "ஃப்ளாஷ்லைட் இயக்கப்பட்டது")
                : tr("Flashlight OFF", "ஃப்ளாஷ்லைட் அணைக்கப்பட்டது")
            }
          >
            {torchOn && cameraFacing === "environment" && !streamIsFront ? <Flashlight size={16} /> : <FlashlightOff size={16} />}
            <span>{torchOn && cameraFacing === "environment" && !streamIsFront ? tr("Flash ON", "ஃப்ளாஷ் ON") : tr("Flash OFF", "ஃப்ளாஷ் OFF")}</span>
          </button>
          <button
            type="button"
            className="camera-control-btn labeled"
            onClick={handleSwitchCamera}
            disabled={scanning}
            aria-label={
              cameraFacing === "environment"
                ? tr("Switch to front camera", "முன்பக்க கேமராவிற்கு மாற்றவும்")
                : tr("Switch to back camera", "பின்பக்க கேமராவிற்கு மாற்றவும்")
            }
            title={
              cameraFacing === "environment"
                ? tr("Switch to front camera", "முன்பக்க கேமராவிற்கு மாற்றவும்")
                : tr("Switch to back camera", "பின்பக்க கேமராவிற்கு மாற்றவும்")
            }
          >
            <SwitchCamera size={16} />
            <span>{cameraFacing === "environment" ? tr("Front Cam", "முன் கேமரா") : tr("Back Cam", "பின் கேமரா")}</span>
          </button>
        </div>
      )}
    </div>
    <div className="scan-panel">
      <span className="overline">{tr("BIOMETRIC FACE SCAN", "பயோமெட்ரிக் முக ஸ்கேன்")}</span>
      <Button onClick={triggerScan} disabled={scanning} icon={<ScanFace size={18} />}>
        {scanning ? tr("Analyzing face biometrics…", "முக பயோமெட்ரிக் ஆய்வு செய்யப்படுகிறது…") : tr("Scan face with live camera", "நேரலை கேமராவில் முகத்தை ஸ்கேன் செய்")}
      </Button>
      {scanError && (
        <div className="report-error-banner" role="alert" style={{ marginTop: 10 }}>
          <AlertTriangle size={15} />
          <span>{scanError}</span>
        </div>
      )}

      <section className="scan-history-section">
        <div className="scan-history-head">
          <h3>{tr("Recent Scan History", "சமீபத்திய ஸ்கேன் வரலாறு")}</h3>
          <p className="scan-history-subtitle">{tr("Showing only unrecognized faces", "அடையாளம் காணப்படாத முகங்கள் மட்டும்")}</p>
        </div>
        <div className="scan-history-list">
          {unrecognizedHistory.length === 0 ? (
            <div className="empty-state scan-history-empty">
              <ShieldAlert size={26} />
              <strong>{tr("No unrecognized face scans", "அடையாளம் காணப்படாத முக ஸ்கேன்கள் இல்லை")}</strong>
              <span>{tr("Scanned unrecognized faces will appear here.", "அடையாளம் காணப்படாத முகங்கள் இங்கே தோன்றும்.")}</span>
            </div>
          ) : (
            unrecognizedHistory.map((item) => (
              <article
                key={item.logId || `${item.dateTime}-${item.time}`}
                className="scan-history-card"
                onClick={() => setSelectedHistoryRecord(item)}
              >
                <div className="scan-history-photo-col">
                  {item.photo ? (
                    <img
                      src={item.photo}
                      alt="Unrecognized person"
                      className="scan-history-photo photo-ring-unauthorised"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                        const parent = e.currentTarget.parentElement;
                        if (parent) parent.classList.add("fallback-mode");
                      }}
                    />
                  ) : (
                    <div className="scan-history-photo-fallback">
                      <ScanFace size={24} />
                    </div>
                  )}
                </div>
                <div className="scan-history-card-body">
                  <h4>{item.name}</h4>
                  <div className="scan-history-location">
                    <MapPin size={12} />
                    <span>{item.block} — {normalizeInstitutionName(item.institution || DEFAULT_INSTITUTION)}</span>
                  </div>
                  <div className="scan-history-time">
                    <span>{formatScanDateTime(item.dateTime)}</span>
                  </div>
                  <div className="scan-history-status-row">
                    <Status tone="red">{tr("Unrecognized", "அடையாளம் தெரியாதது")}</Status>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  </>;
}

function buildActionReportAuditLog(report: SecurityReport, role: "cso" | "supervisor"): AuditLogItem {
  const { timestamp, dateTime } = nowLocalAuditTimestamps();
  const actionText = report.cso_comments || report.supervisor_comments || "Action recorded";
  const editorName = role === "cso" ? (report.cso_name || roleMeta.cso.name) : (report.supervisor_name || roleMeta.supervisor.name);
  return {
    id: `AUD-ACT-${Date.now()}`,
    timestamp,
    dateTime,
    editedBy: editorName,
    editorRole: role === "cso" ? "CSO" : "Campus Supervisor",
    action: "Action Report Submitted",
    institution: DEFAULT_INSTITUTION,
    block: report.location_block || "Main Campus",
    actionDetails: `${report.report_id} · ${report.person_name}${report.register_number ? ` (${report.register_number})` : ""}`,
    comments: actionText,
    changes: [
      { field: "Status", oldVal: "Pending", newVal: report.status },
      { field: "Action Taken", oldVal: "—", newVal: actionText },
    ],
  };
}

function SecurityActionConfirmDialog({
  open,
  title,
  message,
  summaryTitle,
  summaryDetail,
  confirmLabel,
  busy = false,
  errorText = "",
  onReauthenticate,
  locationOptions,
  locationValue = "",
  onChangeLocation,
  showVoiceComment = false,
  commentValue = "",
  onChangeComment,
  commentPlaceholder,
  showVoiceNote = false,
  voiceNote = null,
  onChangeVoiceNote,
  showProofPhoto = false,
  proofPhoto = null,
  onChangeProofPhoto,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  summaryTitle: string;
  summaryDetail?: string;
  confirmLabel: string;
  busy?: boolean;
  errorText?: string;
  onReauthenticate?: () => void;
  locationOptions?: string[];
  locationValue?: string;
  onChangeLocation?: (next: string) => void;
  showVoiceComment?: boolean;
  commentValue?: string;
  onChangeComment?: (next: string) => void;
  commentPlaceholder?: string;
  showVoiceNote?: boolean;
  voiceNote?: string | null;
  onChangeVoiceNote?: (next: string | null) => void;
  showProofPhoto?: boolean;
  proofPhoto?: string | null;
  onChangeProofPhoto?: (next: string | null) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { tr } = useLanguage();
  if (!open) return null;
  const resolvedLocations = locationOptions && locationOptions.length > 0
    ? Array.from(new Set([locationValue, ...locationOptions].filter(Boolean)))
    : [];
  return (
    <div className="dialog-backdrop" role="presentation" onClick={() => { if (!busy) onCancel(); }}>
      <section
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-confirm-dialog-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="dialog-icon danger"><ShieldAlert size={22} /></div>
        <h2 id="security-confirm-dialog-title">{title}</h2>
        <p>{message}</p>
        {summaryTitle && (
          <div className="dialog-summary">
            <strong>{summaryTitle}</strong>
            {summaryDetail && <span>{summaryDetail}</span>}
          </div>
        )}
        {resolvedLocations.length > 0 && onChangeLocation && (
          <label className="field" style={{ textAlign: "left", marginTop: 10 }}>
            <span>{tr("Location", "இடம்")}</span>
            <select
              value={locationValue}
              onChange={(e) => onChangeLocation(e.target.value)}
              disabled={busy}
            >
              {resolvedLocations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </label>
        )}
        {showVoiceComment && onChangeComment && (
          <label className="field" style={{ textAlign: "left", marginTop: 10 }}>
            <span>{tr("Voice / Text Comment", "குரல் / உரை கருத்து")}</span>
            <VoiceCommentField
              fieldId="security-confirm-voice-comment"
              value={commentValue}
              onChangeValue={onChangeComment}
              rows={3}
              placeholder={commentPlaceholder || tr("Speak or type security observation (English or தமிழ்)...", "பாதுகாப்புக் கருத்தைப் பேசவும் அல்லது தட்டச்சு செய்யவும்...")}
            />
          </label>
        )}
        {showVoiceNote && onChangeVoiceNote && (
          <VoiceNoteRecorder
            value={voiceNote}
            onChangeValue={onChangeVoiceNote}
            disabled={busy}
          />
        )}
        {showProofPhoto && onChangeProofPhoto && (
          <ProofPhotoPicker photo={proofPhoto} onChangePhoto={onChangeProofPhoto} />
        )}
        {errorText && (
          <div className="report-error-banner" role="alert" style={{ marginTop: 12, textAlign: "left" }}>
            <AlertTriangle size={15} />
            <div style={{ flex: 1 }}>
              <span>{errorText}</span>
              {onReauthenticate && (
                <div style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="voice-note-mini-btn danger"
                    onClick={onReauthenticate}
                  >
                    {tr("Sign in again", "மீண்டும் உள்நுழையவும்")}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        <div className="dialog-actions">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {tr("Cancel", "ரத்து செய்")}
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={busy}>
            {busy ? tr("Submitting...", "சமர்ப்பிக்கிறது...") : confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  );
}

function MisbehaveForwardedView({
  report,
  go,
  role = "security",
}: {
  report: SecurityReport;
  go: (screen: Screen) => void;
  role?: "security" | "warden" | "staff" | "supervisor" | "cso";
}) {
  const { tr } = useLanguage();
  const isCso = role === "cso";
  const isSupervisor = role === "supervisor";
  const actionSummary = report.cso_comments || report.supervisor_comments || report.security_comments;
  return (
    <div className="success-page">
      <div className="progress-line" style={{ width: "100%", maxWidth: 260, margin: "0 auto 22px" }}>
        <span className="done"><Check size={12} /></span>
        <i className="done" />
        <span className="done"><Check size={12} /></span>
        <i className="done" />
        <span className="active">3</span>
      </div>
      <div className="success-symbol warning-symbol">
        <ShieldAlert size={38} />
      </div>
      <Status tone={isCso ? "green" : "amber"}>
        {isCso
          ? tr("ACTION RECORDED", "நடவடிக்கை பதிவு செய்யப்பட்டது")
          : isSupervisor
          ? tr("CSO & MANAGER NOTIFIED", "CSO & மேலாளருக்குத் தெரிவிக்கப்பட்டது")
          : tr("CSO, MANAGER & SUPERVISOR NOTIFIED", "CSO, மேலாளர் & மேற்பார்வையாளருக்குத் தெரிவிக்கப்பட்டது")}
      </Status>
      <h1>
        {isCso
          ? tr("Misbehaviour action recorded", "தவறான நடத்தை நடவடிக்கை பதிவு செய்யப்பட்டது")
          : tr("Misbehaviour report forwarded", "தவறான நடத்தை புகார் அனுப்பப்பட்டது")}
      </h1>
      <p>
        {isCso
          ? tr(
              "The misbehaviour action has been recorded and saved to the system records.",
              "தவறான நடத்தை நடவடிக்கை கணினி பதிவுகளில் சேமிக்கப்பட்டது.",
            )
          : isSupervisor
          ? tr(
              "The misbehaviour report has been recorded and forwarded to the CSO and Manager.",
              "தவறான நடத்தை புகார் CSO மற்றும் மேலாளருக்கு அனுப்பப்பட்டது.",
            )
          : tr(
              "The misbehaviour report has been forwarded to the CSO, Manager, and Campus Supervisor.",
              "தவறான நடத்தை புகார் CSO, மேலாளர் மற்றும் வளாக மேற்பார்வையாளர் ஆகியோருக்கு அனுப்பப்பட்டது.",
            )}
      </p>
      <section className="success-receipt">
        <div><span>{tr("Report ID", "புகார் எண்")}</span><strong>{report.report_id}</strong></div>
        <div><span>{tr("Person", "நபர்")}</span><strong>{report.person_name}</strong></div>
        {report.register_number ? (
          <div><span>{tr("Register Number", "பதிவு எண்")}</span><strong>{report.register_number}</strong></div>
        ) : report.mobile_number ? (
          <div><span>{tr("Mobile Number", "கைபேசி எண்")}</span><strong>{report.mobile_number}</strong></div>
        ) : null}
        {actionSummary && (
          <div>
            <span>{isCso ? tr("Action Taken", "எடுக்கப்பட்ட நடவடிக்கை") : tr("Remarks", "குறிப்பு")}</span>
            <strong>{actionSummary}</strong>
          </div>
        )}
        <div>
          <span>{isCso ? tr("Status", "நிலை") : tr("Forwarded to", "அனுப்பப்பட்டவர்கள்")}</span>
          <strong>
            {isCso
              ? report.status || "ACTION TAKEN"
              : isSupervisor
              ? tr("CSO & Manager", "CSO & மேலாளர்")
              : tr("CSO, Manager & Supervisor", "CSO, மேலாளர் & மேற்பார்வையாளர்")}
          </strong>
        </div>
      </section>
      {report.voice_note && (
        <div className="misbehave-receipt-audio">
          <span>{tr("Shared Voice Note", "பகிரப்பட்ட குரல் குறிப்பு")}</span>
          <audio controls preload="metadata" src={report.voice_note} className="voice-note-audio-player" />
        </div>
      )}
      <Button onClick={() => go("scan")} icon={<ScanFace size={17} />}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button>
      <Button variant="secondary" onClick={() => go("home")}>{tr("Return to dashboard", "முகப்புக்குத் திரும்பு")}</Button>
    </div>
  );
}

function IdentityResult({ go, identityCase, verificationMethod, student, role, capturedPhoto, fieldVisibility = DEFAULT_LOG_FIELD_VISIBILITY, onAddAuditLog, onSessionExpired }: { go: (screen: Screen) => void; identityCase: IdentityCase; verificationMethod: VerificationMethod; student: StudentMatch; role: "security" | "warden" | "staff" | "supervisor" | "cso"; capturedPhoto?: string | null; fieldVisibility?: LogFieldVisibility; onAddAuditLog?: (log: AuditLogItem) => void; onSessionExpired?: () => void }) {
  const { tr } = useLanguage();
  const staff = identityCase === "staff";
  const registerVerified = verificationMethod === "register";

  const [dbStudent, setDbStudent] = useState<Partial<StudentMatch> | null>(null);
  const [isRestricting, setIsRestricting] = useState(false);
  const [restrictResult, setRestrictResult] = useState<SecurityReport | null>(null);
  const [restrictError, setRestrictError] = useState("");
  const [restrictAuthExpired, setRestrictAuthExpired] = useState(false);
  const [restrictSubmissionId] = useState(generateClientSubmissionId);
  const [confirmMisbehaveOpen, setConfirmMisbehaveOpen] = useState(false);
  const [misbehaveLocation, setMisbehaveLocation] = useState(role === "warden" ? "Bharathi Hostel" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate");
  const [misbehaveComment, setMisbehaveComment] = useState("");
  const [misbehaveVoiceNote, setMisbehaveVoiceNote] = useState<string | null>(null);
  const [misbehaveProofPhoto, setMisbehaveProofPhoto] = useState<string | null>(null);
  const [actionReportOpen, setActionReportOpen] = useState(false);

  useEffect(() => {
    if (student?.registerNumber) {
      let isMounted = true;
      fetch(`${API_BASE_URL}/api/v1/students/by-register/${encodeURIComponent(student.registerNumber)}`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data && isMounted) {
            const nextAccomm = normalizeAccommodationType(data.residence_type, student.accommodationType);
            const nextTransport =
              nextAccomm !== "Day Scholar"
                ? undefined
                : (data.transportation_type as StudentMatch["transportationType"]) ||
                  (data.vehicle_number ? "Own Vehicle" : data.bus_route || data.bus_boarding_point ? "College Bus" : undefined);
            setDbStudent({
              name: data.name,
              department: data.department,
              year: data.year_roman,
              batch: data.batch,
              accommodationType: nextAccomm,
              hostelName: nextAccomm === "Hosteller" ? (data.hostel_name || undefined) : undefined,
              roomNumber: nextAccomm === "Hosteller" ? (data.room_number || undefined) : undefined,
              boardingPoint: nextAccomm === "Day Scholar" ? (data.bus_boarding_point || undefined) : undefined,
              routeNumber: nextAccomm === "Day Scholar" ? (data.bus_route || undefined) : undefined,
              dateOfBirth: data.date_of_birth ?? undefined,
              transportationType: nextTransport,
              transport: nextTransport === "College Bus" || nextTransport === "Own Vehicle" ? nextTransport : undefined,
              vehicleNumber: nextAccomm === "Day Scholar" ? (data.vehicle_number || undefined) : undefined,
              phoneNumber: data.phone_number ?? undefined,
              contactNumber: data.contact_number ?? undefined,
              residentialAddress: nextAccomm === "Day Scholar" ? (data.residential_address || undefined) : undefined,
              residentialLocation: nextAccomm === "Day Scholar" ? (data.residential_address || data.local_address || undefined) : undefined,
              localAddress: data.local_address ?? undefined,
              permanentAddress: data.permanent_address ?? undefined,
              section: (data as any).section,
              classCode: (data as any).class_code,
            });
          }
        })
        .catch(() => {});
      return () => { isMounted = false; };
    }
  }, [student?.registerNumber]);

  const activeStudent = {
    ...student,
    ...(dbStudent || {}),
  };

  const staffMember = {
    name: activeStudent.name || "Staff Member",
    employeeId: activeStudent.registerNumber || "—",
    designation: "Staff",
    department: activeStudent.department || "—",
    institute: activeStudent.institute || DEFAULT_INSTITUTION,
  };
  const personName = staff ? staffMember.name : activeStudent.name;
  const institute = staff ? staffMember.institute : activeStudent.institute;
  const isTrichySRM = institute.toLowerCase().includes("trichy");
  const location = role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate";

  const { displayYear, displayBatch } = formatYearBatch(activeStudent.year, activeStudent.batch);
  const profileYear = formatRomanYearWithSuffix(activeStudent.year);
  const studentClass = getStudentClass(activeStudent);
  const modeOfTransport = activeStudent.transportationType || activeStudent.transport;
  const isOwnVehicle = modeOfTransport === "Own Vehicle";
  const studentLocation = activeStudent.residentialAddress || activeStudent.residentialLocation || activeStudent.location || activeStudent.areaOfResidence || (isTrichySRM ? "Thillai Nagar, Trichy" : "Ramapuram, Chennai");
  const photoCategory = staff
    ? "neutral"
    : resolvePhotoDeviationCategory({
        accommodationType: activeStudent.accommodationType,
        transportationType: modeOfTransport,
        routeNumber: activeStudent.routeNumber,
      });
  const photoRingClass = staff
    ? "staff-photo"
    : getPhotoDeviationClass({
        accommodationType: activeStudent.accommodationType,
        transportationType: modeOfTransport,
        routeNumber: activeStudent.routeNumber,
      });
  const photoCategoryLabel = getPhotoDeviationLabel(photoCategory);

  if (restrictResult) {
    return <MisbehaveForwardedView report={restrictResult} go={go} role={role} />;
  }

  return <>
    <TopBar
      title={tr("Identity verified", "அடையாளம் சரிபார்க்கப்பட்டது")}
      subtitle={(role === "security" || role === "cso") ? tr("Authorised - Access Granted", "அனுமதிக்கப்பட்டது - நுழைவு அனுமதி") : role === "warden" ? tr("Entry permitted", "நுழைவு அனுமதிக்கப்பட்டது") : tr("Review before confirming", "உறுதிப்படுத்தும் முன் சரிபார்க்கவும்")}
      back={() => go(registerVerified ? "unrecognized" : "scan")}
    />
    <div className="page-content">
      <div className="progress-line"><span className="done"><Check size={12} /></span><i className="done" /><span className="active">2</span><i /><span>3</span></div>
      <section className="identity-hero">
        <div className={`captured-photo ${photoRingClass}`}>
          {(capturedPhoto && (verificationMethod === "register" || role === "security" || role === "warden" || role === "supervisor" || role === "cso")) || activeStudent.photo ? (
            <img src={(capturedPhoto && (verificationMethod === "register" || role === "security" || role === "warden" || role === "supervisor" || role === "cso")) ? capturedPhoto : activeStudent.photo} alt={personName} className="captured-real-photo" />
          ) : (
            <CircleUserRound size={48} />
          )}
          <span>{tr("Captured at", "எடுக்கப்பட்ட நேரம்")} {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
        {photoCategoryLabel && (
          <div className={`photo-deviation-pill ${photoCategory}`}>
            {tr(photoCategoryLabel, photoCategoryLabel)}
          </div>
        )}
        <div className="verified-badge match-authorised-green">
          <ShieldCheck size={14} />
          {registerVerified
            ? tr("Authorised (Verified via Register No)", "அங்கீகரிக்கப்பட்டது (பதிவு எண் மூலம் சரிபார்க்கப்பட்டது)")
            : `${tr("Face Matched", "முகப் பொருத்தம்")} ${activeStudent.similarity}% · ${tr("Authorised", "அங்கீகரிக்கப்பட்டது")}`}
        </div>
        <h1>{personName}</h1>
        {staff ? (
          <p>{tr("Staff", "பணியாளர்")} · {fieldVisibility.institute && <span className={`inst-pill ${isTrichySRM ? "pill-trichy" : "pill-easwari"}`}>{institute}</span>}</p>
        ) : (
          <>
            <p>
              {[
                tr("Student", "மாணவர்"),
                fieldVisibility.year ? displayYear : "",
                fieldVisibility.batch ? `${tr("Batch", "தொகுதி")} ${displayBatch}` : "",
              ].filter(Boolean).join(" · ")}
            </p>
            {fieldVisibility.institute && (
              <p><span className={`inst-pill ${isTrichySRM ? "pill-trichy" : "pill-easwari"}`}>{institute}</span></p>
            )}
          </>
        )}
      </section>
      <section className="info-card">
        <div className="card-kicker">
          <img src="/srm-logo.png" alt="" className="kicker-emblem" />
          <IdCard size={15} />
          {institute.toUpperCase()} · {tr("VERIFIED PROFILE", "சரிபார்க்கப்பட்ட சுயவிவரம்")}
        </div>
        {staff ? (
          <dl>
            <div><dt>{tr("Name", "பெயர்")}</dt><dd>{staffMember.name}</dd></div>
            <div><dt>{tr("Employee ID", "பணியாளர் எண்")}</dt><dd>{staffMember.employeeId}</dd></div>
            <div><dt>{tr("Designation", "பதவி")}</dt><dd>{staffMember.designation}</dd></div>
            <div><dt>{tr("Department", "துறை")}</dt><dd>{staffMember.department}</dd></div>
            <div><dt>{tr("Institute", "நிறுவனம்")}</dt><dd>{staffMember.institute}</dd></div>
          </dl>
        ) : (
          <dl>
            {fieldVisibility.name && <div><dt>{tr("Name", "பெயர்")}</dt><dd>{activeStudent.name}</dd></div>}
            {fieldVisibility.registerNumber && <div><dt>{tr("Register Number", "பதிவு எண்")}</dt><dd>{activeStudent.registerNumber}</dd></div>}
            {fieldVisibility.class && <div><dt>{tr("Class", "வகுப்பு")}</dt><dd>{studentClass}</dd></div>}
            {(role === "security" || role === "supervisor" || role === "cso") ? (
              fieldVisibility.department && fieldVisibility.year ? (
                <div><dt>{tr("Year & Department", "ஆண்டு & துறை")}</dt><dd>{profileYear} · {activeStudent.department}</dd></div>
              ) : (
                <>
                  {fieldVisibility.department && <div><dt>{tr("Department", "துறை")}</dt><dd>{activeStudent.department}</dd></div>}
                  {fieldVisibility.year && <div><dt>{tr("Year", "ஆண்டு")}</dt><dd>{displayYear}</dd></div>}
                </>
              )
            ) : (
              <>
                {fieldVisibility.department && <div><dt>{tr("Department", "துறை")}</dt><dd>{activeStudent.department}</dd></div>}
                {fieldVisibility.year && <div><dt>{tr("Year", "ஆண்டு")}</dt><dd>{displayYear}</dd></div>}
              </>
            )}
            {fieldVisibility.batch && <div><dt>{tr("Batch", "தொகுதி")}</dt><dd>{displayBatch}</dd></div>}
            {fieldVisibility.institute && <div><dt>{tr("Institute", "நிறுவனம்")}</dt><dd>{activeStudent.institute}</dd></div>}
            {fieldVisibility.accommodationType && <div><dt>{tr("Accommodation Type", "தங்குமிட வகை")}</dt><dd>{activeStudent.accommodationType}</dd></div>}
            {activeStudent.accommodationType === "Hosteller" && (
              <>
                {fieldVisibility.hostelName && <div><dt>{tr("Hostel Name", "விடுதி பெயர்")}</dt><dd>{activeStudent.hostelName}</dd></div>}
                {fieldVisibility.roomNumber && <div><dt>{tr("Room Number", "அறை எண்")}</dt><dd>{activeStudent.roomNumber}</dd></div>}
                {fieldVisibility.location && activeStudent.residentialAddress && <div><dt>{tr("Location", "இடம்")}</dt><dd>{activeStudent.residentialAddress}</dd></div>}
              </>
            )}
            {(activeStudent.accommodationType === "Day Scholar" || isOwnVehicle) && (
              <>
                {fieldVisibility.transportationType && <div><dt>{tr("Mode of Transport", "போக்குவரத்து வகை")}</dt><dd>{modeOfTransport || (isOwnVehicle ? "Own Vehicle" : "Transport")}</dd></div>}
                {isOwnVehicle ? (
                  <>
                    {fieldVisibility.location && <div><dt>{tr("Location", "இடம்")}</dt><dd>{studentLocation}</dd></div>}
                  </>
                ) : (
                  <>
                    {fieldVisibility.location && activeStudent.residentialAddress && <div><dt>{tr("Location", "இடம்")}</dt><dd>{studentLocation}</dd></div>}
                    {fieldVisibility.boardingPoint && <div><dt>{tr("Boarding Point", "ஏறும் இடம்")}</dt><dd>{activeStudent.boardingPoint ?? "N/A"}</dd></div>}
                    {fieldVisibility.routeNumber && <div><dt>{tr("Route Number", "வழி எண்")}</dt><dd>{activeStudent.routeNumber ?? "N/A"}</dd></div>}
                  </>
                )}
              </>
            )}
          </dl>
        )}
      </section>
      {role !== "security" && role !== "cso" && (
        isTrichySRM ? (
          <section className="access-card allowed">
            <div><ShieldCheck size={21} /></div>
            <div>
              <span>{role === "warden" ? tr("RESIDENT IDENTITY", "தங்கும் மாணவர் அடையாளம்") : tr("CAMPUS IDENTITY", "வளாக அடையாளம்")}</span>
              <strong>{tr("Internal person recognized", "நிறுவன நபர் அடையாளம் காணப்பட்டார்")}</strong>
              <p>{tr(`Official student of ${institute}. Entry permitted at ${location}.`, `${institute} மாணவர். ${location} வழியாக நுழைவு அனுமதிக்கப்பட்டது.`)}</p>
            </div>
          </section>
        ) : (
          <section className="access-card allowed external-campus-card">
            <div><Building2 size={21} /></div>
            <div>
              <span>{tr("EXTERNAL SRM CAMPUS PERSON", "வெளி எஸ்.ஆர்.எம் வளாக நபர்")}</span>
              <strong>{institute}</strong>
              <p>{tr(`Enrolled student from sister institution. Inter-campus visitor access recorded for ${location}.`, `சகோதர நிறுவன மாணவர். ${location} இல் வளாகங்களுக்கு இடையிலான பார்வையாளர் அனுமதி பதிவு செய்யப்பட்டது.`)}</p>
            </div>
          </section>
        )
      )}
      {role === "security" ? (
        <>
          <div className="security-authorised-actions">
            <button
              type="button"
              className="btn btn-report-red"
              disabled={isRestricting || Boolean(restrictResult)}
              onClick={() => {
                if (isRestricting || restrictResult) return;
                setRestrictError("");
                setRestrictAuthExpired(false);
                setMisbehaveLocation(location);
                setConfirmMisbehaveOpen(true);
              }}
            >
              <ShieldAlert size={17} />
              {isRestricting
                ? tr("Submitting...", "பதியப்படுகிறது...")
                : restrictResult
                ? tr("Reported", "பதியப்பட்டது")
                : tr("Misbehave", "தவறான நடத்தை")}
            </button>
            <Button
              variant="secondary"
              onClick={() => go("scan")}
              icon={<ScanFace size={17} />}
            >
              {tr("Back to Scan", "மீண்டும் ஸ்கேன் செய்ய")}
            </Button>
          </div>
          <SecurityActionConfirmDialog
            open={confirmMisbehaveOpen}
            title={tr("Confirm Misbehave Report", "தவறான நடத்தை புகாரை உறுதி செய்")}
            message={tr(
              "Report this authorised person for Misbehaviour and notify CSO, Manager, and Campus Supervisor.",
              "இந்த நபரின் தவறான நடத்தையைப் பதிவு செய்து CSO, மேலாளர் மற்றும் வளாக மேற்பார்வையாளருக்குத் தெரிவிக்கவும்.",
            )}
            summaryTitle=""
            summaryDetail=""
            confirmLabel={tr("Confirm", "உறுதி செய்")}
            busy={isRestricting}
            errorText={restrictError}
            onReauthenticate={restrictAuthExpired ? onSessionExpired : undefined}
            locationOptions={defaultCampusLocations}
            locationValue={misbehaveLocation}
            onChangeLocation={setMisbehaveLocation}
            showVoiceComment
            commentValue={misbehaveComment}
            onChangeComment={setMisbehaveComment}
            showVoiceNote
            voiceNote={misbehaveVoiceNote}
            onChangeVoiceNote={setMisbehaveVoiceNote}
            showProofPhoto
            proofPhoto={misbehaveProofPhoto}
            onChangeProofPhoto={setMisbehaveProofPhoto}
            onCancel={() => {
              setRestrictError("");
              setRestrictAuthExpired(false);
              setConfirmMisbehaveOpen(false);
            }}
            onConfirm={async () => {
              if (isRestricting || restrictResult) return;
              setIsRestricting(true);
              setRestrictError("");
              setRestrictAuthExpired(false);
              try {
                const created = await submitSecurityReport({
                  classification: "AUTHORISED",
                  register_number: staff ? staffMember.employeeId : activeStudent.registerNumber,
                  location_block: misbehaveLocation || location,
                  comments: misbehaveComment.trim(),
                  proof_photo: misbehaveProofPhoto || undefined,
                  scan_photo: capturedPhoto || student.photo || undefined,
                  voice_note: misbehaveVoiceNote || undefined,
                  notify_cso: true,
                  client_submission_id: restrictSubmissionId,
                });
                setConfirmMisbehaveOpen(false);
                setRestrictResult(created);
              } catch (err: any) {
                const isAuthErr = err?.status === 401;
                setRestrictAuthExpired(isAuthErr);
                setRestrictError(
                  isAuthErr
                    ? tr(
                        "Your session expired or was signed out on this device. Please sign in again to submit this report.",
                        "உங்கள் அமர்வு காலாவதியானது அல்லது வெளியேற்றப்பட்டது. புகாரைச் சமர்ப்பிக்க மீண்டும் உள்நுழையவும்.",
                      )
                    : err?.message || tr("Failed to submit misbehave report.", "தவறான நடத்தை பதிவு தோல்வியடைந்தது."),
                );
              } finally {
                setIsRestricting(false);
              }
            }}
          />
          {restrictError && (
            <div className="report-error-banner" style={{ marginTop: 10 }}>
              <AlertTriangle size={15} />
              <span>{restrictError}</span>
            </div>
          )}
        </>
      ) : (role === "cso" || role === "supervisor") ? (
        <>
          <div className="security-authorised-actions">
            <button
              type="button"
              className="btn btn-report-red"
              onClick={() => setActionReportOpen(true)}
            >
              <ShieldAlert size={17} />
              {tr("Misbehave", "தவறான நடத்தை")}
            </button>
            <Button
              variant="secondary"
              onClick={() => go("scan")}
              icon={<ScanFace size={17} />}
            >
              {tr("Back to Scan", "மீண்டும் ஸ்கேன் செய்ய")}
            </Button>
          </div>
          <ActionReportModal
            isOpen={actionReportOpen}
            onClose={() => setActionReportOpen(false)}
            role={role}
            initialClassification="AUTHORISED"
            initialPersonName={personName}
            initialRegisterNumber={staff ? staffMember.employeeId : activeStudent.registerNumber}
            initialMobileNumber={staff ? "" : (activeStudent.phoneNumber || activeStudent.contactNumber || "")}
            defaultLocation={location}
            capturedPhoto={capturedPhoto}
            onSubmitted={(created) => {
              onAddAuditLog?.(buildActionReportAuditLog(created, role));
              setActionReportOpen(false);
              setRestrictResult(created);
            }}
          />
        </>
      ) : (
        <Button onClick={() => go("success")} icon={<Check size={17} />}>{tr("Confirm", "உறுதி செய்")}</Button>
      )}
    </div>
  </>;
}

function UnrecognizedResult({
  go,
  verifyRegister,
  role,
  capturedPhoto,
  biometricScores,
  lowMatchCandidate,
  onRecordEvent,
  onAddAuditLog,
  onSessionExpired,
}: {
  go: (screen: Screen) => void;
  verifyRegister: (registerNumber: string) => boolean | Promise<boolean>;
  role: "security" | "warden" | "staff" | "supervisor" | "cso";
  capturedPhoto: string | null;
  biometricScores: Record<string, number> | null;
  lowMatchCandidate?: LowMatchScanCandidate | null;
  onRecordEvent?: (
    photo: string | null,
    notes?: string,
    phoneNumber?: string,
    fullName?: string,
    purpose?: string,
    voiceNote?: string | null,
    proofPhoto?: string | null,
  ) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
  onSessionExpired?: () => void;
}) {
  const { tr } = useLanguage();
  const [registerNumber, setRegisterNumber] = useState("");
  const [registerInputError, setRegisterInputError] = useState("");
  const [verifyingRegister, setVerifyingRegister] = useState(false);
  const [notVerified, setNotVerified] = useState(false);
  const [failedRegisterNo, setFailedRegisterNo] = useState("");
  const [recordedSuccess, setRecordedSuccess] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [restrictName, setRestrictName] = useState("");
  const [restrictMobile, setRestrictMobile] = useState("");
  const [unauthComment, setUnauthComment] = useState("");
  const [unauthVoiceNote, setUnauthVoiceNote] = useState<string | null>(null);
  const [unauthProofPhoto, setUnauthProofPhoto] = useState<string | null>(null);
  const [restrictError, setRestrictError] = useState("");
  const [pendingConfirmUnauthorized, setPendingConfirmUnauthorized] = useState(false);
  const [confirmMisbehaveOpen, setConfirmMisbehaveOpen] = useState(false);
  const [misbehaveLocation, setMisbehaveLocation] = useState(role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : role === "warden" ? "Bharathi Hostel" : "Main Gate");
  const [misbehaveComment, setMisbehaveComment] = useState("");
  const [misbehaveVoiceNote, setMisbehaveVoiceNote] = useState<string | null>(null);
  const [misbehaveProofPhoto, setMisbehaveProofPhoto] = useState<string | null>(null);
  const [isSubmittingMisbehave, setIsSubmittingMisbehave] = useState(false);
  const [misbehaveError, setMisbehaveError] = useState("");
  const [misbehaveAuthExpired, setMisbehaveAuthExpired] = useState(false);
  const [misbehaveResult, setMisbehaveResult] = useState<SecurityReport | null>(null);
  const [misbehaveSubmissionId] = useState(generateClientSubmissionId);
  const [actionReportOpen, setActionReportOpen] = useState(false);

  const maxSimilarityScore = biometricScores
    ? Object.values(biometricScores).reduce((max, val) => {
        const num = Number(val);
        return !Number.isNaN(num) && num > max ? num : max;
      }, 0)
    : 0;
  const bestSimilarityPct = lowMatchCandidate
    ? Math.max(0, Math.round(lowMatchCandidate.similarity))
    : Math.max(0, Math.round(maxSimilarityScore));
  const showRegisterVerification =
    Boolean(lowMatchCandidate?.verificationRequired) &&
    bestSimilarityPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
    bestSimilarityPct < FACE_MATCH_AUTH_THRESHOLD;

  const verify = async () => {
    const trimmed = registerNumber.trim();
    if (!trimmed) {
      setRegisterInputError(tr("Please enter Register No for verification.", "சரிபார்ப்புக்காக பதிவு எண்ணை உள்ளிடவும்."));
      return;
    }
    setRegisterInputError("");
    setVerifyingRegister(true);
    try {
      const success = await verifyRegister(trimmed);
      if (success) {
        return;
      }
      setFailedRegisterNo(trimmed.toUpperCase());
      setNotVerified(true);
    } finally {
      setVerifyingRegister(false);
    }
  };

  const handleMarkUnauthorized = () => {
    if (role === "security" || role === "warden") {
      setIsRecording(true);
      const loc = role === "warden" ? "Bharathi Hostel" : "Main Gate";
      const user = role === "warden" ? "Warden" : "Security Officer";
      const defaultNotes =
        unauthComment.trim() ||
        (failedRegisterNo
          ? `Face match ${bestSimilarityPct}%. Entered Register No "${failedRegisterNo}" did not match database. Marked Unauthorized by ${user} at ${loc}.`
          : `Face match ${bestSimilarityPct}%. Identity could not be verified by ${user} at ${loc}.`);

      if (onRecordEvent) {
        onRecordEvent(
          capturedPhoto,
          defaultNotes,
          restrictMobile.trim() || undefined,
          restrictName.trim() || "External Visitor",
          undefined,
          unauthVoiceNote || undefined,
          unauthProofPhoto || undefined,
        );
      }
      setIsRecording(false);
      setRecordedSuccess(true);
    } else {
      go("unauthorised");
    }
  };

  if (misbehaveResult) {
    return <MisbehaveForwardedView report={misbehaveResult} go={go} role={role} />;
  }

  if (recordedSuccess) {
    return (
      <div className="success-page">
        <div className="success-symbol warning-symbol">
          <ShieldAlert size={38} />
        </div>
        <Status tone="amber">{tr("CSO & SUPERVISOR NOTIFIED", "CSO & மேற்பார்வையாளருக்குத் தெரிவிக்கப்பட்டது")}</Status>
        <h1>{tr("Unauthorized Event Recorded", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது")}</h1>
        <p>{tr("Chief Security Officer (CSO) and Campus Supervisor have been notified.", "தலைமைப் பாதுகாப்பு அதிகாரி (CSO) மற்றும் வளாக மேற்பார்வையாளருக்கு தகவல் அனுப்பப்பட்டது.")}</p>
        {unauthVoiceNote && (
          <div className="misbehave-receipt-audio">
            <span>{tr("Shared Voice Note", "பகிரப்பட்ட குரல் குறிப்பு")}</span>
            <audio controls preload="metadata" src={unauthVoiceNote} className="voice-note-audio-player" />
          </div>
        )}
        <Button onClick={() => { setRecordedSuccess(false); go("scan"); }}>
          {tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}
        </Button>
        <Button variant="secondary" onClick={() => { setRecordedSuccess(false); go("home"); }}>
          {tr("Return home", "முகப்புக்குத் திரும்பு")}
        </Button>
      </div>
    );
  }

  return <>
    <TopBar
      title={showRegisterVerification ? tr("Verification Required", "சரிபார்ப்பு தேவை") : tr("Unauthorised / Face Not Matched", "அனுமதியற்றவர் / முகம் பொருந்தவில்லை")}
      back={() => go("scan")}
    />
    <div className="page-content">
      <div className="unrecognized-hero">
        <div className="captured-photo unknown-capture photo-ring-unauthorised">
          {capturedPhoto ? (
            <img src={capturedPhoto} alt="Captured Person" className="captured-real-photo" />
          ) : (
            <CircleUserRound size={46} />
          )}
          <span>{tr("Captured at", "எடுக்கப்பட்ட இடம்")} {role === "warden" ? "Bharathi Hostel" : role === "supervisor" ? "Main Campus" : "Main Gate"}</span>
        </div>
        {!showRegisterVerification && (
          <Status tone="red">{tr("UNAUTHORISED · ENTRY DENIED", "அனுமதியற்றவர் · நுழைவு மறுக்கப்பட்டது")}</Status>
        )}
        <h1>
          {showRegisterVerification && !notVerified
            ? tr("Verification Required", "சரிபார்ப்பு தேவை")
            : tr("Unauthorised / Face Not Matched", "அனுமதியற்றவர் / முகம் பொருந்தவில்லை")}
        </h1>
      </div>

      {showRegisterVerification && (
        <form className="register-verify-card" onSubmit={(event) => { event.preventDefault(); void verify(); }}>
          <label className="field">
            <span>{tr("Enter Register No for Verification", "சரிபார்ப்புக்காக பதிவு எண்ணை உள்ளிடவும்")}</span>
            <input
              id="register-verification-input"
              type="text"
              autoCapitalize="characters"
              value={registerNumber}
              onChange={(e) => {
                setRegisterNumber(e.target.value);
                if (registerInputError) setRegisterInputError("");
                if (notVerified) setNotVerified(false);
              }}
              placeholder={tr("Enter Register No for Verification", "சரிபார்ப்புக்காக பதிவு எண்ணை உள்ளிடவும்")}
            />
            {registerInputError && <small className="field-error">{registerInputError}</small>}
          </label>
          <Button type="submit" disabled={verifyingRegister} icon={<IdCard size={17} />}>
            {verifyingRegister ? tr("Verifying Register No...", "பதிவு எண் சரிபார்க்கப்படுகிறது...") : tr("Verify Register No", "பதிவு எண்ணைச் சரிபார்")}
          </Button>
        </form>
      )}

      {!showRegisterVerification && (
        <div style={{ marginBottom: 14 }}>
          <Button variant="secondary" onClick={() => go("scan")} icon={<ScanFace size={17} />}>
            {tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}
          </Button>
        </div>
      )}

      {notVerified && (
        <section className="unverified-card" role="alert">
          <div><ShieldAlert size={21} /></div>
          <div style={{ flex: 1 }}>
            <span>{tr("UNAUTHORISED · DO NOT ALLOW ENTRY", "அனுமதியற்றவர் · நுழைவை அனுமதிக்க வேண்டாம்")}</span>
            <strong>{tr("Register No does not match — Marked as Unauthorised", "பதிவு எண் பொருந்தவில்லை — அனுமதியற்றவராகக் குறிக்கப்பட்டது")}</strong>
            <p>
              {tr(
                `Register No "${failedRegisterNo}" did not match any active record in the database. Entry is not allowed.`,
                `"${failedRegisterNo}" என்ற பதிவு எண் தரவுத்தளத்தில் உள்ள எந்தச் செயலில் உள்ள பதிவுடனும் பொருந்தவில்லை. நுழைவு அனுமதிக்கப்படாது.`,
              )}
            </p>
            <div className="unverified-actions-row">
              {(role === "security" || role === "cso" || role === "supervisor") && (
                <button
                  type="button"
                  className="btn btn-report-red"
                  onClick={() => {
                    if (role === "cso" || role === "supervisor") {
                      setActionReportOpen(true);
                    } else {
                      setMisbehaveError("");
                      setMisbehaveAuthExpired(false);
                      setConfirmMisbehaveOpen(true);
                    }
                  }}
                >
                  <ShieldAlert size={16} />
                  {tr("Report Misbehave", "தவறான நடத்தை புகார்")}
                </button>
              )}
              <Button variant="secondary" onClick={() => go("scan")} icon={<ScanFace size={16} />}>
                {tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}
              </Button>
            </div>
          </div>
        </section>
      )}

      <div className="unauthorized-action">
        <p>{tr("Unable to verify identity? Mark as Unauthorised (do not allow entry).", "அடையாளத்தைச் சரிபார்க்க முடியவில்லையா? அனுமதியற்றவர் எனக் குறிக்கவும் (நுழைவை அனுமதிக்க வேண்டாம்).")}</p>
        {role === "security" ? (
          <>
            <div className="report-fields-stack" style={{ textAlign: "left", marginBottom: 4 }}>
              <label className="field">
                <span>{tr("Voice / Text Comment", "குரல் / உரை கருத்து")}</span>
                <VoiceCommentField
                  fieldId="unrecognized-voice-comment"
                  value={unauthComment}
                  onChangeValue={setUnauthComment}
                  rows={2}
                  placeholder={tr("Speak or type security observation (English or தமிழ்)...", "பாதுகாப்புக் கருத்தைப் பேசவும் அல்லது தட்டச்சு செய்யவும்...")}
                />
              </label>
              <VoiceNoteRecorder
                value={unauthVoiceNote}
                onChangeValue={setUnauthVoiceNote}
                disabled={isRecording}
              />
              <ProofPhotoPicker photo={unauthProofPhoto} onChangePhoto={setUnauthProofPhoto} />
            </div>
            {restrictError && (
              <div className="report-error-banner" style={{ textAlign: "left" }}>
                <AlertTriangle size={15} />
                <span>{restrictError}</span>
              </div>
            )}
            <div className="security-decision-actions">
              <Button
                variant="danger"
                onClick={() => setPendingConfirmUnauthorized(true)}
                disabled={isRecording}
                icon={<ShieldAlert size={17} />}
              >
                {isRecording ? tr("Recording...", "பதிவு செய்யப்படுகிறது...") : tr("Unauthorized", "அனுமதியற்றவர்")}
              </Button>
            </div>
            <SecurityActionConfirmDialog
              open={pendingConfirmUnauthorized}
              title={tr("Confirm Unauthorized", "அனுமதியற்றவர் என்பதை உறுதி செய்")}
              message={tr(
                "Are you sure you want to mark this person as Unauthorized and notify the CSO?",
                "இந்த நபரை அனுமதியற்றவர் எனப் பதிவு செய்து CSO-க்குத் தெரிவிக்க விரும்புகிறீர்களா?",
              )}
              summaryTitle={tr("External Visitor", "வெளி பார்வையாளர்")}
              summaryDetail="Main Gate"
              confirmLabel={tr("Confirm", "உறுதி செய்")}
              busy={isRecording}
              onCancel={() => setPendingConfirmUnauthorized(false)}
              onConfirm={() => {
                setPendingConfirmUnauthorized(false);
                handleMarkUnauthorized();
              }}
            />
            <SecurityActionConfirmDialog
              open={confirmMisbehaveOpen}
              title={tr("Confirm Misbehave Report", "தவறான நடத்தை புகாரை உறுதி செய்")}
              message={tr(
                "Report this unverified person as Unauthorised / Misbehave and notify CSO, Manager, and Campus Supervisor.",
                "சரிபார்க்கப்படாத இந்த நபரை தவறான நடத்தை எனப் பதிவு செய்து CSO, மேலாளர் மற்றும் வளாக மேற்பார்வையாளருக்குத் தெரிவிக்கவும்.",
              )}
              summaryTitle={restrictName.trim() || tr("External Visitor", "வெளி பார்வையாளர்")}
              summaryDetail={failedRegisterNo ? `${tr("Entered Register No", "உள்ளிடப்பட்ட பதிவு எண்")}: ${failedRegisterNo}` : tr("Verification Required", "சரிபார்ப்பு தேவை")}
              confirmLabel={tr("Confirm", "உறுதி செய்")}
              busy={isSubmittingMisbehave}
              errorText={misbehaveError}
              onReauthenticate={misbehaveAuthExpired ? onSessionExpired : undefined}
              locationOptions={defaultCampusLocations}
              locationValue={misbehaveLocation}
              onChangeLocation={setMisbehaveLocation}
              showVoiceComment
              commentValue={misbehaveComment}
              onChangeComment={setMisbehaveComment}
              showVoiceNote
              voiceNote={misbehaveVoiceNote}
              onChangeVoiceNote={setMisbehaveVoiceNote}
              showProofPhoto
              proofPhoto={misbehaveProofPhoto}
              onChangeProofPhoto={setMisbehaveProofPhoto}
              onCancel={() => {
                setMisbehaveError("");
                setMisbehaveAuthExpired(false);
                setConfirmMisbehaveOpen(false);
              }}
              onConfirm={async () => {
                if (isSubmittingMisbehave) return;
                setIsSubmittingMisbehave(true);
                setMisbehaveError("");
                setMisbehaveAuthExpired(false);
                try {
                  const defaultObs = failedRegisterNo
                    ? `Face match ${bestSimilarityPct}%. Register No "${failedRegisterNo}" did not match database.`
                    : `Face match ${bestSimilarityPct}%. Verification failed.`;
                  const created = await submitSecurityReport({
                    classification: "UNAUTHORISED",
                    person_name: restrictName.trim() || "External Visitor",
                    mobile_number: restrictMobile.trim() || undefined,
                    register_number: failedRegisterNo || undefined,
                    location_block: misbehaveLocation || "Main Gate",
                    comments: misbehaveComment.trim() || defaultObs,
                    proof_photo: misbehaveProofPhoto || undefined,
                    scan_photo: capturedPhoto || undefined,
                    voice_note: misbehaveVoiceNote || undefined,
                    notify_cso: true,
                    client_submission_id: misbehaveSubmissionId,
                  });
                  setConfirmMisbehaveOpen(false);
                  setMisbehaveResult(created);
                } catch (err: any) {
                  const isAuthErr = err?.status === 401;
                  setMisbehaveAuthExpired(isAuthErr);
                  setMisbehaveError(
                    isAuthErr
                      ? tr(
                          "Your session expired or was signed out on this device. Please sign in again to submit this report.",
                          "உங்கள் அமர்வு காலாவதியானது. புகாரைச் சமர்ப்பிக்க மீண்டும் உள்நுழையவும்.",
                        )
                      : err?.message || tr("Failed to submit misbehave report.", "தவறான நடத்தை பதிவு தோல்வியடைந்தது."),
                  );
                } finally {
                  setIsSubmittingMisbehave(false);
                }
              }}
            />
          </>
        ) : (role === "cso" || role === "supervisor") ? (
          <>
            <div className="security-decision-actions">
              <Button
                variant="danger"
                onClick={handleMarkUnauthorized}
                disabled={isRecording}
                icon={<ShieldAlert size={17} />}
              >
                {isRecording
                  ? tr("Recording...", "பதிவு செய்யப்படுகிறது...")
                  : role === "supervisor"
                  ? tr("Unauthorized", "அனுமதியற்றவர்")
                  : tr("Unauthorise", "அனுமதியற்றவர் எனக் குறி")}
              </Button>
            </div>
            <ActionReportModal
              isOpen={actionReportOpen}
              onClose={() => setActionReportOpen(false)}
              role={role}
              initialClassification="UNAUTHORISED"
              initialPersonName={restrictName.trim() || "External Visitor"}
              initialRegisterNumber={failedRegisterNo || ""}
              initialMobileNumber={restrictMobile.trim()}
              defaultLocation={misbehaveLocation}
              capturedPhoto={capturedPhoto}
              onSubmitted={(created) => {
                onAddAuditLog?.(buildActionReportAuditLog(created, role));
                setActionReportOpen(false);
                setMisbehaveResult(created);
              }}
            />
          </>
        ) : (
          <Button
            variant="danger"
            onClick={handleMarkUnauthorized}
            disabled={isRecording}
            icon={<ShieldAlert size={17} />}
          >
            {isRecording ? tr("Recording...", "பதிவு செய்யப்படுகிறது...") : tr("Unauthorise", "அனுமதியற்றவர் எனக் குறி")}
          </Button>
        )}
      </div>
    </div>
  </>;
}

function Field({ label, placeholder, value, type = "text", children }: { label: string; placeholder?: string; value?: string; type?: string; children?: ReactNode }) {
  return <label className="field"><span>{label}</span>{children || <input type={type} placeholder={placeholder} defaultValue={value} />}</label>;
}

function isValidPhoneNumber(phone: string): boolean {
  const trimmed = phone.trim();
  if (!trimmed) return false;
  const cleaned = trimmed.replace(/[\s\-()]/g, "");
  const indianRegex = /^(\+91|91|0)?[6-9]\d{9}$/;
  const intlRegex = /^\+[1-9]\d{6,14}$/;
  const genericRegex = /^\d{10,15}$/;
  return indianRegex.test(cleaned) || intlRegex.test(cleaned) || genericRegex.test(cleaned);
}

function UnauthorizedForm({
  go,
  role,
  capturedPhoto,
  onRecordEvent,
}: {
  go: (screen: Screen) => void;
  role: "security" | "warden" | "staff" | "supervisor" | "cso";
  capturedPhoto: string | null;
  onRecordEvent?: (
    photo: string | null,
    notes?: string,
    phoneNumber?: string,
    fullName?: string,
    purpose?: string,
    voiceNote?: string | null,
    proofPhoto?: string | null,
  ) => void;
}) {
  const { tr } = useLanguage();
  const [submitted, setSubmitted] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [purposeOfVisit, setPurposeOfVisit] = useState("");
  const [notes, setNotes] = useState("");
  const [unauthVoiceNote, setUnauthVoiceNote] = useState<string | null>(null);
  const [unauthProofPhoto, setUnauthProofPhoto] = useState<string | null>(null);

  const handleSubmit = () => {
    const trimmedPhone = phoneNumber.trim();
    if (trimmedPhone && !isValidPhoneNumber(trimmedPhone)) {
      setPhoneError(
        tr(
          "Please enter a valid phone number (e.g. +91 9876543210 or 9876543210).",
          "சரியான தொலைபேசி எண்ணை உள்ளிடவும் (எ.கா. +91 9876543210 அல்லது 9876543210)."
        )
      );
      return;
    }
    setPhoneError("");
    if (onRecordEvent) {
      onRecordEvent(
        capturedPhoto,
        notes.trim() || undefined,
        trimmedPhone || undefined,
        fullName.trim() || undefined,
        purposeOfVisit.trim() || undefined,
        unauthVoiceNote || undefined,
        unauthProofPhoto || undefined,
      );
    }
    setSubmitted(true);
  };

  if (submitted) return (
    <div className="success-page">
      <div className="success-symbol warning-symbol"><ShieldAlert size={38} /></div>
      <Status tone="amber">{(role === "supervisor" || role === "cso") ? tr("UNAUTHORIZED EVENT LOGGED", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது") : tr("CSO NOTIFIED", "CSO-க்குத் தெரிவிக்கப்பட்டது")}</Status>
      <h1>{tr("Unauthorized event recorded", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது")}</h1>
      <p>{(role === "supervisor" || role === "cso") ? tr("The captured image, location, time, contact number, and officer notes were saved directly to the campus audit log.", "பதிவு செய்யப்பட்ட படம், இடம், நேரம், தொடர்பு எண் மற்றும் அதிகாரி குறிப்புகள் வளாக தணிக்கைப் பதிவில் நேரடியாகச் சேமிக்கப்பட்டன.") : tr("The captured image, location, time, contact number, and officer notes were sent to the CSO.", "பதிவு செய்யப்பட்ட படம், இடம், நேரம், தொடர்பு எண் மற்றும் குறிப்புகள் CSO-க்கு அனுப்பப்பட்டன.")}</p>
      {unauthVoiceNote && (
        <div className="misbehave-receipt-audio">
          <span>{tr("Shared Voice Note", "பகிரப்பட்ட குரல் குறிப்பு")}</span>
          <audio controls preload="metadata" src={unauthVoiceNote} className="voice-note-audio-player" />
        </div>
      )}
      <Button onClick={() => go("scan")}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button>
      <Button variant="secondary" onClick={() => go("home")}>{tr("Return home", "முகப்புக்குத் திரும்பு")}</Button>
    </div>
  );
  return <>
    <TopBar title={tr("Unauthorized person", "அனுமதியற்ற நபர்")} subtitle={tr("Record security event", "பாதுகாப்பு நிகழ்வைப் பதிவு செய்க")} back={() => go("unrecognized")} />
    <div className="page-content form-page">
      {capturedPhoto && (
        <div className="unauthorized-capture-preview">
          <img src={capturedPhoto} alt="Captured Unauthorized Person" className="unauthorized-captured-img photo-ring-unauthorised" />
          <div className="unauthorized-meta">
            <Status tone="red">{tr("Unauthorised Attempt", "அனுமதியற்ற முயற்சி")}</Status>
            <span>{tr("Live Camera Snapshot", "நேரலை கேமரா படம்")}</span>
          </div>
        </div>
      )}
      <Status tone="amber">{(role === "supervisor" || role === "cso") ? tr("RECORDING IN AUDIT LOG", "தணிக்கைப் பதிவில் சேமிக்கப்படுகிறது") : tr("CSO WILL BE NOTIFIED", "CSO-க்குத் தெரிவிக்கப்படும்")}</Status>
      <div className="form-intro"><h1>{tr("Record event details", "நிகழ்வு விவரங்களைப் பதிவு செய்க")}</h1><p>{(role === "supervisor" || role === "cso") ? tr("Review the captured event before recording in the campus audit log.", "வளாக தணிக்கைப் பதிவில் சேமிக்கும் முன் நிகழ்வைச் சரிபார்க்கவும்.") : tr("Review the captured event before notifying the CSO.", "CSO-க்குத் தெரிவிக்கும் முன் நிகழ்வைச் சரிபார்க்கவும்.")}</p></div>
      <div className="form-stack">
        <label className="field">
          <span>{tr("Full Name", "முழுப் பெயர்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-fullname-${role}`}
            as="input"
            value={fullName}
            onChangeValue={setFullName}
            placeholder={tr("Enter name if available", "பெயர் தெரிந்தால் உள்ளிடவும்")}
          />
        </label>
        <label className="field">
          <span>{tr("Phone Number", "தொலைபேசி எண்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-phone-${role}`}
            as="input"
            inputType="tel"
            value={phoneNumber}
            onChangeValue={(val) => {
              setPhoneNumber(val);
              if (phoneError) setPhoneError("");
            }}
            placeholder={tr("Enter phone number", "தொலைபேசி எண்ணை உள்ளிடவும்")}
          />
          {phoneError && <small className="field-error" style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block" }}>{phoneError}</small>}
        </label>
        <label className="field">
          <span>{tr("Purpose of Visit", "வருகைக்கான நோக்கம்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-purpose-${role}`}
            as="input"
            value={purposeOfVisit}
            onChangeValue={setPurposeOfVisit}
            placeholder={tr("Enter purpose of visit", "வருகைக்கான நோக்கத்தை உள்ளிடவும்")}
          />
        </label>
        <label className="field">
          <span>{role === "cso" ? "CSO notes" : role === "warden" ? tr("Warden notes", "காப்பாளர் குறிப்புகள்") : role === "staff" ? "Staff notes" : role === "supervisor" ? tr("Supervisor notes", "மேற்பார்வையாளர் குறிப்புகள்") : tr("Security notes", "பாதுகாப்பு குறிப்புகள்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-notes-${role}`}
            as="input"
            value={notes}
            onChangeValue={setNotes}
            placeholder={tr("Optional operational notes", "விருப்ப செயல்பாட்டு குறிப்புகள்")}
          />
        </label>
        {(role === "security" || role === "supervisor") && (
          <VoiceNoteRecorder
            value={unauthVoiceNote}
            onChangeValue={setUnauthVoiceNote}
          />
        )}
        <ProofPhotoPicker photo={unauthProofPhoto} onChangePhoto={setUnauthProofPhoto} />
      </div>
      <Button onClick={handleSubmit} icon={<ShieldAlert size={17} />}>{tr("Submit", "சமர்ப்பி")}</Button>
    </div>
  </>;
}

function Success({ go, role, session }: { go: (screen: Screen) => void; role: "security" | "warden" | "staff" | "supervisor" | "cso"; session?: StoredSession | null }) {
  const { tr } = useLanguage();
  const location = role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate";
  const now = new Date();
  const recordedTime = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true });
  const confirmedBy = session?.fullName?.trim() || roleMeta[role].name;
  const refCode = `ENT-${now.getFullYear()}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
  return <div className="success-page">
    <div className="success-symbol"><Check size={39} /></div><Status tone="green">{tr("ENTRY RECORDED", "நுழைவு பதிவு செய்யப்பட்டது")}</Status>
    <h1>{tr(`Person entered ${location}`, `${location} வழியாக நபர் நுழைந்தார்`)}</h1><p>{tr("The identity, access decision, officer confirmation, and time have been added to the audit log.", "அடையாளம், அனுமதி முடிவு, அதிகாரி உறுதிப்படுத்தல் மற்றும் நேரம் தணிக்கைப் பதிவில் சேர்க்கப்பட்டன.")}</p>
    <section className="success-receipt"><div><span>{tr("Recorded at", "பதிவு நேரம்")}</span><strong>{`${recordedTime} · ${tr("Today", "இன்று")}`}</strong></div><div><span>{tr("Location", "இடம்")}</span><strong>{location}</strong></div><div><span>{tr("Confirmed by", "உறுதி செய்தவர்")}</span><strong>{confirmedBy}</strong></div><div><span>{tr("Log reference", "பதிவு எண்")}</span><strong>{refCode}</strong></div></section>
    <Button onClick={() => go("scan")} icon={<ScanFace size={17} />}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button><Button variant="secondary" onClick={() => go("home")}>{tr("Return to dashboard", "முகப்புக்குத் திரும்பு")}</Button>
  </div>;
}

type VisitorPassStatus = "Active" | "Expiring Soon" | "Cancelled" | "Revoked";
type VisitorPassFilters = {
  query: string;
  status: "All statuses" | VisitorPassStatus;
  eventDate: string;
};
type VisitorPass = {
  visitorName: string;
  studentNo?: string;
  passNumber: string;
  photo: string;
  eventName: string;
  purpose: string;
  eventDate: string;
  fromDate?: string;
  toDate?: string;
  areas: string[];
  phone: string;
  coordinatorName: string;
  coordinatorNumber: string;
  createdAt: string;
  status: VisitorPassStatus;
  supervisor: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelledByNumber?: string;
  cancellationReason?: string;
  entryType?: "student" | "visitor";
};

const configuredVisitorAreas = ["Main Block", "Administrative Block", "Academic Block", "Library", "Laboratory Block", "Auditorium", "Sports Complex"];
const mockCreatedAt = (hour: string) => `${new Date().toISOString().slice(0, 10)}T${hour}:00`;
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (days: number, hour: string) => { const d = new Date(); d.setDate(d.getDate() - days); return `${d.toISOString().slice(0, 10)}T${hour}:00`; };
const daysFromToday = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
const initialVisitorPasses: VisitorPass[] = [];

const blankVisitorPass: VisitorPass = { visitorName: "", passNumber: "", photo: "", eventName: "", purpose: "", eventDate: today, areas: [], phone: "", coordinatorName: "", coordinatorNumber: "", createdAt: new Date().toISOString(), status: "Active", supervisor: "" };

const passTone = (status: VisitorPassStatus) => status === "Active" ? "green" : (status === "Cancelled" || status === "Revoked") ? "red" : "amber";
const displayPassTime = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const displayVisitDate = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { dateStyle: "medium" });

function nextVisitorPassNumber(passes: VisitorPass[]) {
  const highestSequence = passes.reduce((highest, pass) => {
    const sequence = Number(pass.passNumber.replace(/\D/g, ""));
    return Number.isFinite(sequence) ? Math.max(highest, sequence) : highest;
  }, 0);
  return `VP${String(highestSequence + 1).padStart(5, "0")}`;
}

function AccessSupervisorHome({ go, todayCount }: { go: (screen: Screen) => void; todayCount: number }) {
  const meta = roleMeta["access-supervisor"];
  return <>
    <TopBar title={DEFAULT_INSTITUTION} subtitle="Access Supervisor Portal" collegeBrand />
    <div className="page-content access-home">
      <section className="profile-head">
        <button className="profile-avatar" onClick={() => go("profile")} aria-label="Open profile">{meta.initials}</button>
        <div><h1>{meta.name}</h1><p><MapPin size={12} />{meta.scope}</p></div>
      </section>
      <section className="visitor-summary"><div><span>TODAY&apos;S VISITOR PASSES</span><strong>{todayCount}</strong><p>Issued by you</p></div><div className="round-icon"><TicketCheck size={27} /></div></section>
      <div className="section-heading compact"><div><h2>Campus Operations</h2></div></div>
      <div className="admin-list access-module-list">
        <button onClick={() => go("visitor-pass")}><span><TicketCheck size={21} /></span><div><strong>Visitor Pass Action</strong></div><ChevronRight size={18} /></button>
      </div>
    </div>
  </>;
}

type VisitorPassDraft = Omit<VisitorPass, "passNumber" | "createdAt" | "status" | "supervisor">;

type EventDetails = {
  eventName: string;
  purpose: string;
  fromDate: string;
  toDate: string;
  venue: string;
  coordinatorName: string;
  coordinatorNumber: string;
};

const blankEventDetails: EventDetails = { eventName: "", purpose: "", fromDate: "", toDate: "", venue: "", coordinatorName: "", coordinatorNumber: "" };
const eventPurposes = ["Student Event", "Academic Event", "Workshop", "Seminar", "Conference", "Competition"];

function validateEventDetails(details: EventDetails) {
  const errors: Record<string, string> = {};
  const coordinatorDigits = details.coordinatorNumber.replace(/\D/g, "");
  if (!details.eventName.trim()) errors.eventName = "Event name is required.";
  if (!details.purpose.trim()) errors.purpose = "Purpose is required.";
  if (!details.fromDate) errors.fromDate = "From date is required.";
  if (!details.toDate) errors.toDate = "To date is required.";
  else if (details.fromDate && details.toDate < details.fromDate) errors.toDate = "To date cannot be earlier than from date.";
  if (!details.venue) errors.venue = "Venue is required.";
  if (!details.coordinatorName.trim()) errors.coordinatorName = "Coordinator name is required.";
  if (!details.coordinatorNumber.trim()) errors.coordinatorNumber = "Coordinator number is required.";
  else if (coordinatorDigits.length < 10 || coordinatorDigits.length > 15) errors.coordinatorNumber = "Enter a valid 10–15 digit phone number.";
  return errors;
}

function EventDetailsFields({ details, setDetails, errors }: { details: EventDetails; setDetails: (details: EventDetails) => void; errors: Record<string, string> }) {
  const update = (key: keyof EventDetails, value: string) => setDetails({ ...details, [key]: value });
  return <div className="event-fields">
    <label className="field"><span>Event Name *</span><input className={errors.eventName ? "invalid" : ""} value={details.eventName} onChange={event => update("eventName", event.target.value)} placeholder="Enter event name" />{errors.eventName && <small className="field-error">{errors.eventName}</small>}</label>
    <label className="field"><span>Purpose *</span><input className={errors.purpose ? "invalid" : ""} list="bulk-event-purpose-options" value={details.purpose} onChange={event => update("purpose", event.target.value)} placeholder="Type or select event purpose" /><datalist id="bulk-event-purpose-options">{eventPurposes.map(item => <option key={item} value={item} />)}</datalist>{errors.purpose && <small className="field-error">{errors.purpose}</small>}</label>
    <label className="field"><span>From Date *</span><input className={errors.fromDate ? "invalid" : ""} type="date" value={details.fromDate} onChange={event => update("fromDate", event.target.value)} />{errors.fromDate && <small className="field-error">{errors.fromDate}</small>}</label>
    <label className="field"><span>To Date *</span><input className={errors.toDate ? "invalid" : ""} type="date" min={details.fromDate || undefined} value={details.toDate} onChange={event => update("toDate", event.target.value)} />{errors.toDate && <small className="field-error">{errors.toDate}</small>}</label>
    <label className="field"><span>Venue *</span><input className={errors.venue ? "invalid" : ""} list="bulk-event-venue-options" value={details.venue} onChange={event => update("venue", event.target.value)} placeholder="Type or select venue" /><datalist id="bulk-event-venue-options">{configuredVisitorAreas.map(area => <option key={area} value={area} />)}</datalist>{errors.venue && <small className="field-error">{errors.venue}</small>}</label>
    <label className="field"><span>Coordinator Name *</span><input className={errors.coordinatorName ? "invalid" : ""} value={details.coordinatorName} onChange={event => update("coordinatorName", event.target.value)} placeholder="Enter coordinator name" autoComplete="name" />{errors.coordinatorName && <small className="field-error">{errors.coordinatorName}</small>}</label>
    <label className="field"><span>Coordinator Number *</span><input className={errors.coordinatorNumber ? "invalid" : ""} type="tel" inputMode="numeric" value={details.coordinatorNumber} onChange={event => update("coordinatorNumber", event.target.value)} placeholder="Enter coordinator phone number" autoComplete="tel" />{errors.coordinatorNumber && <small className="field-error">{errors.coordinatorNumber}</small>}</label>
  </div>;
}

function inclusiveDuration(fromDate: string, toDate: string) {
  if (!fromDate || !toDate || toDate < fromDate) return "";
  const [fromYear, fromMonth, fromDay] = fromDate.split("-").map(Number);
  const [toYear, toMonth, toDay] = toDate.split("-").map(Number);
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const days = Math.round((Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) / millisecondsPerDay) + 1;
  return `${days} ${days === 1 ? "day" : "days"}`;
}

function passPhotoDataUrl(source: string) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 500;
      canvas.height = 600;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("Unable to prepare the visitor photo."));
        return;
      }
      const imageRatio = image.width / image.height;
      const canvasRatio = canvas.width / canvas.height;
      const sourceWidth = imageRatio > canvasRatio ? image.height * canvasRatio : image.width;
      const sourceHeight = imageRatio > canvasRatio ? image.height : image.width / canvasRatio;
      const sourceX = (image.width - sourceWidth) / 2;
      const sourceY = (image.height - sourceHeight) / 2;
      context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.9));
    };
    image.onerror = () => reject(new Error("Unable to load the visitor photo."));
    image.src = source;
  });
}

async function assetDataUrl(source: string) {
  const response = await fetch(source);
  if (!response.ok) throw new Error("Unable to load the college logo.");
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Unable to prepare the college logo."));
    reader.readAsDataURL(blob);
  });
}

async function downloadVisitorPassPdf(pass: VisitorPass) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const fromDate = pass.fromDate || pass.eventDate;
  const toDate = pass.toDate || pass.eventDate;
  const duration = inclusiveDuration(fromDate, toDate);
  const collegeLogo = await assetDataUrl("/srm-logo.png");

  pdf.setFillColor(21, 60, 114);
  pdf.rect(0, 0, pageWidth, 33, "F");
  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(14, 4, 24, 25, 2, 2, "F");
  pdf.addImage(collegeLogo, "PNG", 16, 5, 20, 22);
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("SRM GROUP OF INSTITUTIONS", 44, 11);
  pdf.setFontSize(9);
  pdf.text("TRICHY", 44, 17);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(pass.entryType === "student" ? "STUDENT ENTRY PASS" : "VISITOR PASS", 44, 24);

  const photoWidth = 38;
  const photoHeight = 46;
  const photoX = (pageWidth - photoWidth) / 2;
  const photoY = 39;
  pdf.setDrawColor(210, 222, 238);
  pdf.setLineWidth(0.6);
  if (pass.photo) {
    const photo = await passPhotoDataUrl(pass.photo);
    pdf.addImage(photo, "JPEG", photoX, photoY, photoWidth, photoHeight);
    pdf.rect(photoX, photoY, photoWidth, photoHeight);
  } else {
    pdf.setFillColor(239, 244, 251);
    pdf.roundedRect(photoX, photoY, photoWidth, photoHeight, 3, 3, "FD");
    pdf.setTextColor(91, 110, 137);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("NO PHOTO", pageWidth / 2, photoY + 25, { align: "center" });
  }

  pdf.setTextColor(23, 36, 58);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text(pass.visitorName, pageWidth / 2, 93, { align: "center" });
  pdf.setTextColor(37, 99, 235);
  pdf.setFontSize(9);
  pdf.text(pass.passNumber, pageWidth / 2, 100, { align: "center" });

  const details: Array<[string, string]> = [
    ["Visitor Name", pass.visitorName],
    ["Visitor Phone Number", pass.phone],
    ["Purpose", pass.purpose],
    ...(pass.eventName ? [["Event Name", pass.eventName] as [string, string]] : []),
    ["From Date", displayVisitDate(fromDate)],
    ["To Date", displayVisitDate(toDate)],
    ["Duration", duration],
    ["Accessible Blocks", pass.areas.join(", ")],
    ["Contact Name", pass.coordinatorName || "Not provided"],
    ["Contact Phone Number", pass.coordinatorNumber || "Not provided"],
    ["Issued Date & Time", displayPassTime(pass.createdAt)],
    ["Status", pass.status],
    ["Issued By", pass.supervisor],
  ];

  let y = 110;
  const cardX = 20;
  const cardWidth = pageWidth - 40;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(222, 230, 240);
  const rowHeights = details.map(([, value]) => Math.max(10, pdf.splitTextToSize(value, 91).length * 4 + 5));
  const cardHeight = rowHeights.reduce((total, height) => total + height, 0) + 8;
  pdf.roundedRect(cardX, y - 5, cardWidth, cardHeight, 3, 3, "FD");

  details.forEach(([label, value], index) => {
    const valueLines = pdf.splitTextToSize(value, 91);
    if (index > 0) {
      pdf.setDrawColor(229, 235, 243);
      pdf.line(cardX + 5, y - 4, cardX + cardWidth - 5, y - 4);
    }
    pdf.setTextColor(95, 109, 128);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.text(label, cardX + 6, y + 2);
    pdf.setTextColor(28, 44, 68);
    pdf.setFont("helvetica", "bold");
    pdf.text(valueLines, cardX + 69, y + 2);
    y += rowHeights[index];
  });

  pdf.setTextColor(108, 123, 145);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text("Present this pass at the authorized campus access point.", pageWidth / 2, 288, { align: "center" });
  const safeName = pass.visitorName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const pdfBlob = pdf.output("blob");
  void saveOrShareBlob(
    pdfBlob,
    `visitor-pass-${safeName || pass.passNumber.toLowerCase()}-${pass.passNumber}.pdf`,
    "application/pdf"
  );
}

function VisitorPassForm({ createPass }: { createPass: (pass: VisitorPassDraft) => void }) {
  const uploadInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [visitorName, setVisitorName] = useState("");
  const [phone, setPhone] = useState("");
  const [eventName, setEventName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [accessibleBlock, setAccessibleBlock] = useState("");
  const [coordinatorName, setCoordinatorName] = useState("");
  const [coordinatorNumber, setCoordinatorNumber] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const issuanceLocked = useRef(false);
  const duration = inclusiveDuration(fromDate, toDate);
  const selectedPurpose = purpose.trim();
  const showEventName = Boolean(selectedPurpose) && !["Parent / Guardian", "Delivery"].includes(selectedPurpose);
  const choosePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhoto(URL.createObjectURL(file));
  };
  const submit = () => {
    const nextErrors: Record<string, string> = {};
    const phoneDigits = phone.replace(/\D/g, "");
    const coordinatorDigits = coordinatorNumber.replace(/\D/g, "");
    if (!visitorName.trim()) nextErrors.visitorName = "Visitor name is required.";
    if (!phone.trim()) nextErrors.phone = "Visitor phone number is required.";
    else if (phoneDigits.length < 10 || phoneDigits.length > 15) nextErrors.phone = "Enter a valid 10–15 digit phone number.";
    if (!selectedPurpose) nextErrors.purpose = "Select or enter a purpose.";
    if (showEventName && !eventName.trim()) nextErrors.eventName = "Event name is required.";
    if (!fromDate) nextErrors.fromDate = "From date is required.";
    if (!toDate) nextErrors.toDate = "To date is required.";
    else if (fromDate && toDate < fromDate) nextErrors.toDate = "To date cannot be earlier than from date.";
    if (!accessibleBlock.trim()) nextErrors.areas = "Select or enter an accessible block.";
    if (!coordinatorName.trim()) nextErrors.coordinatorName = "Contact name is required.";
    if (coordinatorNumber.trim() && (coordinatorDigits.length < 10 || coordinatorDigits.length > 15)) nextErrors.coordinatorNumber = "Enter a valid 10–15 digit phone number.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || issuanceLocked.current) return;
    issuanceLocked.current = true;
    createPass({
      visitorName: visitorName.trim(),
      photo,
      eventName: showEventName ? eventName.trim() : "",
      purpose: selectedPurpose,
      eventDate: fromDate,
      fromDate,
      toDate,
      areas: [accessibleBlock.trim()],
      phone: phone.trim(),
      coordinatorName: coordinatorName.trim(),
      coordinatorNumber: coordinatorNumber.trim(),
    });
  };
  return <div className="visitor-form">
    <section className="pass-form-section">
      <div className="form-section-title"><span>1</span><div><strong>Person Photo</strong></div></div>
      <input className="hidden-file-input" ref={uploadInput} type="file" accept="image/*" onChange={choosePhoto} />
      {photo ? (
        <div className="photo-preview">
          <img src={photo} alt="Selected visitor" />
          <div>
            <strong>Photo added</strong>
            <span>Ready to save with this pass</span>
            <div>
              <button type="button" onClick={() => setCameraOpen(true)}><RefreshCw size={14} />Retake</button>
              <button type="button" onClick={() => uploadInput.current?.click()}><Upload size={14} />Replace</button>
            </div>
          </div>
        </div>
      ) : !cameraOpen ? (
        <div className="photo-uploader">
          <div><ImagePlus size={29} /></div>
          <strong>Add Photo</strong>
          <span>Optional for visitor identification</span>
          <div>
            <button type="button" onClick={() => setCameraOpen(true)}><Camera size={15} />Take photo</button>
            <button type="button" onClick={() => uploadInput.current?.click()}><Upload size={15} />Upload</button>
          </div>
        </div>
      ) : null}
      {cameraOpen && (
        <div style={{ marginTop: 10 }}>
          <LiveCameraCapture
            captureLabel="Capture Visitor Photo"
            onCancel={() => setCameraOpen(false)}
            onCapture={(dataUrl) => {
              setPhoto(dataUrl);
              setCameraOpen(false);
            }}
          />
        </div>
      )}
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>2</span><div><strong>Visitor Details</strong></div></div>
      <label className="field"><span>Visitor Name *</span><input className={errors.visitorName ? "invalid" : ""} value={visitorName} onChange={event => { setVisitorName(event.target.value); setErrors(current => ({ ...current, visitorName: "" })); }} placeholder="Enter visitor's full name" autoComplete="name" />{errors.visitorName && <small className="field-error">{errors.visitorName}</small>}</label>
      <label className="field"><span>Visitor Phone Number *</span><input className={errors.phone ? "invalid" : ""} type="tel" inputMode="numeric" value={phone} onChange={event => { setPhone(event.target.value); setErrors(current => ({ ...current, phone: "" })); }} placeholder="Enter visitor phone number" autoComplete="tel" />{errors.phone && <small className="field-error">{errors.phone}</small>}</label>
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>3</span><div><strong>Purpose</strong></div></div>
      <label className="field"><span>Purpose *</span><input className={errors.purpose ? "invalid" : ""} list="visitor-purpose-options" value={purpose} onChange={event => { setPurpose(event.target.value); setErrors(current => ({ ...current, purpose: "", eventName: "" })); }} placeholder="Type or select visitor purpose" /><datalist id="visitor-purpose-options">{["Event Attendee", "Guest Speaker", "Vendor", "Parent / Guardian", "Event Staff", "Official Meeting", "Delivery", "Other"].map(item => <option key={item} value={item} />)}</datalist>{errors.purpose && <small className="field-error">{errors.purpose}</small>}</label>
      {showEventName && <label className="field"><span>Event Name</span><input className={errors.eventName ? "invalid" : ""} value={eventName} onChange={event => { setEventName(event.target.value); setErrors(current => ({ ...current, eventName: "" })); }} placeholder="e.g. Annual College Tech Fest" />{errors.eventName && <small className="field-error">{errors.eventName}</small>}</label>}
      <label className="field"><span>From Date *</span><input className={errors.fromDate ? "invalid" : ""} type="date" value={fromDate} onChange={event => { const nextFromDate = event.target.value; setFromDate(nextFromDate); if (toDate && toDate < nextFromDate) setToDate(""); setErrors(current => ({ ...current, fromDate: "", toDate: "" })); }} placeholder="dd-mm-yyyy" />{errors.fromDate && <small className="field-error">{errors.fromDate}</small>}</label>
      <label className="field"><span>To Date *</span><input className={errors.toDate ? "invalid" : ""} type="date" min={fromDate || undefined} value={toDate} onChange={event => { setToDate(event.target.value); setErrors(current => ({ ...current, toDate: "" })); }} placeholder="dd-mm-yyyy" />{errors.toDate && <small className="field-error">{errors.toDate}</small>}</label>
      <label className="field duration-field"><span>Duration</span><input className="readonly-input" value={duration} placeholder="Calculated automatically" readOnly aria-live="polite" /></label>
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>4</span><div><strong>Accessible Blocks *</strong></div></div>
      <label className="field"><input className={errors.areas ? "invalid" : ""} list="visitor-block-options" value={accessibleBlock} onChange={event => { setAccessibleBlock(event.target.value); setErrors(current => ({ ...current, areas: "" })); }} placeholder="Type or select accessible block" aria-label="Accessible block" /><datalist id="visitor-block-options">{configuredVisitorAreas.map(area => <option key={area} value={area} />)}</datalist>{errors.areas && <small className="field-error">{errors.areas}</small>}</label>
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>5</span><div><strong>Contact Information</strong></div></div>
      <label className="field"><span>Contact Name *</span><input className={errors.coordinatorName ? "invalid" : ""} value={coordinatorName} onChange={event => { setCoordinatorName(event.target.value); setErrors(current => ({ ...current, coordinatorName: "" })); }} placeholder="Enter contact's name" autoComplete="name" />{errors.coordinatorName && <small className="field-error">{errors.coordinatorName}</small>}</label>
      <label className="field"><span>Contact Phone Number</span><input className={errors.coordinatorNumber ? "invalid" : ""} type="tel" inputMode="numeric" value={coordinatorNumber} onChange={event => { setCoordinatorNumber(event.target.value); setErrors(current => ({ ...current, coordinatorNumber: "" })); }} placeholder="Enter contact phone number" autoComplete="tel" />{errors.coordinatorNumber && <small className="field-error">{errors.coordinatorNumber}</small>}</label>
    </section>
    <Button onClick={submit} icon={<TicketCheck size={17} />}>Issue Visitor Pass</Button>
  </div>;
}

function VisitorPassAction({ go, createPass, continueToBulk }: { go: (screen: Screen) => void; createPass: (pass: VisitorPassDraft) => void; continueToBulk: (details: EventDetails) => void }) {
  return <>
    <TopBar title="Visitor Pass Action" subtitle="Create visitor pass" back={() => go("home")} action={<button className="bulk-header-action" onClick={() => continueToBulk(blankEventDetails)}><Plus size={14} />Bulk Upload</button>} />
    <div className="page-content visitor-pass-page">
      <VisitorPassForm createPass={createPass} />
    </div>
  </>;
}

function VisitorPassRecords({ passes, openPass, filters, setFilters }: { passes: VisitorPass[]; openPass: (pass: VisitorPass) => void; filters: VisitorPassFilters; setFilters: (filters: VisitorPassFilters) => void }) {
  const { query, status, eventDate } = filters;
  const filteredPasses = passes.filter(pass =>
    `${pass.eventName} ${pass.purpose}`.toLowerCase().includes(query.trim().toLowerCase())
    && (status === "All statuses" || pass.status === status)
    && (!eventDate || pass.eventDate === eventDate)
  );
  const resetFilters = () => {
    setFilters({ query: "", status: "All statuses", eventDate: "" });
  };
  return <>
    <TopBar title="Records" subtitle="Student entry and visitor pass management" />
    <div className="page-content pass-records-page">
      <div className="records-tab"><History size={15} /><strong>Issued Entries</strong><b>{passes.length}</b></div>
      <section className="filter-panel pass-record-filters">
        <div className="filter-panel-head"><div><strong>Filter Records</strong><span>Search and refine issued entries.</span></div><button onClick={resetFilters}>Reset</button></div>
        <label className="field"><span>Manual Search</span><div className="record-search-input"><Search size={15} /><input value={query} onChange={event => setFilters({ ...filters, query: event.target.value })} placeholder="Search by event name" /></div></label>
        <div className="filter-fields">
          <Field label="Pass Status"><select value={status} onChange={event => setFilters({ ...filters, status: event.target.value as "All statuses" | VisitorPassStatus })}><option>All statuses</option><option>Active</option><option>Expiring Soon</option><option>Cancelled</option></select></Field>
          <Field label="Event Date"><input type="date" value={eventDate} onChange={event => setFilters({ ...filters, eventDate: event.target.value })} /></Field>
        </div>
      </section>
      <div className="records-result-head"><div><strong>{filteredPasses.length}</strong><span>issued {filteredPasses.length === 1 ? "record" : "records"}</span></div></div>
      <div className="pass-record-table-wrap" role="region" aria-label="Issued student entries and visitor passes" tabIndex={0}>
        <table className="pass-record-table">
          <thead><tr><th>S.No</th><th>Student Name</th><th>Student No</th><th>Event Name</th><th>Venue</th><th>Event Date Range</th><th>Status</th><th>Issued Date &amp; Time</th><th>Action</th></tr></thead>
          <tbody>
            {filteredPasses.map((pass, index) => <tr key={pass.passNumber}>
              <td>{index + 1}</td>
              <td><span className="table-visitor">{pass.photo ? <img src={pass.photo} alt="" /> : <span className="table-avatar"><CircleUserRound size={17} /></span>}<strong>{pass.visitorName}</strong></span></td>
              <td><strong className="table-pass-number">{pass.studentNo || pass.passNumber}</strong></td>
              <td>{pass.eventName || "—"}</td>
              <td>{pass.areas[0] || "—"}</td>
              <td>{displayVisitDate(pass.fromDate || pass.eventDate)}{pass.toDate && pass.toDate !== pass.fromDate ? ` – ${displayVisitDate(pass.toDate)}` : ""}</td>
              <td><Status tone={passTone(pass.status)}>{pass.status}</Status></td>
              <td>{displayPassTime(pass.createdAt)}</td>
              <td><button className="table-view-button" onClick={() => openPass(pass)} aria-label={`View pass ${pass.passNumber} for ${pass.visitorName}`} title="View pass details"><Eye size={16} /></button></td>
            </tr>)}
            {filteredPasses.length === 0 && <tr><td className="table-empty-state" colSpan={9}><History size={25} /><strong>No records found</strong></td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  </>;
}

const bulkTemplateColumns = ["Name", "Number", "Address", "Photo File Path"] as const;
const bulkUploadMaxBytes = 10 * 1024 * 1024;

type BulkStudentRecord = {
  id: number;
  name: string;
  studentNo: string;
  address: string;
  photoPath: string;
  photo: string;
  selected: boolean;
};

function bulkRecordErrors(record: BulkStudentRecord, records: BulkStudentRecord[]) {
  const errors: string[] = [];
  if (!record.name.trim()) errors.push("Name is required");
  if (!record.studentNo.trim()) errors.push("Number is required");
  if (!record.address.trim()) errors.push("Address is required");
  const duplicate = record.studentNo.trim() && records.some(item => item.id !== record.id && item.studentNo.trim().toLowerCase() === record.studentNo.trim().toLowerCase());
  if (duplicate) errors.push("Duplicate Number");
  return errors;
}

function downloadBulkTemplate() {
  const rows = [
    ["Ananya Krishnan", "23ECE0721", "12 Lake View Road, Chennai", "photos/ananya_krishnan.jpg"],
    ["Rahul Menon", "22CSE1048", "45 Park Street, Bengaluru", ""],
    ["Deepa Varma", "VIS-2048", "8 College Road, Kochi", "photos/deepa_varma.jpg"],
  ];
  const sheet = XLSX.utils.aoa_to_sheet([bulkTemplateColumns as any, ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "student-list");
  const wbOut = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  const wbBlob = new Blob([new Uint8Array(wbOut)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  void saveOrShareBlob(
    wbBlob,
    "CampusSecure_Student_Entry_Template.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
}

function BulkVisitorPass({ go, initialEvent, issuePasses }: { go: (screen: Screen) => void; initialEvent: EventDetails; issuePasses: (passes: VisitorPassDraft[]) => VisitorPass[] }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<"details" | "import" | "review" | "result">("details");
  const [eventDetails, setEventDetails] = useState<EventDetails>(initialEvent);
  const [eventErrors, setEventErrors] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [progress, setProgress] = useState<"File Selected" | "Reading Excel File" | "Validating Student Records" | "Import Complete" | "Import Failed">("File Selected");
  const [records, setRecords] = useState<BulkStudentRecord[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const issuanceLocked = useRef(false);
  const [issuedPasses, setIssuedPasses] = useState<VisitorPass[]>([]);

  const continueFromDetails = () => {
    const nextErrors = validateEventDetails(eventDetails);
    setEventErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) {
      setStage("import");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  const acceptFile = (selected?: File) => {
    if (!selected) return;
    const extension = selected.name.split(".").pop()?.toLowerCase();
    if (extension !== "xlsx") {
      setFile(null);
      setProgress("Import Failed");
      setFileError("Choose an Excel workbook in .xlsx format.");
      return;
    }
    if (selected.size > bulkUploadMaxBytes) {
      setFile(null);
      setProgress("Import Failed");
      setFileError(`The selected file exceeds ${bulkUploadMaxBytes / 1024 / 1024} MB.`);
      return;
    }
    setFile(selected);
    setRecords([]);
    setProgress("File Selected");
    setFileError("");
  };
  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => acceptFile(event.target.files?.[0]);
  const importFile = async () => {
    if (!file) return;
    setProgress("Reading Excel File");
    setFileError("");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const studentListSheetName = workbook.SheetNames.find(name => name.toLowerCase() === "student-list");
      const studentsSheetName = workbook.SheetNames.find(name => name.toLowerCase() === "students");
      const worksheetName = studentListSheetName ?? studentsSheetName;
      if (!worksheetName) throw new Error('The workbook must contain a worksheet named "student-list" or "Students".');
      const worksheet = workbook.Sheets[worksheetName];
      setProgress("Validating Student Records");
      const rows = XLSX.utils.sheet_to_json<(string | number)[]>(worksheet, { header: 1, defval: "", raw: false });
      const headers = (rows[0] ?? []).map(value => String(value).trim());
      const headersCorrect = headers.length === bulkTemplateColumns.length && bulkTemplateColumns.every((header, index) => headers[index] === header);
      if (!headersCorrect) throw new Error(`Incorrect column headers. Use exactly: ${bulkTemplateColumns.join(", ")}.`);
      const imported = rows.slice(1).filter(row => row.some(value => String(value).trim())).map((row, index) => ({
        id: index + 1,
        name: String(row[0] ?? "").trim(),
        studentNo: String(row[1] ?? "").trim(),
        address: String(row[2] ?? "").trim(),
        photoPath: String(row[3] ?? "").trim(),
        photo: "",
        selected: true,
      }));
      if (imported.length === 0) throw new Error("No student records were found in the workbook.");
      const normalized = imported.map(record => ({ ...record, selected: bulkRecordErrors(record, imported).length === 0 }));
      setRecords(normalized);
      setProgress("Import Complete");
      setStage("review");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setProgress("Import Failed");
      setFileError(error instanceof Error ? error.message : "The Excel file could not be read.");
    }
  };
  const updateRecord = (id: number, updates: Partial<BulkStudentRecord>) => setRecords(current => current.map(record => record.id === id ? { ...record, ...updates } : record));
  const validRecords = records.filter(record => bulkRecordErrors(record, records).length === 0);
  const invalidRecords = records.filter(record => bulkRecordErrors(record, records).length > 0);
  const selectedValidRecords = validRecords.filter(record => record.selected);
  const confirmIssue = () => {
    const nextEventErrors = validateEventDetails(eventDetails);
    if (issuanceLocked.current || selectedValidRecords.length === 0 || Object.keys(nextEventErrors).length > 0) return;
    issuanceLocked.current = true;
    setIssuing(true);
    const drafts: VisitorPassDraft[] = selectedValidRecords.map(record => ({
      visitorName: record.name,
      studentNo: record.studentNo,
      photo: record.photo,
      eventName: eventDetails.eventName.trim(),
      purpose: eventDetails.purpose.trim(),
      eventDate: eventDetails.fromDate,
      fromDate: eventDetails.fromDate,
      toDate: eventDetails.toDate,
      areas: [eventDetails.venue],
      phone: record.studentNo,
      coordinatorName: eventDetails.coordinatorName.trim(),
      coordinatorNumber: eventDetails.coordinatorNumber.trim(),
      entryType: "student",
    }));
    const created = issuePasses(drafts);
    setIssuedPasses(created);
    setConfirming(false);
    setStage("result");
    setIssuing(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const reset = () => {
    setStage("details");
    setFile(null);
    setRecords([]);
    setIssuedPasses([]);
    setFileError("");
    setProgress("File Selected");
    issuanceLocked.current = false;
    if (fileInput.current) fileInput.current.value = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (stage === "result") {
    const failed = selectedValidRecords.length - issuedPasses.length;
    const skipped = records.length - selectedValidRecords.length;
    return <>
      <TopBar title="Bulk Student Entry" subtitle="Processing complete" back={() => go("pass-records")} />
      <div className="page-content bulk-result-page">
        <div className="success-symbol compact-success"><Check size={34} /></div><Status tone="green">ISSUANCE COMPLETE</Status>
        <h1>Student entries processed</h1><p>Each successful entry has a unique identifier and actual issue timestamp.</p>
        <section className="bulk-result-grid"><div><span>Total Students</span><strong>{records.length}</strong></div><div className="success"><span>Successfully Issued</span><strong>{issuedPasses.length}</strong></div><div className="failure"><span>Failed Entries</span><strong>{failed}</strong></div><div><span>Skipped: Validation Errors</span><strong>{skipped}</strong></div></section>
        {skipped > 0 && <section className="bulk-result-note"><AlertTriangle size={17} /><p><strong>{skipped} student{skipped === 1 ? " was" : "s were"} skipped.</strong>Invalid or unselected records were not issued.</p></section>}
        <Button onClick={() => go("pass-records")} icon={<History size={17} />}>View Records</Button>
        <Button variant="secondary" onClick={reset} icon={<Plus size={17} />}>Create Another Bulk Entry</Button>
      </div>
    </>;
  }

  if (stage === "review") {
    return <>
      <TopBar title="Bulk Student Entry" subtitle="Preview and validate" back={() => setStage("import")} />
      <div className="page-content bulk-review-page">
        <section className="bulk-file-summary"><div><FileSpreadsheet size={22} /></div><span><strong>{file?.name}</strong><small>{records.length} student records · Validation complete</small></span><Status tone={invalidRecords.length ? "amber" : "green"}>{invalidRecords.length ? "Needs review" : "All valid"}</Status></section>
        <div className="bulk-review-stats"><div><strong>{records.length}</strong><span>Total</span></div><div><strong>{validRecords.length}</strong><span>Valid</span></div><div><strong>{invalidRecords.length}</strong><span>Invalid</span></div><div><strong>{selectedValidRecords.length}</strong><span>Selected</span></div></div>
        <div className="bulk-review-heading"><div><span>IMPORT PREVIEW</span><strong>Review student records</strong></div></div>
        <div className="bulk-preview-table-wrap" role="region" aria-label="Imported student preview" tabIndex={0}><table className="bulk-preview-table"><thead><tr><th>S.No</th><th>Name</th><th>Number</th><th>Address</th><th>Photo</th><th>Validation Status</th></tr></thead><tbody>{records.map(record => {
          const errors = bulkRecordErrors(record, records);
          const valid = errors.length === 0;
          return <tr key={record.id} className={valid ? "" : "invalid"}><td>{record.id}</td><td><input value={record.name} aria-label={`Name row ${record.id}`} onChange={event => updateRecord(record.id, { name: event.target.value })} /></td><td><input value={record.studentNo} aria-label={`Number row ${record.id}`} onChange={event => updateRecord(record.id, { studentNo: event.target.value })} /></td><td><input value={record.address} aria-label={`Address row ${record.id}`} onChange={event => updateRecord(record.id, { address: event.target.value })} /></td><td>{record.photo ? <img src={record.photo} alt={record.name} /> : <span className="table-avatar"><CircleUserRound size={17} /></span>}<small>{record.photoPath || "Default avatar"}</small></td><td><Status tone={valid ? "green" : "red"}>{valid ? "Valid" : errors[0]}</Status>{valid && <label className="bulk-row-select"><input type="checkbox" checked={record.selected} onChange={() => updateRecord(record.id, { selected: !record.selected })} />Include</label>}</td></tr>;
        })}</tbody></table></div>
        {invalidRecords.length > 0 && <section className="bulk-validation-note"><AlertTriangle size={17} /><p><strong>Invalid records cannot be issued.</strong>Correct highlighted names or student numbers here, or upload a corrected file.</p></section>}
        <section className="bulk-event-summary"><strong>Event Summary</strong><dl><div><dt>Event</dt><dd>{eventDetails.eventName}</dd></div><div><dt>Purpose</dt><dd>{eventDetails.purpose}</dd></div><div><dt>Date Range</dt><dd>{displayVisitDate(eventDetails.fromDate)} – {displayVisitDate(eventDetails.toDate)}</dd></div><div><dt>Venue</dt><dd>{eventDetails.venue}</dd></div><div><dt>Coordinator</dt><dd>{eventDetails.coordinatorName} · {eventDetails.coordinatorNumber}</dd></div></dl></section>
        <section className="bulk-issue-panel"><div><strong>{selectedValidRecords.length} Valid Students</strong><span>{invalidRecords.length} invalid record{invalidRecords.length === 1 ? "" : "s"}</span></div><Button disabled={selectedValidRecords.length === 0} onClick={() => setConfirming(true)} icon={<TicketCheck size={17} />}>Review Confirmation</Button></section>
      </div>
      {confirming && <div className="dialog-backdrop"><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-dialog-title"><div className="dialog-icon"><TicketCheck size={23} /></div><h2 id="bulk-dialog-title">Confirm Bulk Student Entry</h2><p>No entries will be issued until you confirm.</p><div className="dialog-summary"><strong>{eventDetails.eventName}</strong><span>{eventDetails.purpose} · {eventDetails.venue}</span><span>{displayVisitDate(eventDetails.fromDate)} – {displayVisitDate(eventDetails.toDate)}</span><span>{eventDetails.coordinatorName} · {eventDetails.coordinatorNumber}</span><small>Total {records.length} · Valid {validRecords.length} · Invalid {invalidRecords.length}</small></div><div className="dialog-actions three"><Button variant="secondary" onClick={() => setConfirming(false)}>Back</Button><Button variant="danger" onClick={() => { setConfirming(false); go("visitor-pass"); }}>Cancel</Button><Button onClick={confirmIssue} disabled={issuing}>{issuing ? "Issuing..." : "Confirm"}</Button></div></section></div>}
    </>;
  }

  if (stage === "import") {
    const fileSize = file ? file.size >= 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : `${(file.size / 1024).toFixed(1)} KB` : "";
    return <>
      <TopBar title="Bulk Student Entry" subtitle="Download and upload Excel" back={() => setStage("details")} />
      <div className="page-content bulk-import-page">
        <div className="workflow-steps"><span className="done"><Check size={12} />Event Details</span><span className="active">2 Excel Import</span><span>3 Confirm</span></div>
        <section className="bulk-import-card"><div className="bulk-section-icon excel"><FileSpreadsheet size={24} /></div><div><h2>Student-list Template</h2><p>Contains Name, Number, Address, and Photo File Path. Event details are not repeated in Excel.</p></div><Button variant="secondary" onClick={downloadBulkTemplate} icon={<Download size={17} />}>Download Sample Excel</Button></section>
        <section className="bulk-upload-card" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); acceptFile(event.dataTransfer.files?.[0]); }}>
          <input className="hidden-file-input" ref={fileInput} type="file" accept=".xlsx" onChange={chooseFile} />
          {!file ? <><div className="bulk-section-icon"><Upload size={24} /></div><h2>Upload Excel</h2><p>Upload the completed Excel file containing student names, student numbers, and optional photo paths.</p><button className="bulk-browse-button" onClick={() => fileInput.current?.click()}><Upload size={15} />Upload Excel</button><small>Tap Upload Excel to choose a file from your device · .xlsx only · Maximum {bulkUploadMaxBytes / 1024 / 1024} MB</small></> : <div className="bulk-selected-file"><div><FileSpreadsheet size={23} /></div><span><strong>{file.name}</strong><small>{fileSize} · {progress}</small></span><Status tone={progress === "Import Failed" ? "red" : progress === "Import Complete" ? "green" : "blue"}>{progress}</Status></div>}
          {fileError && <div className="bulk-file-error"><AlertTriangle size={14} />{fileError}</div>}
        </section>
        {file && <div className="bulk-file-actions"><Button variant="secondary" onClick={() => fileInput.current?.click()} icon={<RefreshCw size={16} />}>Replace File</Button><Button onClick={importFile} disabled={progress === "Reading Excel File" || progress === "Validating Student Records"} icon={<FileSpreadsheet size={17} />}>{progress === "Reading Excel File" || progress === "Validating Student Records" ? progress : "Import Students"}</Button></div>}
      </div>
    </>;
  }

  return <>
    <TopBar title="Bulk Student Entry" subtitle="Step 1 of 3 · Event details" back={() => go("visitor-pass")} />
    <div className="page-content bulk-import-page">
      <div className="workflow-steps"><span className="active">1 Event Details</span><span>2 Excel Import</span><span>3 Confirm</span></div>
      <section className="pass-form-section"><div className="form-section-title"><span>1</span><div><strong>Enter Event Details</strong><small>Required before importing students</small></div></div><EventDetailsFields details={eventDetails} setDetails={next => { setEventDetails(next); setEventErrors({}); }} errors={eventErrors} /></section>
      <Button onClick={continueFromDetails} icon={<ChevronRight size={17} />}>Continue to Excel Import</Button>
    </div>
  </>;
}

function VisitorPassDetails({ pass, title = "Visitor Pass Details", subtitle = "Saved visitor pass", back, cancelPass }: { pass: VisitorPass; title?: string; subtitle?: string; back: () => void; cancelPass: (pass: VisitorPass, reason: string) => void }) {
  const [showCancel, setShowCancel] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const fromDate = pass.fromDate || pass.eventDate;
  const toDate = pass.toDate || pass.eventDate;
  const downloadPass = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadVisitorPassPdf(pass);
    } catch {
      window.alert("The visitor pass PDF could not be created. Please try again.");
    } finally {
      setDownloading(false);
    }
  };
  const confirmCancellation = () => {
    if (!reason.trim()) {
      setReasonError(true);
      return;
    }
    cancelPass(pass, reason.trim());
    setShowCancel(false);
    setCancelledNotice(true);
  };
  return <>
    <TopBar title={title} subtitle={subtitle} back={back} action={<button className="bulk-header-action" onClick={downloadPass} disabled={downloading}><Download size={14} />{downloading ? "Preparing" : "Download PDF"}</button>} />
    <div className="page-content pass-detail-page">
      {cancelledNotice && <div className="cancellation-confirmation" role="status"><Check size={15} />Visitor pass cancelled successfully. The complete record remains available in Records.</div>}
      <section className="pass-detail-head">
        {pass.photo ? <img src={pass.photo} alt={pass.entryType === "student" ? "Student" : "Visitor"} /> : <div className="pass-photo-placeholder"><CircleUserRound size={35} /></div>}
        <div><span>{pass.entryType === "student" ? "STUDENT ENTRY" : "VISITOR PASS"}</span><h1>{pass.visitorName}</h1><p>{pass.studentNo || pass.passNumber} · Issued by {pass.supervisor}</p></div>
        <Status tone={passTone(pass.status)}>{pass.status}</Status>
      </section>
      <section className="info-card pass-information"><div className="card-kicker"><img src="/srm-logo.png" alt="" className="kicker-emblem" /><TicketCheck size={15} />SRM CAMPUS SECURE · PASS INFORMATION</div><dl>
        <div><dt>{pass.entryType === "student" ? "Student Name" : "Visitor Name"}</dt><dd>{pass.visitorName}</dd></div><div><dt>{pass.entryType === "student" ? "Entry Number" : "Pass Number"}</dt><dd>{pass.passNumber}</dd></div>
        <div><dt>{pass.entryType === "student" ? "Student No" : "Visitor Phone Number"}</dt><dd>{pass.studentNo || pass.phone}</dd></div>
        <div><dt>Purpose</dt><dd>{pass.purpose}</dd></div>
        {pass.eventName && <div><dt>Event Name</dt><dd>{pass.eventName}</dd></div>}
        <div><dt>From Date</dt><dd>{displayVisitDate(fromDate)}</dd></div>
        <div><dt>To Date</dt><dd>{displayVisitDate(toDate)}</dd></div>
        <div><dt>Duration</dt><dd>{inclusiveDuration(fromDate, toDate)}</dd></div>
        <div className="areas-detail"><dt>{pass.entryType === "student" ? "Venue" : "Accessible Blocks"}</dt><dd>{pass.areas.map(area => <span key={area}>{area}</span>)}</dd></div>
        <div><dt>Contact Name</dt><dd>{pass.coordinatorName || "Not provided"}</dd></div>
        <div><dt>Contact Phone Number</dt><dd>{pass.coordinatorNumber || "Not provided"}</dd></div>
        <div><dt>Issued Date &amp; Time</dt><dd>{displayPassTime(pass.createdAt)}</dd></div>
        <div><dt>Current Status</dt><dd><Status tone={passTone(pass.status)}>{pass.status}</Status></dd></div>
      </dl></section>
      {(pass.status === "Cancelled" || pass.status === "Revoked") && <section className="info-card cancellation-details"><div className="card-kicker"><ShieldAlert size={15} />{pass.status === "Revoked" ? "REVOCATION DETAILS" : "CANCELLATION DETAILS"}</div><dl><div><dt>Reason</dt><dd>{pass.cancellationReason}</dd></div><div><dt>{pass.status === "Revoked" ? "Revoked On" : "Cancelled On"}</dt><dd>{pass.cancelledAt && displayPassTime(pass.cancelledAt)}</dd></div><div><dt>{pass.status === "Revoked" ? "Revoked By" : "Cancelled By"}</dt><dd>{pass.cancelledBy} · {pass.cancelledByNumber}</dd></div><div><dt>Original Issuance</dt><dd>{displayPassTime(pass.createdAt)}</dd></div></dl></section>}
      {pass.status !== "Cancelled" && pass.status !== "Revoked" && <Button variant="danger" onClick={() => setShowCancel(true)} icon={<ShieldAlert size={17} />}>Cancel Pass</Button>}
    </div>
    {showCancel && <div className="dialog-backdrop"><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-pass-title"><div className="dialog-icon danger"><ShieldAlert size={23} /></div><h2 id="cancel-pass-title">Cancel Visitor Pass</h2><p>This pass will no longer be valid for entry. Its original issuance details will remain in Records.</p><div className="dialog-summary"><strong>{pass.visitorName}</strong><span>{pass.passNumber} · {pass.eventName || pass.purpose}</span><small>Current status: {pass.status}</small></div><label className="field"><span>Cancellation Reason *</span><textarea className={reasonError ? "invalid" : ""} value={reason} onChange={event => { setReason(event.target.value); setReasonError(false); }} rows={3} placeholder="Enter the reason for cancelling this pass" />{reasonError && <small className="field-error">A cancellation reason is required.</small>}</label><div className="dialog-actions"><Button variant="secondary" onClick={() => { setShowCancel(false); setReasonError(false); }}>Keep Pass</Button><Button variant="danger" onClick={confirmCancellation}>Confirm</Button></div></section></div>}
  </>;
}

function AccessNotifications({ passes, unread, setUnread, openPass, back }: { passes: VisitorPass[]; unread: string[]; setUnread: (value: string[]) => void; openPass: (pass: VisitorPass) => void; back: () => void }) {
  const newestPass = passes[0];
  const expiringPass = passes.find(pass => pass.status === "Expiring Soon") ?? newestPass;
  const cancelledPass = passes.find(pass => pass.status === "Cancelled") ?? newestPass;
  const notifications = [
    { id: "created", title: "Visitor pass created", passNumber: newestPass?.passNumber, date: "Today · 11:20 AM", status: newestPass?.status ?? "Active" },
    { id: "expiring", title: "Visitor pass expiring soon", passNumber: expiringPass?.passNumber, date: "Today · 10:45 AM", status: expiringPass?.status ?? "Expiring Soon" },
    { id: "cancelled", title: "Visitor pass cancelled", passNumber: cancelledPass?.passNumber, date: "Today · 10:10 AM", status: cancelledPass?.status ?? "Cancelled" },
  ];
  const openNotification = (item: typeof notifications[number]) => {
    setUnread(unread.filter(id => id !== item.id));
    const pass = passes.find(record => record.passNumber === item.passNumber);
    if (pass) openPass(pass);
  };
  return <>
    <TopBar title="Notifications" subtitle="Visitor pass updates" back={back} action={<button className="text-action" onClick={() => setUnread([])}>Mark all read</button>} />
    <div className="page-content">
      <div className="notification-legend"><span><i />Unread</span><strong>{unread.length} new</strong></div>
      <div className="access-notification-list">{notifications.map(item => <button key={item.id} className={unread.includes(item.id) ? "unread" : ""} onClick={() => openNotification(item)}>
        <span className="alert-symbol blue-bg"><TicketCheck size={20} /></span><span><small>{item.title.toUpperCase()}</small><strong>{item.passNumber}</strong><time>{item.date}</time></span><Status tone={passTone(item.status as VisitorPassStatus)}>{item.status}</Status><ChevronRight size={16} />
      </button>)}</div>
    </div>
  </>;
}

type LogRecord = {
  initials: string;
  name: string;
  institution: string;
  department: string;
  block: string;
  time: string;
  dateTime: string;
  event: "Entry" | "Exit" | "Visitor" | "Internal visit" | "Denied";
  tone: "green" | "blue" | "amber" | "gray" | "red";
  personType: "Student" | "Staff" | "External" | "Unauthorised";
  id: string;
  rollNumber?: string;
  category: string;
  accessCategory: "Authorized" | "Unauthorized" | "Visitors" | "Misbehaviour";
  year?: string;
  batch?: string;
  designation?: string;
  residence?: "Hosteller" | "Day scholar";
  hostel?: string;
  room?: string;
  transport?: "College Bus" | "Own Vehicle";
  pickup?: string;
  routeNumber?: string;
  logId?: string;
  phoneNumber?: string;
  address?: string;
  location?: string;
  hostName?: string;
  visitPurpose?: string;
  exitTime?: string;
  vehicleNumber?: string;
  guard: string;
  guardNumber: string;
  guardNotes?: string;
  entries?: number;
  decision: "Authorised" | "Denied" | "Pending review";
  photo?: string;
  proofPhoto?: string;
  voiceNote?: string;
  actionTaken?: string;
  reviewActions?: ReviewAction[];
  reviewStatus?: ReviewStatus;
  reviewedBy?: string;
  reviewedByNumber?: string;
  reviewedByRole?: string;
  reviewedAt?: string;
};

// Explicit mock records for development & UI testing matching required specification
export const sampleMockUnauthorizedRecords: LogRecord[] = [];

const logRows: LogRecord[] = [];

const assignedGuardNumbers = new Set<string>();
const recordKey = (row: LogRecord) => row.logId ?? `${row.name}-${row.dateTime}`;

function getDedupedAlertRows(logs: LogRecord[], role: Role): LogRecord[] {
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

function getDedupedPortalReports(reports: SecurityReport[], role: Role): SecurityReport[] {
  if (!["security", "supervisor", "cso", "manager", "admin"].includes(role)) return [];
  const seenIds = new Set<string>();
  const deduped = reports.filter(r => {
    if (!r?.report_id || seenIds.has(r.report_id)) return false;
    seenIds.add(r.report_id);
    return true;
  });
  return role === "manager" ? deduped.filter(r => r.classification === "AUTHORISED") : deduped;
}
const isCsoFinalReviewAction = (action: ReviewAction): boolean => {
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

const hasCsoFinalDecision = (review: ReviewRecord): boolean =>
  review.status === "Revoked" || review.actions.some(isCsoFinalReviewAction);

const hasSupervisorReviewDecision = (review: ReviewRecord): boolean =>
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

const deduplicateReviewActions = (actions?: ReviewAction[]): ReviewAction[] => {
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

const reviewFor = (reviews: Record<string, ReviewRecord>, row: LogRecord): ReviewRecord => {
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
const reviewTone = (status: ReviewStatus) => status === "Verified" || status === "Authorised" || status === "Revoked" ? "green" : status === "Unauthorised" ? "red" : "amber";
const recordCategory = (reviews: Record<string, ReviewRecord>, row: LogRecord) =>
  reviewFor(reviews, row).status === "Revoked" ? "Revoked" : row.accessCategory;
const latestRevocation = (reviews: Record<string, ReviewRecord>, row: LogRecord) =>
  [...reviewFor(reviews, row).actions].reverse().find(action => action.type === "Revoked");

function mapBackendAccessLogToRecord(item: any): LogRecord {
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
        `"${name.replace(/"/g, '""')}"`,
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
    const decBy = dec ? `"${dec.actor.replace(/"/g, '""')}(${dec.level})"` : '"—"';
    const decTime = dec ? `"${dec.timestamp}"` : '"—"';
    const line = [
      index + 1,
      `"${((isUnauthRow ? getUnauthorizedName(row, reviews) : row.name) || "").replace(/"/g, '""')}"`,
      isUnauthRow ? '""' : `"${(row.id || "—").replace(/"/g, '""')}"`,
      isUnauthRow ? '""' : `"${(row.department || "—").replace(/"/g, '""')}"`,
      isUnauthRow ? '""' : `"${(row.institution || "—").replace(/"/g, '""')}"`,
      isUnauthRow ? '""' : `"${(row.year || "—").replace(/"/g, '""')}"`,
      `"${isUnauthRow ? "Unauthorized" : category}"`,
      isUnauthRow ? '""' : `"${(accommodationOf(row) || "—").replace(/"/g, '""')}"`,
      `"${rev.status}"`,
      `"${row.dateTime}"`,
      `"${(row.block || "").replace(/"/g, '""')}"`,
      `"${(row.guard || "")} (${row.guardNumber || ""})"`,
      `"${actionTaken.replace(/"/g, '""')}"`,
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

const missingValues = ["", "not available", "not identified", "unknown", "n/a", "null", "undefined", "—", "-"];
const logValue = (value?: string | null) => (value && !missingValues.includes(value.trim().toLowerCase()) ? value : "-");
const accommodationOf = (row: LogRecord) => (row.residence === "Day scholar" ? "Day Scholar" : row.residence);

function AuditTable({
  rows,
  reviews,
  title = "AUDIT LOG",
  plainNames = false,
  fieldVisibility = DEFAULT_LOG_FIELD_VISIBILITY,
  isUnauthorizedOnly = false,
  hideInstituteColumn = false,
}: {
  rows: LogRecord[];
  reviews: Record<string, ReviewRecord>;
  title?: string;
  hideCommonInfo?: boolean;
  plainNames?: boolean;
  fieldVisibility?: LogFieldVisibility;
  isUnauthorizedOnly?: boolean;
  hideInstituteColumn?: boolean;
}) {
  const { isTamil, tr } = useLanguage();
  const [selected, setSelected] = useState<LogRecord | null>(null);
  const review = selected ? reviewFor(reviews, selected) : null;
  const revocation = selected ? latestRevocation(reviews, selected) : undefined;
  const isRevoked = review?.status === "Revoked";

  const isUnauthorizedView = isUnauthorizedOnly;
  const hasAuthorizedRows = rows.some(row => {
    const rowRev = reviewFor(reviews, row);
    const cat = recordCategory(reviews, row);
    return !isRowUnauthorized(row, rowRev) && cat !== "Misbehaviour" && cat !== "Revoked";
  });

  const isSelectedUnauthorized =
    selected && isRowUnauthorized(selected, reviewFor(reviews, selected));

  const realText = (val?: string | null): string | null => {
    if (!val) return null;
    const trimmed = String(val).trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (
      missingValues.includes(lower) ||
      lower === "not recorded" ||
      lower === "no action recorded" ||
      lower === "no action recorded yet" ||
      lower === "none"
    ) {
      return null;
    }
    return trimmed;
  };

  return <>
    {title && <div className="list-label">{rows.length} {tr("RECORDS", "பதிவுகள்")} · {title}</div>}
    {rows.length > 0 && (
      <div className="incident-type-legend" role="note" aria-label={tr("Record type legend", "பதிவு வகை நிறக் குறிப்பு")}>
        {!isUnauthorizedView && hasAuthorizedRows && (
          <span className="incident-legend-item">
            <span className="incident-legend-dot authorised" aria-hidden="true" />
            <span>{tr("Authorised", "அனுமதிக்கப்பட்டது")}</span>
          </span>
        )}
        <span className="incident-legend-item">
          <span className="incident-legend-dot misbehave" aria-hidden="true" />
          <span>{tr("Misbehave", "தவறான நடத்தை")}</span>
        </span>
        <span className="incident-legend-item">
          <span className="incident-legend-dot unauthorised" aria-hidden="true" />
          <span>{tr("Unauthorised", "அனுமதியற்றது")}</span>
        </span>
      </div>
    )}
    <div className="audit-table-wrap">
      {isUnauthorizedView ? (
        <table className="audit-table unauthorized-table">
          <thead>
            <tr>
              <th>{tr("S.No", "வ.எண்")}</th>
              <th>{tr("Name", "பெயர்")}</th>
              <th>{tr("Address", "முகவரி")}</th>
              <th>{tr("Contact Number", "தொலைபேசி எண்")}</th>
              <th>{tr("Location", "இடம்")}</th>
              <th>{tr("Report", "அறிக்கை")}</th>
              <th>{tr("Date & Time", "தேதி & நேரம்")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const name = getUnauthorizedName(row, reviews);
              const address = getUnauthorizedAddress(row, reviews);
              const contact = getUnauthorizedContact(row, reviews);
              const location = getUnauthorizedLocation(row, reviews);
              const actionTaken = getUnauthorizedAction(reviews, row);
              const dateTime = getUnauthorizedDateTime(row, reviews);

              return (
                <tr key={`${row.logId || row.name}-${row.dateTime}-${index}`}>
                  <td>{index + 1}</td>
                  <td>
                    <button
                      type="button"
                      className="table-name-link unauthorised"
                      onClick={() => setSelected(row)}
                    >
                      {name}
                    </button>
                  </td>
                  <td title={address}>{address}</td>
                  <td>{contact}</td>
                  <td title={location}>{location}</td>
                  <td title={actionTaken} className="action-taken-cell"><strong>{actionTaken}</strong></td>
                  <td>{dateTime}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <table className="audit-table">
          <thead>
            <tr>
              <th>{tr("S.No", "வ.எண்")}</th>
              <th>{tr("Name", "பெயர்")}</th>
              <th>{tr("Reg No", "பதிவு எண்")}</th>
              <th>{tr("Dept", "துறை")}</th>
              {!hideInstituteColumn && <th>{tr("Institute", "நிறுவனம்")}</th>}
              <th>{tr("Year", "ஆண்டு")}</th>
              <th>{tr("Category", "வகை")}</th>
              <th>{tr("Accommodation", "தங்குமிடம்")}</th>
              <th>{tr("Report", "அறிக்கை")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const rowReview = reviewFor(reviews, row);
              const category = recordCategory(reviews, row);
              const isUnauthRow = isRowUnauthorized(row, rowReview);
              const isMisbehaveRow = !isUnauthRow && (category === "Misbehaviour" || category === "Revoked");
              const nameVariant = isUnauthRow ? "unauthorised" : isMisbehaveRow ? "misbehave" : "authorised";
              const actionTakenText = isUnauthRow
                ? getUnauthorizedAction(reviews, row)
                : getActionTaken(reviews, row);
              const unauthName = getUnauthorizedName(row, reviews);

              return (
                <tr key={`${row.logId || row.name}-${row.dateTime || row.time}-${index}`}>
                  <td>{index + 1}</td>
                  <td>
                    <button
                      type="button"
                      className={`table-name-link ${nameVariant}`}
                      onClick={() => setSelected(row)}
                    >
                      {isUnauthRow ? unauthName : logValue(row.name)}
                    </button>
                    {!plainNames && (
                      <div className="record-badges">
                        {isUnauthRow ? (
                          <Status tone="red">{tr("Unauthorized", "அனுமதியற்றது")}</Status>
                        ) : (
                          <>
                            <Status tone={row.tone}>{translateStatusText(isTamil, row.event)}</Status>
                            <Status tone={category === "Authorized" || category === "Revoked" ? "green" : category === "Visitors" ? "amber" : "red"}>{translateStatusText(isTamil, category)}</Status>
                            <Status tone={reviewTone(rowReview.status)}>{translateStatusText(isTamil, rowReview.status)}</Status>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                  <td>{isUnauthRow ? "" : logValue(row.id)}</td>
                  <td>{isUnauthRow ? "" : logValue(row.department)}</td>
                  {!hideInstituteColumn && <td>{isUnauthRow ? "" : logValue(row.institution)}</td>}
                  <td>{isUnauthRow ? "" : logValue(row.year?.replace("Year ", ""))}</td>
                  <td>{isUnauthRow ? tr("Unauthorized", "அனுமதியற்றது") : isMisbehaveRow ? tr("Misbehave", "தவறான நடத்தை") : translateStatusText(isTamil, category)}</td>
                  <td>{isUnauthRow ? "" : logValue(accommodationOf(row))}</td>
                  <td className="action-taken-cell" title={actionTakenText}>{actionTakenText}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>

    {selected && (() => {
      const selectedCat = recordCategory(reviews, selected);
      const selectedIsUnauth = Boolean(isSelectedUnauthorized);
      const selectedIsMisbehave = !selectedIsUnauth && (selectedCat === "Misbehaviour" || selectedCat === "Revoked");
      const displayName = selectedIsUnauth
        ? realText(getUnauthorizedName(selected, reviews)) || tr("External Visitor", "வெளி பார்வையாளர்")
        : realText(selected.name) || tr("Student", "மாணவர்");
      const badgeLabel = selectedIsUnauth
        ? tr("Unauthorised", "அனுமதியற்றது")
        : isRevoked
        ? tr("Revoked", "ரத்து செய்யப்பட்டது")
        : selectedIsMisbehave
        ? tr("Misbehave", "தவறான நடத்தை")
        : tr("Authorised", "அனுமதிக்கப்பட்டது");
      const badgeTone = selectedIsUnauth || selectedIsMisbehave ? "red" : "green";

      const detailItems: Array<{ label: string; value: string }> = [];
      const addedLabels = new Set<string>();
      const pushDetail = (label: string, value?: string | null) => {
        const clean = realText(value);
        if (!clean || addedLabels.has(label)) return;
        addedLabels.add(label);
        detailItems.push({ label, value: clean });
      };

      const rawAction = selectedIsUnauth
        ? realText(getUnauthorizedAction(reviews, selected))
        : realText(getActionTaken(reviews, selected));
      const dec = getDecisionDetails(reviews, selected);

      if (selectedIsUnauth) {
        const unauthLoc = realText(getUnauthorizedLocation(selected, reviews)) || realText(selected.block);
        const unauthDt = realText(getUnauthorizedDateTime(selected, reviews)) || realText(selected.dateTime?.replace("T", " "));
        const unauthNotes = realText(selected.guardNotes);
        pushDetail(tr("Contact Number", "தொலைபேசி எண்"), getUnauthorizedContact(selected, reviews));
        pushDetail(tr("Address", "முகவரி"), getUnauthorizedAddress(selected, reviews));
        pushDetail(tr("Purpose", "நோக்கம்"), getUnauthorizedPurpose(selected, reviews));
        pushDetail(tr("Location", "இடம்"), unauthLoc);
        pushDetail(tr("Date & Time", "தேதி & நேரம்"), unauthDt);
        pushDetail(tr("Recorded By", "பதிவு செய்தவர்"), selected.guard);
        pushDetail(tr("Notes", "குறிப்புகள்"), unauthNotes);
        if (rawAction && rawAction !== unauthNotes) {
          pushDetail(tr("Action Taken", "எடுத்த நடவடிக்கை"), rawAction);
        }
        if (dec) {
          pushDetail(tr("Reviewed By", "மதிப்பாய்வு செய்தவர்"), dec.actor);
          pushDetail(tr("Reviewed At", "மதிப்பாய்வு நேரம்"), dec.timestamp);
        }
      } else {
        if (fieldVisibility.registerNumber !== false) {
          pushDetail(
            selected.personType === "Student" ? tr("Register Number", "பதிவு எண்") : tr("ID Number", "அடையாள எண்"),
            selected.id,
          );
        }
        pushDetail(tr("Roll Number", "வரிசை எண்"), selected.rollNumber);
        if (fieldVisibility.institute !== false) pushDetail(tr("Institute", "நிறுவனம்"), selected.institution);
        if (fieldVisibility.department !== false) pushDetail(tr("Department", "துறை"), selected.department);
        if (fieldVisibility.year !== false) pushDetail(tr("Year", "ஆண்டு"), selected.year?.replace("Year ", ""));
        if (fieldVisibility.batch !== false) pushDetail(tr("Batch", "தொகுதி"), selected.batch);
        if (fieldVisibility.accommodationType !== false) pushDetail(tr("Accommodation", "தங்குமிடம்"), accommodationOf(selected));
        if (fieldVisibility.hostelName !== false) pushDetail(tr("Hostel", "விடுதி"), selected.hostel);
        if (fieldVisibility.roomNumber !== false) pushDetail(tr("Room", "அறை"), selected.room);
        if (fieldVisibility.transportationType !== false) pushDetail(tr("Transport", "போக்குவரத்து"), selected.transport);
        if (fieldVisibility.boardingPoint !== false) pushDetail(tr("Boarding Point", "ஏறும் இடம்"), selected.pickup);
        if (fieldVisibility.routeNumber !== false) pushDetail(tr("Route Number", "வழி எண்"), selected.routeNumber);
        pushDetail(tr("Phone Number", "தொலைபேசி எண்"), selected.phoneNumber);
        pushDetail(tr("Person to Meet", "சந்திக்க வேண்டிய நபர்"), selected.hostName);
        pushDetail(tr("Purpose of Visit", "வருகையின் நோக்கம்"), selected.visitPurpose);
        pushDetail(tr("Location / Gate", "இடம் / வாயில்"), selected.block);
        pushDetail(tr("Date & Time", "தேதி & நேரம்"), selected.dateTime?.replace("T", " "));
        pushDetail(tr("Recorded By", "பதிவு செய்தவர்"), selected.guard);
        const notes = realText(selected.guardNotes);
        if (!selectedIsUnauth && !selectedIsMisbehave) {
          const photoMatch = (notes || rawAction || "").match(/(\d+(?:\.\d+)?)\s*%/)?.[1];
          if (photoMatch) {
            pushDetail(tr("Photo Match", "புகைப்படப் பொருத்தம்"), `${photoMatch}%`);
          }
        } else {
          pushDetail(tr("Notes", "குறிப்புகள்"), notes);
          if (rawAction && rawAction !== notes) {
            pushDetail(tr("Action Taken", "எடுத்த நடவடிக்கை"), rawAction);
          }
        }
        if (isRevoked && revocation?.reason) {
          pushDetail(tr("Revocation Reason", "ரத்து காரணம்"), revocation.reason);
          pushDetail(tr("Revoked By", "ரத்து செய்தவர்"), revocation.actor);
        } else if (dec) {
          pushDetail(tr("Reviewed By", "மதிப்பாய்வு செய்தவர்"), dec.actor);
          pushDetail(tr("Reviewed At", "மதிப்பாய்வு நேரம்"), dec.timestamp);
        }
      }

      const proofImg = realText(selected.proofPhoto);
      const showSeparateProof = Boolean(proofImg && proofImg !== selected.photo);

      return (
        <div className="dialog-backdrop" role="presentation" onClick={() => setSelected(null)}>
          <section
            className="confirm-dialog cso-detail-modal record-popup-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-popup-title"
            onClick={e => e.stopPropagation()}
          >
            <div className="cso-modal-head">
              <div className="record-popup-hero">
                {selected.photo ? (
                  <img
                    src={selected.photo}
                    alt={displayName}
                    className={`record-popup-photo ${getPhotoDeviationClass({
                      isUnauthorized: selectedIsUnauth,
                      residence: selected.residence,
                      transport: selected.transport,
                      routeNumber: selected.routeNumber,
                    })}`}
                  />
                ) : (
                  <div className="record-popup-avatar">
                    <CircleUserRound size={34} />
                  </div>
                )}
                <div>
                  <h2 id="record-popup-title">{displayName}</h2>
                  <div style={{ marginTop: 6 }}>
                    <Status tone={badgeTone}>{badgeLabel}</Status>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={tr("Close", "மூடு")}
                onClick={() => setSelected(null)}
              >
                <X size={17} />
              </button>
            </div>

            {detailItems.length > 0 && (
              <dl className="cso-detail-grid" style={{ marginTop: 14 }}>
                {detailItems.map(item => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {(showSeparateProof || selected.voiceNote) && (
              <div className="record-popup-evidence">
                {showSeparateProof && proofImg && (
                  <div>
                    <span className="record-popup-evidence-label">{tr("Proof Photograph", "ஆதாரப் புகைப்படம்")}</span>
                    <img src={proofImg} alt="Proof Photograph" className="report-media-img" />
                  </div>
                )}
                {selected.voiceNote && (
                  <div>
                    <span className="record-popup-evidence-label">{tr("Voice Note", "குரல் குறிப்பு")}</span>
                    <audio controls preload="metadata" src={selected.voiceNote} className="report-voice-audio" />
                  </div>
                )}
              </div>
            )}

            <div className="dialog-actions" style={{ marginTop: 16 }}>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                {tr("Close", "மூடு")}
              </Button>
            </div>
          </section>
        </div>
      );
    })()}
  </>;
}

type WorklogDesignation = typeof adminPortalDesignations[number] | "Student Affair" | "Staff" | "Super Admin";

type WorklogEntry = {
  name: string;
  officerId: string;
  email: string;
  designation: WorklogDesignation;
  institution: string;
  entry: string;
  exit: string;
  durationMinutes: number;
  day: string;
  date: string;
  devices?: number;
};

type ActiveDeviceCount = {
  user_id: number;
  username: string;
  full_name: string;
  role: string;
  phone?: string | null;
  institution_id?: number | null;
  device_count: number;
  is_active?: boolean;
  first_login_at?: string | null;
  last_login_at?: string | null;
  logged_out_at?: string | null;
};

const ROLE_TO_DESIGNATION: Record<Role, WorklogDesignation> = {
  security: "Security",
  warden: "Hostel Warden",
  staff: "Staff",
  supervisor: "Campus Supervisor",
  "access-supervisor": "Campus Supervisor",
  students: "Student Affair",
  welfare: "Student Welfare",
  admin: "Super Admin",
  cso: "CSO",
  manager: "Institute Manager",
};

const worklogEntries: WorklogEntry[] = [];

function useActiveDeviceCounts() {
  const [counts, setCounts] = useState<ActiveDeviceCount[]>([]);

  useEffect(() => {
    let active = true;
    const fetchCounts = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/auth/device-counts`);
        if (res.ok && active) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setCounts(data);
          }
        }
      } catch {
        // retain previous counts when offline
      }
    };
    void fetchCounts();
    const timer = setInterval(() => void fetchCounts(), 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return counts;
}

function formatDuration(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function formatLoginClockTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function buildLiveSessionWorklogEntry(
  session: StoredSession | null | undefined,
  nowMs: number,
  targetDay: string,
  deviceCount = 1,
): WorklogEntry | null {
  if (!session || !session.role) return null;
  const loginTs = session.timestamp || nowMs;
  const durationMinutes = Math.max(1, Math.floor((nowMs - loginTs) / 60000));
  const meta = roleMeta[session.role];
  const officerId =
    meta?.guardNumber ||
    meta?.supervisorNumber ||
    `${session.role.slice(0, 3).toUpperCase()}-LIVE`;
  return {
    name: session.fullName || meta?.name || session.username,
    officerId,
    email: session.email || `${session.username}@srmtrichy.edu.in`,
    designation: ROLE_TO_DESIGNATION[session.role] || "Security",
    institution: session.role === "admin" ? "All institutions" : getSessionInstitution(session),
    entry: formatLoginClockTime(loginTs),
    exit: "—",
    durationMinutes,
    day: "Today",
    date: targetDay,
    devices: deviceCount,
  };
}

function mergeWorklogWithDevices(
  baseEntries: WorklogEntry[],
  deviceCounts: ActiveDeviceCount[],
  session: StoredSession | null | undefined,
  nowMs: number,
  todayIso: string,
  activityLogs: LogRecord[] = [],
): WorklogEntry[] {
  const dcByName = new Map<string, ActiveDeviceCount>();
  deviceCounts.forEach(dc => {
    dcByName.set(dc.full_name.trim().toLowerCase(), dc);
  });

  const liveEntry = buildLiveSessionWorklogEntry(session, nowMs, todayIso, 1);
  if (liveEntry) {
    const liveDc = dcByName.get(liveEntry.name.trim().toLowerCase());
    if (liveDc) {
      liveEntry.devices = Math.max(1, liveDc.device_count);
    }
  }

  const seenKeys = new Set<string>();
  const result: WorklogEntry[] = [];

  if (liveEntry) {
    seenKeys.add(`${liveEntry.name.trim().toLowerCase()}|${liveEntry.date}`);
    result.push(liveEntry);
  }

  for (const dc of deviceCounts) {
    const roleKey = (dc.role || "security") as Role;
    const meta = roleMeta[roleKey];
    const parsedLastLogin = parseBackendUtcDate(dc.last_login_at || dc.first_login_at || undefined);
    const entryDateIso = parsedLastLogin ? getLocalIsoDate(parsedLastLogin) : todayIso;
    const key = `${dc.full_name.trim().toLowerCase()}|${entryDateIso}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    // Measure duration from the current session's login timestamp (last_login_at),
    // never from first_login_at days ago, so multi-day accounts don't accumulate 200h+.
    const loginTs = parsedLastLogin ? parsedLastLogin.getTime() : nowMs;
    const parsedLogout = dc.is_active === false ? parseBackendUtcDate(dc.logged_out_at || undefined) : null;
    const endTs = parsedLogout
      ? Math.max(loginTs, parsedLogout.getTime())
      : entryDateIso === todayIso
      ? Math.max(loginTs, nowMs)
      : Math.min(
          Math.max(loginTs, nowMs),
          new Date(
            parsedLastLogin ? parsedLastLogin.getFullYear() : new Date(nowMs).getFullYear(),
            parsedLastLogin ? parsedLastLogin.getMonth() : new Date(nowMs).getMonth(),
            parsedLastLogin ? parsedLastLogin.getDate() : new Date(nowMs).getDate(),
            23,
            59,
            59,
          ).getTime(),
        );
    const durationMinutes = Math.max(1, Math.min(24 * 60, Math.floor((endTs - loginTs) / 60000)));
    result.push({
      name: dc.full_name,
      officerId: meta?.guardNumber || meta?.supervisorNumber || `${dc.role.slice(0, 3).toUpperCase()}-${dc.user_id}`,
      email: `${dc.username}@srmtrichy.edu.in`,
      designation: ROLE_TO_DESIGNATION[roleKey] || "Security",
      institution:
        dc.role === "admin"
          ? "All institutions"
          : dc.institution_id
          ? institutionNameFromId(dc.institution_id)
          : DEFAULT_INSTITUTION,
      entry: formatLoginClockTime(loginTs),
      exit: parsedLogout ? formatLoginClockTime(parsedLogout.getTime()) : "—",
      durationMinutes,
      day: entryDateIso === todayIso ? "Today" : entryDateIso,
      date: entryDateIso,
      devices: dc.device_count,
    });
  }

  for (const item of baseEntries) {
    const key = `${item.name.trim().toLowerCase()}|${item.date}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const dcMatch = dcByName.get(item.name.trim().toLowerCase());
    result.push({
      ...item,
      devices: dcMatch ? dcMatch.device_count : (item.devices ?? (item.exit === "—" ? 1 : 0)),
    });
  }

  for (const logItem of activityLogs) {
    const guardName = (logItem.guard || "").trim();
    if (!guardName) continue;
    const logDate = (logItem.dateTime || "").slice(0, 10) || todayIso;
    const key = `${guardName.toLowerCase()}|${logDate}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const dcMatch = dcByName.get(guardName.toLowerCase());
    const scanTs = Date.parse((logItem.dateTime || "").replace(" ", "T"));
    const guardIdUpper = (logItem.guardNumber || "").trim().toUpperCase();
    const resolvedDesignation: WorklogDesignation = dcMatch?.role
      ? ROLE_TO_DESIGNATION[dcMatch.role as Role] || "Security"
      : guardIdUpper.startsWith("CSO")
      ? "CSO"
      : guardIdUpper.startsWith("SUP")
      ? "Campus Supervisor"
      : "Security";
    result.push({
      name: guardName,
      officerId: logItem.guardNumber || "SEC-LOG",
      email: `${guardName.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@srmtrichy.edu.in`,
      designation: resolvedDesignation,
      institution: normalizeInstitutionName(logItem.institution || DEFAULT_INSTITUTION),
      entry: Number.isNaN(scanTs) ? "08:00" : formatLoginClockTime(scanTs),
      exit: "—",
      durationMinutes: 1,
      day: logDate === todayIso ? "Today" : logDate,
      date: logDate,
      devices: dcMatch ? dcMatch.device_count : 0,
    });
  }

  return result;
}

function OfficerDetailView({
  officer,
  allRows,
  allScans,
  onBack,
  webLayout = false,
  hideAuthorized = false,
}: {
  officer: WorklogEntry;
  allRows: WorklogEntry[];
  allScans: LogRecord[];
  onBack: () => void;
  webLayout?: boolean;
  hideAuthorized?: boolean;
}) {
  const { isTamil, tr } = useLanguage();
  const officerWorklogs = allRows.filter(item => item.name === officer.name);
  const officerScans = allScans.filter(
    row => row.guard === officer.name && (!hideAuthorized || row.accessCategory !== "Authorized"),
  );
  const initials = officer.name.split(" ").map(part => part[0]).join("");
  const officerDeviceCount = officer.devices ?? (officer.exit === "—" ? 1 : 0);

  return <>
    {webLayout ? (
      <section className="cso-web-toolbar-card" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <button type="button" className="cso-bulk-toggle-btn" onClick={onBack}>
            <ArrowLeft size={15} />
            {tr("Back to User Worklog", "பணிப் பதிவுக்குத் திரும்பு")}
          </button>
          <div className="cso-toolbar-title-group">
            <h2>{tr("Officer details", "அதிகாரி விவரங்கள்")}</h2>
            <p>{tr("Worklog & scan activity", "பணிப் பதிவு & ஸ்கேன் செயல்பாடு")}</p>
          </div>
        </div>
        <Status tone="green">{tr("Active", "செயலில்")}</Status>
      </section>
    ) : (
      <TopBar title={tr("Officer details", "அதிகாரி விவரங்கள்")} subtitle={tr("Worklog & scan activity", "பணிப் பதிவு & ஸ்கேன் செயல்பாடு")} back={onBack} />
    )}
    <div className={webLayout ? "page-content cso-web-page" : "page-content"}>
      <section className="officer-detail-head">
        <div className="person-avatar">{initials}</div>
        <div>
          <span>{tr("OFFICER PROFILE", "அதிகாரி சுயவிவரம்")}</span>
          <h1>{officer.name}</h1>
          <p>{translateDesignation(isTamil, officer.designation)} · {officer.institution}</p>
        </div>
        <Status tone="green">{tr("Active", "செயலில்")}</Status>
      </section>
      <div className="officer-scan-stats">
        <div><strong>{officerScans.length}</strong><span>{tr(hideAuthorized ? "Incident records" : "Total scans performed", "மொத்த ஸ்கேன்கள்")}</span></div>
        {!hideAuthorized && (
          <div><strong>{officerScans.filter(row => row.accessCategory === "Authorized").length}</strong><span>{tr("Authorized detected", "அங்கீகரிக்கப்பட்டவை")}</span></div>
        )}
        <div><strong>{officerScans.filter(row => row.accessCategory === "Unauthorized").length}</strong><span>{tr("Unauthorized detected", "அனுமதியற்றவை")}</span></div>
      </div>
      <section className="info-card officer-info">
        <div className="card-kicker"><IdCard size={15} />{tr("OFFICER DETAILS", "அதிகாரி விவரங்கள்")}</div>
        <dl>
          <div><dt>{tr("Name", "பெயர்")}</dt><dd>{officer.name}</dd></div>
          <div><dt>{tr("Officer ID", "அதிகாரி எண்")}</dt><dd>{officer.officerId}</dd></div>
          <div><dt>{tr("Designation", "பதவி")}</dt><dd>{translateDesignation(isTamil, officer.designation)}</dd></div>
          <div><dt>{tr("Institution", "நிறுவனம்")}</dt><dd>{officer.institution}</dd></div>
          <div><dt>{tr("No. of Devices", "சாதனங்களின் எண்ணிக்கை")}</dt><dd>{officerDeviceCount}</dd></div>
          {usesMailIdForDesignation(officer.designation) && <div><dt>{tr("Email", "மின்னஞ்சல்")}</dt><dd>{officer.email}</dd></div>}
        </dl>
      </section>
      <div className="list-label">{tr("WORKLOG HISTORY", "பணிப் பதிவு வரலாறு")}</div>
      <div className="login-event-list worklog-list officer-history">
        {officerWorklogs.map((item, index) => (
          <article key={`${item.name}${item.day}${index}`}>
            <div className="login-dot"><FileClock size={16} /></div>
            <div className="worklog-person">
              <strong>{item.day}</strong>
              <span>{translateDesignation(isTamil, item.designation)} · {item.institution}</span>
              <small>{formatDuration(item.durationMinutes)} {tr("used since login", "உள்நுழைந்ததிலிருந்து பயன்படுத்தியது")}</small>
            </div>
            <div className="worklog-times">
              <div><span>{tr("Login", "உள்நுழைவு")}</span><strong>{item.entry}</strong></div>
              <div><span>{tr("Logout", "வெளியேற்றம்")}</span><strong>{item.exit === "—" ? tr("Active", "செயலில்") : item.exit}</strong></div>
              <div><span>{tr("Time used", "பயன்படுத்திய நேரம்")}</span><strong>{formatDuration(item.durationMinutes)}</strong></div>
            </div>
          </article>
        ))}
      </div>
      <div className="list-label officer-scan-label">{tr("SCAN RECORDS", "ஸ்கேன் பதிவுகள்")}</div>
      <div className="officer-scan-list">
        {officerScans.map(record => (
          <article key={recordKey(record)}>
            <div className={`scan-record-icon ${record.accessCategory === "Unauthorized" ? "danger" : ""}`}>
              {record.accessCategory === "Unauthorized" ? <ShieldAlert size={17} /> : <ShieldCheck size={17} />}
            </div>
            <div>
              <strong>{record.name}</strong>
              <span>{record.dateTime.replace("T", " ")} · {record.block}</span>
              <small>{record.id === "Not available" ? tr("Identity unavailable", "அடையாளம் இல்லை") : record.id}</small>
            </div>
            <Status tone={record.accessCategory === "Unauthorized" ? "red" : record.accessCategory === "Authorized" ? "green" : "amber"}>
              {translateStatusText(isTamil, record.accessCategory)}
            </Status>
          </article>
        ))}
      </div>
      {officerScans.length === 0 && (
        <div className="empty-state compact-empty">
          <ScanFace size={25} />
          <strong>{tr("No scan records", "ஸ்கேன் பதிவுகள் இல்லை")}</strong>
          <span>{tr("No scans are assigned to this officer in the current records.", "தற்போதைய பதிவுகளில் இந்த அதிகாரிக்கு ஸ்கேன்கள் இல்லை.")}</span>
        </div>
      )}
    </div>
  </>;
}

function SecurityWorklogTable({
  rows,
  scans,
  onSelectOfficer,
  showMisbehaviors = false,
  hideAuthorized = false,
  scanSummaryByName,
}: {
  rows: WorklogEntry[];
  scans: LogRecord[];
  onSelectOfficer: (name: string) => void;
  showMisbehaviors?: boolean;
  hideAuthorized?: boolean;
  scanSummaryByName?: Record<string, { authorized: number; unauthorized: number; misbehaviors: number; scans: number }>;
}) {
  const { isTamil, tr } = useLanguage();
  return (
    <div className="worklog-table-wrap">
      <table className="worklog-table">
        <thead>
          <tr>
            <th>{tr("S.No", "வ.எண்")}</th>
            <th>{tr("Name", "பெயர்")}</th>
            <th>{tr("Designation", "பதவி")}</th>
            <th>{tr("No. of Devices", "சாதனங்களின் எண்ணிக்கை")}</th>
            <th>{tr("Time used since login", "உள்நுழைந்ததிலிருந்து நேரம்")}</th>
            <th>{tr("Scans", "ஸ்கேன்கள்")}</th>
            {!hideAuthorized && <th>{tr("Authorized", "அங்கீகரிக்கப்பட்டவை")}</th>}
            <th>{tr("Unauthorized", "அனுமதியற்றவை")}</th>
            {showMisbehaviors && <th>{tr("Misbehave", "தவறான நடத்தை")}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((item, index) => {
            const officerScans = scans.filter(row => row.guard === item.name);
            const localAuth = hideAuthorized ? 0 : officerScans.filter(row => row.accessCategory === "Authorized").length;
            const localUnauth = officerScans.filter(row => row.accessCategory === "Unauthorized").length;
            const dbStats = scanSummaryByName?.[item.name.trim().toLowerCase()];
            const authorizedCount = hideAuthorized ? 0 : (showMisbehaviors && dbStats ? Math.max(localAuth, dbStats.authorized) : localAuth);
            const unauthorizedCount = showMisbehaviors && dbStats ? Math.max(localUnauth, dbStats.unauthorized) : localUnauth;
            const misbehaviorCount = showMisbehaviors ? (dbStats?.misbehaviors ?? 0) : 0;
            const scansCount = hideAuthorized
              ? unauthorizedCount + misbehaviorCount
              : showMisbehaviors
              ? authorizedCount + unauthorizedCount + misbehaviorCount
              : officerScans.length;
            const deviceCount = item.devices ?? 0;
            return (
              <tr key={`${item.name}${item.day}${index}`}>
                <td>{index + 1}</td>
                <td>
                  <button className="worklog-name-button" onClick={() => onSelectOfficer(item.name)}>
                    {item.name}
                  </button>
                </td>
                <td>
                  <span className={`designation-badge designation-${item.designation.toLowerCase().replace(" ", "-")}`}>
                    {translateDesignation(isTamil, item.designation)}
                  </span>
                </td>
                <td>
                  <span
                    className={`worklog-count ${deviceCount > 0 ? "authorized" : ""}`}
                    style={deviceCount === 0 ? { background: "#f1f5f9", color: "#64748b" } : undefined}
                  >
                    {deviceCount}
                  </span>
                </td>
                <td>
                  <div className="worklog-usage-cell">
                    <strong>{formatDuration(item.durationMinutes)}</strong>
                    <small>
                      {tr("Since", "தொடக்கம்")} {item.entry}
                      {item.exit === "—" ? ` · ${tr("Active", "செயலில்")}` : `–${item.exit}`}
                    </small>
                  </div>
                </td>
                <td><strong>{scansCount}</strong></td>
                {!hideAuthorized && (
                  <td>
                    <span className="worklog-count authorized">
                      {authorizedCount}
                    </span>
                  </td>
                )}
                <td>
                  <span className="worklog-count unauthorized">
                    {unauthorizedCount}
                  </span>
                </td>
                {showMisbehaviors && (
                  <td>
                    <span className="worklog-count" style={{ background: "#fef3c7", color: "#b45309" }}>
                      {misbehaviorCount}
                    </span>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function UnauthorisedEntriesTable({
  rows,
  reviews,
}: {
  rows: LogRecord[];
  reviews: Record<string, ReviewRecord>;
}) {
  const { isTamil, tr } = useLanguage();
  const [selected, setSelected] = useState<LogRecord | null>(null);

  const getStatus = (row: LogRecord) => {
    const rev = reviewFor(reviews, row);
    if (rev.status === "Authorised" || row.decision === "Authorised") {
      return { label: "Allowed", tone: "green" as const };
    }
    if (rev.status === "Verified") {
      return { label: "Verified", tone: "green" as const };
    }
    if (rev.status === "Unauthorised" || row.decision === "Denied" || row.event === "Denied") {
      return { label: "Denied", tone: "red" as const };
    }
    if (rev.status === "Pending Verification") {
      return { label: "Pending", tone: "amber" as const };
    }
    if ((row.event as any) === "Flagged" || (row.decision as any) === "Flagged") {
      return { label: "Flagged", tone: "amber" as const };
    }
    return { label: row.decision || row.event || "Denied", tone: (row.tone || "red") as any };
  };

  return (
    <>
      <div className="audit-table-wrap supervisor-audit-table-wrap">
        <table className="audit-table unauthorized-table supervisor-audit-table">
          <thead>
            <tr>
              <th>{tr("S.No", "வ.எண்")}</th>
              <th>{tr("Name", "பெயர்")}</th>
              <th>{tr("Contact Number", "தொலைபேசி எண்")}</th>
              <th>{tr("Report", "அறிக்கை")}</th>
              <th>{tr("Date & Time", "தேதி & நேரம்")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const name = getUnauthorizedName(row, reviews);
              const contact = getUnauthorizedContact(row, reviews);
              const actionTaken = getUnauthorizedAction(reviews, row);
              const dateTime = getUnauthorizedDateTime(row, reviews);

              return (
                <tr
                  key={recordKey(row)}
                  onClick={() => setSelected(row)}
                  className="clickable-row"
                >
                  <td>{index + 1}</td>
                  <td>
                    <strong>{name}</strong>
                    <div className="record-badges">
                      <Status tone="red">{tr("Unauthorized", "அனுமதியற்றது")}</Status>
                    </div>
                  </td>
                  <td>{contact}</td>
                  <td title={actionTaken} className="action-taken-cell"><strong>{actionTaken}</strong></td>
                  <td>{dateTime}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {selected && (
        <section className="audit-profile supervisor-log-details log-details-panel">
          <div className="supervisor-log-details-head">
            <div>
              <span>{tr("UNAUTHORIZED RECORD DETAILS", "அனுமதியற்ற பதிவு விவரங்கள்")}</span>
              <h2>{getUnauthorizedName(selected, reviews)}</h2>
              <p><span className="status status-red">{tr("Unauthorized", "அனுமதியற்றது")}</span> · {getUnauthorizedLocation(selected, reviews)}</p>
            </div>
            <button onClick={() => setSelected(null)} aria-label={tr("Close log details", "பதிவு விவரங்களை மூடு")}>
              <X size={18} />
            </button>
          </div>

          <div className="audit-detail-section supervisor-review-highlight">
            <div className="audit-detail-title">{tr("SUPERVISOR / CSO DECISION & REPORT", "மேற்பார்வையாளர் / CSO முடிவு & அறிக்கை")}</div>
            <dl>
              <div><dt>{tr("Verification Decision", "சரிபார்ப்பு முடிவு")}</dt><dd><Status tone={getStatus(selected).tone}>{translateStatusText(isTamil, getStatus(selected).label)}</Status></dd></div>
              <div><dt>{tr("Report", "அறிக்கை")}</dt><dd className="action-taken-detail"><strong>{getUnauthorizedAction(reviews, selected)}</strong></dd></div>
              {(() => {
                const dec = getDecisionDetails(reviews, selected);
                if (dec) {
                  return (
                    <>
                      <div><dt>{tr("Decision Made By", "முடிவெடுத்தவர்")}</dt><dd>{dec.actor} ({dec.role} · {dec.actorNumber})</dd></div>
                      <div><dt>{tr("Decision Date & Time", "முடிவு தேதி & நேரம்")}</dt><dd>{dec.timestamp}</dd></div>
                    </>
                  );
                }
                return <div><dt>{tr("Decision Status", "முடிவு நிலை")}</dt><dd>{tr("Pending Review", "மதிப்பாய்வு நிலுவையில்")}</dd></div>;
              })()}
            </dl>
          </div>

          <div className="audit-detail-section unauthorized-detail-section">
            <div className="audit-detail-title">{tr("UNAUTHORIZED RECORD INFORMATION", "அனுமதியற்ற பதிவு விவரம்")}</div>
            <dl>
              <div><dt>{tr("S.No", "வ.எண்")}</dt><dd>{rows.indexOf(selected) + 1}</dd></div>
              <div><dt>{tr("Name", "பெயர்")}</dt><dd><strong>{getUnauthorizedName(selected, reviews)}</strong></dd></div>
              <div><dt>{tr("Address", "முகவரி")}</dt><dd>{getUnauthorizedAddress(selected, reviews)}</dd></div>
              <div><dt>{tr("Contact Number", "தொலைபேசி எண்")}</dt><dd>{getUnauthorizedContact(selected, reviews)}</dd></div>
              <div><dt>{tr("Location", "இடம்")}</dt><dd>{getUnauthorizedLocation(selected, reviews)}</dd></div>
              {getUnauthorizedPurpose(selected, reviews) !== "Not Available" && <div><dt>{tr("Purpose", "நோக்கம்")}</dt><dd>{getUnauthorizedPurpose(selected, reviews)}</dd></div>}
              <div><dt>{tr("Date & Time", "தேதி & நேரம்")}</dt><dd>{getUnauthorizedDateTime(selected, reviews)}</dd></div>
              <div><dt>{tr("Report", "அறிக்கை")}</dt><dd className="action-taken-detail"><strong>{getUnauthorizedAction(reviews, selected)}</strong></dd></div>
              <div><dt>{tr("Assigned Gate / Location", "ஒதுக்கப்பட்ட வாயில் / இடம்")}</dt><dd>{selected.block}</dd></div>
              <div><dt>{tr("Security Guard / Officer", "பாதுகாப்பு காவலர் / அதிகாரி")}</dt><dd>{selected.guard ? `${selected.guard} (${selected.guardNumber || "SG"})` : "Security Officer"}</dd></div>
              {selected.guardNotes && <div><dt>{tr("Security Guard Notes", "பாதுகாப்பு காவலர் குறிப்புகள்")}</dt><dd>{selected.guardNotes}</dd></div>}
            </dl>
          </div>
        </section>
      )}
    </>
  );
}

function SupervisorHome({
  go,
  reviews = {},
  logs,
  session,
}: {
  go: (screen: Screen) => void;
  reviews?: Record<string, ReviewRecord>;
  logs?: LogRecord[];
  session?: StoredSession | null;
}) {
  const { tr } = useLanguage();
  const [misbehaviourCount, setMisbehaviourCount] = useState<number>(0);
  const [unauthorisedReportCount, setUnauthorisedReportCount] = useState<number>(0);
  const [assignedGuards, setAssignedGuards] = useState<Array<{ block: string; name: string; status: string; isActive: boolean }>>([]);

  useEffect(() => {
    let isMounted = true;
    fetchReports()
      .then(data => {
        if (Array.isArray(data) && isMounted) {
          const openReports = data.filter(r => r.status !== "ACTION TAKEN" && r.status !== "REVOKED");
          setMisbehaviourCount(openReports.filter(r => r.classification === "AUTHORISED").length);
          setUnauthorisedReportCount(openReports.filter(r => r.classification === "UNAUTHORISED").length);
        }
      })
      .catch(() => {});

    getStoredSession()
      .then(session =>
        fetch(`${API_BASE_URL}/api/v1/guards/assigned`, {
          headers: session?.token ? { Authorization: `Bearer ${session.token}` } : {},
        }),
      )
      .then(r => (r.ok ? r.json() : []))
      .then(rows => {
        if (isMounted && Array.isArray(rows)) {
          setAssignedGuards(
            rows.map((g: any) => ({
              block: String(g?.current_gate || "Main Gate"),
              name: String(g?.name || "Security Officer"),
              status: g?.is_active === false ? "Off Duty" : String(g?.status || "On Duty"),
              isActive: g?.is_active !== false,
            })),
          );
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  const currentLogs = logs ?? logRows;
  const pendingUnauthEntriesCount = currentLogs.filter(
    row => isRowUnauthorized(row, reviewFor(reviews, row)) && reviewFor(reviews, row).status === "Pending Verification"
  ).length;
  const unauthorisedCount = unauthorisedReportCount + pendingUnauthEntriesCount;
  const activeGuardCount = assignedGuards.filter(g => g.isActive && g.status.toLowerCase() !== "off duty" && g.status.toLowerCase() !== "inactive").length;

  return <>
    <TopBar title="Campus Secure" subtitle={tr("Campus Supervisor Portal", "வளாக மேற்பார்வையாளர் தளம்")} action={<Status tone="green">{tr("Live", "நேரலை")}</Status>} />
    <div className="page-content"><ProfileHead role="supervisor" go={go} session={session} />
      <section className="supervisor-hero"><div><span>{tr("CAMPUS STATUS", "வளாக நிலை")}</span><strong>{activeGuardCount} / {assignedGuards.length}</strong><p>{tr("Assigned Security", "ஒதுக்கப்பட்ட பாதுகாப்பு")}</p></div><ShieldCheck size={55} /></section>
      <div className="dashboard-stats three">
        <div><span className="stat-icon blue-bg"><UserCog size={18} /></span><strong>{activeGuardCount}</strong><small>{tr("Security on duty", "பணியில் உள்ள காவலர்கள்")}</small></div>
        <div onClick={() => go("alerts")} style={{ cursor: "pointer" }}><span className="stat-icon amber-bg"><ShieldAlert size={18} /></span><strong>{misbehaviourCount}</strong><small>{tr("Misbehaviour", "தவறான நடத்தை")}</small></div>
        <div onClick={() => go("audit")} style={{ cursor: "pointer" }}><span className="stat-icon red-bg"><ShieldAlert size={18} /></span><strong>{unauthorisedCount}</strong><small>{tr("Unauthorised", "அனுமதியற்றவை")}</small></div>
      </div>
      <div className="section-heading compact"><div><h2>{tr("Block coverage", "தொகுதி பாதுகாப்பு")}</h2></div><button onClick={() => go("assignments")}>{tr("View", "பார்வை")}</button></div>
      {assignedGuards.length > 0 ? (
        <div className="coverage-list">
          {assignedGuards.map((g, i) => (
            <div key={`${g.block}-${g.name}-${i}`}>
              <span><MapPin size={16} /></span>
              <div><strong>{g.block}</strong><small>{g.name}</small></div>
              <Status tone={g.status.toLowerCase() === "break" ? "amber" : "green"}>{g.status}</Status>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty-state"><ShieldCheck size={24} /><strong>{tr("No security assigned yet", "பாதுகாப்பு ஒதுக்கீடு இல்லை")}</strong><span>{tr("Assigned guards created by CSO will appear here.", "CSO உருவாக்கிய காவலர்கள் இங்கே தோன்றும்.")}</span></div>
      )}
    </div>
  </>;
}

function Assignments({
  go,
  onAddAuditLog,
  editorName = "M. Rajesh",
  editorRole = "Campus Supervisor",
  institutionName,
  liveLocations = [],
  csoPermissions = DEFAULT_CSO_EDIT_PERMISSIONS,
}: {
  go: (screen: Screen) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
  editorName?: string;
  editorRole?: AuditLogItem["editorRole"];
  institutionName?: string;
  liveLocations?: CampusLocationItem[];
  csoPermissions?: CsoEditPermissions;
}) {
  const { tr } = useLanguage();
  const isCsoScope = editorRole === "CSO";
  const csoInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const [editing, setEditing] = useState<number | null>(null);
  const [bulkReassignOpen, setBulkReassignOpen] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [roleFilter, setRoleFilter] = useState<"all" | "security" | "supervisor">("all");
  const [selectedOfficer, setSelectedOfficer] = useState("");
  const [selectedBlock, setSelectedBlock] = useState("__keep__");
  const [updateBlock, setUpdateBlock] = useState(true);
  const [updateShiftTiming, setUpdateShiftTiming] = useState(true);
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("16:00");
  const [reassignReason, setReassignReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [isSavingReassign, setIsSavingReassign] = useState(false);
  const [officerNames, setOfficerNames] = useState<string[]>([]);
  type CsoAssignmentRow = {
    rowKey: string;
    id?: number;
    entityType: "security" | "supervisor";
    name: string;
    phone: string;
    institution: string;
    block: string;
    shift: string;
    shiftTiming: string;
    status: "Active" | "Inactive";
  };

  const to24HourTime = (raw: string, fallback = "08:00") => {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec((raw || "").trim());
    if (!m) return fallback;
    let h = Number(m[1]);
    const min = m[2];
    const mer = (m[3] || "").toUpperCase();
    if (mer === "PM" && h < 12) h += 12;
    if (mer === "AM" && h === 12) h = 0;
    return `${String(Math.max(0, Math.min(23, h))).padStart(2, "0")}:${min}`;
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
        if (isCsoScope) {
          const [guardRes, supRes] = await Promise.all([
            fetch(`${API_BASE_URL}/api/v1/guards/`, { headers }),
            fetch(`${API_BASE_URL}/api/v1/guards/supervisors`, { headers }),
          ]);
          if (!active) return;
          const guardRaw = guardRes.ok ? await guardRes.json() : [];
          const supRaw = supRes.ok ? await supRes.json() : [];
          const guardRows = Array.isArray(guardRaw)
            ? guardRaw.filter((r: any) => normalizeInstitutionName(r?.institution || DEFAULT_INSTITUTION) === csoInstitution)
            : [];
          const supRows = Array.isArray(supRaw)
            ? supRaw.filter((r: any) => normalizeInstitutionName(r?.institution || DEFAULT_INSTITUTION) === csoInstitution)
            : [];

          const mappedGuards: CsoAssignmentRow[] = guardRows.map((r: any, idx: number) => {
            const start = String(r?.shift_start || "08:00 AM").trim();
            const end = String(r?.shift_end || "04:00 PM").trim();
            const shiftName = String(r?.shift_name || "").trim();
            const activeFlag = r?.is_active !== false && String(r?.status || "Active").toLowerCase() !== "inactive";
            return {
              rowKey: `security-${r?.id ?? idx}`,
              id: typeof r?.id === "number" ? r.id : undefined,
              entityType: "security",
              name: String(r?.name || "Security Officer").trim(),
              phone: String(r?.phone || "—").trim() || "—",
              institution: normalizeInstitutionName(r?.institution || DEFAULT_INSTITUTION),
              block: String(r?.current_gate || "Main Gate").trim(),
              shift: shiftName && shiftName !== "General Shift" ? shiftName : inferShiftFromTime(start),
              shiftTiming: `${start} - ${end}`,
              status: activeFlag ? "Active" : "Inactive",
            };
          });

          const mappedSups: CsoAssignmentRow[] = supRows.map((r: any, idx: number) => ({
            rowKey: `supervisor-${r?.id ?? idx}`,
            id: typeof r?.id === "number" ? r.id : undefined,
            entityType: "supervisor",
            name: String(r?.name || "Campus Supervisor").trim(),
            phone: String(r?.phone || "—").trim() || "—",
            institution: normalizeInstitutionName(r?.institution || DEFAULT_INSTITUTION),
            block: String(r?.assigned_zone || "Main Campus Zone").trim(),
            shift: "Supervisor Duty",
            shiftTiming: "All Shifts",
            status: r?.is_active !== false ? "Active" : "Inactive",
          }));

          const allMapped = [...mappedGuards, ...mappedSups];
          setOfficerNames(Array.from(new Set(mappedGuards.map(m => m.name).filter(Boolean))));
          setCsoAssignments(allMapped);
          setGuards(mappedGuards.map(m => [m.block, m.name, m.shiftTiming]));
        } else {
          const res = await fetch(`${API_BASE_URL}/api/v1/guards/assigned`, { headers });
          if (!active || !res.ok) return;
          const rawRows = await res.json();
          if (Array.isArray(rawRows)) {
            const names = rawRows.map((r: any) => String(r?.name || "").trim()).filter(Boolean);
            setOfficerNames(Array.from(new Set(names)));
            const mapped: CsoAssignmentRow[] = rawRows.map((r: any, idx: number) => {
              const start = String(r?.shift_start || "08:00 AM").trim();
              const end = String(r?.shift_end || "04:00 PM").trim();
              const shiftName = String(r?.shift_name || "").trim();
              const activeFlag = r?.is_active !== false && String(r?.status || "Active").toLowerCase() !== "inactive";
              return {
                rowKey: `security-${r?.id ?? idx}`,
                id: typeof r?.id === "number" ? r.id : undefined,
                entityType: "security",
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
        }
      } catch {
        // leave empty when backend is offline
      }
    })();
    return () => {
      active = false;
    };
  }, [isCsoScope, csoInstitution]);

  const csoBlockOptions = useMemo(() => {
    const liveForInst = (liveLocations || [])
      .filter(loc => {
        if (loc.is_active === false) return false;
        const inst = normalizeInstitutionName(
          loc.institution_name || institutionNameFromId(loc.institution_id),
        );
        return inst === csoInstitution;
      })
      .map(loc => (loc.name || "").trim())
      .filter(Boolean);
    const fallback = INSTITUTION_BLOCKS[csoInstitution as keyof typeof INSTITUTION_BLOCKS] || [];
    const existingBlocks = csoAssignments.map(r => r.block).filter(Boolean);
    return Array.from(new Set([...(liveForInst.length > 0 ? liveForInst : fallback), ...existingBlocks])).sort((a, b) =>
      a.localeCompare(b),
    );
  }, [liveLocations, csoInstitution, csoAssignments]);

  const visibleAssignments = useMemo(
    () =>
      roleFilter === "all"
        ? csoAssignments
        : csoAssignments.filter(r => r.entityType === roleFilter),
    [csoAssignments, roleFilter],
  );

  const selectedRows = useMemo(
    () => csoAssignments.filter(r => selectedRowKeys.includes(r.rowKey)),
    [csoAssignments, selectedRowKeys],
  );

  const allVisibleSelected =
    visibleAssignments.length > 0 && visibleAssignments.every(r => selectedRowKeys.includes(r.rowKey));

  const toggleSelectAll = () => {
    const visibleKeys = visibleAssignments.map(r => r.rowKey);
    if (allVisibleSelected) {
      setSelectedRowKeys(prev => prev.filter(k => !visibleKeys.includes(k)));
    } else {
      setSelectedRowKeys(prev => Array.from(new Set([...prev, ...visibleKeys])));
    }
  };

  const toggleSelectRow = (rowKey: string) => {
    setSelectedRowKeys(prev =>
      prev.includes(rowKey) ? prev.filter(k => k !== rowKey) : [...prev, rowKey],
    );
  };

  const openBulkReassign = () => {
    if (selectedRows.length === 0) return;
    const firstSec = selectedRows.find(r => r.entityType === "security");
    const rawTiming = firstSec?.shiftTiming || "08:00 - 16:00";
    const [rawStart = "08:00", rawEnd = "16:00"] = rawTiming.split(/[–-]/).map(s => s.trim());
    setEditing(null);
    setSelectedBlock(csoBlockOptions[0] || "__keep__");
    setUpdateBlock(csoPermissions.currentGate);
    setUpdateShiftTiming(Boolean(firstSec) && csoPermissions.shiftTiming);
    setStartTime(to24HourTime(rawStart, "08:00"));
    setEndTime(to24HourTime(rawEnd, "16:00"));
    setReassignReason("");
    setReasonError("");
    setBulkReassignOpen(true);
  };

  const submitBulkReassign = async () => {
    if (selectedRows.length === 0) return;
    if (!updateBlock && !updateShiftTiming) {
      setReasonError(tr("Select Block/Location or Shift Timing to update.", "தொகுதி/இடம் அல்லது ஷிப்ட் நேரத்தைத் தேர்ந்தெடுக்கவும்."));
      return;
    }
    setIsSavingReassign(true);
    const nextShiftTiming = `${startTime}–${endTime}`;
    const nextShift = inferShiftFromTime(startTime);
    const targetBlock = updateBlock && selectedBlock !== "__keep__" ? selectedBlock : null;
    try {
      const session = await getStoredSession();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      };
      await Promise.all(
        selectedRows.map(async row => {
          if (!row.id || !session?.token) return;
          if (row.entityType === "security") {
            const payload: Record<string, any> = {};
            if (targetBlock) payload.current_gate = targetBlock;
            if (updateShiftTiming) {
              payload.shift_name = nextShift;
              payload.shift_start = startTime;
              payload.shift_end = endTime;
            }
            if (Object.keys(payload).length > 0) {
              await fetch(`${API_BASE_URL}/api/v1/guards/${row.id}`, {
                method: "PATCH",
                headers,
                body: JSON.stringify(payload),
              });
            }
          } else if (targetBlock) {
            await fetch(`${API_BASE_URL}/api/v1/guards/supervisors/${row.id}`, {
              method: "PATCH",
              headers,
              body: JSON.stringify({ assigned_zone: targetBlock }),
            });
          }
        }),
      );
    } catch {
      // retain optimistic UI update on offline mode
    } finally {
      setIsSavingReassign(false);
    }

    const selectedSet = new Set(selectedRows.map(r => r.rowKey));
    setCsoAssignments(current =>
      current.map(row => {
        if (!selectedSet.has(row.rowKey)) return row;
        return {
          ...row,
          block: targetBlock || row.block,
          shift: row.entityType === "security" && updateShiftTiming ? nextShift : row.shift,
          shiftTiming: row.entityType === "security" && updateShiftTiming ? nextShiftTiming : row.shiftTiming,
        };
      }),
    );

    if (onAddAuditLog) {
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      const namesList = selectedRows.map(r => r.name).join(", ");
      const detailsParts = [
        targetBlock ? `Block: ${targetBlock}` : null,
        updateShiftTiming ? `Shift: ${nextShiftTiming}` : null,
      ].filter(Boolean);
      onAddAuditLog({
        id: `AUD-BULK-ASG-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: editorName,
        editorRole,
        action: "Security Assignment Updated",
        institution: csoInstitution,
        block: targetBlock || "Multiple Blocks",
        actionDetails: `Bulk reassigned ${selectedRows.length} personnel (${namesList}) · ${detailsParts.join(", ")}`,
        comments: reassignReason.trim() || "Bulk reassignment by CSO",
      });
    }

    setBulkReassignOpen(false);
    setSelectedRowKeys([]);
    setReassignReason("");
    setReasonError("");
  };

  const reassign = async (index: number) => {
    const nextShiftTiming = `${startTime}–${endTime}`;
    if (isCsoScope) {
      const prevRow = visibleAssignments[index];
      if (!prevRow) return;
      const nextShift = inferShiftFromTime(startTime);
      const nextBlock = selectedBlock && selectedBlock !== "__keep__" ? selectedBlock : prevRow.block;
      setIsSavingReassign(true);
      try {
        const session = await getStoredSession();
        if (prevRow.id && session?.token) {
          if (prevRow.entityType === "security") {
            await fetch(`${API_BASE_URL}/api/v1/guards/${prevRow.id}`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${session.token}`,
              },
              body: JSON.stringify({
                name: selectedOfficer || prevRow.name,
                current_gate: nextBlock,
                shift_name: nextShift,
                shift_start: startTime,
                shift_end: endTime,
              }),
            });
          } else {
            await fetch(`${API_BASE_URL}/api/v1/guards/supervisors/${prevRow.id}`, {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${session.token}`,
              },
              body: JSON.stringify({
                assigned_zone: nextBlock,
              }),
            });
          }
        }
      } catch {
        // retain optimistic UI update on offline mode
      } finally {
        setIsSavingReassign(false);
      }

      setCsoAssignments(current =>
        current.map(row =>
          row.rowKey === prevRow.rowKey
            ? {
                ...row,
                name: prevRow.entityType === "security" ? (selectedOfficer || row.name) : row.name,
                block: nextBlock,
                shift: prevRow.entityType === "security" ? nextShift : row.shift,
                shiftTiming: prevRow.entityType === "security" ? nextShiftTiming : row.shiftTiming,
              }
            : row,
        ),
      );
      if (onAddAuditLog) {
        const { timestamp, dateTime } = nowLocalAuditTimestamps();
        onAddAuditLog({
          id: `AUD-ASG-${Date.now()}`,
          timestamp,
          dateTime,
          editedBy: editorName,
          editorRole,
          action: "Security Assignment Updated",
          institution: prevRow.institution || DEFAULT_INSTITUTION,
          block: nextBlock,
          actionDetails: `Reassigned ${prevRow.name} to ${nextBlock} (${prevRow.entityType === "security" ? nextShiftTiming : "Supervisor Duty"})`,
          comments: reassignReason.trim() || "Reassigned by CSO",
          changes: [
            { field: "Assigned Block / Location", oldVal: prevRow.block, newVal: nextBlock },
            ...(prevRow.entityType === "security"
              ? [
                  { field: "Assigned Officer", oldVal: prevRow.name, newVal: selectedOfficer || prevRow.name },
                  { field: "Shift Timing", oldVal: prevRow.shiftTiming, newVal: nextShiftTiming },
                ]
              : []),
          ],
        });
      }
    } else {
      if (!reassignReason.trim()) {
        setReasonError(tr("Please enter a comment or reason for reassignment.", "மறு ஒதுக்கீட்டிற்கான கருத்து அல்லது காரணத்தை உள்ளிடவும்."));
        return;
      }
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
    setBulkReassignOpen(false);
    if (editing === index) {
      setEditing(null);
      setReassignReason("");
      setReasonError("");
      return;
    }
    const targetRow = isCsoScope ? visibleAssignments[index] : undefined;
    const rawTiming = isCsoScope ? (targetRow?.shiftTiming || "08:00 - 16:00") : guards[index][2];
    const [currentStart = "08:00", currentEnd = "16:00"] = rawTiming.split(/[–-]/).map(s => s.trim());
    setSelectedOfficer((isCsoScope ? targetRow?.name : officerNames[0]) || officerNames[0] || "");
    setSelectedBlock(targetRow?.block || csoBlockOptions[0] || "__keep__");
    setStartTime(to24HourTime(currentStart, "08:00"));
    setEndTime(to24HourTime(currentEnd, "16:00"));
    setReassignReason("");
    setReasonError("");
    setEditing(index);
  };
  return <>
    {!isCsoScope && (
      <TopBar
        title={tr("Security assignments", "பாதுகாப்பு ஒதுக்கீடுகள்")}
        subtitle={tr(`${DEFAULT_INSTITUTION} · 5 blocks`, `${DEFAULT_INSTITUTION} · 5 தொகுதிகள்`)}
        back={() => go("home")}
      />
    )}
    <div className="page-content">
      {isCsoScope ? (
        <div className="cso-web-page">
          <div className="cso-reassign-toolbar">
            <div className="cso-category-tabs" style={{ marginBottom: 0 }}>
              <button
                type="button"
                className={`cso-category-tab${roleFilter === "all" ? " active" : ""}`}
                onClick={() => setRoleFilter("all")}
              >
                <span>All ({csoAssignments.length})</span>
              </button>
              <button
                type="button"
                className={`cso-category-tab${roleFilter === "security" ? " active" : ""}`}
                onClick={() => setRoleFilter("security")}
              >
                <span>Securities ({csoAssignments.filter(r => r.entityType === "security").length})</span>
              </button>
              <button
                type="button"
                className={`cso-category-tab${roleFilter === "supervisor" ? " active" : ""}`}
                onClick={() => setRoleFilter("supervisor")}
              >
                <span>Supervisors ({csoAssignments.filter(r => r.entityType === "supervisor").length})</span>
              </button>
            </div>
            <div className="cso-reassign-toolbar-actions">
              {selectedRowKeys.length > 0 && (
                <>
                  <span className="cso-selected-count-pill">{selectedRowKeys.length} selected</span>
                  <button
                    type="button"
                    className="cso-bulk-toggle-btn"
                    onClick={() => setSelectedRowKeys([])}
                  >
                    Clear
                  </button>
                </>
              )}
              <button
                type="button"
                className="cso-primary-toolbar-btn"
                disabled={selectedRowKeys.length === 0}
                onClick={openBulkReassign}
              >
                {tr("Reassign", "மறு ஒதுக்கீடு")}
              </button>
            </div>
          </div>

          <div className="cso-directory-table-wrap">
            <table className="cso-directory-table cso-assignments-table">
              <thead>
                <tr>
                  <th className="cso-check-col">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label={tr("Select all personnel", "அனைவரையும் தேர்ந்தெடுக்கவும்")}
                    />
                  </th>
                  <th>{tr("S.No", "வ.எண்")}</th>
                  <th>{tr("Name", "பெயர்")}</th>
                  <th>{tr("Contact Number", "தொலைபேசி எண்")}</th>
                  <th>{tr("Institution", "நிறுவனம்")}</th>
                  <th>{tr("Block / Location", "தொகுதி / இடம்")}</th>
                  <th>{tr("Shift", "ஷிப்ட்")}</th>
                  <th>{tr("Shift Timing", "ஷிப்ட் நேரம்")}</th>
                  <th>{tr("Status", "நிலை")}</th>
                  <th className="cso-action-col">{tr("Action", "செயல்")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleAssignments.map((row, index) => {
                  const checked = selectedRowKeys.includes(row.rowKey);
                  return (
                    <tr key={row.rowKey} className={checked ? "cso-row-selected" : undefined}>
                      <td className="cso-check-col">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectRow(row.rowKey)}
                          aria-label={`Select ${row.name}`}
                        />
                      </td>
                      <td style={{ textAlign: "center", width: "54px", fontWeight: 700, color: "#64748b" }}>{index + 1}</td>
                      <td>
                        <div className="cso-name-role-cell">
                          <strong>{row.name}</strong>
                          <span className={`cso-role-tag ${row.entityType}`}>
                            {row.entityType === "supervisor" ? tr("Supervisor", "மேற்பார்வையாளர்") : tr("Security", "காவலர்")}
                          </span>
                        </div>
                      </td>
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
                  );
                })}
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

    {isCsoScope && bulkReassignOpen && selectedRows.length > 0 && (
      <div className="dialog-backdrop" role="presentation" onClick={() => setBulkReassignOpen(false)}>
        <section
          className="confirm-dialog cso-detail-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cso-bulk-reassign-title"
          onClick={e => e.stopPropagation()}
        >
          <div className="cso-modal-head">
            <div>
              <span className="overline">{tr("BULK REASSIGNMENT", "மொத்த மறு ஒதுக்கீடு")}</span>
              <h2 id="cso-bulk-reassign-title">
                {tr(`Reassign ${selectedRows.length} Selected Personnel`, `${selectedRows.length} நபர்களை மறு ஒதுக்கீடு செய்`)}
              </h2>
            </div>
            <button type="button" className="icon-btn" aria-label={tr("Close", "மூடு")} onClick={() => setBulkReassignOpen(false)}>
              <X size={17} />
            </button>
          </div>
          <div className="cso-selected-chips">
            {selectedRows.map(r => (
              <span key={r.rowKey} className="cso-selected-chip">
                {r.name}
              </span>
            ))}
          </div>
          <div className="form-stack cso-edit-form">
            <label className="cso-modal-check-toggle">
              <input
                type="checkbox"
                disabled={!csoPermissions.currentGate}
                checked={updateBlock && csoPermissions.currentGate}
                onChange={e => setUpdateBlock(e.target.checked)}
              />
              <span>
                {tr("Update Block / Location", "தொகுதி / இடத்தை மாற்றவும்")}
                {!csoPermissions.currentGate && <span className="lock-tag" style={{ marginLeft: 8 }}><Lock size={11} /> Locked</span>}
              </span>
            </label>
            {updateBlock && csoPermissions.currentGate && (
              <label className="field">
                <span>{tr("Block / Location", "தொகுதி / இடம்")}</span>
                <select value={selectedBlock} onChange={e => setSelectedBlock(e.target.value)}>
                  <option value="__keep__">{tr("Keep Current Block / Location", "தற்போதைய இடத்தை வைத்திருக்கவும்")}</option>
                  {csoBlockOptions.map(blk => (
                    <option key={blk} value={blk}>{blk}</option>
                  ))}
                </select>
              </label>
            )}

            {selectedRows.some(r => r.entityType === "security") && (
              <>
                <label className="cso-modal-check-toggle">
                  <input
                    type="checkbox"
                    disabled={!csoPermissions.shiftTiming}
                    checked={updateShiftTiming && csoPermissions.shiftTiming}
                    onChange={e => setUpdateShiftTiming(e.target.checked)}
                  />
                  <span>
                    {tr("Update Shift Timing (Securities)", "ஷிப்ட் நேரத்தை மாற்றவும் (காவலர்கள்)")}
                    {!csoPermissions.shiftTiming && <span className="lock-tag" style={{ marginLeft: 8 }}><Lock size={11} /> Locked</span>}
                  </span>
                </label>
                {updateShiftTiming && csoPermissions.shiftTiming && (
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
                )}
              </>
            )}

            <label className="field">
              <span>{tr("Comment / Reason (Optional)", "கருத்து / காரணம் (விருப்பம்)")}</span>
              <VoiceCommentField
                fieldId="cso-bulk-reassign-reason"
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
            <Button variant="secondary" onClick={() => setBulkReassignOpen(false)} disabled={isSavingReassign}>
              {tr("Cancel", "ரத்து செய்")}
            </Button>
            <Button onClick={() => void submitBulkReassign()} disabled={isSavingReassign}>
              {isSavingReassign ? tr("Saving...", "சேமிக்கிறது...") : tr("Confirm", "உறுதி செய்")}
            </Button>
          </div>
        </section>
      </div>
    )}

    {isCsoScope && editing !== null && visibleAssignments[editing] && (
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
              <span className="overline">
                {visibleAssignments[editing].entityType === "supervisor"
                  ? tr("SUPERVISOR REASSIGNMENT", "மேற்பார்வையாளர் மறு ஒதுக்கீடு")
                  : tr("SECURITY REASSIGNMENT", "காவலர் மறு ஒதுக்கீடு")}
              </span>
              <h2 id="cso-reassign-title">{visibleAssignments[editing].name}</h2>
            </div>
            <button type="button" className="icon-btn" aria-label={tr("Close", "மூடு")} onClick={() => setEditing(null)}>
              <X size={17} />
            </button>
          </div>
          <div className="form-stack cso-edit-form">
            <label className="field">
              <span>
                {tr("Block / Location", "தொகுதி / இடம்")}
                {isCsoScope && !csoPermissions.currentGate && <span className="lock-tag"><Lock size={12} /> Locked</span>}
              </span>
              <select
                disabled={isCsoScope && !csoPermissions.currentGate}
                className={isCsoScope && !csoPermissions.currentGate ? "locked-input" : ""}
                value={selectedBlock}
                onChange={e => setSelectedBlock(e.target.value)}
              >
                {csoBlockOptions.map(blk => (
                  <option key={blk} value={blk}>{blk}</option>
                ))}
              </select>
            </label>
            {visibleAssignments[editing].entityType === "security" && (
              <>
                <label className="field">
                  <span>
                    {tr("Available security officer", "கிடைக்கும் பாதுகாப்பு அதிகாரி")}
                    {isCsoScope && !csoPermissions.name && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <select
                    disabled={isCsoScope && !csoPermissions.name}
                    className={isCsoScope && !csoPermissions.name ? "locked-input" : ""}
                    value={selectedOfficer}
                    onChange={e => setSelectedOfficer(e.target.value)}
                  >
                    {officerNames.map(name => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <div className="two-fields">
                  <label className="field">
                    <span>
                      {tr("Start Time", "தொடக்க நேரம்")}
                      {isCsoScope && !csoPermissions.shiftTiming && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                    </span>
                    <input
                      type="time"
                      disabled={isCsoScope && !csoPermissions.shiftTiming}
                      className={isCsoScope && !csoPermissions.shiftTiming ? "locked-input" : ""}
                      value={startTime}
                      onChange={e => setStartTime(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>
                      {tr("End Time", "முடிவு நேரம்")}
                      {isCsoScope && !csoPermissions.shiftTiming && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                    </span>
                    <input
                      type="time"
                      disabled={isCsoScope && !csoPermissions.shiftTiming}
                      className={isCsoScope && !csoPermissions.shiftTiming ? "locked-input" : ""}
                      value={endTime}
                      onChange={e => setEndTime(e.target.value)}
                    />
                  </label>
                </div>
              </>
            )}
            <label className="field">
              <span>{tr("Comment / Reason (Optional)", "மாற்றத்திற்கான கருத்து / காரணம்")}</span>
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
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={isSavingReassign}>{tr("Cancel", "ரத்து செய்")}</Button>
            <Button onClick={() => void reassign(editing)} disabled={isSavingReassign}>
              {isSavingReassign ? tr("Saving...", "சேமிக்கிறது...") : tr("Confirm", "உறுதி செய்")}
            </Button>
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

function CreateGuard({
  go,
  onAddAuditLog,
  editorName = "Col. R. Sundaram",
  editorRole = "CSO",
  accountType = "security",
  backScreen = "home",
  institutionName,
  liveLocations = [],
  csoPermissions = DEFAULT_CSO_EDIT_PERMISSIONS,
}: {
  go: (screen: Screen) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
  editorName?: string;
  editorRole?: AuditLogItem["editorRole"];
  accountType?: "security" | "supervisor";
  backScreen?: Screen;
  institutionName?: string;
  liveLocations?: CampusLocationItem[];
  csoPermissions?: CsoEditPermissions;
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
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (isCsoScope) {
        const headerMatrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: "" });
        const actualHeaders = Array.isArray(headerMatrix[0])
          ? headerMatrix[0].map(h => String(h ?? "").trim())
          : [];
        const expectedHeaders = [...CSO_BULK_TEMPLATE_HEADERS];
        const headersMatch =
          actualHeaders.length === expectedHeaders.length &&
          expectedHeaders.every((h, idx) => actualHeaders[idx] === h);
        if (!headersMatch) {
          setBulkError(
            `Invalid template headings. Expected exact order: ${expectedHeaders.join(", ")}`,
          );
          setBulkSecRows([]);
          setBulkSupRows([]);
          return;
        }
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: "" });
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
            rowNum: idx + 2,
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
            rowNum: idx + 2,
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
                  <span>
                    {tr("Full name", "முழுப் பெயர்")}
                    {isCsoScope && !csoPermissions.name && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.name}
                    className={isCsoScope && !csoPermissions.name ? "locked-input" : ""}
                    value={secDraft.name}
                    onChange={e => setSecDraft(cur => ({ ...cur, name: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Security employee ID", "பாதுகாப்பு பணியாளர் எண்")}
                    {isCsoScope && !csoPermissions.employeeId && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.employeeId}
                    className={isCsoScope && !csoPermissions.employeeId ? "locked-input" : ""}
                    value={secDraft.guardCode}
                    onChange={e => setSecDraft(cur => ({ ...cur, guardCode: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Official mobile number", "கைபேசி எண்")}
                    {isCsoScope && !csoPermissions.phone && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    type="tel"
                    disabled={isCsoScope && !csoPermissions.phone}
                    className={isCsoScope && !csoPermissions.phone ? "locked-input" : ""}
                    value={secDraft.phone}
                    onChange={e => setSecDraft(cur => ({ ...cur, phone: e.target.value }))}
                  />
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
                  <span>
                    {tr("Assigned block or gate", "ஒதுக்கப்பட்ட தொகுதி அல்லது வாயில்")}
                    {isCsoScope && !csoPermissions.currentGate && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.currentGate}
                    className={isCsoScope && !csoPermissions.currentGate ? "locked-input" : ""}
                    value={secDraft.currentGate}
                    onChange={e => setSecDraft(cur => ({ ...cur, currentGate: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Shift name", "ஷிப்ட் பெயர்")}
                    {isCsoScope && !csoPermissions.shiftName && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.shiftName}
                    className={isCsoScope && !csoPermissions.shiftName ? "locked-input" : ""}
                    value={secDraft.shiftName}
                    onChange={e => setSecDraft(cur => ({ ...cur, shiftName: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Shift starts", "ஷிப்ட் தொடக்கம்")}
                    {isCsoScope && !csoPermissions.shiftTiming && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.shiftTiming}
                    className={isCsoScope && !csoPermissions.shiftTiming ? "locked-input" : ""}
                    value={secDraft.shiftStart}
                    onChange={e => setSecDraft(cur => ({ ...cur, shiftStart: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Shift ends", "ஷிப்ட் முடிவு")}
                    {isCsoScope && !csoPermissions.shiftTiming && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.shiftTiming}
                    className={isCsoScope && !csoPermissions.shiftTiming ? "locked-input" : ""}
                    value={secDraft.shiftEnd}
                    onChange={e => setSecDraft(cur => ({ ...cur, shiftEnd: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Duty status", "பணி நிலை")}
                    {isCsoScope && !csoPermissions.dutyStatus && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <select
                    disabled={isCsoScope && !csoPermissions.dutyStatus}
                    className={isCsoScope && !csoPermissions.dutyStatus ? "locked-input" : ""}
                    value={secDraft.status}
                    onChange={e => setSecDraft(cur => ({ ...cur, status: e.target.value }))}
                  >
                    <option value="On Duty">On Duty</option>
                    <option value="Break">Break</option>
                    <option value="Off Duty">Off Duty</option>
                  </select>
                </label>
                <div className={`account-status-control ${secDraft.isActive ? "active" : "disabled"}`}>
                  <div>
                    <strong>
                      {tr("Account status", "கணக்கு நிலை")}
                      {isCsoScope && !csoPermissions.accountStatus && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                    </strong>
                    <span>{secDraft.isActive ? tr("Active", "செயலில்") : tr("Inactive", "செயலற்றது")}</span>
                  </div>
                  <button
                    type="button"
                    disabled={isCsoScope && !csoPermissions.accountStatus}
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
                  <span>
                    {tr("Full name", "முழுப் பெயர்")}
                    {isCsoScope && !csoPermissions.name && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.name}
                    className={isCsoScope && !csoPermissions.name ? "locked-input" : ""}
                    value={supDraft.name}
                    onChange={e => setSupDraft(cur => ({ ...cur, name: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Supervisor employee ID", "மேற்பார்வையாளர் பணியாளர் எண்")}
                    {isCsoScope && !csoPermissions.employeeId && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.employeeId}
                    className={isCsoScope && !csoPermissions.employeeId ? "locked-input" : ""}
                    value={supDraft.supervisorCode}
                    onChange={e => setSupDraft(cur => ({ ...cur, supervisorCode: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>
                    {tr("Phone number", "கைபேசி எண்")}
                    {isCsoScope && !csoPermissions.phone && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    type="tel"
                    disabled={isCsoScope && !csoPermissions.phone}
                    className={isCsoScope && !csoPermissions.phone ? "locked-input" : ""}
                    value={supDraft.phone}
                    onChange={e => setSupDraft(cur => ({ ...cur, phone: e.target.value }))}
                  />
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
                  <span>
                    {tr("Assigned campus / zone", "ஒதுக்கப்பட்ட வளாகம் / மண்டலம்")}
                    {isCsoScope && !csoPermissions.currentGate && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                  </span>
                  <input
                    disabled={isCsoScope && !csoPermissions.currentGate}
                    className={isCsoScope && !csoPermissions.currentGate ? "locked-input" : ""}
                    value={supDraft.assignedZone}
                    onChange={e => setSupDraft(cur => ({ ...cur, assignedZone: e.target.value }))}
                  />
                </label>
                <div className={`account-status-control cso-edit-full ${supDraft.isActive ? "active" : "disabled"}`}>
                  <div>
                    <strong>
                      {tr("Account status", "கணக்கு நிலை")}
                      {isCsoScope && !csoPermissions.accountStatus && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                    </strong>
                    <span>{supDraft.isActive ? tr("Active", "செயலில்") : tr("Inactive", "செயலற்றது")}</span>
                  </div>
                  <button
                    type="button"
                    disabled={isCsoScope && !csoPermissions.accountStatus}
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

type UnifiedIncidentRow =
  | {
      kind: "report";
      key: string;
      recordType: "misbehave" | "unauthorised" | "authorised";
      name: string;
      subId: string;
      contact: string;
      location: string;
      reportedBy: string;
      institution?: string;
      details: string;
      statusLabel: string;
      statusTone: "green" | "amber" | "red" | "blue";
      dateIso: string;
      sortDateTime: string;
      displayDateTime: string;
      isFlagged: boolean;
      flagLabel?: string | null;
      report: SecurityReport;
    }
  | {
      kind: "access";
      key: string;
      recordType: "unauthorised" | "authorised";
      name: string;
      subId: string;
      contact: string;
      location: string;
      reportedBy: string;
      institution?: string;
      details: string;
      statusLabel: string;
      statusTone: "green" | "amber" | "red" | "blue";
      dateIso: string;
      sortDateTime: string;
      displayDateTime: string;
      accessRow: LogRecord;
    };

function buildUnifiedIncidentRows(
  reports: SecurityReport[],
  unauthorizedEntries: LogRecord[],
  reviews: Record<string, ReviewRecord>,
): UnifiedIncidentRow[] {
  const reportItems: UnifiedIncidentRow[] = reports.map(report => {
    const { dateTime } = backendTimestampToLocal(report.created_at);
    const isUnauth = report.classification === "UNAUTHORISED";
    const detailsText =
      report.cso_comments?.trim() ||
      report.supervisor_comments?.trim() ||
      report.security_comments?.trim() ||
      report.maintenance_comments?.trim() ||
      (isUnauth ? "Unauthorised incident reported" : "Misbehave alert sent to Supervisor");
    const tone: "green" | "amber" | "red" | "blue" =
      report.status === "ACTION TAKEN"
        ? "green"
        : report.status === "REVOKED"
        ? "red"
        : report.status === "ESCALATED TO CSO"
        ? "blue"
        : "amber";
    const reporterName = report.reported_by_name || "Security Officer";
    const reporterLevel = getDecisionLevel(
      (report as any).reported_by_role || report.reported_by_username,
      report.reported_by_identifier || report.reported_by_username,
      reporterName,
    );
    const reportInstitution = normalizeInstitutionName(
      report.institution_name ||
        (typeof report.institution_id === "number" ? institutionNameFromId(report.institution_id) : undefined) ||
        DEFAULT_INSTITUTION,
    );
    return {
      kind: "report",
      key: `rpt-${report.report_id}`,
      recordType: isUnauth ? "unauthorised" : "misbehave",
      name: report.person_name || "Unknown",
      subId: report.register_number || report.report_id,
      contact: report.mobile_number || "—",
      location: report.location_block || "Main Gate",
      reportedBy: `${reporterName} (${reporterLevel})`,
      institution: reportInstitution,
      details: detailsText,
      statusLabel: report.status,
      statusTone: tone,
      dateIso: dateTime.slice(0, 10),
      sortDateTime: dateTime,
      displayDateTime: formatUnauthorizedDateTime(dateTime),
      isFlagged: Boolean(report.is_flagged),
      flagLabel: report.flag_label || (report.is_flagged ? "Severity" : null),
      report,
    };
  });

  const accessItems: UnifiedIncidentRow[] = unauthorizedEntries.map(row => {
    const rev = reviewFor(reviews, row);
    const statusLabel = rev.status === "Pending Verification" ? "Unauthorised" : rev.status;
    const tone = rev.status === "Pending Verification" ? "red" : reviewTone(rev.status);
    const contact = getUnauthorizedContact(row, reviews);
    const detailsText = getUnauthorizedAction(reviews, row);
    const reporterName = row.guard || "Security Officer";
    const inferredRole =
      row.guardNumber?.startsWith("SUP") || row.guard?.toLowerCase().includes("meera")
        ? "supervisor"
        : row.guardNumber?.startsWith("CSO") || row.guard?.toLowerCase().includes("sundaram")
        ? "cso"
        : "security";
    const reporterLevel = getDecisionLevel(inferredRole, row.guardNumber, reporterName);
    return {
      kind: "access",
      key: `acc-${recordKey(row)}`,
      recordType: "unauthorised",
      name: getUnauthorizedName(row, reviews),
      subId: row.logId || "Unauthorised Entry",
      contact: contact === "Not Available" ? "—" : contact,
      location: getUnauthorizedLocation(row, reviews),
      reportedBy: `${reporterName} (${reporterLevel})`,
      institution: normalizeInstitutionName(row.institution || DEFAULT_INSTITUTION),
      details: detailsText === "Not Available" ? row.guardNotes || "Unauthorised entry logged" : detailsText,
      statusLabel,
      statusTone: tone as "green" | "amber" | "red" | "blue",
      dateIso: (row.dateTime || "").slice(0, 10),
      sortDateTime: row.dateTime || "",
      displayDateTime: getUnauthorizedDateTime(row, reviews),
      accessRow: row,
    };
  });

  return [...reportItems, ...accessItems].sort((a, b) => b.sortDateTime.localeCompare(a.sortDateTime));
}

function UnifiedIncidentTable({
  rows,
  onOpenReport,
  onOpenAccessRow,
  tableClassName = "audit-table supervisor-records-table",
}: {
  rows: UnifiedIncidentRow[];
  onOpenReport: (report: SecurityReport) => void;
  onOpenAccessRow: (row: LogRecord) => void;
  tableClassName?: string;
}) {
  const { isTamil, tr } = useLanguage();
  return (
    <div className="unified-incident-table-section">
      <div className="incident-type-legend" role="note" aria-label={tr("Incident type legend", "பதிவு வகை நிறக் குறிப்பு")}>
        <span className="incident-legend-item">
          <i className="incident-legend-dot misbehave" aria-hidden="true" />
          <span>{tr("Misbehave", "தவறான நடத்தை")}</span>
        </span>
        <span className="incident-legend-item">
          <i className="incident-legend-dot unauthorised" aria-hidden="true" />
          <span>{tr("Unauthorised", "அனுமதியற்றது")}</span>
        </span>
        {rows.some(r => r.recordType === "authorised") && (
          <span className="incident-legend-item">
            <i className="incident-legend-dot authorised" aria-hidden="true" />
            <span>{tr("Authorised", "அனுமதிக்கப்பட்டது")}</span>
          </span>
        )}
        {rows.some(r => r.kind === "report" && r.isFlagged) && (
          <span className="incident-legend-item flagged-severity">
            <Flag size={12} color="#991b1b" fill="#991b1b" aria-hidden="true" />
            <span>{tr("Severe", "தீவிரம்")}</span>
          </span>
        )}
      </div>
      <div className="audit-table-wrap supervisor-audit-table-wrap">
        <table className={tableClassName}>
          <thead>
            <tr>
              <th>{tr("S.No", "வ.எண்")}</th>
              <th>{tr("Name", "பெயர்")}</th>
              <th>{tr("Location", "இடம்")}</th>
              <th>{tr("Reported By", "அறிக்கை அளித்தவர்")}</th>
              <th>{tr("Status", "நிலை")}</th>
              <th>{tr("Date & Time", "தேதி & நேரம்")}</th>
              <th>{tr("Action", "செயல்")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item, idx) => (
              <tr
                key={item.key}
                className={`clickable-row${item.kind === "report" && item.isFlagged ? " flagged-severity-row" : ""}`}
                onClick={() => {
                  if (item.kind === "report") onOpenReport(item.report);
                  else onOpenAccessRow(item.accessRow);
                }}
              >
                <td>{idx + 1}</td>
                <td>
                  <div className="incident-name-cell">
                    <strong
                      className={`incident-name-text ${item.recordType === "misbehave" ? "misbehave" : item.recordType === "authorised" ? "authorised" : "unauthorised"}`}
                      title={item.recordType === "misbehave" ? tr("Misbehave", "தவறான நடத்தை") : item.recordType === "authorised" ? tr("Authorised", "அனுமதிக்கப்பட்டது") : tr("Unauthorised", "அனுமதியற்றது")}
                    >
                      {item.name}
                    </strong>
                    {item.kind === "report" && item.isFlagged && (
                      <span
                        className="incident-flag-badge"
                        title={tr("Marked Severity by CSO", "CSO ஆல் தீவிரம் என கொடியிடப்பட்டது")}
                        aria-label={tr("Flagged Severity", "கொடியிடப்பட்ட தீவிரம்")}
                      >
                        <Flag size={12} color="#991b1b" fill="#991b1b" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </td>
                <td>{item.location}</td>
                <td>{item.reportedBy}</td>
                <td>
                  <Status tone={item.statusTone}>{translateStatusText(isTamil, item.statusLabel)}</Status>
                </td>
                <td>{item.displayDateTime}</td>
                <td>
                  <button
                    type="button"
                    className="text-action"
                    onClick={e => {
                      e.stopPropagation();
                      if (item.kind === "report") onOpenReport(item.report);
                      else onOpenAccessRow(item.accessRow);
                    }}
                  >
                    {tr("Open", "திற")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function UnauthorizedEntryDetailModal({
  row,
  reviews,
  onClose,
  isCsoEntries = false,
  isCsoPortal = false,
}: {
  row: LogRecord;
  reviews: Record<string, ReviewRecord>;
  onClose: () => void;
  isCsoEntries?: boolean;
  isCsoPortal?: boolean;
}) {
  const { isTamil, tr } = useLanguage();
  const showCsoActionLabel = isCsoPortal || isCsoEntries;
  const rev = reviewFor(reviews, row);
  const isUnauth = isRowUnauthorized(row, rev);
  const dec = getDecisionDetails(reviews, row);
  const purposeVal = getUnauthorizedPurpose(row, reviews);
  const addrVal = getUnauthorizedAddress(row, reviews);
  const contactVal = getUnauthorizedContact(row, reviews);
  const actionNote = getUnauthorizedAction(reviews, row);
  const notesText =
    actionNote !== "Not Available"
      ? actionNote
      : row.guardNotes?.trim() || "";

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [studentRecord, setStudentRecord] = useState<any>(null);
  const [studentLoading, setStudentLoading] = useState(false);

  const cleanCollectedValue = (val?: unknown): string | null => {
    if (val === null || val === undefined) return null;
    const trimmed = String(val).trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (
      missingValues.includes(lower) ||
      lower === "not recorded" ||
      lower === "no action recorded" ||
      lower === "no action recorded yet" ||
      lower === "none"
    ) {
      return null;
    }
    return trimmed;
  };

  useEffect(() => {
    setDetailsOpen(false);
    setStudentRecord(null);
    const regNo = cleanCollectedValue(row.id);
    if (isUnauth || !regNo) {
      setStudentLoading(false);
      return;
    }
    let cancelled = false;
    setStudentLoading(true);
    (async () => {
      try {
        const session = await getStoredSession();
        const tok = session?.token;
        const r = await fetch(`${API_BASE_URL}/api/v1/students/by-register/${encodeURIComponent(regNo)}`, {
          headers: tok ? { Authorization: `Bearer ${tok}` } : undefined,
        });
        const data = r.ok ? await r.json() : null;
        if (!cancelled && data && data.register_number) {
          setStudentRecord(data);
        }
      } catch {
        // ignore fetch errors for optional extra student details
      } finally {
        if (!cancelled) setStudentLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [row.id, row.dateTime, isUnauth]);

  const resolveMediaSrc = (raw?: string | null) => {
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
  const actionMedia = Array.isArray(row.reviewActions)
    ? [...row.reviewActions].reverse().find((a: any) => a?.proof_photo || a?.voice_note)
    : undefined;
  const resolvedPhoto = resolveMediaSrc(row.photo);
  const resolvedProof = resolveMediaSrc(row.proofPhoto || (actionMedia as any)?.proof_photo);
  const resolvedVoiceNote = resolveMediaSrc(row.voiceNote || (actionMedia as any)?.voice_note);
  const attachedImages = [
    resolvedPhoto ? { src: resolvedPhoto, label: tr("Captured Scan Image", "ஸ்கேன் புகைப்படம்") } : null,
    isUnauth && resolvedProof && resolvedProof !== resolvedPhoto
      ? { src: resolvedProof, label: tr("Proof Photograph", "ஆதாரப் புகைப்படம்") }
      : null,
  ].filter(Boolean) as Array<{ src: string; label: string }>;
  const hasPrimaryEvidence = Boolean(
    notesText ||
    (purposeVal !== "Not Available" && purposeVal) ||
    resolvedVoiceNote ||
    attachedImages.length > 0 ||
    dec
  );

  const authPhotoRingClass = !isUnauth
    ? getPhotoDeviationClass({
        accommodationType: studentRecord?.residence_type || row.residence,
        transportationType: studentRecord?.transportation_type || row.transport,
        routeNumber: studentRecord?.bus_route || row.routeNumber,
      })
    : "photo-ring-unauthorised";

  const scanDisplayDateTime = !isUnauth
    ? cleanCollectedValue(row.dateTime?.replace("T", " ")) || getUnauthorizedDateTime(row, reviews)
    : getUnauthorizedDateTime(row, reviews);
  const scanDisplayLocation = !isUnauth
    ? cleanCollectedValue(row.block) || cleanCollectedValue(row.location) || tr("Main Campus", "முதன்மை வளாகம்")
    : getUnauthorizedLocation(row, reviews);
  const authStatusText = !isUnauth
    ? cleanCollectedValue(row.reviewStatus) || (rev.status === "Pending Verification" ? "Verified" : rev.status)
    : rev.status;

  const collectedStudentRows: Array<{ label: string; value: string; bold?: boolean }> = [];
  if (!isUnauth) {
    const addedLabels = new Set<string>();
    const addedValuesByKey = new Map<string, string>();
    const pushCollected = (label: string, rawVal?: unknown, opts?: { bold?: boolean; dedupeGroup?: string }) => {
      const clean = cleanCollectedValue(rawVal);
      if (!clean || addedLabels.has(label)) return;
      if (opts?.dedupeGroup) {
        const norm = clean.toLowerCase();
        const prev = addedValuesByKey.get(opts.dedupeGroup);
        if (prev && prev === norm) return;
        addedValuesByKey.set(opts.dedupeGroup, norm);
      }
      addedLabels.add(label);
      collectedStudentRows.push({ label, value: clean, bold: opts?.bold });
    };

    const stName = studentRecord?.name || row.name;
    const stReg = studentRecord?.register_number || row.id;
    const stInstRaw =
      studentRecord?.institution_name ||
      (studentRecord?.institution_id ? institutionNameFromId(studentRecord.institution_id) : "") ||
      row.institution;
    const stInst = cleanCollectedValue(stInstRaw) ? normalizeInstitutionName(String(stInstRaw)) : null;
    const stDept = studentRecord?.department || row.department;
    const stYearRaw = cleanCollectedValue(studentRecord?.year_roman) || cleanCollectedValue(row.year?.replace(/^Year\s+/i, ""));
    const stBatch = studentRecord?.batch || row.batch;
    const stClassCode = cleanCollectedValue(studentRecord?.class_code);
    const stSection = cleanCollectedValue(studentRecord?.section);
    const stAccomm = studentRecord?.residence_type || row.residence;
    const isHosteller = typeof stAccomm === "string" && stAccomm.toLowerCase().includes("hostel");
    const isPg = typeof stAccomm === "string" && stAccomm.toUpperCase() === "PG";
    const isDayScholar = typeof stAccomm === "string" && stAccomm.toLowerCase().includes("day");

    pushCollected(tr("Name", "பெயர்"), stName, { bold: true });
    pushCollected(
      row.personType === "Staff" ? tr("Staff ID", "பணியாளர் எண்") : tr("Register Number", "பதிவு எண்"),
      stReg,
    );
    pushCollected(tr("Roll Number", "வரிசை எண்"), row.rollNumber);
    pushCollected(tr("Institution", "நிறுவனம்"), stInst);
    pushCollected(tr("Department", "துறை"), stDept);
    pushCollected(tr("Year", "ஆண்டு"), stYearRaw);
    pushCollected(tr("Batch", "தொகுதி"), stBatch);
    if (stClassCode) pushCollected(tr("Class", "வகுப்பு"), stClassCode);
    if (stSection && (!stClassCode || !stClassCode.toLowerCase().endsWith(`-${stSection.toLowerCase()}`))) {
      pushCollected(tr("Section", "பிரிவு"), stSection);
    }
    pushCollected(tr("Accommodation Type", "தங்குமிட வகை"), stAccomm);

    if (isHosteller || (!isDayScholar && !isPg)) {
      pushCollected(tr("Hostel Name", "விடுதி பெயர்"), studentRecord?.hostel_name || row.hostel);
      pushCollected(tr("Hostel Block", "விடுதி பிரிவு"), studentRecord?.hostel_block);
      pushCollected(tr("Room Number", "அறை எண்"), studentRecord?.room_number || row.room);
      pushCollected(tr("Hostel Address", "விடுதி முகவரி"), studentRecord?.hostel_address, { dedupeGroup: "address" });
    }
    if (isPg) {
      pushCollected(tr("PG Name", "PG பெயர்"), studentRecord?.pg_name);
      pushCollected(tr("PG Contact", "PG தொடர்பு"), studentRecord?.pg_contact);
      pushCollected(tr("PG Address", "PG முகவரி"), studentRecord?.pg_address, { dedupeGroup: "address" });
    }
    if (isDayScholar || (!isHosteller && !isPg)) {
      pushCollected(tr("Mode of Transport", "போக்குவரத்து முறை"), studentRecord?.transportation_type || row.transport);
      pushCollected(tr("Boarding Point", "ஏறும் இடம்"), studentRecord?.bus_boarding_point || row.pickup);
      pushCollected(tr("Route Number", "வழி எண்"), studentRecord?.bus_route || row.routeNumber);
      pushCollected(tr("Vehicle Type", "வாகன வகை"), studentRecord?.vehicle_type);
      pushCollected(tr("Transport Details", "போக்குவரத்து விவரம்"), studentRecord?.transport_description);
      pushCollected(
        tr("Location", "இடம்"),
        studentRecord?.residential_address || row.address || (isDayScholar ? row.location : undefined),
        { dedupeGroup: "address" },
      );
    }

    pushCollected(
      tr("Mobile Number", "கைபேசி எண்"),
      studentRecord?.phone_number || studentRecord?.contact_number || row.phoneNumber,
      { dedupeGroup: "phone" },
    );
    if (studentRecord?.contact_number) {
      pushCollected(tr("Alternate Contact", "மாற்று எண்"), studentRecord.contact_number, { dedupeGroup: "phone" });
    }
    pushCollected(tr("Local Address", "உள்ளூர் முகவரி"), studentRecord?.local_address, { dedupeGroup: "address" });
    pushCollected(tr("Permanent Address", "நிரந்தர முகவரி"), studentRecord?.permanent_address, { dedupeGroup: "address" });
    pushCollected(tr("Date of Birth", "பிறந்த தேதி"), studentRecord?.date_of_birth);
  }

  const personDetailRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: tr("Person's Name", "நபரின் பெயர்"), value: getUnauthorizedName(row, reviews), bold: true },
  ];
  if (contactVal && contactVal !== "Not Available") {
    personDetailRows.push({ label: tr("Mobile Number", "கைபேசி எண்"), value: contactVal });
  }
  if (purposeVal && purposeVal !== "Not Available") {
    personDetailRows.push({ label: tr("Purpose of Visit", "வருகைக்கான நோக்கம்"), value: purposeVal });
  }
  if (addrVal && addrVal !== "Not Available") {
    personDetailRows.push({ label: tr("Address", "முகவரி"), value: addrVal });
  }
  if (isCsoEntries) {
    const supervisorNote =
      actionNote !== "Not Available"
        ? actionNote
        : row.actionTaken?.trim() || "";
    personDetailRows.push({
      label: tr("Notes Given By Supervisor", "மேற்பார்வையாளர் வழங்கிய குறிப்புகள்"),
      value: supervisorNote || tr("No notes given", "குறிப்புகள் எதுவும் இல்லை"),
    });
  }

  return (
    <div className="dialog-backdrop report-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="dialog-card report-modal-card report-detail-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unauth-entry-detail-title"
        style={isCsoEntries ? { maxWidth: "740px", width: "92vw", maxHeight: "92vh" } : undefined}
        onClick={e => e.stopPropagation()}
      >
        <div className="report-modal-header">
          <div className="report-modal-title-group">
            <span className={`report-modal-icon${!isUnauth ? " authorised" : ""}`}>
              {!isUnauth ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
            </span>
            <div>
              <h3 id="unauth-entry-detail-title">
                {!isUnauth ? tr("Authorised", "அனுமதிக்கப்பட்டது") : tr("Unauthorised", "அனுமதியற்றது")}
              </h3>
              <p>{scanDisplayDateTime}</p>
            </div>
          </div>
          <button type="button" className="report-modal-close" onClick={onClose} aria-label={tr("Close", "மூடு")}>
            <X size={18} />
          </button>
        </div>
        <div className="report-detail-scroll">
          <div className="report-status-bar">
            {!isUnauth ? (
              <>
                <Status tone={rev.status === "Revoked" ? "red" : "green"}>
                  {translateStatusText(isTamil, authStatusText)}
                </Status>
                <span className="report-class-tag authorised">{tr("AUTHORISED", "அனுமதிக்கப்பட்டது")}</span>
              </>
            ) : (
              <>
                <Status tone={rev.status === "Pending Verification" ? "red" : reviewTone(rev.status)}>
                  {translateStatusText(isTamil, rev.status)}
                </Status>
                <span className="report-class-tag unauth">{tr("UNAUTHORISED", "அனுமதியற்றது")}</span>
              </>
            )}
          </div>

          <div className="report-section-box report-primary-box">
            <h4>
              {!isUnauth
                ? tr("Scan Details & Evidence", "ஸ்கேன் விவரங்கள் & ஆதாரங்கள்")
                : tr("Reported Details & Evidence", "புகார் விவரங்கள் & ஆதாரங்கள்")}
            </h4>
            <dl className="report-kv-grid">
              <div>
                <dt>{tr("Location", "இடம்")}</dt>
                <dd>{scanDisplayLocation}</dd>
              </div>
              <div>
                <dt>{tr("Date & Time", "தேதி & நேரம்")}</dt>
                <dd>{scanDisplayDateTime}</dd>
              </div>
              <div className="full-span">
                <dt>{!isUnauth ? tr("Scanned By", "ஸ்கேன் செய்தவர்") : tr("Reported By", "அறிக்கை அளித்தவர்")}</dt>
                <dd>{row.guard} ({getDecisionLevel("security", row.guardNumber, row.guard)})</dd>
              </div>
            </dl>

            {notesText && (() => {
              if (!isUnauth) {
                const photoMatch = notesText.match(/(\d+(?:\.\d+)?)\s*%/)?.[1];
                if (photoMatch) {
                  return (
                    <div className="report-sub-block">
                      <span className="report-sub-label">{tr("Photo Match", "புகைப்படப் பொருத்தம்")}</span>
                      <p className="report-comment-text">{`${photoMatch}%`}</p>
                    </div>
                  );
                }
                if (/register/i.test(notesText)) {
                  return (
                    <div className="report-sub-block">
                      <span className="report-sub-label">{tr("Verification", "சரிபார்ப்பு")}</span>
                      <p className="report-comment-text">{tr("Verified via Register No", "பதிவு எண் மூலம் சரிபார்க்கப்பட்டது")}</p>
                    </div>
                  );
                }
                return null;
              }
              return (
                <div className="report-sub-block">
                  <span className="report-sub-label">
                    {showCsoActionLabel
                      ? tr("Notes / Action Taken", "குறிப்புகள் / எடுக்கப்பட்ட நடவடிக்கை")
                      : tr("Notes / Report", "குறிப்புகள் / அறிக்கை")}
                  </span>
                  <p className="report-comment-text">{notesText}</p>
                </div>
              );
            })()}

            {isCsoEntries ? (
              <div className="report-sub-block report-voice-note-box">
                <strong>
                  <Mic size={13} />
                  {tr("Voice Message", "குரல் செய்தி")}
                </strong>
                {resolvedVoiceNote ? (
                  <audio controls preload="metadata" src={resolvedVoiceNote} className="report-voice-audio" />
                ) : (
                  <p className="report-empty-note" style={{ margin: "4px 0 0" }}>{tr("No voice message", "குரல் செய்தி இல்லை")}</p>
                )}
              </div>
            ) : (
              resolvedVoiceNote && (
                <div className="report-sub-block report-voice-note-box">
                  <strong>
                    <Mic size={13} />
                    {tr("Voice Note", "குரல் குறிப்பு")}
                  </strong>
                  <audio controls preload="metadata" src={resolvedVoiceNote} className="report-voice-audio" />
                </div>
              )
            )}

            {isCsoEntries ? (
              <div className="report-sub-block">
                <span className="report-sub-label">
                  {!isUnauth
                    ? tr("Captured Image", "கைப்பற்றப்பட்ட படம்")
                    : tr("Captured / Proof Images", "புகைப்படங்கள்")}
                </span>
                {attachedImages.length > 0 ? (
                  <div className="report-media-grid">
                    {attachedImages.map((imgItem, idx) => (
                      <div key={`${imgItem.label}-${idx}`} className="report-media-item">
                        <img
                          src={imgItem.src}
                          alt={imgItem.label}
                          className={`report-media-img ${authPhotoRingClass}`}
                          onError={e => {
                            const tile = e.currentTarget.closest(".report-media-item") as HTMLElement | null;
                            if (tile) tile.style.display = "none";
                          }}
                        />
                        {isUnauth && <span className="report-media-caption">{imgItem.label}</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="report-empty-note" style={{ margin: "4px 0 0" }}>
                    {!isUnauth ? tr("No captured image", "படம் இல்லை") : tr("No proof image", "ஆதாரப் படம் இல்லை")}
                  </p>
                )}
              </div>
            ) : (
              attachedImages.length > 0 && (
                <div className="report-sub-block">
                  <span className="report-sub-label">
                    {!isUnauth
                      ? tr("Captured Image", "கைப்பற்றப்பட்ட படம்")
                      : tr("Captured / Proof Images", "புகைப்படங்கள்")}
                  </span>
                  <div className="report-media-grid">
                    {attachedImages.map((imgItem, idx) => (
                      <div key={`${imgItem.label}-${idx}`} className="report-media-item">
                        <img
                          src={imgItem.src}
                          alt={imgItem.label}
                          className={`report-media-img ${authPhotoRingClass}`}
                          onError={e => {
                            const tile = e.currentTarget.closest(".report-media-item") as HTMLElement | null;
                            if (tile) tile.style.display = "none";
                          }}
                        />
                        {isUnauth && <span className="report-media-caption">{imgItem.label}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )
            )}

            {!isCsoEntries && !hasPrimaryEvidence && (
              <p className="report-empty-note">{tr("No notes, voice note, or image attached.", "குறிப்புகள், குரல் குறிப்பு அல்லது படம் எதுவும் இணைக்கப்படவில்லை.")}</p>
            )}
          </div>

          {dec && (
            <div className="report-section-box report-box-blue">
              <h4>{isCsoEntries ? tr("SUBMITTED BY", "சமர்ப்பித்தவர்") : tr("Decision Details", "முடிவு விவரங்கள்")}</h4>
              <p className="report-comment-text">{dec.actor} ({dec.role} · {dec.level})</p>
              <small>{dec.timestamp}</small>
            </div>
          )}

          {!isUnauth ? (
            <div className="student-details-dropdown">
              <button
                type="button"
                className="student-details-dropdown-btn"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen(prev => !prev)}
              >
                <span>{tr("Student Details", "மாணவர் விவரங்கள்")}</span>
                {detailsOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
              {detailsOpen && (
                <div className="report-section-box student-details-dropdown-panel">
                  {studentLoading && collectedStudentRows.length === 0 ? (
                    <p className="report-empty-note">{tr("Loading student details...", "மாணவர் விவரங்கள் ஏற்றப்படுகிறது...")}</p>
                  ) : collectedStudentRows.length > 0 ? (
                    <dl className="report-kv-grid">
                      {collectedStudentRows.map(item => (
                        <div key={item.label}>
                          <dt>{item.label}</dt>
                          <dd>{item.bold ? <strong>{item.value}</strong> : item.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="report-empty-note">{tr("No student details recorded.", "மாணவர் விவரங்கள் எதுவும் பதிவு செய்யப்படவில்லை.")}</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="report-section-box">
              <h4>{tr("Person Details", "நபர் விவரங்கள்")}</h4>
              <dl className="report-kv-grid">
                {personDetailRows.map(item => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>{item.bold ? <strong>{item.value}</strong> : item.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {tr("Close", "மூடு")}
          </button>
        </div>
      </section>
    </div>
  );
}

function Audit({
  go,
  reviews,
  scope = "supervisor",
  logs,
}: {
  go: (screen: Screen) => void;
  reviews: Record<string, ReviewRecord>;
  scope?: "supervisor" | "cso";
  logs?: LogRecord[];
}) {
  const { tr } = useLanguage();
  const [activeTab, setActiveTab] = useState<"misbehaviour" | "worklog">("misbehaviour");
  const [recordFilter, setRecordFilter] = useState<"all" | "misbehave" | "unauthorised">("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [auditFrom, setAuditFrom] = useState(() => getLocalIsoDate());
  const [auditTo, setAuditTo] = useState(() => getLocalIsoDate());
  const [worklogDesignation, setWorklogDesignation] = useState("All designations");
  const [scanSummaryByName, setScanSummaryByName] = useState<
    Record<string, { authorized: number; unauthorized: number; misbehaviors: number; scans: number }>
  >({});
  const [selectedOfficerName, setSelectedOfficerName] = useState<string | null>(null);
  const [misbehaviourReports, setMisbehaviourReports] = useState<SecurityReport[]>([]);
  const [dbUnauthorizedLogs, setDbUnauthorizedLogs] = useState<LogRecord[]>([]);
  const [selectedReport, setSelectedReport] = useState<SecurityReport | null>(null);
  const [selectedAccessRow, setSelectedAccessRow] = useState<LogRecord | null>(null);

  const currentLogs = logs ?? [];

  useEffect(() => {
    let active = true;
    fetchReports()
      .then(data => {
        if (active && Array.isArray(data)) {
          setMisbehaviourReports(data);
        }
      })
      .catch(() => {});

    (async () => {
      try {
        const stored = await getStoredSession();
        const token = stored?.token || localStorage.getItem("campus_token") || "";
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch(`${API_BASE_URL}/api/v1/access-logs/?limit=300`, { headers });
        if (!active || !res.ok) return;
        const data = await res.json();
        if (active && Array.isArray(data)) {
          setDbUnauthorizedLogs(
            data
              .filter((item: any) => item.verification_status === "Unauthorized" || item.review_status === "Unauthorised")
              .map(mapBackendAccessLogToRecord)
          );
        }
        const summaryRes = await fetch(`${API_BASE_URL}/api/v1/access-logs/worklog-scan-summary`, { headers });
        if (active && summaryRes.ok) {
          const summaryData = await summaryRes.json();
          if (Array.isArray(summaryData)) {
            const nextSummary: Record<string, { authorized: number; unauthorized: number; misbehaviors: number; scans: number }> = {};
            summaryData.forEach((row: any) => {
              const key = String(row.officer_name || "").trim().toLowerCase();
              if (key) {
                nextSummary[key] = {
                  authorized: Number(row.authorized || 0),
                  unauthorized: Number(row.unauthorized || 0),
                  misbehaviors: Number(row.misbehaviors || 0),
                  scans: Number(row.scans || 0),
                };
              }
            });
            setScanSummaryByName(nextSummary);
          }
        }
      } catch {
        // retain fallback local unauthorized entries
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const mergedUnauthorizedEntries = useMemo(() => {
    const byKey = new Map<string, LogRecord>();
    const localUnauth = currentLogs.filter(
      row => row.accessCategory === "Unauthorized" || isRowUnauthorized(row, reviewFor(reviews, row))
    );
    [...dbUnauthorizedLogs, ...localUnauth].forEach(row => {
      const k = recordKey(row);
      const existing = byKey.get(k);
      if (!existing) {
        byKey.set(k, row);
      } else if (!existing.photo && row.photo) {
        byKey.set(k, { ...existing, photo: row.photo });
      }
    });
    return Array.from(byKey.values());
  }, [dbUnauthorizedLogs, currentLogs, reviews]);

  const allIncidentRows = useMemo(
    () => buildUnifiedIncidentRows(misbehaviourReports, mergedUnauthorizedEntries, reviews),
    [misbehaviourReports, mergedUnauthorizedEntries, reviews]
  );

  const locationOptions = useMemo(
    () =>
      Array.from(
        new Set(allIncidentRows.map(item => item.location.trim()).filter(loc => loc && loc !== "—"))
      ).sort((a, b) => a.localeCompare(b)),
    [allIncidentRows]
  );

  const dateFilteredIncidents = useMemo(
    () =>
      allIncidentRows.filter(item => {
        if (item.dateIso && auditFrom && item.dateIso < auditFrom) return false;
        if (item.dateIso && auditTo && item.dateIso > auditTo) return false;
        return true;
      }),
    [allIncidentRows, auditFrom, auditTo]
  );

  const locationFilteredIncidents = useMemo(
    () =>
      dateFilteredIncidents.filter(
        item => locationFilter === "all" || item.location.trim().toLowerCase() === locationFilter.trim().toLowerCase()
      ),
    [dateFilteredIncidents, locationFilter]
  );

  const misbehaveCount = locationFilteredIncidents.filter(i => i.recordType === "misbehave").length;
  const unauthorisedCount = locationFilteredIncidents.filter(i => i.recordType === "unauthorised").length;

  const filteredIncidents = locationFilteredIncidents.filter(item => {
    if (recordFilter === "misbehave") return item.recordType === "misbehave";
    if (recordFilter === "unauthorised") return item.recordType === "unauthorised";
    return true;
  });

  const deviceCounts = useActiveDeviceCounts();
  const auditMergedWorklog = mergeWorklogWithDevices(
    worklogEntries,
    deviceCounts,
    null,
    Date.now(),
    getLocalIsoDate(),
  );

  // Tab 2 (Security Worklog) data
  const supervisorWorklogEntries = auditMergedWorklog.filter(
    item =>
      (scope === "cso" || isManagerInstitution(item.institution)) &&
      ["Security", "Campus Supervisor"].includes(item.designation)
  );

  const worklogRows = supervisorWorklogEntries.filter(
    item =>
      item.date >= auditFrom &&
      item.date <= auditTo &&
      (worklogDesignation === "All designations" || item.designation === worklogDesignation)
  );

  const totalMinutes = worklogRows.reduce((total, item) => total + item.durationMinutes, 0);
  const activeShiftCount = worklogRows.filter(item => item.exit === "—").length;

  const handleFromDateChange = (val: string) => {
    setAuditFrom(val);
    if (auditTo && val > auditTo) {
      setAuditTo(val);
    }
  };

  const handleToDateChange = (val: string) => {
    setAuditTo(val);
    if (auditFrom && val < auditFrom) {
      setAuditFrom(val);
    }
  };

  const resetAudit = () => {
    setAuditFrom(getLocalIsoDate());
    setAuditTo(getLocalIsoDate());
    setRecordFilter("all");
    setLocationFilter("all");
    setWorklogDesignation("All designations");
    setSelectedOfficerName(null);
  };

  const selectedOfficer = worklogRows.find(item => item.name === selectedOfficerName);

  if (activeTab === "worklog" && selectedOfficer) {
    return (
      <OfficerDetailView
        officer={selectedOfficer}
        allRows={worklogRows}
        allScans={currentLogs}
        onBack={() => setSelectedOfficerName(null)}
      />
    );
  }

  return (
    <>
      <TopBar
        title={tr("Campus records", "வளாகப் பதிவுகள்")}
        subtitle={scope === "cso" ? `${DEFAULT_INSTITUTION} · CSO scope` : tr(`${DEFAULT_INSTITUTION} · Campus Supervisor scope`, `${DEFAULT_INSTITUTION} · வளாக மேற்பார்வையாளர் வரம்பு`)}
        back={() => go("home")}
      />
      <div className="page-content">
        <section className="filter-panel supervisor-audit-filters">
          <div className="filter-panel-head">
            <div className="audit-filter-row">
              <button
                type="button"
                className={`audit-filter-btn ${activeTab === "misbehaviour" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("misbehaviour");
                  setSelectedOfficerName(null);
                }}
              >
                {tr("Incident Records", "சம்பவப் பதிவுகள்")}
              </button>
              <button
                type="button"
                className={`audit-filter-btn ${activeTab === "worklog" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("worklog");
                  setSelectedOfficerName(null);
                }}
              >
                {tr("Security Worklog", "பாதுகாப்பு பணிப் பதிவு")}
              </button>
            </div>
            <button type="button" onClick={resetAudit}>{tr("Reset", "மீட்டமை")}</button>
          </div>
          <div className="filter-fields">
            <Field label={tr("From Date", "முதல் தேதி")}>
              <input
                type="date"
                value={auditFrom}
                max={auditTo || undefined}
                onChange={event => handleFromDateChange(event.target.value)}
              />
            </Field>
            <Field label={tr("To Date", "இறுதி தேதி")}>
              <input
                type="date"
                value={auditTo}
                min={auditFrom || undefined}
                onChange={event => handleToDateChange(event.target.value)}
              />
            </Field>
          </div>
          {activeTab === "misbehaviour" && (
            <>
              <div className="filter-fields single-field" style={{ marginBottom: "10px" }}>
                <Field label={tr("Location", "இடம்")}>
                  <select value={locationFilter} onChange={event => setLocationFilter(event.target.value)}>
                    <option value="all">{tr("All Locations", "அனைத்து இடங்கள்")}</option>
                    {locationOptions.map(loc => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="audit-filter-row" style={{ marginTop: "10px" }}>
                <button
                  type="button"
                  className={`audit-filter-btn ${recordFilter === "all" ? "active" : ""}`}
                  onClick={() => setRecordFilter("all")}
                >
                  {tr(`All (${locationFilteredIncidents.length})`, `அனைத்தும் (${locationFilteredIncidents.length})`)}
                </button>
                <button
                  type="button"
                  className={`audit-filter-btn ${recordFilter === "misbehave" ? "active" : ""}`}
                  onClick={() => setRecordFilter("misbehave")}
                >
                  {tr(`Misbehave (${misbehaveCount})`, `தவறான நடத்தை (${misbehaveCount})`)}
                </button>
                <button
                  type="button"
                  className={`audit-filter-btn ${recordFilter === "unauthorised" ? "active" : ""}`}
                  onClick={() => setRecordFilter("unauthorised")}
                >
                  {tr(`Unauthorised (${unauthorisedCount})`, `அனுமதியற்றவை (${unauthorisedCount})`)}
                </button>
              </div>
            </>
          )}
        {activeTab === "worklog" && (
          <>
            <div className="filter-fields single-field" style={{ marginTop: "10px" }}>
              <Field label={tr("Designation", "பதவி")}>
                <select value={worklogDesignation} onChange={event => setWorklogDesignation(event.target.value)}>
                  <option value="All designations">{tr("All designations", "அனைத்துப் பதவிகளும்")}</option>
                  <option value="Campus Supervisor">{tr("Campus Supervisor", "வளாக மேற்பார்வையாளர்")}</option>
                  <option value="Security">{tr("Security", "பாதுகாப்பு")}</option>
                </select>
              </Field>
            </div>
          </>
        )}
        </section>

        {activeTab === "misbehaviour" && (
          <>
            <div className="result-count">
              <strong>{filteredIncidents.length} {tr("results", "முடிவுகள்")}</strong>
            </div>
            {filteredIncidents.length > 0 && (
              <UnifiedIncidentTable
                rows={filteredIncidents}
                onOpenReport={report => setSelectedReport(report)}
                onOpenAccessRow={row => setSelectedAccessRow(row)}
              />
            )}
            {filteredIncidents.length === 0 && (
              <div className="empty-state">
                <FileClock size={25} />
                <strong>{tr("No matching records", "பொருந்தும் பதிவுகள் இல்லை")}</strong>
                <span>{tr("Reset filters or choose another date period.", "வடிகட்டிகளை மீட்டமைக்கவும் அல்லது வேறு தேதியைத் தேர்ந்தெடுக்கவும்.")}</span>
              </div>
            )}
          </>
        )}

        {activeTab === "worklog" && (
          <>
            <div className="cso-kpi-grid three supervisor-worklog-kpis" style={{ marginBottom: "12px" }}>
              <div className="cso-kpi-card">
                <span className="cso-kpi-label">{tr("TOTAL USERS", "மொத்த பயனர்கள்")}</span>
                <strong>{worklogRows.length}</strong>
              </div>
              <div className="cso-kpi-card auth">
                <span className="cso-kpi-label">{tr("TOTAL LOGGED TIME", "மொத்த பதிவு நேரம்")}</span>
                <strong>{formatDuration(totalMinutes)}</strong>
              </div>
              <div className="cso-kpi-card pending">
                <span className="cso-kpi-label">{tr("ACTIVE SHIFT", "செயலில் உள்ள ஷிஃப்ட்")}</span>
                <strong>{activeShiftCount}</strong>
              </div>
            </div>
            <div className="cso-entries-result-bar" style={{ marginBottom: "8px" }}>
              <div><strong>{worklogRows.length}</strong> <span>{tr(worklogRows.length === 1 ? "worklog entry" : "worklog entries", "பணிப் பதிவுகள்")}</span></div>
              <span>{tr("Click any officer name to view detailed sessions & scans", "விரிவான அமர்வுகள் & ஸ்கேன்களைப் பார்க்க பெயரைக் கிளிக் செய்க")}</span>
            </div>
            <SecurityWorklogTable
              rows={worklogRows}
              scans={currentLogs}
              onSelectOfficer={name => setSelectedOfficerName(name)}
              showMisbehaviors
              scanSummaryByName={scanSummaryByName}
            />
            {worklogRows.length === 0 && (
              <div className="empty-state">
                <FileClock size={25} />
                <strong>{tr("No matching records", "பொருந்தும் பதிவுகள் இல்லை")}</strong>
                <span>{tr("Reset filters or choose another date period.", "வடிகட்டிகளை மீட்டமைக்கவும் அல்லது வேறு தேதியைத் தேர்ந்தெடுக்கவும்.")}</span>
              </div>
            )}
          </>
        )}
      </div>
      {selectedReport && (
        <ReportDetailModal
          report={selectedReport}
          role="supervisor"
          onClose={() => setSelectedReport(null)}
          onReportUpdated={updated => {
            setMisbehaviourReports(prev => prev.map(item => (item.report_id === updated.report_id ? updated : item)));
            setSelectedReport(updated);
          }}
        />
      )}
      {selectedAccessRow && (
        <UnauthorizedEntryDetailModal
          row={selectedAccessRow}
          reviews={reviews}
          isCsoPortal={scope === "cso"}
          onClose={() => setSelectedAccessRow(null)}
        />
      )}
    </>
  );
}

function Alerts({
  go,
  back,
  role,
  reviews,
  updateReview,
  logs,
  deleteLog,
  onAddAuditLog,
  institutionName,
}: {
  go: (screen: Screen) => void;
  back: () => void;
  role: Role;
  reviews: Record<string, ReviewRecord>;
  updateReview: (row: LogRecord, type: "Authorised" | "Unauthorised" | "Revoked", reason?: string, incidentData?: IncidentData) => void;
  logs?: LogRecord[];
  deleteLog?: (row: LogRecord) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
  institutionName?: string;
}) {
  const { isTamil, tr } = useLanguage();
  const csoInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const currentLogs = logs ?? logRows;
  const scopedAlertLogs =
    role === "cso"
      ? currentLogs.filter(row => normalizeInstitutionName(row.institution || DEFAULT_INSTITUTION) === csoInstitution)
      : currentLogs;
  const alertRows = getDedupedAlertRows(scopedAlertLogs, role);
  const [readKeys, setReadKeys] = useState<string[]>([]);
  const [alertOrder, setAlertOrder] = useState(() => alertRows.map(recordKey));
  useEffect(() => {
    const validKeys = alertRows.map(recordKey);
    setAlertOrder(prev => {
      const kept = prev.filter(k => validKeys.includes(k));
      const added = validKeys.filter(k => !kept.includes(k));
      return [...added, ...kept];
    });
  }, [logs, role]);
  const [selected, setSelected] = useState<LogRecord | null>(null);
  const [dialog, setDialog] = useState<"unauthorised" | "revoke" | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Security Reports state (Security, Supervisor, Manager, Admin & CSO Portals share live DB reports)
  const isReportPortal = role === "security" || role === "supervisor" || role === "cso" || role === "manager" || role === "admin";
  const [reportsList, setReportsList] = useState<SecurityReport[]>([]);
  const [selectedReport, setSelectedReport] = useState<SecurityReport | null>(null);
  const [reportFilter, setReportFilter] = useState<"all" | "reports" | "alerts">("all");

  // Manager & Admin Requests state
  const [requestsList, setRequestsList] = useState<any[]>([]);
  const [activeFilter, setActiveFilter] = useState<"all" | "alerts" | "requests">("all");
  const [selectedRequest, setSelectedRequest] = useState<any | null>(null);
  const [replyMessage, setReplyMessage] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replySuccess, setReplySuccess] = useState<string | null>(null);
  const [isReplying, setIsReplying] = useState(false);

  const loadReports = () => {
    if (isReportPortal) {
      fetchReports()
        .then(data => {
          if (Array.isArray(data)) {
            const deduped = getDedupedPortalReports(data, role);
            if (role === "cso") {
              setReportsList(
                deduped.filter(r => {
                  const inst =
                    r.institution_name ||
                    (typeof r.institution_id === "number" ? institutionNameFromId(r.institution_id) : undefined);
                  return !inst || normalizeInstitutionName(inst) === csoInstitution;
                }),
              );
            } else {
              setReportsList(deduped);
            }
          }
        })
        .catch(() => {});
    }
  };

  const fetchRequests = () => {
    if (role === "admin" || role === "manager") {
      const url =
        role === "manager"
          ? `${API_BASE_URL}/api/v1/manager-requests/?manager_username=manager`
          : `${API_BASE_URL}/api/v1/manager-requests/`;
      fetch(url)
        .then(res => (res.ok ? res.json() : []))
        .then(data => {
          if (Array.isArray(data)) {
            setRequestsList(data);
          }
        })
        .catch(() => {});
    }
  };

  useEffect(() => {
    fetchRequests();
    loadReports();
  }, [role, csoInstitution]);

  const openRequest = async (req: any) => {
    setSelectedRequest(req);
    setReplyMessage("");
    setReplyError(null);
    setReplySuccess(null);

    if (role === "admin" && req.status === "Sent") {
      try {
        const resp = await fetch(
          `${API_BASE_URL}/api/v1/manager-requests/${req.request_id}/view?admin_name=Avery%20Williams&admin_username=admin`,
          { method: "POST" }
        );
        if (resp.ok) {
          const data = await resp.json();
          if (data.request) {
            setSelectedRequest(data.request);
            setRequestsList(prev => prev.map(r => (r.request_id === req.request_id ? data.request : r)));
          }
          if (data.audit_log && onAddAuditLog) {
            onAddAuditLog(data.audit_log);
          }
        }
      } catch (err) {
        console.error("Failed to mark request as viewed:", err);
      }
    }
  };

  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedRequest || isReplying) return;

    const trimmed = replyMessage.trim();
    if (!trimmed) {
      setReplyError("Reply message is mandatory and cannot be empty.");
      return;
    }
    if (trimmed.length > 500) {
      setReplyError("Reply message cannot exceed 500 characters.");
      return;
    }

    setIsReplying(true);
    setReplyError(null);
    try {
      const resp = await fetch(`${API_BASE_URL}/api/v1/manager-requests/${selectedRequest.request_id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reply_message: trimmed,
          admin_name: "A. Balaji",
          admin_username: "admin",
        }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.detail || "Failed to send reply.");
      }

      const data = await resp.json();
      if (data.request) {
        setSelectedRequest(data.request);
        setRequestsList(prev => prev.map(r => (r.request_id === selectedRequest.request_id ? data.request : r)));
      }
      if (data.audit_logs && Array.isArray(data.audit_logs) && onAddAuditLog) {
        data.audit_logs.forEach((log: AuditLogItem) => onAddAuditLog(log));
      }
      setReplyMessage("");
      setReplySuccess("Reply sent successfully. Notification dispatched to Manager.");
    } catch (err: any) {
      setReplyError(err.message || "Could not connect to backend server. Please try again.");
    } finally {
      setIsReplying(false);
    }
  };

  // Form fields for incident confirmation (both Unauthorised and Revoke)
  const [unauthFullName, setUnauthFullName] = useState("");
  const [unauthAddress, setUnauthAddress] = useState("");
  const [unauthContactNumber, setUnauthContactNumber] = useState("");
  const [unauthVehicleNumber, setUnauthVehicleNumber] = useState("");
  const [unauthPurpose, setUnauthPurpose] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [unauthProofPhoto, setUnauthProofPhoto] = useState<string | null>(null);
  const [unauthVoiceNote, setUnauthVoiceNote] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const resolveAutoLocation = (row: LogRecord) =>
    row.block && !["Not identified", "Not available"].includes(row.block)
      ? row.block
      : role === "supervisor"
      ? "Main Campus"
      : "Main Gate";

  const currentLocalDateTimeIso = () => {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  };

  const markAllRead = () => setReadKeys(alertRows.map(recordKey));
  const openAlert = (row: LogRecord) => {
    const key = recordKey(row);
    setSelected(row);
    setReadKeys(current => current.includes(key) ? current : [...current, key]);
    setAlertOrder(current => [...current.filter(item => item !== key), key]);
  };

  const openIncidentDialog = (nextDialog: "unauthorised" | "revoke") => {
    if (!selected) return;
    const latestIncident = [...reviewFor(reviews, selected).actions]
      .reverse()
      .find(a => a.full_name || a.address || a.contact_number || a.purpose || a.vehicle_number);
    const defaultName =
      latestIncident?.full_name ||
      (selected.name && !missingValues.includes(selected.name.trim().toLowerCase()) && !/unrecogni[sz]ed|unknown person|external visitor/i.test(selected.name)
        ? selected.name
        : "");
    setUnauthFullName(defaultName);
    setUnauthAddress(latestIncident?.address || "");
    setUnauthContactNumber(latestIncident?.contact_number || selected.phoneNumber || "");
    setUnauthVehicleNumber(latestIncident?.vehicle_number || selected.vehicleNumber || "");
    setUnauthPurpose(latestIncident?.purpose || "");
    setActionTaken("");
    setUnauthProofPhoto(null);
    setUnauthVoiceNote(null);
    setFormErrors({});
    setDialog(nextDialog);
  };

  const confirmAction = () => {
    if (!selected || !dialog || isSubmitting) return;

    const errors: Record<string, string> = {};
    if (!unauthFullName.trim()) {
      errors.fullName = tr("Name is required.", "பெயர் கட்டாயம்.");
    }
    if (!unauthAddress.trim()) {
      errors.address = tr("Address is required.", "முகவரி கட்டாயம்.");
    }
    if (!unauthContactNumber.trim()) {
      errors.contactNumber = tr("Contact number is required.", "தொடர்பு எண் கட்டாயம்.");
    } else {
      const cleanPhone = unauthContactNumber.trim().replace(/[\s-]/g, "");
      const isValidPhone = /^(?:\+?91)?[6-9]\d{9}$/.test(cleanPhone) || /^\+?[1-9]\d{9,14}$/.test(cleanPhone);
      if (!isValidPhone) {
        errors.contactNumber = tr("Please enter a valid 10-digit mobile or international number.", "சரியான 10 இலக்க கைபேசி எண்ணை உள்ளிடவும்.");
      }
    }
    if (!unauthPurpose.trim()) {
      errors.purpose = tr("Purpose is required.", "நோக்கம் கட்டாயம்.");
    }
    if (!actionTaken.trim()) {
      errors.actionTaken =
        role === "cso"
          ? tr("Action Taken is required.", "எடுக்கப்பட்ட நடவடிக்கை கட்டாயம்.")
          : tr("Report is required.", "அறிக்கை கட்டாயம்.");
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setIsSubmitting(true);
    try {
      const incidentData: IncidentData = {
        fullName: unauthFullName.trim(),
        address: unauthAddress.trim(),
        contactNumber: unauthContactNumber.trim(),
        vehicleNumber: unauthVehicleNumber.trim() || undefined,
        purpose: unauthPurpose.trim(),
        location: resolveAutoLocation(selected),
        dateTime: currentLocalDateTimeIso(),
        actionTaken: actionTaken.trim(),
        proofPhoto: unauthProofPhoto || undefined,
        voiceNote: unauthVoiceNote || undefined,
      };

      updateReview(
        selected,
        dialog === "revoke" ? "Revoked" : "Unauthorised",
        actionTaken.trim(),
        incidentData,
      );
      setSelected(prev =>
        prev
          ? {
              ...prev,
              name: incidentData.fullName || prev.name,
              phoneNumber: incidentData.contactNumber || prev.phoneNumber,
              proofPhoto: incidentData.proofPhoto || prev.proofPhoto,
              voiceNote: incidentData.voiceNote || prev.voiceNote,
            }
          : null,
      );
      setDialog(null);
      setUnauthProofPhoto(null);
      setUnauthVoiceNote(null);
      setFormErrors({});
    } finally {
      setIsSubmitting(false);
    }
  };

  if (selectedRequest && role === "admin") {
    return (
      <div className="page-content cso-web-page">
        <section className="cso-web-toolbar-card">
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <button
              type="button"
              className="cso-bulk-toggle-btn"
              onClick={() => {
                setSelectedRequest(null);
                setReplyMessage("");
                setReplyError(null);
                setReplySuccess(null);
              }}
            >
              <ArrowLeft size={15} />
              Back to Notifications
            </button>
            <div className="cso-toolbar-title-group">
              <h2>Request Details</h2>
              <p>{selectedRequest.request_id}</p>
            </div>
          </div>
          <Status tone={selectedRequest.status === "Replied" ? "green" : selectedRequest.status === "Viewed" ? "blue" : "amber"}>
            {selectedRequest.status}
          </Status>
        </section>
        <div className="page-content" style={{ paddingTop: 0 }}>
          <section className="alert-record-head">
            <div className={`alert-symbol ${selectedRequest.status === "Replied" ? "green-bg" : selectedRequest.status === "Viewed" ? "blue-bg" : "amber-bg"}`}>
              <Send size={20} />
            </div>
            <div>
              <h1 style={{ fontSize: "18px" }}>{selectedRequest.subject}</h1>
              <p>From: {selectedRequest.manager_name} (Institute Manager)</p>
            </div>
            <Status tone={selectedRequest.status === "Replied" ? "green" : selectedRequest.status === "Viewed" ? "blue" : "amber"}>
              {selectedRequest.status}
            </Status>
          </section>

          <section className="info-card" style={{ marginTop: "12px" }}>
            <div className="card-kicker"><FileClock size={15} />REQUEST DETAILS</div>
            <dl>
              <div><dt>Request ID</dt><dd><strong>{selectedRequest.request_id}</strong></dd></div>
              <div><dt>From</dt><dd>{selectedRequest.manager_name}</dd></div>
              <div><dt>Institution</dt><dd>{selectedRequest.institution}</dd></div>
              <div><dt>Subject</dt><dd>{selectedRequest.subject}</dd></div>
              <div><dt>Date &amp; Time</dt><dd>{selectedRequest.created_at ? selectedRequest.created_at.replace("T", " ").slice(0, 19) : ""}</dd></div>
              <div><dt>Current Status</dt><dd>{selectedRequest.status}</dd></div>
            </dl>
          </section>

          <section className="info-card" style={{ marginTop: "12px" }}>
            <div className="card-kicker"><Mail size={15} />COMPLETE QUERY / MESSAGE</div>
            <p style={{ margin: "8px 0 0 0", fontSize: "14px", lineHeight: "1.6", color: "#1e293b", whiteSpace: "pre-wrap" }}>
              {selectedRequest.message}
            </p>
          </section>

          {selectedRequest.reply_message && (
            <section className="info-card" style={{ marginTop: "16px", border: "1px solid #bbf7d0", backgroundColor: "#f0fdf4" }}>
              <div className="card-kicker" style={{ color: "#16a34a" }}><CheckCircle2 size={15} />REPLY TO MANAGER (SENT)</div>
              <div style={{ marginTop: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#166534" }}>{selectedRequest.admin_name || "A. Balaji"} (Super admin)</strong>
                  <small style={{ color: "#15803d", fontWeight: "600" }}>{selectedRequest.replied_at ? selectedRequest.replied_at.replace("T", " ").slice(0, 19) : ""}</small>
                </div>
                <p style={{ margin: "4px 0 0 0", fontSize: "14px", lineHeight: "1.6", color: "#14532d", whiteSpace: "pre-wrap" }}>
                  {selectedRequest.reply_message}
                </p>
              </div>
            </section>
          )}

          {selectedRequest.status !== "Replied" && (
            <section className="card" style={{ marginTop: "16px", padding: "16px" }}>
              <div style={{ marginBottom: "12px" }}>
                <span style={{ fontSize: "11px", fontWeight: "700", color: "#2563eb", letterSpacing: "0.5px" }}>REPLY TO MANAGER</span>
                <h3 style={{ fontSize: "16px", margin: "2px 0 0", color: "#0f172a" }}>Reply to Manager</h3>
              </div>

              {replySuccess ? (
                <div style={{ backgroundColor: "#ecfdf5", color: "#065f46", padding: "12px", borderRadius: "8px", fontSize: "13px", border: "1px solid #a7f3d0" }}>
                  {replySuccess}
                </div>
              ) : (
                <form onSubmit={handleSendReply} className="form-stack guard-form">
                  <label className="field">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Admin Reply Message <b>*</b></span>
                      <span className="char-counter" style={{
                        fontSize: "11px",
                        fontWeight: "600",
                        color: replyMessage.length > 500 ? "#dc2626" : replyMessage.length > 450 ? "#d97706" : "#64748b"
                      }}>
                        {500 - replyMessage.length} characters left ({replyMessage.length}/500)
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      maxLength={500}
                      value={replyMessage}
                      disabled={isReplying}
                      onChange={e => {
                        setReplyMessage(e.target.value);
                        if (replyError) setReplyError(null);
                      }}
                      placeholder="Type your official reply to the Institute Manager (maximum 500 characters)..."
                      required
                    />
                  </label>

                  {replyError && (
                    <div style={{
                      backgroundColor: "#fef2f2",
                      color: "#b91c1c",
                      padding: "8px 12px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      marginTop: "6px",
                      border: "1px solid #fecaca"
                    }}>
                      {replyError}
                    </div>
                  )}

                  <div style={{ display: "flex", gap: "10px", marginTop: "14px", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={isReplying}
                      onClick={() => {
                        setSelectedRequest(null);
                        setReplyMessage("");
                        setReplyError(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn primary"
                      disabled={isReplying || !replyMessage.trim() || replyMessage.length > 500}
                      style={{ display: "flex", alignItems: "center", gap: "6px" }}
                    >
                      <Send size={15} />
                      {isReplying ? "Sending Reply..." : "Send Reply"}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </div>
      </div>
    );
  }

  if (selectedRequest && role === "manager") {
    return (
      <>
        <TopBar
          title="Admin Reply Details"
          subtitle={selectedRequest.request_id}
          back={() => setSelectedRequest(null)}
        />
        <div className="page-content">
          <section className="alert-record-head">
            <div className={`alert-symbol ${selectedRequest.status === "Replied" ? "green-bg" : "blue-bg"}`}>
              {selectedRequest.status === "Replied" ? <CheckCircle2 size={20} /> : <Send size={20} />}
            </div>
            <div>
              <h1 style={{ fontSize: "18px" }}>{selectedRequest.subject}</h1>
              <p>Request ID: {selectedRequest.request_id}</p>
            </div>
            <Status tone={selectedRequest.status === "Replied" ? "green" : "blue"}>
              {selectedRequest.status === "Replied" ? "Replied" : selectedRequest.status}
            </Status>
          </section>

          <section className="info-card" style={{ marginTop: "12px" }}>
            <div className="card-kicker"><FileClock size={15} />REQUEST SUMMARY</div>
            <dl>
              <div><dt>Request ID</dt><dd><strong>{selectedRequest.request_id}</strong></dd></div>
              <div><dt>Subject</dt><dd>{selectedRequest.subject}</dd></div>
              <div><dt>Date &amp; Time Sent</dt><dd>{selectedRequest.created_at ? selectedRequest.created_at.replace("T", " ").slice(0, 19) : ""}</dd></div>
              <div><dt>Status</dt><dd>{selectedRequest.status}</dd></div>
            </dl>
          </section>

          <section className="info-card" style={{ marginTop: "12px" }}>
            <div className="card-kicker"><Mail size={15} />ORIGINAL REQUEST SENT TO ADMIN</div>
            <p style={{ margin: "8px 0 0 0", fontSize: "14px", lineHeight: "1.6", color: "#1e293b", whiteSpace: "pre-wrap" }}>
              {selectedRequest.message}
            </p>
          </section>

          {selectedRequest.reply_message ? (
            <section className="info-card" style={{ marginTop: "16px", border: "1px solid #bbf7d0", backgroundColor: "#f0fdf4" }}>
              <div className="card-kicker" style={{ color: "#16a34a" }}><CheckCircle2 size={15} />ADMIN REPLY</div>
              <div style={{ marginTop: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", color: "#166534" }}>{selectedRequest.admin_name || "A. Balaji"} (Super admin)</strong>
                  <small style={{ color: "#15803d", fontWeight: "600" }}>{selectedRequest.replied_at ? selectedRequest.replied_at.replace("T", " ").slice(0, 19) : ""}</small>
                </div>
                <p style={{ margin: "6px 0 10px 0", fontSize: "14px", lineHeight: "1.6", color: "#14532d", whiteSpace: "pre-wrap" }}>
                  {selectedRequest.reply_message}
                </p>
                <div style={{ padding: "8px 10px", backgroundColor: "#e2e8f0", borderRadius: "6px", fontSize: "11px", color: "#475569" }}>
                  Notice: This reply is permanently recorded in the institutional audit trail. Manager cannot edit or delete this reply.
                </div>
              </div>
            </section>
          ) : (
            <div style={{ marginTop: "16px", padding: "14px", backgroundColor: "#fef3c7", borderRadius: "8px", color: "#92400e", fontSize: "13px" }}>
              Admin has not yet replied to this request. You will be notified in this section as soon as Admin sends a reply.
            </div>
          )}
        </div>
      </>
    );
  }

  if (selected) {
    const review = reviewFor(reviews, selected);
    const knownInstitution = !["Not identified", "Not available"].includes(selected.institution);
    return <>
      <TopBar title={tr("Alert details", "எச்சரிக்கை விவரங்கள்")} back={() => { setSelected(null); setDialog(null); }} />
      <div className="page-content">
        <section className="alert-record-head">
          <div className="alert-symbol blue-bg">{selected.accessCategory === "Authorized" ? <ShieldCheck size={20} /> : <ShieldAlert size={20} />}</div>
          <div><h1>{selected.name}</h1>{selected.personType !== "Unauthorised" && <p>{`${selected.personType} · ${selected.id}`}</p>}</div>
          <Status tone={reviewTone(review.status)}>{translateStatusText(isTamil, review.status)}</Status>
        </section>
        {selected.photo && (
          <section className="info-card alert-intruder-card">
            <div className="card-kicker"><Camera size={15} />{tr("CAPTURED INTRUDER PHOTOGRAPH", "பதிவு செய்யப்பட்ட நபரின் புகைப்படம்")}</div>
            <div className="alert-intruder-detail-preview">
              <img src={selected.photo} alt="Captured Intruder" className="alert-detail-photo photo-ring-unauthorised" />
              <div className="alert-detail-photo-meta">
                <Status tone="red">{tr("LIVE CAMERA CAPTURE", "நேரலை கேமரா பதிவு")}</Status>
                <p>{tr(`Captured during facial scan at ${selected.block}`, `${selected.block} இல் முக ஸ்கேன் போது எடுக்கப்பட்டது`)}</p>
              </div>
            </div>
          </section>
        )}
        {(selected.proofPhoto && selected.proofPhoto !== selected.photo) && (
          <section className="info-card alert-intruder-card">
            <div className="card-kicker"><Camera size={15} />{tr("PROOF PHOTOGRAPH", "ஆதாரப் புகைப்படம்")}</div>
            <div className="report-media-grid">
              <div className="report-media-item">
                <img src={selected.proofPhoto} alt="Proof Photograph" className="report-media-img photo-ring-unauthorised" />
              </div>
            </div>
          </section>
        )}
        {selected.voiceNote && (
          <section className="info-card report-voice-note-box">
            <div className="card-kicker"><Mic size={15} />{tr("SECURITY VOICE NOTE", "பாதுகாப்பு குரல் குறிப்பு")}</div>
            <audio controls preload="metadata" src={selected.voiceNote} className="report-voice-audio" />
          </section>
        )}
        {(() => {
          const latestUnauth = [...review.actions].reverse().find(a => (a.type === "Unauthorised" || a.type === "Revoked") && (a.full_name || a.action_taken || a.address || a.purpose));
          if (!latestUnauth) return null;
          return (
            <section className="info-card alert-info supervisor-incident-card">
              <div className="card-kicker"><ShieldAlert size={15} />{tr("SUPERVISOR INCIDENT DETAILS", "மேற்பார்வையாளர் சம்பவ விவரங்கள்")}</div>
              <dl>
                <div><dt>{tr("Name", "பெயர்")}</dt><dd>{latestUnauth.full_name || selected.name}</dd></div>
                {latestUnauth.address && <div><dt>{tr("Address", "முகவரி")}</dt><dd>{latestUnauth.address}</dd></div>}
                {latestUnauth.contact_number && <div><dt>{tr("Contact number", "தொலைபேசி எண்")}</dt><dd>{latestUnauth.contact_number}</dd></div>}
                {latestUnauth.purpose && <div><dt>{tr("Purpose", "நோக்கம்")}</dt><dd>{latestUnauth.purpose}</dd></div>}
                <div><dt>{tr("Incident location", "சம்பவ இடம்")}</dt><dd>{latestUnauth.location || selected.block}</dd></div>
                <div><dt>{tr("Incident date & time", "சம்பவ தேதி & நேரம்")}</dt><dd>{latestUnauth.incident_datetime ? latestUnauth.incident_datetime.replace("T", " ") : selected.dateTime.replace("T", " ")}</dd></div>
                <div><dt>{role === "cso" ? tr("Action Taken", "எடுக்கப்பட்ட நடவடிக்கை") : tr("Report", "அறிக்கை")}</dt><dd>{latestUnauth.action_taken || latestUnauth.reason}</dd></div>
                <div><dt>{tr("Decision recorded by", "முடிவைப் பதிவு செய்தவர்")}</dt><dd>{latestUnauth.actor} · {latestUnauth.actorNumber}</dd></div>
              </dl>
            </section>
          );
        })()}
        {(() => {
          const visibleActions =
            role === "supervisor"
              ? review.actions.filter(
                  action =>
                    action.actorNumber !== "GUARD-AUTO" &&
                    !(action.reason || "").startsWith("Face unrecognized"),
                )
              : review.actions;
          if (role === "security" && visibleActions.length === 0) return null;
          return (
            <section className="info-card action-history"><div className="card-kicker"><History size={15} />{tr("ACTION HISTORY", "நடவடிக்கை வரலாறு")}</div><div className="history-list">{role !== "security" && <div><i><Shield size={13} /></i><p><strong>{tr("Original event recorded", "அசல் நிகழ்வு பதிவு செய்யப்பட்டது")}</strong><span>{selected.guard} · {selected.guardNumber}</span><small>{selected.dateTime.replace("T", " ")} · {selected.block}</small></p></div>}{visibleActions.map((action, index) => <div key={`${action.timestamp}${index}`}><i className={action.type === "Unauthorised" ? "danger-history" : ""}>{action.type === "Verified" || action.type === "Authorised" || action.type === "Revoked" ? <Check size={13} /> : <ShieldAlert size={13} />}</i><p><strong>{translateStatusText(isTamil, action.type)}</strong><span>{action.actor} · {action.actorNumber}</span><small>{action.timestamp}{action.reason ? ` · ${action.reason}` : ""}</small>{action.full_name && <small className="action-history-details">{tr("Name", "பெயர்")}: {action.full_name} · {tr("Contact", "தொடர்பு")}: {action.contact_number || "N/A"} · {tr("Location", "இடம்")}: {action.location || "N/A"}{action.purpose ? ` · ${tr("Purpose", "நோக்கம்")}: ${action.purpose}` : ""}</small>}</p></div>)}</div></section>
          );
        })()}
        {(role === "cso" || role === "manager" || role === "supervisor") && (() => {
          const csoFinalized = hasCsoFinalDecision(review);
          const supervisorSubmitted = hasSupervisorReviewDecision(review);
          const unauthDisabled =
            role === "cso" || role === "manager"
              ? csoFinalized
              : csoFinalized || supervisorSubmitted || (review.status === "Unauthorised" && review.actions.length === 0);
          const revokeDisabled = csoFinalized || review.status === "Revoked";
          return (
            <div className={`review-actions ${role === "cso" || role === "manager" ? "two-actions" : ""}`}>
              <Button
                variant="warning"
                onClick={() => openIncidentDialog("unauthorised")}
                icon={<ShieldAlert size={16} />}
                disabled={unauthDisabled}
              >
                {tr("Unauthorized", "அனுமதியற்றது")}
              </Button>
              {(role === "cso" || role === "manager") && (
                <Button
                  onClick={() => openIncidentDialog("revoke")}
                  icon={<ShieldCheck size={16} />}
                  disabled={revokeDisabled}
                >
                  {tr("Revoke", "ரத்து செய்")}
                </Button>
              )}
            </div>
          );
        })()}
      </div>
      {dialog && (
        <div className="dialog-backdrop">
          <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
            <div className={`dialog-icon ${dialog === "unauthorised" ? "danger" : ""}`}>
              {dialog === "unauthorised" ? <ShieldAlert size={23} /> : <ShieldCheck size={23} />}
            </div>
            <h2 id="dialog-title">
              {dialog === "unauthorised"
                ? tr("Mark as unauthorized?", "அனுமதியற்றதாகக் குறிக்கவா?")
                : tr("Revoke unauthorized entry?", "அனுமதியற்ற நுழைவு முடிவை ரத்து செய்யவா?")}
            </h2>
            <p>
              {dialog === "unauthorised"
                ? tr("Enter the incident details before confirming this unauthorized event.", "இந்த அனுமதியற்ற நிகழ்வை உறுதிப்படுத்தும் முன் விவரங்களைப் பதிவு செய்யவும்.")
                : tr("Enter the details and action taken before revoking this alert.", "இந்த எச்சரிக்கையை ரத்து செய்யும் முன் விவரங்கள் மற்றும் நடவடிக்கையைப் பதிவு செய்யவும்.")}
            </p>
            <div className="dialog-summary">
              <strong>{selected.name}</strong>
              <span>{translateStatusText(isTamil, selected.accessCategory)} · {selected.guard}</span>
              <small>{resolveAutoLocation(selected)} · {currentLocalDateTimeIso().replace("T", " ")} ({tr("Auto-captured", "தானியங்கி பதிவு")})</small>
            </div>
            <div className="unauth-form-fields">
              <label className="field">
                <span>{tr("Name", "பெயர்")} *</span>
                <VoiceCommentField
                  fieldId={`alert-unauth-fullname-${recordKey(selected)}`}
                  as="input"
                  value={unauthFullName}
                  onChangeValue={val => {
                    setUnauthFullName(val);
                    if (val.trim()) setFormErrors(prev => ({ ...prev, fullName: "" }));
                  }}
                  placeholder={tr("Enter name", "பெயரை உள்ளிடவும்")}
                />
                {formErrors.fullName && <small className="field-error">{formErrors.fullName}</small>}
              </label>

              <label className="field">
                <span>{tr("Address", "முகவரி")} *</span>
                <VoiceCommentField
                  fieldId={`alert-unauth-address-${recordKey(selected)}`}
                  value={unauthAddress}
                  onChangeValue={val => {
                    setUnauthAddress(val);
                    if (val.trim()) setFormErrors(prev => ({ ...prev, address: "" }));
                  }}
                  rows={2}
                  placeholder={tr("Enter complete address", "முழு முகவரியை உள்ளிடவும்")}
                />
                {formErrors.address && <small className="field-error">{formErrors.address}</small>}
              </label>

              <label className="field">
                <span>{tr("Contact Number", "தொலைபேசி எண்")} *</span>
                <VoiceCommentField
                  fieldId={`alert-unauth-phone-${recordKey(selected)}`}
                  as="input"
                  inputType="tel"
                  value={unauthContactNumber}
                  onChangeValue={val => {
                    setUnauthContactNumber(val);
                    if (val.trim()) setFormErrors(prev => ({ ...prev, contactNumber: "" }));
                  }}
                  placeholder={tr("Enter contact number", "தொடர்பு எண்ணை உள்ளிடவும்")}
                />
                {formErrors.contactNumber && <small className="field-error">{formErrors.contactNumber}</small>}
              </label>

              <label className="field">
                <span>{tr("Purpose", "நோக்கம்")} *</span>
                <VoiceCommentField
                  fieldId={`alert-unauth-purpose-${recordKey(selected)}`}
                  as="input"
                  value={unauthPurpose}
                  onChangeValue={val => {
                    setUnauthPurpose(val);
                    if (val.trim()) setFormErrors(prev => ({ ...prev, purpose: "" }));
                  }}
                  placeholder={tr("Enter purpose", "நோக்கத்தை உள்ளிடவும்")}
                />
                {formErrors.purpose && <small className="field-error">{formErrors.purpose}</small>}
              </label>

              <label className="field">
                <span>{role === "cso" ? tr("Action Taken", "எடுக்கப்பட்ட நடவடிக்கை") : tr("Report", "அறிக்கை")} *</span>
                <VoiceCommentField
                  fieldId={`alert-action-taken-${recordKey(selected)}`}
                  value={actionTaken}
                  onChangeValue={val => {
                    setActionTaken(val);
                    if (val.trim()) setFormErrors(prev => ({ ...prev, actionTaken: "" }));
                  }}
                  rows={2}
                  placeholder={
                    role === "cso"
                      ? tr("Enter the action taken...", "எடுக்கப்பட்ட நடவடிக்கையை உள்ளிடவும்...")
                      : tr("Enter the report...", "அறிக்கையை உள்ளிடவும்...")
                  }
                />
                {formErrors.actionTaken && <small className="field-error">{formErrors.actionTaken}</small>}
              </label>

              {role === "supervisor" && (
                <>
                  <VoiceNoteRecorder
                    value={unauthVoiceNote}
                    onChangeValue={setUnauthVoiceNote}
                    disabled={isSubmitting}
                  />
                  <ProofPhotoPicker
                    photo={unauthProofPhoto}
                    onChangePhoto={setUnauthProofPhoto}
                  />
                </>
              )}
            </div>
            <div className="dialog-actions">
              <Button
                variant="secondary"
                disabled={isSubmitting}
                onClick={() => {
                  setDialog(null);
                  setUnauthProofPhoto(null);
                  setUnauthVoiceNote(null);
                  setFormErrors({});
                }}
              >
                {tr("Cancel", "ரத்து செய்")}
              </Button>
              <Button
                variant={dialog === "revoke" ? "primary" : "warning"}
                disabled={isSubmitting}
                onClick={confirmAction}
              >
                {isSubmitting
                  ? tr("Confirming...", "உறுதிப்படுத்தப்படுகிறது...")
                  : tr("Confirm", "உறுதி செய்")}
              </Button>
            </div>
          </section>
        </div>
      )}
    </>;
  }
  const unreadRequestCount = role === "admin"
    ? requestsList.filter(r => r.status === "Sent").length
    : requestsList.filter(r => r.status === "Replied").length;

  return <>
    {role === "cso" || role === "manager" ? (
      <div className="cso-web-page-head">
        <div className="cso-web-toolbar-card">
          <div className="cso-toolbar-title-group">
            <h2>Alerts &amp; Escalations</h2>
            <p>Review all unauthorised entries and escalations for {role === "cso" ? csoInstitution : DEFAULT_INSTITUTION}.</p>
          </div>
          <button type="button" className="cso-bulk-toggle-btn" onClick={markAllRead}>
            <Check size={14} />
            {readKeys.length === alertRows.length ? tr("All read", "அனைத்தும் படித்தவை") : tr("Mark all read", "படித்ததாகக் குறி")}
          </button>
        </div>
      </div>
    ) : role === "admin" ? (
      <div className="cso-web-page-head">
        <div className="cso-web-toolbar-card">
          <div className="cso-toolbar-title-group">
            <h2>Admin Notifications</h2>
            <p>Campus Security &amp; Management Requests across institutions</p>
          </div>
          <button type="button" className="cso-bulk-toggle-btn" onClick={markAllRead}>
            <Check size={14} />
            {readKeys.length === alertRows.length ? tr("All read", "அனைத்தும் படித்தவை") : tr("Mark all read", "படித்ததாகக் குறி")}
          </button>
        </div>
      </div>
    ) : (
      <TopBar
        title={
          role === "staff"
            ? "Staff alerts"
            : tr("Security alerts", "பாதுகாப்பு எச்சரிக்கைகள்")
        }
        subtitle={
          role === "supervisor"
            ? ""
            : tr("Relevant to your assigned scope", "உங்கள் ஒதுக்கப்பட்ட பகுதிக்கு உரியது")
        }
        back={back}
        action={<button className="text-action" onClick={markAllRead}>{readKeys.length === alertRows.length ? tr("All read", "அனைத்தும் படித்தவை") : tr("Mark read", "படித்ததாகக் குறி")}</button>}
      />
    )}
    <div className={`page-content ${role === "cso" || role === "manager" || role === "admin" ? "cso-web-page cso-alerts-web-page" : ""}`}>
      {role === "admin" && (() => {
        const misbehaveCount = reportsList.filter(r => r.classification === "AUTHORISED").length;
        const unauthReportCount = reportsList.length - misbehaveCount;
        const totalUnauthCount = unauthReportCount + alertRows.length;
        return (
          <div className="alerts-filter-pills">
            <button
              type="button"
              className={`filter-chip ${activeFilter === "all" && reportFilter === "all" ? "active" : ""}`}
              onClick={() => {
                setActiveFilter("all");
                setReportFilter("all");
              }}
            >
              All Notifications ({misbehaveCount + totalUnauthCount + requestsList.length})
            </button>
            <button
              type="button"
              className={`filter-chip ${activeFilter === "all" && reportFilter === "reports" ? "active" : ""}`}
              onClick={() => {
                setActiveFilter("all");
                setReportFilter("reports");
              }}
            >
              Misbehaviour ({misbehaveCount})
            </button>
            <button
              type="button"
              className={`filter-chip ${activeFilter === "all" && reportFilter === "alerts" ? "active" : ""}`}
              onClick={() => {
                setActiveFilter("all");
                setReportFilter("alerts");
              }}
            >
              Unauthorised ({totalUnauthCount})
            </button>
            <button
              type="button"
              className={`filter-chip ${activeFilter === "requests" ? "active" : ""}`}
              onClick={() => {
                setActiveFilter("requests");
                setReportFilter("all");
              }}
            >
              Requests ({requestsList.length})
              {unreadRequestCount > 0 && (
                <span style={{
                  background: "#ef4444",
                  color: "#fff",
                  borderRadius: "10px",
                  padding: "1px 6px",
                  fontSize: "10px",
                  fontWeight: "700",
                  marginLeft: "6px",
                }}>
                  {unreadRequestCount} new
                </span>
              )}
            </button>
          </div>
        );
      })()}

      {isReportPortal && role !== "admin" && (() => {
        const misbehaveCount = reportsList.filter(r => r.classification === "AUTHORISED").length;
        const unauthReportCount = reportsList.length - misbehaveCount;
        const totalUnauthCount = unauthReportCount + alertRows.length;
        return (
          <div className="alerts-filter-pills">
            <button
              type="button"
              className={`filter-chip ${reportFilter === "all" ? "active" : ""}`}
              onClick={() => setReportFilter("all")}
            >
              {tr(`All (${misbehaveCount + totalUnauthCount})`, `அனைத்தும் (${misbehaveCount + totalUnauthCount})`)}
            </button>
            <button
              type="button"
              className={`filter-chip ${reportFilter === "reports" ? "active" : ""}`}
              onClick={() => setReportFilter("reports")}
            >
              {tr(`Misbehaviour (${misbehaveCount})`, `தவறான நடத்தை (${misbehaveCount})`)}
            </button>
            {(role === "cso" || role === "manager" || role === "supervisor" || role === "security") && (
              <button
                type="button"
                className={`filter-chip ${reportFilter === "alerts" ? "active" : ""}`}
                onClick={() => setReportFilter("alerts")}
              >
                {tr(`Unauthorised (${totalUnauthCount})`, `அனுமதியற்றவை (${totalUnauthCount})`)}
              </button>
            )}
          </div>
        );
      })()}

      {(role === "cso" || role === "manager" || role === "supervisor") && (
        <div className="notification-legend"><span><i />{tr("Unread", "படிக்காதவை")}</span><strong>{alertRows.filter(row => reviewFor(reviews, row).status === "Pending Verification").length} {tr("pending verification", "சரிபார்ப்பு நிலுவையில்")}</strong></div>
      )}

      <div className="alert-list">
        {/* REQUEST CARDS FOR ADMIN PORTAL */}
        {role === "admin" && (activeFilter === "requests" || (activeFilter === "all" && reportFilter === "all")) && requestsList.map(req => {
          const isSent = req.status === "Sent";
          return (
            <article
              key={req.request_id}
              className={`alert-card ${isSent ? "unread high" : "muted"}`}
              onClick={() => openRequest(req)}
              style={{ cursor: "pointer" }}
            >
              <div className={`alert-symbol ${isSent ? "amber-bg" : req.status === "Replied" ? "green-bg" : "blue-bg"}`}>
                <Send size={18} />
              </div>
              <div className="alert-card-body">
                <div className="alert-heading-row">
                  <span style={{ color: isSent ? "#d97706" : "#2563eb", fontWeight: "700", letterSpacing: "0.4px" }}>
                    REQUEST FROM MANAGER
                  </span>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>{req.request_id}</span>
                </div>
                <h3 style={{ margin: "2px 0 4px" }}>{req.subject}</h3>
                <p style={{ margin: "0 0 4px 0", color: "#334155", fontWeight: "500", fontSize: "13px" }}>
                  {req.manager_name} · {req.institution}
                </p>
                <p style={{ margin: "0 0 6px 0", fontSize: "12px", color: "#64748b", fontStyle: "italic" }}>
                  "{req.message && req.message.length > 90 ? req.message.slice(0, 90) + "..." : req.message}"
                </p>
                <div className="alert-meta">
                  <b>{req.created_at ? req.created_at.replace("T", " ").slice(0, 16) : ""}</b>
                  <Status tone={req.status === "Replied" ? "green" : req.status === "Viewed" ? "blue" : "amber"}>
                    {req.status === "Sent" ? "New / Unread" : req.status}
                  </Status>
                  <button type="button" onClick={(e) => { e.stopPropagation(); openRequest(req); }}>
                    Open <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        {/* REQUEST & REPLY CARDS FOR MANAGER PORTAL (hidden when Manager uses CSO-parity Alerts) */}
        {false && role === "manager" && (activeFilter === "requests" || (activeFilter === "all" && reportFilter === "all")) && requestsList.map(req => {
          const isReplied = req.status === "Replied";
          return (
            <article
              key={req.request_id}
              className={`alert-card ${isReplied ? "unread" : "muted"}`}
              onClick={() => openRequest(req)}
              style={{ cursor: "pointer" }}
            >
              <div className={`alert-symbol ${isReplied ? "green-bg" : "blue-bg"}`}>
                {isReplied ? <CheckCircle2 size={18} /> : <Send size={18} />}
              </div>
              <div className="alert-card-body">
                <div className="alert-heading-row">
                  <span style={{ color: isReplied ? "#059669" : "#2563eb", fontWeight: "700", letterSpacing: "0.4px" }}>
                    {isReplied ? "ADMIN REPLIED TO YOUR REQUEST" : "REQUEST TO ADMIN"}
                  </span>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>{req.request_id}</span>
                </div>
                <h3 style={{ margin: "2px 0 4px" }}>{req.subject}</h3>
                {isReplied ? (
                  <>
                    <p style={{ margin: "0 0 4px 0", color: "#15803d", fontWeight: "600", fontSize: "13px" }}>
                      Admin Reply: "{req.reply_message && req.reply_message.length > 80 ? req.reply_message.slice(0, 80) + "..." : req.reply_message}"
                    </p>
                    <p style={{ margin: "0 0 6px 0", fontSize: "12px", color: "#64748b" }}>
                      Replied by {req.admin_name || "A. Balaji"} (Super admin)
                    </p>
                  </>
                ) : (
                  <p style={{ margin: "0 0 6px 0", fontSize: "12px", color: "#64748b", fontStyle: "italic" }}>
                    "{req.message && req.message.length > 90 ? req.message.slice(0, 90) + "..." : req.message}"
                  </p>
                )}
                <div className="alert-meta">
                  <b>{(req.replied_at || req.created_at || "").replace("T", " ").slice(0, 16)}</b>
                  <Status tone={req.status === "Replied" ? "green" : req.status === "Viewed" ? "blue" : "amber"}>
                    {req.status}
                  </Status>
                  <button type="button" onClick={(e) => { e.stopPropagation(); openRequest(req); }}>
                    Open <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        {/* UNIFIED ORDERED FEED: PENDING CASES AT TOP (MISBEHAVE RED -> UNAUTHORISED YELLOW), COMPLETED BELOW */}
        {activeFilter !== "requests" && (() => {
          type FeedEntry =
            | {
                kind: "report";
                key: string;
                report: SecurityReport;
                isPending: boolean;
                statusRank: number;
                isMisbehave: boolean;
                ts: number;
              }
            | {
                kind: "log";
                key: string;
                row: LogRecord;
                isPending: boolean;
                statusRank: number;
                isMisbehave: boolean;
                ts: number;
              };

          const entries: FeedEntry[] = [];

          if (isReportPortal) {
            reportsList.forEach(report => {
              const isMisbehave = report.classification === "AUTHORISED";
              if (reportFilter === "alerts" && isMisbehave) return;
              if (reportFilter === "reports" && !isMisbehave) return;
              const isClosed = report.status === "ACTION TAKEN" || report.status === "REVOKED";
              const statusRank = report.status === "PENDING REVIEW" ? 0 : !isClosed ? 1 : 2;
              const parsedTs = Date.parse(report.created_at || "") || 0;
              entries.push({
                kind: "report",
                key: `report-${report.report_id}`,
                report,
                isPending: !isClosed,
                statusRank,
                isMisbehave,
                ts: parsedTs,
              });
            });
          }

          if (!isReportPortal || reportFilter !== "reports") {
            alertOrder
              .map(key => alertRows.find(row => recordKey(row) === key))
              .filter((row): row is LogRecord => Boolean(row))
              .forEach(row => {
                const rev = reviewFor(reviews, row);
                const isPending =
                  role === "cso"
                    ? !hasCsoFinalDecision(rev)
                    : rev.status === "Pending Verification";
                const parsedTs = Date.parse((row.dateTime || "").replace(" ", "T")) || 0;
                entries.push({
                  kind: "log",
                  key: `log-${recordKey(row)}`,
                  row,
                  isPending,
                  statusRank: isPending ? 0 : 2,
                  isMisbehave: false,
                  ts: parsedTs,
                });
              });
          }

          entries.sort((a, b) => {
            if (a.isPending !== b.isPending) return a.isPending ? -1 : 1;
            if (a.isMisbehave !== b.isMisbehave) return a.isMisbehave ? -1 : 1;
            if (a.statusRank !== b.statusRank) return a.statusRank - b.statusRank;
            return b.ts - a.ts;
          });

          return entries.map(entry => {
            if (entry.kind === "report") {
              return (
                <ReportAlertCard
                  key={entry.key}
                  report={entry.report}
                  onOpen={(item) => setSelectedReport(item)}
                />
              );
            }
            const row = entry.row;
            const review = reviewFor(reviews, row);
            const unread = !readKeys.includes(recordKey(row));
            const notificationType = role === "warden"
              ? tr("Unrecognized Hostel Entry", "அடையாளம் தெரியாத விடுதி நுழைவு")
              : review.status === "Verified"
              ? tr("Verification Completed", "சரிபார்ப்பு முடிந்தது")
              : review.status === "Unauthorised"
              ? tr("Marked Unauthorised", "அனுமதியற்றது எனக் குறிக்கப்பட்டது")
              : review.status === "Revoked"
              ? tr("Unauthorized Decision Revoked", "அனுமதியற்ற முடிவு ரத்து செய்யப்பட்டது")
              : tr(`${row.accessCategory} Event Alert`, `${translateStatusText(isTamil, row.accessCategory)} நிகழ்வு எச்சரிக்கை`);
            const cardPhoto = row.photo || row.proofPhoto || "";
            const hasPhoto = Boolean(cardPhoto);
            return (
              <article
                key={entry.key}
                className={`alert-card unauthorized-theme ${unread && entry.isPending ? "unread" : "muted"} ${hasPhoto ? "with-intruder-photo" : ""}`}
                onClick={() => openAlert(row)}
              >
                {hasPhoto ? (
                  <div className="alert-intruder-col photo-ring-unauthorised">
                    <img
                      src={cardPhoto}
                      alt="Captured Intruder"
                      className="alert-intruder-photo"
                      onError={e => {
                        const img = e.currentTarget as HTMLImageElement;
                        img.style.display = "none";
                      }}
                    />
                  </div>
                ) : (
                  <div className="alert-symbol blue-bg">
                    {row.accessCategory === "Authorized" ? <ShieldCheck size={20} /> : <ShieldAlert size={20} />}
                  </div>
                )}
                <div className="alert-card-body">
                  <div className="alert-heading-row">
                    {hasPhoto && (
                      <div className="alert-symbol-mini blue-bg">
                        {row.accessCategory === "Authorized" ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
                      </div>
                    )}
                    <span>{notificationType.toUpperCase()}</span>
                  </div>
                  <h3>{row.name}</h3>
                  <p>{translateStatusText(isTamil, row.personType)} · {row.guard} ({row.guardNumber})</p>
                  <div className="notification-location">
                    <MapPin size={12} />{row.block} — {["Not identified", "Not available"].includes(row.institution) ? DEFAULT_INSTITUTION : normalizeInstitutionName(row.institution)}
                  </div>
                  <div className="alert-meta">
                    <b>{row.dateTime.replace("T", " ")}</b>
                    <Status tone={reviewTone(review.status)}>{translateStatusText(isTamil, review.status)}</Status>
                    {deleteLog && (
                      <button
                        type="button"
                        title={tr("Remove alert", "எச்சரிக்கையை நீக்கு")}
                        onClick={(event) => {
                          event.stopPropagation();
                          deleteLog(row);
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#ef4444',
                          cursor: 'pointer',
                          padding: '4px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '4px',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    <button onClick={(event) => { event.stopPropagation(); openAlert(row); }}>
                      {tr("Open", "திற")}<ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              </article>
            );
          });
        })()}
      </div>
    </div>
    {isReportPortal && selectedReport && (
      <ReportDetailModal
        report={selectedReport}
        role={role}
        onClose={() => setSelectedReport(null)}
        onReportUpdated={(updated) => {
          setReportsList(prev => prev.map(item => (item.report_id === updated.report_id ? updated : item)));
          setSelectedReport(updated);
        }}
      />
    )}
  </>;
}

function ForgotPassword({ go }: { go: (screen: Screen) => void }) {
  const [mobileNumber, setMobileNumber] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const submit = () => {
    const digits = mobileNumber.replace(/\D/g, "");
    if (!mobileNumber.trim()) { setError("Enter your mobile number to continue."); return; }
    if (digits.length < 10) { setError("Enter a valid 10-digit mobile number."); return; }
    setError("");
    setSent(true);
  };
  return <main className="phone-page login-page">
    <div className="login-responsive-grid">
      <section className="login-brand">
        <div className="login-college-emblem">
          <img src="/srm-logo.png" alt="SRM Institute of Science and Technology Emblem" />
        </div>
        <div className="login-inst-text">
          <span className="inst-badge">PASSWORD RECOVERY</span>
          <h1 className="inst-title">SRM GROUP OF INSTITUTIONS</h1>
          <h2 className="inst-sub">TRICHY</h2>
          <p className="app-subtitle">Campus Secure · Identity Verification</p>
        </div>
      </section>
      <section className="login-card">
        {sent ? <><span className="overline">REQUEST SENT</span><h2>Check with your admin</h2><div className="capture-note"><Check size={14} />A reset request for "{mobileNumber.trim()}" was sent to the Campus Secure administrator. You will be contacted on your registered mobile number.</div></> : <><span className="overline">ACCOUNT RECOVERY</span><h2>Forgot password</h2>
        <label className="field"><span>Mobile Number</span><input type="tel" inputMode="numeric" maxLength={15} value={mobileNumber} onChange={event => setMobileNumber(event.target.value)} placeholder="Enter 10-digit mobile number" autoComplete="tel" /></label>
        {error && <div className="login-error"><AlertTriangle size={14} />{error}</div>}
        <Button onClick={submit}>Send reset request<ChevronRight size={17} /></Button></>}
        <button className="text-action forgot-link" onClick={() => go("login")}>Back to sign in</button>
      </section>
    </div>
  </main>;
}

function AccessDenied({ role, go }: { role: Role; go: (screen: Screen) => void }) {
  return <>
    <TopBar title="Access denied" subtitle={roleMeta[role].label} back={() => go("home")} />
    <div className="page-content"><div className="empty-state"><Lock size={28} /><strong>You do not have permission</strong><span>You do not have permission to access this area with your current role. This attempt has been recorded in the audit history.</span></div>
      <Button onClick={() => go("home")}>Return to dashboard</Button></div>
  </>;
}

function CalendarDateButton({
  label,
  value,
  onChange,
  ariaLabel,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isoToDisplay = (iso: string) => {
    if (!iso) return "";
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };
  const [textValue, setTextValue] = useState(() => isoToDisplay(value));

  useEffect(() => {
    setTextValue(isoToDisplay(value));
  }, [value]);

  const parseManualDate = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
    if (dmy) {
      const dd = Number(dmy[1]);
      const mm = Number(dmy[2]);
      const yyyy = Number(dmy[3]);
      const dt = new Date(yyyy, mm - 1, dd);
      if (dt.getFullYear() === yyyy && dt.getMonth() === mm - 1 && dt.getDate() === dd) {
        return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
      }
      return null;
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (iso) {
      const yyyy = Number(iso[1]);
      const mm = Number(iso[2]);
      const dd = Number(iso[3]);
      const dt = new Date(yyyy, mm - 1, dd);
      if (dt.getFullYear() === yyyy && dt.getMonth() === mm - 1 && dt.getDate() === dd) {
        return trimmed;
      }
      return null;
    }
    return null;
  };

  const openNativePicker = () => {
    const el = inputRef.current;
    if (!el) return;
    if (typeof (el as any).showPicker === "function") {
      try {
        (el as any).showPicker();
      } catch {
        el.focus();
        el.click();
      }
    } else {
      el.focus();
      el.click();
    }
  };

  return (
    <div className={`cso-cal-btn-wrap cso-cal-combo ${value ? "active" : ""}`}>
      <span className="cso-cal-prefix">{label}:</span>
      <input
        type="text"
        className="cso-cal-text-input"
        placeholder="DD/MM/YYYY"
        maxLength={10}
        value={textValue}
        aria-label={`${ariaLabel} (DD/MM/YYYY)`}
        onChange={e => {
          const next = e.target.value;
          setTextValue(next);
          const parsed = parseManualDate(next);
          if (parsed !== null) {
            onChange(parsed);
          }
        }}
      />
      <button
        type="button"
        className="cso-cal-picker-icon"
        aria-label={ariaLabel}
        title="Open calendar"
        onClick={openNativePicker}
      >
        <CalendarDays size={14} />
      </button>
      <input
        ref={inputRef}
        type="date"
        className="cso-cal-native-input"
        value={value}
        aria-label={ariaLabel}
        onChange={e => {
          const nextIso = e.target.value;
          setTextValue(isoToDisplay(nextIso));
          onChange(nextIso);
        }}
      />
    </div>
  );
}

function OverviewAnalyticsBoard({
  pieTitle,
  pieAriaLabel,
  trendTitle,
  trendAriaLabel,
  primary,
  secondary,
  tertiary,
  loading,
  topBar,
  renderDrilldown,
  trendChartType = "line",
  enableTrendDateFilters = false,
  pieTopControl,
  pieHeaderControl,
  pieOverrideCounts,
  externalFromDate,
  externalToDate,
  onExternalFromDateChange,
  externalToDateChange,
  forceTodayTrend = false,
  selectedDayIso,
  onSelectDayIso,
  alwaysShowDrilldown = false,
  hideTrendRangeSelect = false,
  hideSliceHint = false,
}: {
  pieTitle: string;
  pieAriaLabel: string;
  trendTitle: string;
  trendAriaLabel: string;
  primary: { label: string; count: number; dateIsos: string[]; color: string };
  secondary: { label: string; count: number; dateIsos: string[]; color: string };
  tertiary?: { label: string; count: number; dateIsos: string[]; color: string };
  loading: boolean;
  topBar?: ReactNode;
  renderDrilldown: (
    selected: "primary" | "secondary" | "tertiary" | null,
    close: () => void,
    selectSector: (sector: "primary" | "secondary" | "tertiary" | null) => void,
  ) => ReactNode;
  trendChartType?: "line" | "bar";
  enableTrendDateFilters?: boolean;
  pieTopControl?: ReactNode;
  pieHeaderControl?: ReactNode;
  pieOverrideCounts?: { primary: number; secondary: number; tertiary?: number };
  externalFromDate?: string;
  externalToDate?: string;
  onExternalFromDateChange?: (val: string) => void;
  externalToDateChange?: (val: string) => void;
  forceTodayTrend?: boolean;
  selectedDayIso?: string | null;
  onSelectDayIso?: (iso: string | null) => void;
  alwaysShowDrilldown?: boolean;
  hideTrendRangeSelect?: boolean;
  hideSliceHint?: boolean;
}) {
  const [selectedSector, setSelectedSector] = useState<"primary" | "secondary" | "tertiary" | null>(null);
  const [hoveredSector, setHoveredSector] = useState<"primary" | "secondary" | "tertiary" | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [trendRangeDays, setTrendRangeDays] = useState<7 | 14 | 30>(7);
  const [internalFromDate, setInternalFromDate] = useState("");
  const [internalToDate, setInternalToDate] = useState("");
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [internalSelectedDayIdx, setInternalSelectedDayIdx] = useState<number | null>(null);

  const trendFromDate = externalFromDate !== undefined ? externalFromDate : internalFromDate;
  const trendToDate = externalToDate !== undefined ? externalToDate : internalToDate;
  const setTrendFromDate = onExternalFromDateChange ?? setInternalFromDate;
  const setTrendToDate = externalToDateChange ?? setInternalToDate;

  const primaryCount = pieOverrideCounts ? pieOverrideCounts.primary : primary.count;
  const secondaryCount = pieOverrideCounts ? pieOverrideCounts.secondary : secondary.count;
  const tertiaryCount = tertiary ? (pieOverrideCounts?.tertiary ?? tertiary.count) : 0;
  const totalRecords = primaryCount + secondaryCount + tertiaryCount;

  const tertiaryToneClass = tertiary?.color === "#16a34a" ? "green" : "red";
  const pieSlices = [
    {
      key: "primary" as const,
      toneClass: "blue" as const,
      label: primary.label,
      count: primaryCount,
      color: primary.color,
      pct: totalRecords > 0 ? (primaryCount / totalRecords) * 100 : 0,
    },
    {
      key: "secondary" as const,
      toneClass: "amber" as const,
      label: secondary.label,
      count: secondaryCount,
      color: secondary.color,
      pct: totalRecords > 0 ? (secondaryCount / totalRecords) * 100 : 0,
    },
    ...(tertiary
      ? [
          {
            key: "tertiary" as const,
            toneClass: tertiaryToneClass as "green" | "red",
            label: tertiary.label,
            count: tertiaryCount,
            color: tertiary.color,
            pct: totalRecords > 0 ? (tertiaryCount / totalRecords) * 100 : 0,
          },
        ]
      : []),
  ];
  const nonZeroPieSlices = pieSlices.filter(s => s.count > 0);

  // Pie chart wedge helper (cx=110, cy=110, R=92)
  const buildPieWedge = (startDeg: number, endDeg: number, r = 92) => {
    const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
    const x1 = 110 + r * Math.cos(rad(startDeg));
    const y1 = 110 + r * Math.sin(rad(startDeg));
    const x2 = 110 + r * Math.cos(rad(endDeg));
    const y2 = 110 + r * Math.sin(rad(endDeg));
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;
    return `M 110 110 L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
  };

  const toggleSector = (sector: "primary" | "secondary" | "tertiary") => {
    setSelectedSector(prev => (prev === sector ? null : sector));
  };

  const hoveredSlice = hoveredSector ? pieSlices.find(s => s.key === hoveredSector) : undefined;
  const activeDonutInfo = hoveredSlice
    ? { label: hoveredSlice.label, count: hoveredSlice.count, pct: `${hoveredSlice.pct.toFixed(1)}%`, color: hoveredSlice.color }
    : null;

  // Trend chart data anchored on latest real activity date when today's window has no activity
  const trendData = useMemo(() => {
    const todayIso = getLocalIsoDate();
    const dates = [...primary.dateIsos, ...secondary.dateIsos, ...(tertiary?.dateIsos ?? [])].filter(Boolean).sort();
    const latestActivity = dates.length > 0 ? dates[dates.length - 1] : "";
    const [ty, tm, td] = todayIso.split("-").map(Number);
    const windowStartDt = new Date(ty, (tm || 1) - 1, (td || 1) - (trendRangeDays - 1));
    const windowStartIso = `${windowStartDt.getFullYear()}-${String(windowStartDt.getMonth() + 1).padStart(2, "0")}-${String(windowStartDt.getDate()).padStart(2, "0")}`;
    const latestIso =
      latestActivity && (latestActivity > todayIso || latestActivity < windowStartIso)
        ? latestActivity
        : todayIso;
    const [yy, mm, dd] = latestIso.split("-").map(Number);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    const countsByDate = new Map<string, { primary: number; secondary: number; tertiary: number }>();
    primary.dateIsos.forEach(dateIso => {
      if (!dateIso) return;
      const cur = countsByDate.get(dateIso) || { primary: 0, secondary: 0, tertiary: 0 };
      cur.primary += 1;
      countsByDate.set(dateIso, cur);
    });
    secondary.dateIsos.forEach(dateIso => {
      if (!dateIso) return;
      const cur = countsByDate.get(dateIso) || { primary: 0, secondary: 0, tertiary: 0 };
      cur.secondary += 1;
      countsByDate.set(dateIso, cur);
    });
    (tertiary?.dateIsos ?? []).forEach(dateIso => {
      if (!dateIso) return;
      const cur = countsByDate.get(dateIso) || { primary: 0, secondary: 0, tertiary: 0 };
      cur.tertiary += 1;
      countsByDate.set(dateIso, cur);
    });

    const series: { iso: string; label: string; primary: number; secondary: number; tertiary: number }[] = [];
    if (forceTodayTrend && !(trendFromDate || trendToDate)) {
      const [ty2, tm2, td2] = todayIso.split("-").map(Number);
      const dt = new Date(ty2, (tm2 || 1) - 1, td2 || 1);
      const bucket = countsByDate.get(todayIso) || { primary: 0, secondary: 0, tertiary: 0 };
      series.push({
        iso: todayIso,
        label: `${months[dt.getMonth()]} ${dt.getDate()}`,
        primary: bucket.primary,
        secondary: bucket.secondary,
        tertiary: bucket.tertiary,
      });
      return series;
    }

    if ((enableTrendDateFilters || externalFromDate !== undefined || externalToDate !== undefined) && (trendFromDate || trendToDate)) {
      let startIso = trendFromDate;
      let endIso = trendToDate;
      if (startIso && endIso && startIso > endIso) {
        [startIso, endIso] = [endIso, startIso];
      }
      if (startIso && !endIso) {
        const upperIso = latestActivity && latestActivity > todayIso ? latestActivity : todayIso;
        endIso = upperIso >= startIso ? upperIso : startIso;
      } else if (!startIso && endIso) {
        const [ey, em, ed] = endIso.split("-").map(Number);
        const startDt = new Date(ey, (em || 1) - 1, (ed || 1) - (trendRangeDays - 1));
        startIso = `${startDt.getFullYear()}-${String(startDt.getMonth() + 1).padStart(2, "0")}-${String(startDt.getDate()).padStart(2, "0")}`;
      }
      const [sy, sm, sd] = startIso.split("-").map(Number);
      const [ey, em, ed] = endIso.split("-").map(Number);
      const startDt = new Date(sy, (sm || 1) - 1, sd || 1);
      const endDt = new Date(ey, (em || 1) - 1, ed || 1);
      const totalDays = Math.floor((endDt.getTime() - startDt.getTime()) / 86400000) + 1;

      if (totalDays > 60) {
        const monthCursor = new Date(sy, (sm || 1) - 1, 1);
        const endMonth = new Date(ey, (em || 1) - 1, 1);
        const byMonth = new Map<string, { primary: number; secondary: number; tertiary: number }>();
        countsByDate.forEach((vals, dIso) => {
          const ym = dIso.slice(0, 7);
          const cur = byMonth.get(ym) || { primary: 0, secondary: 0, tertiary: 0 };
          cur.primary += vals.primary;
          cur.secondary += vals.secondary;
          cur.tertiary += vals.tertiary;
          byMonth.set(ym, cur);
        });
        let guard = 0;
        while (monthCursor <= endMonth && guard < 36) {
          const ym = `${monthCursor.getFullYear()}-${String(monthCursor.getMonth() + 1).padStart(2, "0")}`;
          const bucket = byMonth.get(ym) || { primary: 0, secondary: 0, tertiary: 0 };
          series.push({
            iso: ym,
            label: `${months[monthCursor.getMonth()]} ${String(monthCursor.getFullYear()).slice(-2)}`,
            primary: bucket.primary,
            secondary: bucket.secondary,
            tertiary: bucket.tertiary,
          });
          monthCursor.setMonth(monthCursor.getMonth() + 1);
          guard += 1;
        }
        return series;
      }

      const cursor = new Date(sy, (sm || 1) - 1, sd || 1);
      let guard = 0;
      while (cursor <= endDt && guard < 60) {
        const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
        const bucket = countsByDate.get(iso) || { primary: 0, secondary: 0, tertiary: 0 };
        series.push({
          iso,
          label: `${months[cursor.getMonth()]} ${cursor.getDate()}`,
          primary: bucket.primary,
          secondary: bucket.secondary,
          tertiary: bucket.tertiary,
        });
        cursor.setDate(cursor.getDate() + 1);
        guard += 1;
      }
      return series;
    }

    for (let i = trendRangeDays - 1; i >= 0; i -= 1) {
      const dt = new Date(yy, (mm || 1) - 1, (dd || 1) - i);
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      const bucket = countsByDate.get(iso) || { primary: 0, secondary: 0, tertiary: 0 };
      series.push({
        iso,
        label: `${months[dt.getMonth()]} ${dt.getDate()}`,
        primary: bucket.primary,
        secondary: bucket.secondary,
        tertiary: bucket.tertiary,
      });
    }
    return series;
  }, [primary.dateIsos, secondary.dateIsos, tertiary?.dateIsos, trendRangeDays, enableTrendDateFilters, externalFromDate, externalToDate, trendFromDate, trendToDate, forceTodayTrend]);

  const selectedDayIdx = useMemo(() => {
    if (selectedDayIso !== undefined) {
      if (!selectedDayIso) return null;
      const idx = trendData.findIndex(d => d.iso === selectedDayIso);
      return idx >= 0 ? idx : null;
    }
    return internalSelectedDayIdx;
  }, [selectedDayIso, trendData, internalSelectedDayIdx]);

  const clearSelectedDay = () => {
    if (onSelectDayIso) onSelectDayIso(null);
    else setInternalSelectedDayIdx(null);
  };

  const rawMax = Math.max(4, ...trendData.map(d => Math.max(d.primary, d.secondary, d.tertiary)));
  const yStep = Math.max(1, Math.ceil(rawMax / 4));
  const yCeiling = yStep * 4;
  const yTicks = [0, yStep, yStep * 2, yStep * 3, yStep * 4];

  const plotLeft = 40;
  const plotRight = 522;
  const plotTop = 18;
  const plotBottom = 182;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const toChartPoints = (vals: number[]) =>
    vals.map((v, i) => ({
      x: vals.length > 1 ? plotLeft + (i / (vals.length - 1)) * plotW : plotLeft + plotW / 2,
      y: plotBottom - (yCeiling > 0 ? (v / yCeiling) * plotH : 0),
    }));

  const buildSmoothLine = (pts: { x: number; y: number }[]) => {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const midX = (p1.x + p2.x) / 2;
      d += ` C ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${midX.toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  };

  const primaryPts = toChartPoints(trendData.map(d => d.primary));
  const secondaryPts = toChartPoints(trendData.map(d => d.secondary));
  const tertiaryPts = tertiary ? toChartPoints(trendData.map(d => d.tertiary)) : [];
  const primaryPath = buildSmoothLine(primaryPts);
  const secondaryPath = buildSmoothLine(secondaryPts);
  const tertiaryPath = tertiary ? buildSmoothLine(tertiaryPts) : "";
  const primaryArea = primaryPts.length > 1
    ? `${primaryPath} L ${primaryPts[primaryPts.length - 1].x.toFixed(1)} ${plotBottom} L ${primaryPts[0].x.toFixed(1)} ${plotBottom} Z`
    : "";
  const secondaryArea = secondaryPts.length > 1
    ? `${secondaryPath} L ${secondaryPts[secondaryPts.length - 1].x.toFixed(1)} ${plotBottom} L ${secondaryPts[0].x.toFixed(1)} ${plotBottom} Z`
    : "";
  const tertiaryArea = tertiary && tertiaryPts.length > 1
    ? `${tertiaryPath} L ${tertiaryPts[tertiaryPts.length - 1].x.toFixed(1)} ${plotBottom} L ${tertiaryPts[0].x.toFixed(1)} ${plotBottom} Z`
    : "";

  const labelStep = trendData.length <= 8 ? 1 : trendData.length <= 16 ? 2 : Math.max(2, Math.ceil(trendData.length / 7));

  const updateTooltip = (e: { currentTarget: Element; clientX: number; clientY: number }) => {
    const r = e.currentTarget.closest(".cso-donut-svg-wrap")?.getBoundingClientRect();
    if (r) setTooltipPos({ x: e.clientX - r.left, y: e.clientY - r.top });
  };

  const donutCard = (
    <section className="cso-overview-card cso-donut-card" aria-label={pieAriaLabel}>
          <div className="cso-overview-card-head">
            <div className="cso-trend-title-row">
              <span className="cso-trend-icon">
                <PieChart size={17} />
              </span>
              <h3>{pieTitle}</h3>
            </div>
            <div className="cso-donut-head-actions">
              {pieHeaderControl}
              {!hideSliceHint && selectedSector ? (
                <button
                  type="button"
                  className="cso-clear-pill-btn"
                  onClick={() => setSelectedSector(null)}
                >
                  Clear filter
                </button>
              ) : (
                !hideSliceHint && <span className="cso-hint-tag">Click slice to filter</span>
              )}
            </div>
          </div>

          <div className="cso-donut-body">
            <div
              className="cso-donut-svg-wrap"
              onMouseLeave={() => {
                setHoveredSector(null);
                setTooltipPos(null);
              }}
            >
              <svg className="cso-donut-svg" viewBox="0 0 220 220" role="img" aria-label={pieAriaLabel}>
                {nonZeroPieSlices.length === 0 && <circle cx="110" cy="110" r="92" fill="#e2e8f0" />}

                {nonZeroPieSlices.length === 1 && (
                  <circle
                    cx="110"
                    cy="110"
                    r="92"
                    fill={nonZeroPieSlices[0].color}
                    className={`cso-donut-slice ${selectedSector === nonZeroPieSlices[0].key ? "selected" : ""}`}
                    onClick={() => toggleSector(nonZeroPieSlices[0].key)}
                    onMouseEnter={() => setHoveredSector(nonZeroPieSlices[0].key)}
                    onMouseMove={updateTooltip}
                  />
                )}

                {nonZeroPieSlices.length >= 2 && (() => {
                  let accDeg = 0;
                  return nonZeroPieSlices.map((slice, idx) => {
                    const startDeg = accDeg;
                    const sweep = totalRecords > 0 ? (slice.count / totalRecords) * 360 : 0;
                    const endDeg = idx === nonZeroPieSlices.length - 1 ? 360 : startDeg + sweep;
                    accDeg = endDeg;
                    const isSelected = selectedSector === slice.key;
                    const isDimmed =
                      (selectedSector !== null && selectedSector !== slice.key) ||
                      (hoveredSector !== null && hoveredSector !== slice.key);
                    return (
                      <path
                        key={slice.key}
                        d={buildPieWedge(startDeg, endDeg)}
                        fill={slice.color}
                        stroke="#ffffff"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        className={`cso-donut-slice ${isSelected ? "selected" : isDimmed ? "dimmed" : ""}`}
                        onClick={() => toggleSector(slice.key)}
                        onMouseEnter={() => setHoveredSector(slice.key)}
                        onMouseMove={updateTooltip}
                      />
                    );
                  });
                })()}
              </svg>

              {activeDonutInfo && tooltipPos && (
                <div
                  className="cso-pie-tooltip"
                  role="tooltip"
                  style={{
                    left: `${Math.min(Math.max(tooltipPos.x, 48), 165)}px`,
                    top: `${Math.max(tooltipPos.y - 12, 6)}px`,
                  }}
                >
                  <span className="cso-pie-dot" style={{ background: activeDonutInfo.color }} />
                  <div>
                    <strong>{activeDonutInfo.label}</strong>
                    <span>{activeDonutInfo.count} ({activeDonutInfo.pct})</span>
                  </div>
                </div>
              )}
            </div>

            <div className="cso-donut-legend">
              {pieSlices.map(slice => (
                <button
                  key={slice.key}
                  type="button"
                  className={`cso-donut-legend-row ${selectedSector === slice.key ? `active ${slice.toneClass}` : ""}`}
                  onClick={() => toggleSector(slice.key)}
                  onMouseEnter={() => setHoveredSector(slice.key)}
                  onMouseLeave={() => setHoveredSector(null)}
                >
                  <span className={`cso-legend-swatch ${slice.toneClass}`} />
                  <span className="cso-legend-name">{slice.label}</span>
                  <strong className="cso-legend-metric">
                    {slice.count} <em>({slice.pct.toFixed(1)}%)</em>
                  </strong>
                </button>
              ))}

              <div className="cso-pie-total-row">
                <span>Total Records</span>
                <strong>{loading && totalRecords === 0 ? "…" : totalRecords}</strong>
              </div>
            </div>
          </div>
    </section>
  );

  return (
    <div className="page-content web-dashboard cso-overview-shell">
      {topBar}
      <div className="cso-overview-charts-grid">
        {/* Left Card: Interactive Pie Chart */}
        {pieTopControl ? (
          <div className="cso-donut-col">
            {pieTopControl}
            {donutCard}
          </div>
        ) : (
          donutCard
        )}

        {/* Right Card: Trend Graph */}
        <section className="cso-overview-card cso-trend-card" aria-label={trendAriaLabel}>
          <div className="cso-overview-card-head">
            <div className="cso-trend-title-row">
              <span className="cso-trend-icon">
                {trendChartType === "bar" ? <BarChart3 size={18} /> : <TrendingUp size={18} />}
              </span>
              <h3>{trendTitle}</h3>
            </div>
            <div className="cso-trend-controls">
              {!hideTrendRangeSelect && (
                <select
                  className="cso-trend-select"
                  value={trendRangeDays}
                  onChange={e => {
                    setTrendRangeDays(Number(e.target.value) as 7 | 14 | 30);
                    setTrendFromDate("");
                    setTrendToDate("");
                    clearSelectedDay();
                  }}
                  aria-label="Select trend window"
                >
                  <option value={7}>Last 7 Days</option>
                  <option value={14}>Last 14 Days</option>
                  <option value={30}>Last 30 Days</option>
                </select>
              )}
              {enableTrendDateFilters && (
                <>
                  <CalendarDateButton
                    label="From"
                    value={trendFromDate}
                    onChange={val => {
                      setTrendFromDate(val);
                      clearSelectedDay();
                    }}
                    ariaLabel="Trend from date"
                  />
                  <CalendarDateButton
                    label="To"
                    value={trendToDate}
                    onChange={val => {
                      setTrendToDate(val);
                      clearSelectedDay();
                    }}
                    ariaLabel="Trend to date"
                  />
                </>
              )}
            </div>
          </div>

          <div className="cso-trend-svg-wrap" onMouseLeave={() => setHoveredDayIdx(null)}>
            {(() => {
              const activeDayIdx = hoveredDayIdx ?? selectedDayIdx;
              const n = Math.max(1, trendData.length);
              const seriesCount = tertiary ? 3 : 2;
              const slotW = plotW / n;
              const barGap = Math.min(4, Math.max(1.5, slotW * 0.08));
              const barW = Math.min(20, Math.max(3, (slotW * 0.72 - barGap * (seriesCount - 1)) / seriesCount));
              const groupW = seriesCount * barW + (seriesCount - 1) * barGap;

              return (
                <>
                  <svg viewBox="0 0 540 220" className="cso-trend-svg" role="img" aria-label={trendAriaLabel}>
                    {trendChartType === "line" && (
                      <defs>
                        <linearGradient id="overviewTrendBlueGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={primary.color} stopOpacity="0.20" />
                          <stop offset="100%" stopColor={primary.color} stopOpacity="0.01" />
                        </linearGradient>
                        <linearGradient id="overviewTrendAmberGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={secondary.color} stopOpacity="0.16" />
                          <stop offset="100%" stopColor={secondary.color} stopOpacity="0.01" />
                        </linearGradient>
                        {tertiary && (
                          <linearGradient id="overviewTrendRedGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={tertiary.color} stopOpacity="0.15" />
                            <stop offset="100%" stopColor={tertiary.color} stopOpacity="0.01" />
                          </linearGradient>
                        )}
                      </defs>
                    )}

                    {yTicks.map(tick => {
                      const y = plotBottom - (yCeiling > 0 ? (tick / yCeiling) * plotH : 0);
                      return (
                        <g key={tick}>
                          <line
                            x1={plotLeft}
                            y1={y}
                            x2={plotRight}
                            y2={y}
                            stroke={tick === 0 ? "#cbd5e1" : "#eef2f7"}
                            strokeWidth="1"
                          />
                          <text
                            x={plotLeft - 10}
                            y={y}
                            textAnchor="end"
                            dominantBaseline="central"
                            className="cso-trend-axis-label"
                          >
                            {tick}
                          </text>
                        </g>
                      );
                    })}

                    {trendChartType === "bar" ? (
                      trendData.map((d, i) => {
                        const showTick = i % labelStep === 0 || i === trendData.length - 1;
                        const cx = plotLeft + (i + 0.5) * slotW;
                        const active = activeDayIdx === i;
                        const dimmed = activeDayIdx !== null && !active;
                        const startX = cx - groupW / 2;
                        const barSeries = [
                          { key: "primary", val: d.primary, color: primary.color, zeroFill: "#dbeafe", activeStroke: "#083d91" },
                          { key: "secondary", val: d.secondary, color: secondary.color, zeroFill: "#fef3c7", activeStroke: "#b45309" },
                          ...(tertiary
                            ? [{
                                key: "tertiary",
                                val: d.tertiary,
                                color: tertiary.color,
                                zeroFill: tertiary.color === "#16a34a" ? "#dcfce7" : "#fee2e2",
                                activeStroke: tertiary.color === "#16a34a" ? "#15803d" : "#991b1b",
                              }]
                            : []),
                        ];

                        return (
                          <g
                            key={d.iso}
                            style={{ cursor: "pointer", opacity: dimmed ? 0.45 : 1, transition: "opacity 0.15s ease" }}
                            onMouseEnter={() => setHoveredDayIdx(i)}
                            onClick={() => {
                              if (onSelectDayIso) {
                                onSelectDayIso(selectedDayIso === d.iso ? null : d.iso);
                              } else {
                                setInternalSelectedDayIdx(prev => (prev === i ? null : i));
                              }
                            }}
                          >
                            {active && (
                              <rect
                                x={plotLeft + i * slotW + 2}
                                y={plotTop}
                                width={Math.max(8, slotW - 4)}
                                height={plotH}
                                rx="6"
                                fill="rgba(11, 94, 215, 0.06)"
                              />
                            )}
                            {barSeries.map((series, sIdx) => {
                              const barX = startX + sIdx * (barW + barGap);
                              const rawH = yCeiling > 0 ? (series.val / yCeiling) * plotH : 0;
                              const barH = series.val > 0 ? Math.max(3, rawH) : 0;
                              return barH > 0 ? (
                                <rect
                                  key={series.key}
                                  x={barX}
                                  y={plotBottom - barH}
                                  width={barW}
                                  height={barH}
                                  rx="3"
                                  fill={series.color}
                                  stroke={active ? series.activeStroke : "none"}
                                  strokeWidth={active ? "1.2" : "0"}
                                />
                              ) : (
                                <rect
                                  key={series.key}
                                  x={barX}
                                  y={plotBottom - 2}
                                  width={barW}
                                  height={2}
                                  rx="1"
                                  fill={series.zeroFill}
                                />
                              );
                            })}
                            {showTick && (
                              <text
                                x={cx}
                                y={plotBottom + 18}
                                textAnchor="middle"
                                className="cso-trend-axis-label"
                              >
                                {d.label}
                              </text>
                            )}
                            <rect
                              x={plotLeft + i * slotW}
                              y={plotTop}
                              width={slotW}
                              height={plotH}
                              fill="transparent"
                            />
                          </g>
                        );
                      })
                    ) : (
                      <>
                        {primaryArea && <path d={primaryArea} fill="url(#overviewTrendBlueGrad)" />}
                        {secondaryArea && <path d={secondaryArea} fill="url(#overviewTrendAmberGrad)" />}
                        {tertiaryArea && <path d={tertiaryArea} fill="url(#overviewTrendRedGrad)" />}
                        {primaryPath && <path d={primaryPath} fill="none" stroke={primary.color} strokeWidth="2.5" strokeLinecap="round" />}
                        {secondaryPath && <path d={secondaryPath} fill="none" stroke={secondary.color} strokeWidth="2.3" strokeLinecap="round" />}
                        {tertiaryPath && tertiary && <path d={tertiaryPath} fill="none" stroke={tertiary.color} strokeWidth="2.3" strokeLinecap="round" />}

                        {trendData.map((d, i) => {
                          const showTick = i % labelStep === 0 || i === trendData.length - 1;
                          const ux = primaryPts[i]?.x ?? plotLeft;
                          const uy = primaryPts[i]?.y ?? plotBottom;
                          const my = secondaryPts[i]?.y ?? plotBottom;
                          const tyPt = tertiary ? (tertiaryPts[i]?.y ?? plotBottom) : plotBottom;
                          const active = hoveredDayIdx === i;
                          return (
                            <g key={d.iso}>
                              {active && (
                                <line
                                  x1={ux}
                                  y1={plotTop}
                                  x2={ux}
                                  y2={plotBottom}
                                  stroke="#cbd5e1"
                                  strokeDasharray="3 3"
                                  strokeWidth="1"
                                />
                              )}
                              <circle
                                cx={ux}
                                cy={uy}
                                r={active ? 5 : 3.5}
                                fill={primary.color}
                                stroke="#ffffff"
                                strokeWidth="1.5"
                              />
                              <circle
                                cx={ux}
                                cy={my}
                                r={active ? 5 : 3.5}
                                fill={secondary.color}
                                stroke="#ffffff"
                                strokeWidth="1.5"
                              />
                              {tertiary && (
                                <circle
                                  cx={ux}
                                  cy={tyPt}
                                  r={active ? 5 : 3.5}
                                  fill={tertiary.color}
                                  stroke="#ffffff"
                                  strokeWidth="1.5"
                                />
                              )}
                              {showTick && (
                                <text
                                  x={ux}
                                  y={plotBottom + 18}
                                  textAnchor="middle"
                                  className="cso-trend-axis-label"
                                >
                                  {d.label}
                                </text>
                              )}
                              <rect
                                x={ux - Math.max(10, plotW / (trendData.length * 2))}
                                y={plotTop}
                                width={Math.max(20, plotW / trendData.length)}
                                height={plotH}
                                fill="transparent"
                                style={{ cursor: "pointer" }}
                                onMouseEnter={() => setHoveredDayIdx(i)}
                              />
                            </g>
                          );
                        })}
                      </>
                    )}
                  </svg>

                  {activeDayIdx !== null && trendData[activeDayIdx] && (
                    <div className="cso-trend-tooltip">
                      <strong>{trendData[activeDayIdx].label}</strong>
                      <span>{primary.label}: <b>{trendData[activeDayIdx].primary}</b></span>
                      <span>{secondary.label}: <b>{trendData[activeDayIdx].secondary}</b></span>
                      {tertiary && <span>{tertiary.label}: <b>{trendData[activeDayIdx].tertiary}</b></span>}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <div className="cso-trend-legend">
            <span><i className="blue" />{primary.label}</span>
            <span><i className="amber" />{secondary.label}</span>
            {tertiary && <span><i className={tertiaryToneClass} />{tertiary.label}</span>}
          </div>
        </section>
      </div>

      {/* Conditional Table Shown when a Pie Sector is Clicked or alwaysShowDrilldown is enabled */}
      {(alwaysShowDrilldown || selectedSector) && renderDrilldown(selectedSector, () => {
        setSelectedSector(null);
        clearSelectedDay();
      }, setSelectedSector)}
    </div>
  );
}

function CsoOverviewDashboard({
  reportsList,
  accessRows,
  logs,
  reviews,
  loading,
  onOpenScan,
  viewerRole = "cso",
  topBarContent,
  authorizedLogs,
  blockLocationOptions,
  externalCumulative,
  externalFromDateProp,
  externalToDateProp,
  onExternalFromDateChangeProp,
  onExternalToDateChangeProp,
}: {
  reportsList: SecurityReport[];
  accessRows: any[] | null;
  logs: LogRecord[];
  reviews: Record<string, ReviewRecord>;
  loading: boolean;
  onOpenScan?: () => void;
  viewerRole?: "cso" | "manager" | "admin";
  topBarContent?: ReactNode;
  authorizedLogs?: LogRecord[];
  blockLocationOptions?: string[];
  externalCumulative?: "ON" | "OFF";
  externalFromDateProp?: string;
  externalToDateProp?: string;
  onExternalFromDateChangeProp?: (val: string) => void;
  onExternalToDateChangeProp?: (val: string) => void;
}) {
  const [localReports, setLocalReports] = useState<SecurityReport[] | null>(null);
  const [selectedReport, setSelectedReport] = useState<SecurityReport | null>(null);
  const [selectedAccessRow, setSelectedAccessRow] = useState<LogRecord | null>(null);
  const [distributionMode, setDistributionMode] = useState<"cumulative" | "today">("cumulative");
  const [distFilterOpen, setDistFilterOpen] = useState(false);
  const [drilldownLocationFilter, setDrilldownLocationFilter] = useState("all");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [internalFromDate, setInternalFromDate] = useState("");
  const [internalToDate, setInternalToDate] = useState("");
  const fromDate = externalFromDateProp !== undefined ? externalFromDateProp : internalFromDate;
  const toDate = externalToDateProp !== undefined ? externalToDateProp : internalToDate;
  const setFromDate = onExternalFromDateChangeProp ?? setInternalFromDate;
  const setToDate = onExternalToDateChangeProp ?? setInternalToDate;
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const distFilterRef = useRef<HTMLDivElement | null>(null);
  const isAdminOrCso = viewerRole === "admin" || viewerRole === "cso";

  useEffect(() => {
    setSelectedDayIso(null);
    if (isAdminOrCso) {
      const todayStr = getLocalIsoDate();
      if (fromDate === todayStr && toDate === todayStr) {
        setDistributionMode("today");
      } else {
        setDistributionMode("cumulative");
      }
    }
  }, [isAdminOrCso, fromDate, toDate]);

  useEffect(() => {
    if (!distFilterOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (distFilterRef.current && !distFilterRef.current.contains(e.target as Node)) {
        setDistFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [distFilterOpen]);

  const effectiveReports = localReports ?? reportsList;

  const mergedUnauthorizedEntries = useMemo(() => {
    const byKey = new Map<string, LogRecord>();
    const dbUnauth = Array.isArray(accessRows)
      ? accessRows
          .filter(
            (item: any) =>
              item.verification_status === "Unauthorized" ||
              item.review_status === "Unauthorised",
          )
          .map(mapBackendAccessLogToRecord)
      : [];
    const localUnauth = logs.filter(
      row =>
        row.accessCategory === "Unauthorized" ||
        isRowUnauthorized(row, reviewFor(reviews, row)),
    );
    [...dbUnauth, ...localUnauth].forEach(row => {
      const k = recordKey(row);
      const existing = byKey.get(k);
      if (!existing) {
        byKey.set(k, row);
      } else if (!existing.photo && row.photo) {
        byKey.set(k, { ...existing, photo: row.photo });
      }
    });
    return Array.from(byKey.values());
  }, [accessRows, logs, reviews]);

  const allIncidentRows = useMemo(
    () => buildUnifiedIncidentRows(effectiveReports, mergedUnauthorizedEntries, reviews),
    [effectiveReports, mergedUnauthorizedEntries, reviews],
  );

  const unauthRows = useMemo(
    () => allIncidentRows.filter(item => item.recordType === "unauthorised"),
    [allIncidentRows],
  );
  const misbehaveRows = useMemo(
    () => allIncidentRows.filter(item => item.recordType === "misbehave"),
    [allIncidentRows],
  );

  const todayIso = getLocalIsoDate();
  const matchesDateRange = (dateIso: string) => {
    if (externalCumulative === "ON") return true;
    let from = fromDate;
    let to = toDate;
    if (from && to && from > to) [from, to] = [to, from];
    if (from && (!dateIso || dateIso < from)) return false;
    if (to && (!dateIso || dateIso > to)) return false;
    return true;
  };
  const matchesDistributionFilter = (dateIso: string) => {
    if (distributionMode === "today" && !fromDate && !toDate && dateIso !== todayIso) return false;
    return matchesDateRange(dateIso);
  };

  const authRows = useMemo<UnifiedIncidentRow[]>(() => {
    if (!authorizedLogs) return [];
    return authorizedLogs.map(row => ({
      kind: "access",
      key: `auth-${recordKey(row)}`,
      recordType: "authorised",
      name: row.name || "Unknown",
      subId: row.id || row.logId || "Authorised Entry",
      contact: row.phoneNumber || "—",
      location: row.block || "Main Gate",
      reportedBy: row.guard ? `${row.guard}${row.guardNumber ? ` (${row.guardNumber})` : ""}` : "Security Officer",
      details: row.category || "Authorised entry",
      statusLabel: row.decision || "Authorised",
      statusTone: "green",
      dateIso: (row.dateTime || "").slice(0, 10),
      sortDateTime: row.dateTime || "",
      displayDateTime: formatUnauthorizedDateTime(row.dateTime || ""),
      accessRow: row,
    }));
  }, [authorizedLogs]);

  const trendUnauthRows = useMemo(
    () => unauthRows.filter(r => matchesDateRange(r.dateIso)),
    [unauthRows, fromDate, toDate, externalCumulative],
  );
  const trendMisbehaveRows = useMemo(
    () => misbehaveRows.filter(r => matchesDateRange(r.dateIso)),
    [misbehaveRows, fromDate, toDate, externalCumulative],
  );
  const trendAuthRows = useMemo(
    () => authRows.filter(r => matchesDateRange(r.dateIso)),
    [authRows, fromDate, toDate, externalCumulative],
  );

  const pieOverrideCounts = useMemo(
    () => ({
      primary: unauthRows.filter(r => matchesDistributionFilter(r.dateIso)).length,
      secondary: misbehaveRows.filter(r => matchesDistributionFilter(r.dateIso)).length,
      ...(authorizedLogs
        ? { tertiary: authRows.filter(r => matchesDistributionFilter(r.dateIso)).length }
        : {}),
    }),
    [unauthRows, misbehaveRows, authRows, authorizedLogs, distributionMode, fromDate, toDate, todayIso, externalCumulative],
  );

  const filteredUnauthRows = useMemo(
    () => unauthRows.filter(r => matchesDistributionFilter(r.dateIso)),
    [unauthRows, distributionMode, fromDate, toDate, todayIso, externalCumulative],
  );
  const filteredMisbehaveRows = useMemo(
    () => misbehaveRows.filter(r => matchesDistributionFilter(r.dateIso)),
    [misbehaveRows, distributionMode, fromDate, toDate, todayIso, externalCumulative],
  );
  const filteredAuthRows = useMemo(
    () => authRows.filter(r => matchesDistributionFilter(r.dateIso)),
    [authRows, distributionMode, fromDate, toDate, todayIso, externalCumulative],
  );
  const filteredAllRows = useMemo(
    () =>
      (authorizedLogs ? [...allIncidentRows, ...authRows] : allIncidentRows)
        .filter(r => matchesDistributionFilter(r.dateIso))
        .sort((a, b) => b.sortDateTime.localeCompare(a.sortDateTime)),
    [allIncidentRows, authRows, authorizedLogs, distributionMode, fromDate, toDate, todayIso, externalCumulative],
  );

  const activeDistributionMode: "cumulative" | "today" =
    isAdminOrCso
      ? fromDate === todayIso && toDate === todayIso
        ? "today"
        : fromDate || toDate
        ? "cumulative"
        : distributionMode
      : distributionMode;

  const renderDistFilterControl = (compact = false) => (
    <div className={`cso-dist-filter-bar ${compact ? "compact" : ""}`} ref={distFilterRef}>
      <div className="cso-dist-filter-wrap">
        <button
          type="button"
          className={`cso-dist-filter-btn ${compact ? "compact" : ""} ${activeDistributionMode === "today" ? "active" : ""}`}
          onClick={() => setDistFilterOpen(prev => !prev)}
          aria-haspopup="menu"
          aria-expanded={distFilterOpen}
        >
          <Filter size={13} />
          <span>Filter: {activeDistributionMode === "cumulative" ? "Cumulative" : "Today"}</span>
        </button>
        {distFilterOpen && (
          <div className="cso-dist-filter-menu" role="menu" aria-label="Incident Distribution Filter">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={activeDistributionMode === "cumulative"}
              className={`cso-dist-filter-option ${activeDistributionMode === "cumulative" ? "selected" : ""}`}
              onClick={() => {
                setDistributionMode("cumulative");
                if (isAdminOrCso) {
                  setFromDate("");
                  setToDate("");
                  setSelectedDayIso(null);
                }
                setDistFilterOpen(false);
              }}
            >
              <span>Cumulative</span>
              <small>Total Records</small>
            </button>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={activeDistributionMode === "today"}
              className={`cso-dist-filter-option ${activeDistributionMode === "today" ? "selected" : ""}`}
              onClick={() => {
                setDistributionMode("today");
                if (isAdminOrCso) {
                  setFromDate(todayIso);
                  setToDate(todayIso);
                  setSelectedDayIso(null);
                }
                setDistFilterOpen(false);
              }}
            >
              <span>Today</span>
              <small>Only Today&apos;s Records</small>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <OverviewAnalyticsBoard
        pieTitle="Incident Distribution"
        pieAriaLabel="Unauthorised vs Misbehave pie chart"
        trendTitle="Incident Trend"
        trendAriaLabel="Daily Unauthorised and Misbehave trend"
        trendChartType="bar"
        enableTrendDateFilters={!isAdminOrCso}
        hideTrendRangeSelect
        alwaysShowDrilldown={!isAdminOrCso || flaggedOnly}
        hideSliceHint={viewerRole === "cso"}
        pieOverrideCounts={pieOverrideCounts}
        externalFromDate={fromDate}
        externalToDate={toDate}
        onExternalFromDateChange={val => {
          setFromDate(val);
          setSelectedDayIso(null);
        }}
        externalToDateChange={val => {
          setToDate(val);
          setSelectedDayIso(null);
        }}
        selectedDayIso={selectedDayIso}
        onSelectDayIso={setSelectedDayIso}
        pieTopControl={isAdminOrCso ? undefined : renderDistFilterControl(false)}
        pieHeaderControl={isAdminOrCso ? renderDistFilterControl(true) : undefined}
        primary={{
          label: "Unauthorised",
          count: trendUnauthRows.length,
          dateIsos: trendUnauthRows.map(r => r.dateIso),
          color: "#0b5ed7",
        }}
        secondary={{
          label: "Misbehave",
          count: trendMisbehaveRows.length,
          dateIsos: trendMisbehaveRows.map(r => r.dateIso),
          color: "#f59e0b",
        }}
        tertiary={
          authorizedLogs
            ? {
                label: "Authorised",
                count: trendAuthRows.length,
                dateIsos: trendAuthRows.map(r => r.dateIso),
                color: "#16a34a",
              }
            : undefined
        }
        loading={loading}
        topBar={
          topBarContent ??
          (viewerRole === "cso" || onOpenScan ? (
            <div className={`cso-overview-scan-bar ${viewerRole === "cso" ? "cso-dashboard-top-bar" : ""}`}>
              {viewerRole === "cso" && (
                <div className="cso-dashboard-filter-group">
                  <CalendarDateButton
                    label="From"
                    value={fromDate}
                    onChange={val => {
                      setFromDate(val);
                      setSelectedDayIso(null);
                    }}
                    ariaLabel="Filter from date"
                  />
                  <CalendarDateButton
                    label="To"
                    value={toDate}
                    onChange={val => {
                      setToDate(val);
                      setSelectedDayIso(null);
                    }}
                    ariaLabel="Filter to date"
                  />
                  <button
                    type="button"
                    className={`cso-category-tab flagged${flaggedOnly ? " active" : ""}`}
                    onClick={() => setFlaggedOnly(prev => !prev)}
                  >
                    <Flag size={13} fill={flaggedOnly ? "#ffffff" : "#991b1b"} color={flaggedOnly ? "#ffffff" : "#991b1b"} />
                    <span>
                      Severe ({filteredAllRows.filter(r => r.kind === "report" && r.isFlagged).length})
                    </span>
                  </button>
                </div>
              )}
              {onOpenScan && (
                <button
                  type="button"
                  className="cso-primary-toolbar-btn cso-overview-scan-btn"
                  onClick={onOpenScan}
                  aria-label="Open camera face scan"
                >
                  <Camera size={16} />
                  <span>Scan Face</span>
                </button>
              )}
            </div>
          ) : undefined)
        }
        renderDrilldown={(selectedSector, clearAll) => {
          const hasSelection = Boolean(selectedSector || selectedDayIso || flaggedOnly);
          const sectorRows =
            selectedSector === "primary"
              ? filteredUnauthRows
              : selectedSector === "secondary"
              ? filteredMisbehaveRows
              : selectedSector === "tertiary" && authorizedLogs
              ? filteredAuthRows
              : filteredAllRows;
          const dateFilteredSelectedRows = hasSelection
            ? selectedDayIso
              ? sectorRows.filter(r =>
                  selectedDayIso.length === 7 ? r.dateIso.startsWith(selectedDayIso) : r.dateIso === selectedDayIso,
                )
              : sectorRows
            : [];
          const locationFilteredSelectedRows =
            drilldownLocationFilter === "all"
              ? dateFilteredSelectedRows
              : dateFilteredSelectedRows.filter(
                  r => r.location.trim().toLowerCase() === drilldownLocationFilter.trim().toLowerCase(),
                );
          const selectedRows = flaggedOnly
            ? locationFilteredSelectedRows.filter(r => r.kind === "report" && r.isFlagged)
            : locationFilteredSelectedRows;
          const tableTitle =
            flaggedOnly && !selectedSector
              ? "Severe Records"
              : selectedSector === "primary"
              ? "Unauthorised Records"
              : selectedSector === "secondary"
              ? flaggedOnly
                ? "Severe Misbehave Records"
                : "Misbehave Records"
              : selectedSector === "tertiary" && authorizedLogs
              ? "Authorised Records"
              : "Unauthorised & Incident Records";
          const statusTone =
            flaggedOnly && !selectedSector
              ? "red"
              : selectedSector === "secondary"
              ? "amber"
              : selectedSector === "tertiary" && authorizedLogs
              ? "green"
              : "red";

          return (
            <section className="cso-overview-card cso-overview-drilldown-card" aria-label="Selected Sector Records">
              <div className="cso-drilldown-head">
                <div className="cso-drilldown-title">
                  <FileText size={17} />
                  <h3>{tableTitle}</h3>
                  {!isAdminOrCso && (
                    <Status tone={statusTone}>
                      {selectedRows.length} {selectedRows.length === 1 ? "record" : "records"}
                    </Status>
                  )}
                  {selectedDayIso && (
                    <span className="cso-hint-tag">Date: {selectedDayIso}</span>
                  )}
                </div>
                <div className="cso-drilldown-actions">
                  {Array.isArray(blockLocationOptions) && (
                    <label className="cso-drilldown-location-filter">
                      <MapPin size={13} />
                      <select
                        aria-label="Filter by Block or Location"
                        value={drilldownLocationFilter}
                        onChange={e => setDrilldownLocationFilter(e.target.value)}
                      >
                        <option value="all">All Blocks / Locations</option>
                        {blockLocationOptions.map(loc => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!isAdminOrCso && (
                    <>
                      <CalendarDateButton
                        label="From"
                        value={fromDate}
                        onChange={val => {
                          setFromDate(val);
                          setSelectedDayIso(null);
                        }}
                        ariaLabel="Unauthorised records from date"
                      />
                      <CalendarDateButton
                        label="To"
                        value={toDate}
                        onChange={val => {
                          setToDate(val);
                          setSelectedDayIso(null);
                        }}
                        ariaLabel="Unauthorised records to date"
                      />
                    </>
                  )}
                  {(selectedSector || selectedDayIso || fromDate || toDate || drilldownLocationFilter !== "all" || flaggedOnly) && (
                    <button
                      type="button"
                      className="cso-bulk-toggle-btn"
                      onClick={() => {
                        setFromDate("");
                        setToDate("");
                        setDrilldownLocationFilter("all");
                        setFlaggedOnly(false);
                        clearAll();
                      }}
                    >
                      <X size={14} />
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {!hasSelection ? (
                <div className="empty-state">
                  <FileClock size={24} />
                  <strong>Click a slice in the Pie Chart or a bar in Incident Trend to view records</strong>
                </div>
              ) : selectedRows.length > 0 ? (
                <UnifiedIncidentTable
                  rows={selectedRows}
                  tableClassName="audit-table supervisor-records-table cso-entries-table"
                  onOpenReport={report => setSelectedReport(report)}
                  onOpenAccessRow={row => setSelectedAccessRow(row)}
                />
              ) : (
                <div className="empty-state">
                  <FileClock size={24} />
                  <strong>No records in this sector</strong>
                  <span>Try clicking another sector on the chart.</span>
                </div>
              )}
            </section>
          );
        }}
      />

      {selectedReport && (
        <ReportDetailModal
          report={selectedReport}
          role={viewerRole}
          onClose={() => setSelectedReport(null)}
          onReportUpdated={updated => {
            setLocalReports(prev =>
              (prev ?? effectiveReports).map(item =>
                item.report_id === updated.report_id ? updated : item,
              ),
            );
            setSelectedReport(updated);
          }}
        />
      )}
      {selectedAccessRow && (
        <UnauthorizedEntryDetailModal
          row={selectedAccessRow}
          reviews={reviews}
          isCsoPortal
          onClose={() => setSelectedAccessRow(null)}
        />
      )}
    </>
  );
}

function ManagerOverviewDashboard({
  reportsList,
  accessRows,
  logs,
  reviews,
  loading,
}: {
  reportsList: SecurityReport[];
  accessRows: any[] | null;
  logs: LogRecord[];
  reviews: Record<string, ReviewRecord>;
  loading: boolean;
}) {
  const [selectedReport, setSelectedReport] = useState<SecurityReport | null>(null);

  const authorizedEntries = useMemo(() => {
    const dbMapped = Array.isArray(accessRows) && accessRows.length > 0
      ? accessRows.map(mapBackendAccessLogToRecord)
      : logs;
    return dbMapped
      .filter(
        row =>
          row.accessCategory !== "Visitors" &&
          row.accessCategory !== "Unauthorized" &&
          !isRowUnauthorized(row, reviewFor(reviews, row)) &&
          (isManagerInstitution(row.institution) || assignedGuardNumbers.has(row.guardNumber)),
      )
      .sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  }, [accessRows, logs, reviews]);

  const misbehaveRows = useMemo(
    () =>
      buildUnifiedIncidentRows(
        reportsList.filter(r => r.classification === "AUTHORISED"),
        [],
        reviews,
      ),
    [reportsList, reviews],
  );

  return (
    <>
      <OverviewAnalyticsBoard
        pieTitle="Access & Incident Distribution"
        pieAriaLabel="Authorized vs Misbehave pie chart"
        trendTitle="Access & Incident Trend"
        trendAriaLabel="Daily Authorized and Misbehave trend"
        primary={{
          label: "Authorized",
          count: authorizedEntries.length,
          dateIsos: authorizedEntries.map(r => (r.dateTime || "").slice(0, 10)),
          color: "#0b5ed7",
        }}
        secondary={{
          label: "Misbehave",
          count: misbehaveRows.length,
          dateIsos: misbehaveRows.map(r => r.dateIso),
          color: "#f59e0b",
        }}
        loading={loading}
        renderDrilldown={(selectedSector, close) => (
          <section className="cso-overview-card cso-overview-drilldown-card" aria-label="Selected Sector Records">
            <div className="cso-drilldown-head">
              <div className="cso-drilldown-title">
                <FileText size={17} />
                <h3>
                  {selectedSector === "primary" ? "Authorized Entry Records" : "Misbehave Records"}
                </h3>
                <Status tone={selectedSector === "primary" ? "blue" : "amber"}>
                  {selectedSector === "primary" ? authorizedEntries.length : misbehaveRows.length}{" "}
                  {(selectedSector === "primary" ? authorizedEntries.length : misbehaveRows.length) === 1 ? "record" : "records"}
                </Status>
              </div>
              <button type="button" className="cso-bulk-toggle-btn" onClick={close}>
                <X size={14} />
                Close table
              </button>
            </div>

            {selectedSector === "primary" ? (
              authorizedEntries.length > 0 ? (
                <AuditTable rows={authorizedEntries} reviews={reviews} title="" plainNames />
              ) : (
                <div className="empty-state">
                  <FileClock size={24} />
                  <strong>No authorized records found</strong>
                  <span>Authorized campus entries will appear here.</span>
                </div>
              )
            ) : misbehaveRows.length > 0 ? (
              <UnifiedIncidentTable
                rows={misbehaveRows}
                tableClassName="audit-table supervisor-records-table cso-entries-table"
                onOpenReport={report => setSelectedReport(report)}
                onOpenAccessRow={() => {}}
              />
            ) : (
              <div className="empty-state">
                <FileClock size={24} />
                <strong>No misbehaviour reports</strong>
                <span>Reported incidents for {DEFAULT_INSTITUTION} will appear here.</span>
              </div>
            )}
          </section>
        )}
      />

      {selectedReport && (
        <ReportDetailModal
          report={selectedReport}
          role="manager"
          onClose={() => setSelectedReport(null)}
          onReportUpdated={() => setSelectedReport(null)}
        />
      )}
    </>
  );
}

function OversightHome({
  role,
  go,
  logs,
  reviews = {},
  institutionName,
  liveLocations = [],
}: {
  role: "cso" | "manager";
  go: (screen: Screen) => void;
  logs?: LogRecord[];
  reviews?: Record<string, ReviewRecord>;
  institutionName?: string;
  liveLocations?: CampusLocationItem[];
}) {
  const cso = role === "cso";
  const scopedInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const csoBlockLocationOptions = useMemo(() => {
    const liveForInst = (liveLocations || [])
      .filter(loc => {
        if (loc.is_active === false) return false;
        const locInst = normalizeInstitutionName(
          loc.institution_name || institutionNameFromId(loc.institution_id),
        );
        return locInst === scopedInstitution;
      })
      .map(loc => (loc.name || "").trim())
      .filter(Boolean);
    const fallback = INSTITUTION_BLOCKS[scopedInstitution as keyof typeof INSTITUTION_BLOCKS] || [];
    return Array.from(new Set(liveForInst.length > 0 ? liveForInst : fallback)).sort((a, b) =>
      a.localeCompare(b),
    );
  }, [liveLocations, scopedInstitution]);
  const [reportsList, setReportsList] = useState<SecurityReport[]>([]);
  const [accessRows, setAccessRows] = useState<any[] | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const session = await getStoredSession();
      const token = session?.token || (() => {
        try { return localStorage.getItem("campus_token") || ""; } catch { return ""; }
      })();
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      try {
        const [accessRes, reportData] = await Promise.all([
          fetch(`${API_BASE_URL}/api/v1/access-logs/?limit=500`, { headers })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null),
          fetchReports().catch(() => null),
        ]);
        if (!active) return;
        if (Array.isArray(accessRes)) {
          setAccessRows(accessRes);
        }
        if (Array.isArray(reportData)) {
          setReportsList(reportData);
        }
      } finally {
        if (active) setLoadingStats(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [role]);

  const currentLogs = logs ?? logRows;

  if (cso) {
    const csoScopedLogs = currentLogs.filter(
      row =>
        normalizeInstitutionName(row.institution || DEFAULT_INSTITUTION) === scopedInstitution &&
        row.accessCategory !== "Authorized",
    );
    const csoScopedAccessRows = Array.isArray(accessRows)
      ? accessRows.filter(item => {
          const inst =
            item?.institution_name ||
            (typeof item?.institution_id === "number" ? institutionNameFromId(item.institution_id) : undefined);
          const isUnauth =
            item?.verification_status === "Unauthorized" || item?.review_status === "Unauthorised";
          return isUnauth && (!inst || normalizeInstitutionName(inst) === scopedInstitution);
        })
      : accessRows;
    const csoScopedReports = reportsList.filter(rpt => {
      const inst =
        rpt?.institution_name ||
        (typeof rpt?.institution_id === "number" ? institutionNameFromId(rpt.institution_id) : undefined);
      return !inst || normalizeInstitutionName(inst) === scopedInstitution;
    });
    return (
      <CsoOverviewDashboard
        reportsList={csoScopedReports}
        accessRows={csoScopedAccessRows}
        logs={csoScopedLogs}
        reviews={reviews}
        loading={loadingStats}
        blockLocationOptions={csoBlockLocationOptions}
        onOpenScan={() => go("scan")}
      />
    );
  }

  return (
    <CsoOverviewDashboard
      reportsList={reportsList}
      accessRows={accessRows}
      logs={currentLogs}
      reviews={reviews}
      loading={loadingStats}
      viewerRole="manager"
    />
  );
}

type PortalDesignation = "Security" | "Campus Supervisor" | "CSO";
type InstitutionUser = {
  initials: string;
  name: string;
  id: string;
  designation: PortalDesignation;
  addedOn: string;
  email: string;
  phone: string;
  scope: string;
  status: "Active" | "Inactive";
};

const portalDesignationFilters: PortalDesignation[] = ["Security", "Campus Supervisor", "CSO"];

const institutionUsers: InstitutionUser[] = [];

function InstitutionUserDirectory({ go: _go }: { go: (screen: Screen) => void }) {
  const [query, setQuery] = useState("");
  const [draftDesignation, setDraftDesignation] = useState("All designations");
  const [designationFilter, setDesignationFilter] = useState("All designations");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [liveUsers, setLiveUsers] = useState<InstitutionUser[]>(institutionUsers);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await getStoredSession();
        const token = stored?.token || localStorage.getItem("campus_token") || "";
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const [guardRes, supRes, userRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/v1/guards/`, { headers }).then(r => (r.ok ? r.json() : [])).catch(() => []),
          fetch(`${API_BASE_URL}/api/v1/guards/supervisors`, { headers }).then(r => (r.ok ? r.json() : [])).catch(() => []),
          fetch(`${API_BASE_URL}/api/v1/users/`, { headers }).then(r => (r.ok ? r.json() : [])).catch(() => []),
        ]);
        if (!active) return;
        const collected: InstitutionUser[] = [];
        const makeInitials = (n: string) =>
          n.split(" ").filter(Boolean).map(p => p[0]).join("").slice(0, 2).toUpperCase() || "US";
        if (Array.isArray(guardRes)) {
          guardRes.forEach((g: any) => {
            const inst = normalizeInstitutionName(g.institution || DEFAULT_INSTITUTION);
            if (!isManagerInstitution(inst)) return;
            const name = String(g.name || "Security Officer").trim();
            collected.push({
              initials: makeInitials(name),
              name,
              id: String(g.guard_code || `SG-${g.id}`),
              designation: "Security",
              addedOn: String(g.created_at || "").slice(0, 10) || getLocalIsoDate(),
              email: "",
              phone: String(g.phone || "—"),
              scope: `${g.current_gate || "Main Gate"} · ${inst}`,
              status: g.is_active === false ? "Inactive" : "Active",
            });
          });
        }
        if (Array.isArray(supRes)) {
          supRes.forEach((s: any) => {
            const inst = normalizeInstitutionName(s.institution || DEFAULT_INSTITUTION);
            if (!isManagerInstitution(inst)) return;
            const name = String(s.name || "Campus Supervisor").trim();
            collected.push({
              initials: makeInitials(name),
              name,
              id: String(s.supervisor_code || `SUP-${s.id}`),
              designation: "Campus Supervisor",
              addedOn: String(s.created_at || "").slice(0, 10) || getLocalIsoDate(),
              email: "",
              phone: String(s.phone || "—"),
              scope: `${s.assigned_zone || "Main Campus"} · ${inst}`,
              status: s.is_active === false ? "Inactive" : "Active",
            });
          });
        }
        if (Array.isArray(userRes)) {
          userRes.forEach((u: any) => {
            if (String(u.role || "").toLowerCase() !== "cso") return;
            const csoInst = institutionNameFromId(u.institution_id);
            if (!isManagerInstitution(csoInst)) return;
            const name = String(u.full_name || u.username || "CSO").trim();
            collected.push({
              initials: makeInitials(name),
              name,
              id: `CSO-${String(u.id || 1).padStart(4, "0")}`,
              designation: "CSO",
              addedOn: String(u.created_at || "").slice(0, 10) || getLocalIsoDate(),
              email: String(u.email || ""),
              phone: String(u.phone || "—"),
              scope: csoInst,
              status: u.is_active === false ? "Inactive" : "Active",
            });
          });
        }
        setLiveUsers(collected);
      } catch {
        // leave empty on failure
      }
    })();
    return () => { active = false; };
  }, []);

  const handleApplyFilters = (event: FormEvent) => {
    event.preventDefault();
    setDesignationFilter(draftDesignation);
  };

  const handleResetFilters = () => {
    setQuery("");
    setDraftDesignation("All designations");
    setDesignationFilter("All designations");
  };

  const rows = liveUsers.filter(user =>
    `${user.name} ${user.id} ${user.email} ${user.designation}`.toLowerCase().includes(query.toLowerCase())
    && (designationFilter === "All designations" || user.designation === designationFilter)
  );
  const selected = liveUsers.find(user => user.id === selectedId);
  if (selected) {
    return (
      <div className="page-content cso-web-page">
        <section className="cso-web-toolbar-card">
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <button type="button" className="cso-bulk-toggle-btn" onClick={() => setSelectedId(null)}>
              <ArrowLeft size={15} />
              Back to Institution Users
            </button>
            <div className="cso-toolbar-title-group">
              <h2>User Details</h2>
              <p>{DEFAULT_INSTITUTION} · Read-only profile</p>
            </div>
          </div>
          <Status tone={selected.status === "Active" ? "green" : "gray"}>{selected.status}</Status>
        </section>
        <section className="officer-detail-head"><div className="person-avatar violet">{selected.initials}</div><div><span>{selected.designation.toUpperCase()}</span><h1>{selected.name}</h1><p>{selected.id}</p></div><Status tone={selected.status === "Active" ? "green" : "gray"}>{selected.status}</Status></section>
        <section className="info-card manager-user-info"><div className="card-kicker"><IdCard size={15} />USER DETAILS</div><dl><div><dt>Full name</dt><dd>{selected.name}</dd></div><div><dt>User ID</dt><dd>{selected.id}</dd></div><div><dt>Designation</dt><dd>{selected.designation}</dd></div><div><dt>Assigned scope</dt><dd>{selected.scope}</dd></div><div><dt>Added on</dt><dd>{selected.addedOn}</dd></div>{usesMailIdForDesignation(selected.designation) && <div><dt>Official email</dt><dd>{selected.email}</dd></div>}<div><dt>Phone number</dt><dd>{selected.phone}</dd></div><div><dt>Status</dt><dd>{selected.status}</dd></div></dl></section>
      </div>
    );
  }
  return (
    <div className="page-content cso-web-page">
      <section className="filter-panel cso-web-filter-card manager-users-filter-card">
        <div className="cso-inline-search manager-users-search">
          <Search size={15} />
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search name, ID or email"
          />
          {query && (
            <button
              type="button"
              className="cso-inline-clear-btn"
              onClick={() => setQuery("")}
              aria-label="Clear user search"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <form className="manager-users-filter-row" onSubmit={handleApplyFilters}>
          <Field label="Designation">
            <select value={draftDesignation} onChange={event => setDraftDesignation(event.target.value)}>
              <option>All designations</option>
              {portalDesignationFilters.map(item => <option key={item}>{item}</option>)}
            </select>
          </Field>
          <div className="manager-users-filter-actions">
            <button type="submit" className="cso-primary-toolbar-btn manager-filter-btn">
              Apply
            </button>
            <button
              type="button"
              className="cso-bulk-toggle-btn manager-filter-btn"
              onClick={handleResetFilters}
            >
              <RefreshCw size={14} />
              Reset
            </button>
          </div>
        </form>
      </section>

      <div className="cso-entries-table-stack">
        <div className="manager-directory-summary cso-entries-result-bar">
          <div><strong>{rows.length}</strong> <span>users found</span></div>
          <span>Click any user row to view details</span>
        </div>
        {rows.length > 0 ? (
          <div className="cso-directory-table-wrap">
            <table className="cso-directory-table">
              <thead>
                <tr>
                  <th>Full name</th>
                  <th>User ID</th>
                  <th>Designation</th>
                  <th>Assigned scope</th>
                  <th>Added on</th>
                  <th>Phone number</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(user => (
                  <tr key={user.id} onClick={() => setSelectedId(user.id)} style={{ cursor: "pointer" }}>
                    <td><strong>{user.name}</strong></td>
                    <td className="cso-emp-id">{user.id}</td>
                    <td>{user.designation}</td>
                    <td>{user.scope}</td>
                    <td>{user.addedOn}</td>
                    <td>{user.phone}</td>
                    <td><Status tone={user.status === "Active" ? "green" : "gray"}>{user.status}</Status></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state"><Users size={25} /><strong>No matching users</strong><span>Change one or more filters.</span></div>
        )}
      </div>
    </div>
  );
}

function StudentAffairsHome({ go, logs = [] }: { go: (screen: Screen) => void; logs?: LogRecord[] }) {
  const [studentCount, setStudentCount] = useState(0);
  const [monthCount, setMonthCount] = useState(0);

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem("campus_token") || "";
    fetch(`${API_BASE_URL}/api/v1/students/?institution_id=1&limit=500`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(r => (r.ok ? r.json() : []))
      .then(data => {
        if (!active || !Array.isArray(data)) return;
        setStudentCount(data.length);
        const ym = getLocalIsoDate().slice(0, 7);
        setMonthCount(data.filter((s: any) => String(s?.created_at || "").startsWith(ym)).length);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const todayIso = getLocalIsoDate();
  const entriesToday = logs.filter(r => (r.dateTime || "").slice(0, 10) === todayIso).length;

  return <>
    <TopBar title="Campus Secure" subtitle="Student Affairs Portal" action={<Status tone="green">SRMIST</Status>} />
    <div className="page-content"><ProfileHead role="students" go={go} />
      <section className="department-hero"><div><span>ACTIVE STUDENTS</span><strong>{studentCount}</strong><p>{DEFAULT_INSTITUTION} records</p></div><div className="round-icon"><Users size={27} /></div></section>
      <div className="dashboard-stats three"><div><strong>{monthCount}</strong><small>Added this month</small></div><div><strong>{entriesToday}</strong><small>Entries today</small></div><div><strong>0</strong><small>Records updated</small></div></div>
      <div className="section-heading compact"><div><h2>Quick actions</h2></div></div>
      <div className="admin-list">
        <button onClick={() => go("logs")}><span><History size={21} /></span><div><strong>Campus records</strong></div><ChevronRight size={18} /></button>
        <button onClick={() => go("workload")}><span><FileClock size={21} /></span><div><strong>Officer workload</strong></div><ChevronRight size={18} /></button>
      </div>
    </div>
  </>;
}

function AdminHome({
  logs,
  reviews = {},
  liveLocations = [],
}: {
  go: (screen: Screen) => void;
  logs?: LogRecord[];
  reviews?: Record<string, ReviewRecord>;
  liveLocations?: CampusLocationItem[];
}) {
  const [reportsList, setReportsList] = useState<SecurityReport[]>([]);
  const [accessRows, setAccessRows] = useState<any[] | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [selectedInstitution, setSelectedInstitution] = useState("All Institutions");
  const [selectedBlockLocation, setSelectedBlockLocation] = useState("All Blocks / Locations");
  const [adminFromDate, setAdminFromDate] = useState("");
  const [adminToDate, setAdminToDate] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const session = await getStoredSession();
      const token = session?.token || (() => {
        try { return localStorage.getItem("campus_token") || ""; } catch { return ""; }
      })();
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      try {
        const [accessRes, reportData] = await Promise.all([
          fetch(`${API_BASE_URL}/api/v1/access-logs/?limit=500`, { headers })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null),
          fetchReports().catch(() => null),
        ]);
        if (!active) return;
        if (Array.isArray(accessRes)) setAccessRows(accessRes);
        if (Array.isArray(reportData)) setReportsList(reportData);
      } finally {
        if (active) setLoadingStats(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const currentLogs = logs ?? logRows;

  const getAccessRowMeta = (item: any) => {
    const lastAction =
      Array.isArray(item.review_actions) && item.review_actions.length > 0
        ? item.review_actions[item.review_actions.length - 1]
        : undefined;
    const matchedStudent = item.identifier_value
      ? studentMatches.find(
          s => s.registerNumber.toUpperCase() === String(item.identifier_value).trim().toUpperCase(),
        )
      : undefined;
    const inst = normalizeInstitutionName(
      String(item.institution_name || item.institution || matchedStudent?.institute || DEFAULT_INSTITUTION).trim() ||
      DEFAULT_INSTITUTION
    );
    const blk = String(lastAction?.location || item.location_block || "Main Gate").trim() || "Main Gate";
    return { inst, blk };
  };

  const getReportMeta = (report: SecurityReport) => {
    const matchedStudent = report.register_number
      ? studentMatches.find(
          s => s.registerNumber.toUpperCase() === String(report.register_number).trim().toUpperCase(),
        )
      : undefined;
    const rawLoc = String(report.location_block || "Main Gate").trim() || "Main Gate";
    const inferredInst = normalizeInstitutionName(
      (report as any).institution_name ||
      (report as any).institution ||
      matchedStudent?.institute ||
      DEFAULT_INSTITUTION
    );
    return { inst: inferredInst, blk: rawLoc };
  };

  const institutionOptions = useMemo(() => {
    const set = new Set<string>(CANONICAL_INSTITUTIONS);
    currentLogs.forEach(r => {
      if (r.institution?.trim()) set.add(normalizeInstitutionName(r.institution));
    });
    if (Array.isArray(accessRows)) {
      accessRows.forEach(item => set.add(getAccessRowMeta(item).inst));
    }
    reportsList.forEach(r => set.add(getReportMeta(r).inst));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [currentLogs, accessRows, reportsList]);

  const blockLocationOptions = useMemo(() => {
    const set = new Set<string>();
    (liveLocations || [])
      .filter(loc => loc.is_active !== false)
      .forEach(loc => {
        const locInst = normalizeInstitutionName(
          loc.institution_name || institutionNameFromId(loc.institution_id),
        );
        if (selectedInstitution === "All Institutions" || locInst === selectedInstitution) {
          const cleanName = (loc.name || "").trim();
          if (cleanName) set.add(cleanName);
        }
      });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [liveLocations, selectedInstitution]);

  const filteredLogs = useMemo(
    () =>
      currentLogs.filter(r => {
        const inst = normalizeInstitutionName(r.institution || DEFAULT_INSTITUTION);
        const blk = (r.block || "Main Gate").trim();
        if (selectedInstitution !== "All Institutions" && inst !== selectedInstitution) return false;
        if (selectedBlockLocation !== "All Blocks / Locations" && blk !== selectedBlockLocation) return false;
        return true;
      }),
    [currentLogs, selectedInstitution, selectedBlockLocation],
  );

  const filteredAccessRows = useMemo(() => {
    if (!Array.isArray(accessRows)) return accessRows;
    return accessRows.filter(item => {
      const { inst, blk } = getAccessRowMeta(item);
      if (selectedInstitution !== "All Institutions" && inst !== selectedInstitution) return false;
      if (selectedBlockLocation !== "All Blocks / Locations" && blk !== selectedBlockLocation) return false;
      return true;
    });
  }, [accessRows, selectedInstitution, selectedBlockLocation]);

  const filteredReportsList = useMemo(
    () =>
      reportsList.filter(r => {
        const { inst, blk } = getReportMeta(r);
        if (selectedInstitution !== "All Institutions" && inst !== selectedInstitution) return false;
        if (selectedBlockLocation !== "All Blocks / Locations" && blk !== selectedBlockLocation) return false;
        return true;
      }),
    [reportsList, selectedInstitution, selectedBlockLocation],
  );

  const hasActiveScopeFilter =
    selectedInstitution !== "All Institutions" ||
    selectedBlockLocation !== "All Blocks / Locations" ||
    Boolean(adminFromDate || adminToDate);

  const matchesAdminDateRange = (dateIso: string) => {
    let from = adminFromDate;
    let to = adminToDate;
    if (from && to && from > to) [from, to] = [to, from];
    if (from && (!dateIso || dateIso < from)) return false;
    if (to && (!dateIso || dateIso > to)) return false;
    return true;
  };

  const authorizedEntries = useMemo(() => {
    const byKey = new Map<string, LogRecord>();
    const dbMapped = Array.isArray(filteredAccessRows)
      ? filteredAccessRows.map(mapBackendAccessLogToRecord)
      : [];
    const combined = [...dbMapped, ...filteredLogs];
    combined.forEach(row => {
      if (
        row.accessCategory !== "Visitors" &&
        row.accessCategory !== "Unauthorized" &&
        row.accessCategory !== "Misbehaviour" &&
        !isRowUnauthorized(row, reviewFor(reviews, row))
      ) {
        const k = recordKey(row);
        if (!byKey.has(k)) byKey.set(k, row);
      }
    });
    return Array.from(byKey.values()).sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  }, [filteredAccessRows, filteredLogs, reviews]);

  const adminIncidentRows = useMemo(() => {
    const byKey = new Map<string, LogRecord>();
    const dbUnauth = Array.isArray(filteredAccessRows)
      ? filteredAccessRows
          .filter(
            (item: any) =>
              item.verification_status === "Unauthorized" ||
              item.review_status === "Unauthorised",
          )
          .map(mapBackendAccessLogToRecord)
      : [];
    const localUnauth = filteredLogs.filter(
      row =>
        row.accessCategory === "Unauthorized" ||
        isRowUnauthorized(row, reviewFor(reviews, row)),
    );
    [...dbUnauth, ...localUnauth].forEach(row => {
      const k = recordKey(row);
      if (!byKey.has(k)) byKey.set(k, row);
    });
    return buildUnifiedIncidentRows(filteredReportsList, Array.from(byKey.values()), reviews);
  }, [filteredAccessRows, filteredLogs, filteredReportsList, reviews]);

  const datedAuthorizedCount = authorizedEntries.filter(r =>
    matchesAdminDateRange((r.dateTime || "").slice(0, 10)),
  ).length;
  const datedIncidentRows = adminIncidentRows.filter(r => matchesAdminDateRange(r.dateIso));
  const unauthCount = datedIncidentRows.filter(r => r.recordType === "unauthorised").length;
  const misbehaveCount = datedIncidentRows.filter(r => r.recordType === "misbehave").length;
  const totalIncidentCount = unauthCount + misbehaveCount;
  const totalCampusRecordsCount = datedAuthorizedCount + totalIncidentCount;
  const activeSecuritiesCount = useMemo(() => {
    const guards = new Set<string>();
    authorizedEntries
      .filter(r => matchesAdminDateRange((r.dateTime || "").slice(0, 10)))
      .forEach(r => {
        const key = (r.guardNumber || r.guard || "").trim();
        if (key) guards.add(key);
      });
    datedIncidentRows.forEach(r => {
      const key = (r.reportedBy || "").trim();
      if (key) guards.add(key);
    });
    return guards.size;
  }, [authorizedEntries, datedIncidentRows, adminFromDate, adminToDate]);

  return (
    <CsoOverviewDashboard
      reportsList={filteredReportsList}
      accessRows={filteredAccessRows}
      logs={filteredLogs}
      reviews={reviews}
      loading={loadingStats}
      viewerRole="admin"
      authorizedLogs={authorizedEntries}
      externalFromDateProp={adminFromDate}
      externalToDateProp={adminToDate}
      onExternalFromDateChangeProp={setAdminFromDate}
      onExternalToDateChangeProp={setAdminToDate}
      topBarContent={
        <div className="admin-dashboard-top-wrap">
          <div className="cso-kpi-grid four admin-dashboard-kpis" aria-label="Super Admin Summary Cards">
            <div className="cso-kpi-card blue">
              <span className="cso-kpi-label">Campus Records</span>
              <strong>{totalCampusRecordsCount}</strong>
            </div>
            <div className="cso-kpi-card">
              <span className="cso-kpi-label">Active Securities</span>
              <strong>{activeSecuritiesCount}</strong>
            </div>
            <div className="cso-kpi-card amber">
              <span className="cso-kpi-label">Total Incidents</span>
              <strong>{totalIncidentCount}</strong>
            </div>
            <div className="cso-kpi-card green">
              <span className="cso-kpi-label">Authorised</span>
              <strong>{datedAuthorizedCount}</strong>
            </div>
          </div>

          <div className="admin-dashboard-filter-bar" role="region" aria-label="Super Admin Scope Filters">
            <label className="admin-dashboard-filter-field">
              <span>Institution</span>
              <select
                value={selectedInstitution}
                onChange={e => {
                  setSelectedInstitution(e.target.value);
                  setSelectedBlockLocation("All Blocks / Locations");
                }}
                aria-label="Filter by Institution"
              >
                <option value="All Institutions">All Institutions</option>
                {institutionOptions.map(inst => (
                  <option key={inst} value={inst}>
                    {inst}
                  </option>
                ))}
              </select>
            </label>

            <label className="admin-dashboard-filter-field">
              <span>Block / Location</span>
              <select
                value={selectedBlockLocation}
                onChange={e => setSelectedBlockLocation(e.target.value)}
                aria-label="Filter by Block or Location"
              >
                <option value="All Blocks / Locations">All Blocks / Locations</option>
                {blockLocationOptions.map(loc => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </label>

            <div className="admin-dashboard-filter-date-group">
              <CalendarDateButton
                label="From"
                value={adminFromDate}
                onChange={setAdminFromDate}
                ariaLabel="Dashboard records from date"
              />
              <CalendarDateButton
                label="To"
                value={adminToDate}
                onChange={setAdminToDate}
                ariaLabel="Dashboard records to date"
              />
            </div>

            {hasActiveScopeFilter && (
              <button
                type="button"
                className="cso-clear-pill-btn admin-dashboard-filter-reset"
                onClick={() => {
                  setSelectedInstitution("All Institutions");
                  setSelectedBlockLocation("All Blocks / Locations");
                  setAdminFromDate("");
                  setAdminToDate("");
                }}
              >
                Clear / Reset
              </button>
            )}
          </div>
        </div>
      }
    />
  );
}

function UserAdministration({
  onAddAuditLog,
}: {
  go: (screen: Screen) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
}) {
  type PortalUserRow = {
    id?: number;
    initials: string;
    name: string;
    role: string;
    email: string;
    institution: string;
    active: boolean;
    phone?: string;
    department?: string;
    notes?: string;
    username?: string;
  };
  const roleMapToBackend: Record<string, string> = {
    "Security": "security",
    "Campus Supervisor": "supervisor",
    "CSO": "cso",
    "Student Welfare": "welfare",
    "Hostel Warden": "warden",
    "Institute Manager": "manager",
    "Super admin": "admin",
  };
  const roleMapFromBackend: Record<string, string> = {
    security: "Security",
    supervisor: "Campus Supervisor",
    cso: "CSO",
    welfare: "Student Welfare",
    warden: "Hostel Warden",
    manager: "Institute Manager",
    admin: "Super admin",
    staff: "Campus Supervisor",
    students: "Student Welfare",
    "access-supervisor": "Campus Supervisor",
  };
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(false);
  const [createdRole, setCreatedRole] = useState<(typeof adminPortalDesignations)[number]>(adminPortalDesignations[0]);
  const [createdInstitution, setCreatedInstitution] = useState(institutions[0]);
  const [createName, setCreateName] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createDepartment, setCreateDepartment] = useState("");
  const [createComment, setCreateComment] = useState("");
  const [query, setQuery] = useState("");
  const [institutionFilter, setInstitutionFilter] = useState("All institutions");
  const [designationFilter, setDesignationFilter] = useState("All designations");
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [users, setUsers] = useState<PortalUserRow[]>([]);
  const [draft, setDraft] = useState<PortalUserRow>({
    initials: "",
    name: "",
    role: "Security",
    email: "",
    institution: DEFAULT_INSTITUTION,
    active: true,
  });
  const [editComment, setEditComment] = useState("");
  const [editCommentError, setEditCommentError] = useState("");
  const [createUserError, setCreateUserError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await getStoredSession();
        const token = stored?.token || localStorage.getItem("campus_token") || "";
        const res = await fetch(`${API_BASE_URL}/api/v1/users/`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!active || !res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data)) return;
        const mapped: PortalUserRow[] = data.map((u: any) => {
          const fullName = String(u.full_name || u.username || "User").trim();
          const roleKey = String(u.role || "").toLowerCase();
          const instName = u.institution_id
            ? institutionNameFromId(u.institution_id)
            : roleKey === "admin"
            ? "All institutions"
            : DEFAULT_INSTITUTION;
          return {
            id: typeof u.id === "number" ? u.id : undefined,
            initials: fullName.split(" ").map((p: string) => p[0]).join("").slice(0, 2).toUpperCase() || "US",
            name: fullName,
            role: roleMapFromBackend[String(u.role || "").toLowerCase()] || String(u.role || "Security"),
            email: String(u.email || ""),
            institution: instName,
            active: u.is_active !== false,
            phone: u.phone || undefined,
            department: u.department || undefined,
            notes: u.notes || undefined,
            username: u.username || undefined,
          };
        });
        setUsers(mapped);
      } catch {
        // Keep local rows on network error
      }
    })();
    return () => { active = false; };
  }, []);

  const nextEmpId = `EMP-${String(1001 + users.length).padStart(4, "0")}`;
  const getUserKey = (user: PortalUserRow) => (user.id ? `id:${user.id}` : user.email || `${user.name}::${user.role}`);
  const filteredUsers = users.filter(
    user =>
      `${user.name} ${user.phone || ""} ${user.role} ${usesMailIdForDesignation(user.role) ? user.email : ""} ${user.institution} ${user.department || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (institutionFilter === "All institutions" || user.institution === institutionFilter) &&
      (designationFilter === "All designations" || user.role === designationFilter),
  );
  const editingUser = editingEmail ? users.find(u => getUserKey(u) === editingEmail) : null;

  const editUser = (user: PortalUserRow) => {
    const key = getUserKey(user);
    setEditingEmail(key);
    setDraft({ ...user });
    setEditComment("");
    setEditCommentError("");
  };
  const saveUser = async () => {
    if (!editingEmail) return;
    if (!editComment.trim()) {
      setEditCommentError("Please enter a comment or reason for editing this user.");
      return;
    }
    const existing = users.find(u => getUserKey(u) === editingEmail);
    const updatedUser: PortalUserRow = {
      ...draft,
      phone: (draft.phone || "").trim(),
      department: (draft.department || "").trim(),
      notes: (draft.notes || "").trim(),
      email: usesMailIdForDesignation(draft.role) ? draft.email : "",
      initials: draft.name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase() || "US",
    };

    if (existing?.id) {
      try {
        const stored = await getStoredSession();
        const token = stored?.token || localStorage.getItem("campus_token") || "";
        const res = await fetch(`${API_BASE_URL}/api/v1/users/${existing.id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            full_name: updatedUser.name,
            email: updatedUser.email || null,
            phone: updatedUser.phone || null,
            department: updatedUser.department || null,
            notes: updatedUser.notes || null,
            role: roleMapToBackend[updatedUser.role] || "staff",
            institution_id: (roleMapToBackend[updatedUser.role] || "staff") === "admin" ? null : institutionIdFromName(updatedUser.institution),
            is_active: updatedUser.active,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setEditCommentError(errData?.detail || "Failed to update user in backend.");
          return;
        }
      } catch {
        setEditCommentError("Network error while saving user update.");
        return;
      }
    }

    setUsers(current => current.map(user => (getUserKey(user) === editingEmail ? updatedUser : user)));

    if (existing && onAddAuditLog) {
      const changes: { field: string; oldVal: string; newVal: string }[] = [];
      if (existing.name !== updatedUser.name) changes.push({ field: "Full Name", oldVal: existing.name, newVal: updatedUser.name });
      if ((existing.phone || "") !== (updatedUser.phone || "")) changes.push({ field: "Phone Number", oldVal: existing.phone || "—", newVal: updatedUser.phone || "—" });
      if (usesMailIdForDesignation(updatedUser.role) && existing.email !== updatedUser.email) changes.push({ field: "Official Email", oldVal: existing.email, newVal: updatedUser.email });
      if (existing.role !== updatedUser.role) changes.push({ field: "Role", oldVal: existing.role, newVal: updatedUser.role });
      if (existing.institution !== updatedUser.institution) changes.push({ field: "Institution", oldVal: existing.institution, newVal: updatedUser.institution });
      if ((existing.department || "") !== (updatedUser.department || "")) changes.push({ field: "Department / Office", oldVal: existing.department || "—", newVal: updatedUser.department || "—" });
      if (existing.active !== updatedUser.active) {
        changes.push({
          field: "Account Status",
          oldVal: existing.active ? "Active" : "Disabled",
          newVal: updatedUser.active ? "Active" : "Disabled",
        });
      }
      const statusOnlyChanged = existing.active !== updatedUser.active;
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      const changeSummary = changes.length > 0
        ? `Updated ${changes.slice(0, 2).map(c => c.field).join(", ")}${changes.length > 2 ? ` +${changes.length - 2} more` : ""} for ${updatedUser.name}`
        : `Updated user account details for ${updatedUser.name}`;
      onAddAuditLog({
        id: `AUD-USR-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: "A. Balaji",
        editorRole: "Super admin",
        action: statusOnlyChanged ? "User Status Changed" : "User Details Updated",
        institution: updatedUser.institution,
        actionDetails: changeSummary,
        comments: editComment.trim(),
        changes,
      });
    }

    setEditingEmail(null);
    setEditComment("");
    setEditCommentError("");
  };
  const handleCreateUser = async (event: FormEvent) => {
    event.preventDefault();
    setCreateUserError("");
    const trimmedName = createName.trim() || "New Portal User";
    const trimmedPhone = createPhone.trim();
    const trimmedDept = createDepartment.trim();
    const trimmedNotes = createComment.trim();
    const needsMailId = usesMailIdForDesignation(createdRole);
    const trimmedEmail = needsMailId
      ? (createEmail.trim() || `${trimmedName.toLowerCase().replace(/\s+/g, ".")}@campus.edu`)
      : "";
    const initials = trimmedName.split(" ").map(p => p[0]).join("").slice(0, 2).toUpperCase() || "NU";
    const usernameSlug = (trimmedPhone || trimmedName.toLowerCase().replace(/[^a-z0-9]/g, "")).slice(0, 24) || `usr${Date.now()}`;
    const backendRole = roleMapToBackend[createdRole] || "staff";
    let createdId: number | undefined;
    try {
      const stored = await getStoredSession();
      const token = stored?.token || localStorage.getItem("campus_token") || "";
      const res = await fetch(`${API_BASE_URL}/api/v1/users/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          username: usernameSlug,
          email: trimmedEmail || null,
          full_name: trimmedName,
          role: backendRole,
          phone: trimmedPhone || null,
          department: trimmedDept || null,
          notes: trimmedNotes || null,
          is_active: true,
          institution_id: backendRole === "admin" ? null : institutionIdFromName(createdInstitution),
          password: trimmedPhone || "Campus@123",
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setCreateUserError(errData?.detail || "Failed to create portal user.");
        return;
      }
      const saved = await res.json();
      createdId = saved?.id;
    } catch {
      setCreateUserError("Network error while creating portal user.");
      return;
    }
    setUsers(prev => [
      { id: createdId, initials, name: trimmedName, role: createdRole, email: trimmedEmail, institution: createdInstitution, active: true, phone: trimmedPhone, department: trimmedDept, notes: trimmedNotes, username: usernameSlug },
      ...prev,
    ]);
    if (onAddAuditLog) {
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      const auditChanges = [
        { field: "Full Name", oldVal: "(New User)", newVal: trimmedName },
        { field: "Role", oldVal: "(New User)", newVal: createdRole },
        { field: "Institution", oldVal: "(New User)", newVal: createdInstitution },
      ];
      if (trimmedEmail) {
        auditChanges.push({ field: "Official Email", oldVal: "(New User)", newVal: trimmedEmail });
      }
      onAddAuditLog({
        id: `AUD-UC-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: "A. Balaji",
        editorRole: "Super admin",
        action: "User Created",
        institution: createdInstitution,
        actionDetails: `Created portal user ${trimmedName} (${createdRole})`,
        comments: createComment.trim() || "Portal account provisioned and role assigned.",
        changes: auditChanges,
      });
    }
    setCreateName("");
    setCreatePhone("");
    setCreateEmail("");
    setCreateDepartment("");
    setCreateComment("");
    setCreated(true);
  };
  const createdNeedsMailId = usesMailIdForDesignation(createdRole);

  if (created) {
    return (
      <div className="page-content cso-web-page">
        <div className="success-page">
          <div className="success-symbol"><UserCheck size={38} /></div>
          <Status tone="green">USER CREATED</Status>
          <h1>Portal account created</h1>
          <p>{createdNeedsMailId ? "An account invitation was sent to the user's official email address." : "The user account has been created and activated."}</p>
          <section className="success-receipt">
            <div><span>Employee ID</span><strong>{nextEmpId}</strong></div>
            <div><span>Role</span><strong>{createdRole}</strong></div>
            <div><span>Institution</span><strong>{createdInstitution}</strong></div>
            <div><span>Status</span><strong>{createdNeedsMailId ? "Invitation pending" : "Active"}</strong></div>
          </section>
          <Button onClick={() => { setCreated(false); setCreating(false); }}>Return to Portal Users</Button>
        </div>
      </div>
    );
  }

  if (creating) {
    return (
      <div className="page-content cso-web-page">
        <section className="cso-web-toolbar-card">
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <button type="button" className="cso-bulk-toggle-btn" onClick={() => setCreating(false)}>
              <ArrowLeft size={15} />
              Back to Portal Users
            </button>
            <div className="cso-toolbar-title-group">
              <h2>Create Portal User</h2>
              <p>Provision a new institutional account and assign portal role</p>
            </div>
          </div>
          <Status tone="blue">Super admin action</Status>
        </section>
        <form className="page-content form-page manager-add-student-form" onSubmit={handleCreateUser}>
          <div className="form-stack guard-form">
            <label className="field">
              <span>Employee ID</span>
              <input readOnly value={nextEmpId} aria-label="Employee ID, generated automatically" />
              <small>Generated automatically when the user is created</small>
            </label>
            <label className="field">
              <span>Full name <b>*</b></span>
              <input required value={createName} onChange={e => setCreateName(e.target.value)} placeholder="Enter official name" />
            </label>
            <label className="field">
              <span>Phone number <b>*</b></span>
              <input required type="tel" inputMode="tel" value={createPhone} onChange={e => setCreatePhone(e.target.value)} placeholder="+91 98765 43210" />
            </label>
            <label className="field">
              <span>Role <b>*</b></span>
              <select required value={createdRole} onChange={event => { setCreatedRole(event.target.value as typeof createdRole); setCreateUserError(""); }}>
                {adminPortalDesignations.map(item => <option key={item}>{item}</option>)}
              </select>
              {createdRole === "CSO" && (
                <small style={{ color: "#1d4ed8", fontWeight: 600 }}>Only one active CSO is allowed per institution.</small>
              )}
            </label>
            <label className="field">
              <span>Institution</span>
              {(createdRole as string) === "Super admin" ? (
                <input readOnly value="All Institutions (Global Super Admin)" />
              ) : (
                <select value={createdInstitution} onChange={event => { setCreatedInstitution(event.target.value); setCreateUserError(""); }}>
                  {institutions.map(item => <option key={item}>{item}</option>)}
                </select>
              )}
            </label>
            {createdNeedsMailId && (
              <label className="field">
                <span>Official email</span>
                <input type="email" value={createEmail} onChange={e => setCreateEmail(e.target.value)} placeholder="name@campus.edu" />
              </label>
            )}
            <label className="field">
              <span>Department / office</span>
              <input value={createDepartment} onChange={e => setCreateDepartment(e.target.value)} placeholder="e.g. Campus Security" />
            </label>
            <label className="field form-span-full">
              <span>Comments / Reason</span>
              <textarea rows={2} value={createComment} onChange={e => setCreateComment(e.target.value)} placeholder="Reason or notes for provisioning this account..." />
            </label>
          </div>
          {createUserError && (
            <div className="login-error" style={{ marginBottom: "10px" }}>
              <AlertTriangle size={14} />
              <span>{createUserError}</span>
            </div>
          )}
          <label className="confirmation-check">
            <input required type="checkbox" />
            <span>I confirm this person is authorised to receive the selected role. <b>*</b></span>
          </label>
          <Button type="submit" icon={createdNeedsMailId ? <Mail size={17} /> : <UserPlus size={17} />}>
            {createdNeedsMailId ? "Create account & send invite" : "Create account"}
          </Button>
        </form>
      </div>
    );
  }

  const resetUserFilters = () => {
    setQuery("");
    setInstitutionFilter("All institutions");
    setDesignationFilter("All designations");
  };

  return (
    <div className="page-content cso-web-page">
      <section className="filter-panel cso-web-filter-card manager-users-filter-card">
        <div className="manager-entries-top-row">
          <div className="cso-inline-search manager-entries-search">
            <Search size={15} />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search name, email, role or institution"
            />
            {query && (
              <button
                type="button"
                className="cso-inline-clear-btn"
                onClick={() => setQuery("")}
                aria-label="Clear user search"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <div className="manager-entries-top-actions">
            <button
              type="button"
              className="cso-bulk-toggle-btn manager-filter-btn"
              onClick={resetUserFilters}
              disabled={!query && institutionFilter === "All institutions" && designationFilter === "All designations"}
            >
              <RefreshCw size={14} />
              Reset
            </button>
            <button
              type="button"
              className="cso-primary-toolbar-btn manager-filter-btn"
              onClick={() => setCreating(true)}
            >
              <UserPlus size={15} />
              Create Portal User
            </button>
          </div>
        </div>

        <div className="filter-fields admin-users-filter-row">
          <Field label="Institution">
            <select value={institutionFilter} onChange={event => setInstitutionFilter(event.target.value)}>
              <option>All institutions</option>
              {institutions.map(item => <option key={item}>{item}</option>)}
            </select>
          </Field>
          <Field label="Designation">
            <select value={designationFilter} onChange={event => setDesignationFilter(event.target.value)}>
              <option>All designations</option>
              {adminPortalDesignations.map(item => <option key={item}>{item}</option>)}
            </select>
          </Field>
        </div>
      </section>

      <div className="cso-entries-table-stack">
        <div className="cso-entries-result-bar">
          <div>
            <strong>{filteredUsers.length}</strong> <span>portal {filteredUsers.length === 1 ? "user" : "users"}</span>
          </div>
          <span>Click any user name hyperlink to edit user details</span>
        </div>

        {filteredUsers.length > 0 ? (
          <div className="cso-directory-table-wrap">
            <table className="cso-directory-table admin-users-table">
              <thead>
                <tr>
                  <th style={{ width: 64, textAlign: "center" }}>S.No</th>
                  <th>Name</th>
                  <th>Official Email</th>
                  <th>Designation</th>
                  <th>Institution</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user, idx) => {
                  const userKey = getUserKey(user);
                  const emailText = usesMailIdForDesignation(user.role) && user.email ? user.email : "—";
                  return (
                    <tr key={userKey}>
                      <td style={{ textAlign: "center", fontWeight: 700, color: "#64748b" }}>{idx + 1}</td>
                      <td>
                        <div className="admin-user-name-cell">
                          <span className="admin-user-avatar-sm">{user.initials}</span>
                          <button
                            type="button"
                            className="portal-user-name-link"
                            onClick={() => editUser(user)}
                          >
                            {user.name}
                          </button>
                        </div>
                      </td>
                      <td>{emailText}</td>
                      <td>
                        <span className="admin-role-pill">{user.role}</span>
                      </td>
                      <td>{user.institution}</td>
                      <td>
                        <Status tone={user.active ? "green" : "red"}>
                          {user.active ? "Active" : "Disabled"}
                        </Status>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <Users size={25} />
            <strong>No matching portal users</strong>
            <span>Try clearing or adjusting your filters.</span>
          </div>
        )}
      </div>

      {editingUser && (
        <div className="audit-modal-overlay" onClick={() => setEditingEmail(null)}>
          <div className="audit-modal-content manager-edit-student-modal" onClick={e => e.stopPropagation()}>
            <div className="audit-modal-head">
              <div>
                <span style={{ fontSize: "11px", color: "#2563eb", fontWeight: "800", letterSpacing: "0.45px" }}>
                  PORTAL USER ACCOUNT
                </span>
                <h2 style={{ fontSize: "17px", margin: "2px 0 0" }}>EDIT USER DETAILS</h2>
              </div>
              <button type="button" onClick={() => setEditingEmail(null)} className="icon-btn" aria-label="Close edit user modal">
                <X size={18} />
              </button>
            </div>

            <div className="manager-edit-form-grid">
              <label className="field">
                <span>Employee ID / Username</span>
                <input
                  readOnly
                  value={draft.username || (draft.id ? `EMP-${String(1000 + draft.id).padStart(4, "0")}` : "—")}
                />
              </label>
              <label className="field">
                <span>Full name</span>
                <input
                  value={draft.name}
                  onChange={event => setDraft(current => ({ ...current, name: event.target.value }))}
                />
              </label>
              <label className="field">
                <span>Phone / Mobile number</span>
                <input
                  type="tel"
                  inputMode="tel"
                  value={draft.phone || ""}
                  onChange={event => setDraft(current => ({ ...current, phone: event.target.value }))}
                  placeholder="+91 98765 43210"
                />
              </label>
              <label className="field">
                <span>Role</span>
                <select
                  value={draft.role}
                  onChange={event => setDraft(current => ({ ...current, role: event.target.value }))}
                >
                  {adminPortalDesignations.map(item => <option key={item}>{item}</option>)}
                </select>
                {draft.role === "CSO" && (
                  <small style={{ color: "#1d4ed8", fontWeight: 600 }}>Only one active CSO is allowed per institution.</small>
                )}
              </label>
              <label className="field">
                <span>Institution</span>
                {(draft.role as string) === "Super admin" ? (
                  <input readOnly value="All Institutions (Global Super Admin)" />
                ) : (
                  <select
                    value={draft.institution}
                    onChange={event => setDraft(current => ({ ...current, institution: event.target.value }))}
                  >
                    {institutions.map(item => <option key={item}>{item}</option>)}
                  </select>
                )}
              </label>
              {usesMailIdForDesignation(draft.role) && (
                <label className="field">
                  <span>Official email</span>
                  <input
                    type="email"
                    value={draft.email}
                    onChange={event => setDraft(current => ({ ...current, email: event.target.value }))}
                    placeholder="name@campus.edu"
                  />
                </label>
              )}
              <label className="field">
                <span>Department / office</span>
                <input
                  value={draft.department || ""}
                  onChange={event => setDraft(current => ({ ...current, department: event.target.value }))}
                  placeholder="e.g. Campus Security"
                />
              </label>
              <label className="field form-span-full">
                <span>Account notes / onboarding comments</span>
                <textarea
                  rows={2}
                  value={draft.notes || ""}
                  onChange={event => setDraft(current => ({ ...current, notes: event.target.value }))}
                  placeholder="Optional account notes or onboarding comments..."
                />
              </label>

              <div className={`account-status-control form-span-full ${draft.active ? "active" : "disabled"}`}>
                <div>
                  <strong>Account status</strong>
                  <span>{draft.active ? "Active" : "Disabled"}</span>
                </div>
                <button
                  type="button"
                  className="status-switch"
                  role="switch"
                  aria-checked={draft.active}
                  aria-label={`Set account ${draft.active ? "disabled" : "active"}`}
                  onClick={() => setDraft(current => ({ ...current, active: !current.active }))}
                >
                  <i />
                </button>
              </div>

              <label className="field form-span-full">
                <span>Comment / Reason for Edit <b>*</b></span>
                <textarea
                  rows={2}
                  value={editComment}
                  onChange={event => {
                    setEditComment(event.target.value);
                    if (event.target.value.trim()) setEditCommentError("");
                  }}
                  placeholder="Enter reason for editing this portal user..."
                />
                {editCommentError && <small className="field-error">{editCommentError}</small>}
              </label>
            </div>

            <div className="editor-actions" style={{ marginTop: 16 }}>
              <Button variant="secondary" onClick={() => setEditingEmail(null)}>Cancel</Button>
              <Button onClick={saveUser}>Save changes</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// (worklogEntries & formatDuration hoisted above Audit for reuse)

function Worklog({
  go,
  scope = "admin",
  session,
  logs = [],
  institutionName,
}: {
  go: (screen: Screen) => void;
  scope?: "admin" | "student-affairs" | "security-oversight" | "cso";
  session?: StoredSession | null;
  logs?: LogRecord[];
  institutionName?: string;
}) {
  const studentAffairsScope = scope === "student-affairs";
  const securityOversightScope = scope === "security-oversight";
  const csoScope = scope === "cso";
  const csoInstitution = institutionName ? normalizeInstitutionName(institutionName) : getSessionInstitution(session);
  const [roleFilter, setRoleFilter] = useState("All designations");
  const [institutionFilter, setInstitutionFilter] = useState("All institutions");
  const [fromDate, setFromDate] = useState(() => getLocalIsoDate());
  const [toDate, setToDate] = useState(() => getLocalIsoDate());
  const [selectedOfficerName, setSelectedOfficerName] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [scanSummaryByName, setScanSummaryByName] = useState<
    Record<string, { authorized: number; unauthorized: number; misbehaviors: number; scans: number }>
  >({});

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!csoScope && scope !== "admin") return;
    let active = true;
    (async () => {
      try {
        const stored = await getStoredSession();
        const token = stored?.token || localStorage.getItem("campus_token") || "";
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch(`${API_BASE_URL}/api/v1/access-logs/worklog-scan-summary`, { headers });
        if (!active || !res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data)) return;
        const next: Record<string, { authorized: number; unauthorized: number; misbehaviors: number; scans: number }> = {};
        data.forEach((row: any) => {
          const key = String(row.officer_name || "").trim().toLowerCase();
          if (key) {
            next[key] = {
              authorized: Number(row.authorized || 0),
              unauthorized: Number(row.unauthorized || 0),
              misbehaviors: Number(row.misbehaviors || 0),
              scans: Number(row.scans || 0),
            };
          }
        });
        setScanSummaryByName(next);
      } catch {
        // Keep local counts on network failure
      }
    })();
    return () => {
      active = false;
    };
  }, [csoScope, scope, logs]);

  const todayIso = getLocalIsoDate(new Date(nowMs));
  const deviceCounts = useActiveDeviceCounts();
  const combinedEntries = mergeWorklogWithDevices(
    worklogEntries,
    deviceCounts,
    session,
    nowMs,
    todayIso,
    logs,
  );

  const accessibleEntries = combinedEntries.filter(item =>
    csoScope
      ? ["Campus Supervisor", "Security"].includes(item.designation) &&
        normalizeInstitutionName(item.institution) === csoInstitution
      : securityOversightScope
      ? (isManagerInstitution(item.institution) || item.institution === "All institutions") && ["Campus Supervisor", "Hostel Warden", "Staff", "Security", "CSO"].includes(item.designation)
      : studentAffairsScope
      ? ["Campus Supervisor", "Security"].includes(item.designation)
      : [...adminPortalDesignations, "Super Admin", "Staff", "Student Affair"].includes(item.designation)
  );

  const rows = accessibleEntries.filter(
    item =>
      (roleFilter === "All designations" || item.designation === roleFilter) &&
      (securityOversightScope ||
        csoScope ||
        institutionFilter === "All institutions" ||
        item.institution === institutionFilter ||
        item.institution === "All institutions") &&
      item.date >= fromDate &&
      item.date <= toDate
  );

  const totalMinutes = rows.reduce((total, item) => total + item.durationMinutes, 0);

  const scopedScans = csoScope
    ? logs.filter(
        r =>
          normalizeInstitutionName(r.institution || DEFAULT_INSTITUTION) === csoInstitution &&
          r.accessCategory !== "Authorized",
      )
    : logs;

  const selectedOfficer = rows.find(item => item.name === selectedOfficerName);
  if (selectedOfficer) {
    return (
      <OfficerDetailView
        officer={selectedOfficer}
        allRows={rows}
        allScans={scopedScans}
        onBack={() => setSelectedOfficerName(null)}
        webLayout={csoScope || scope === "admin"}
        hideAuthorized={csoScope}
      />
    );
  }

  const activeShiftCount = rows.filter(item => item.exit === "—").length;
  const isAdminWebWorklog = scope === "admin";
  const isWebWorklog = csoScope || isAdminWebWorklog;

  return (
    <>
      {!isWebWorklog && (
        <TopBar
          title={studentAffairsScope ? "Officer workload" : securityOversightScope ? "Worklog" : "User worklog"}
          subtitle={studentAffairsScope ? "Campus Supervisors & security" : securityOversightScope ? `${DEFAULT_INSTITUTION} · Security personnel` : "Entries & timing"}
          back={() => go("home")}
        />
      )}
      <div className={`page-content ${isWebWorklog ? "cso-web-page" : ""}`}>
        {csoScope ? (
          <div className="cso-kpi-grid three">
            <div className="cso-kpi-card">
              <span className="cso-kpi-label">TOTAL USERS</span>
              <strong>{rows.length}</strong>
            </div>
            <div className="cso-kpi-card auth">
              <span className="cso-kpi-label">TOTAL LOGGED TIME</span>
              <strong>{formatDuration(totalMinutes)}</strong>
            </div>
            <div className="cso-kpi-card pending">
              <span className="cso-kpi-label">ACTIVE SHIFT</span>
              <strong>{activeShiftCount}</strong>
            </div>
          </div>
        ) : !isAdminWebWorklog ? (
          <div className="login-summary">
            <div><strong>{rows.length}</strong><span>{securityOversightScope ? "Worklog sessions" : studentAffairsScope ? "Officer entries" : "User entries"}</span></div>
            <div><strong>{formatDuration(totalMinutes)}</strong><span>Total logged time</span></div>
          </div>
        ) : null}
        <section className={`filter-panel login-filter worklog-filter ${isWebWorklog ? "cso-web-filter-card" : ""}`}>
          <div className={`filter-fields ${securityOversightScope ? "single-field" : ""} ${isWebWorklog ? (csoScope ? "cso-worklog-filter-grid cso-worklog-no-inst" : "cso-worklog-filter-grid") : ""}`}>
            <Field label="Designation">
              <select value={roleFilter} onChange={event => setRoleFilter(event.target.value)}>
                <option>All designations</option>
                {csoScope ? (
                  <>
                    <option>Campus Supervisor</option>
                    <option>Security</option>
                  </>
                ) : securityOversightScope ? (
                  <>
                    <option>Campus Supervisor</option>
                    <option>CSO</option>
                    <option>Hostel Warden</option>
                    <option>Staff</option>
                    <option>Security</option>
                  </>
                ) : studentAffairsScope ? (
                  <>
                    <option>Campus Supervisor</option>
                    <option>Security</option>
                  </>
                ) : (
                  <>
                    {adminPortalDesignations.map(item => <option key={item}>{item}</option>)}
                    <option>Super Admin</option>
                  </>
                )}
              </select>
            </Field>
            {!securityOversightScope && !csoScope && (
              <Field label="Institution">
                <select value={institutionFilter} onChange={event => setInstitutionFilter(event.target.value)}>
                  <option>All institutions</option>
                  {institutions.map(item => <option key={item}>{item}</option>)}
                </select>
              </Field>
            )}
            {isWebWorklog && (
              <>
                <Field label="From Date">
                  <input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} />
                </Field>
                <Field label="To Date">
                  <input type="date" value={toDate} onChange={event => setToDate(event.target.value)} />
                </Field>
                <div className="cso-filter-reset-cell">
                  <button
                    type="button"
                    className="cso-bulk-toggle-btn manager-filter-btn"
                    onClick={() => {
                      setRoleFilter("All designations");
                      setInstitutionFilter("All institutions");
                      setFromDate(getLocalIsoDate());
                      setToDate(getLocalIsoDate());
                    }}
                  >
                    <RefreshCw size={14} />
                    Reset
                  </button>
                </div>
              </>
            )}
          </div>
          {!isWebWorklog && (
            <div className="date-filter worklog-date-range">
              <label>
                <CalendarDays size={15} />
                <span>From Date</span>
                <input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} />
              </label>
              <span>to</span>
              <label>
                <CalendarDays size={15} />
                <span>To Date</span>
                <input type="date" value={toDate} onChange={event => setToDate(event.target.value)} />
              </label>
            </div>
          )}
        </section>
        {isWebWorklog ? (
          <div className="cso-entries-table-stack">
            <div className="cso-entries-result-bar">
              <div><strong>{rows.length}</strong> <span>worklog {rows.length === 1 ? "entry" : "entries"}</span></div>
              <span>Click any officer name to view detailed sessions &amp; scans</span>
            </div>
            {rows.length > 0 ? (
              <SecurityWorklogTable
                rows={rows}
                scans={scopedScans}
                onSelectOfficer={name => setSelectedOfficerName(name)}
                showMisbehaviors={csoScope || isAdminWebWorklog}
                hideAuthorized={csoScope}
                scanSummaryByName={csoScope || isAdminWebWorklog ? scanSummaryByName : undefined}
              />
            ) : (
              <div className="empty-state">
                <FileClock size={25} />
                <strong>No worklog entries</strong>
                <span>Change one or more filters.</span>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="worklog-section-head"></div>
            <SecurityWorklogTable
              rows={rows}
              scans={logs}
              onSelectOfficer={name => setSelectedOfficerName(name)}
              showMisbehaviors={false}
            />
            {rows.length === 0 && (
              <div className="empty-state">
                <FileClock size={25} />
                <strong>No worklog entries</strong>
                <span>Change one or more filters.</span>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function CsoEntries({
  reviews,
  logs,
  institutionName,
  liveLocations = [],
}: {
  reviews: Record<string, ReviewRecord>;
  logs?: LogRecord[];
  institutionName?: string;
  liveLocations?: CampusLocationItem[];
}) {
  const csoInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const [reports, setReports] = useState<SecurityReport[]>([]);
  const [dbUnauthorizedLogs, setDbUnauthorizedLogs] = useState<LogRecord[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<"all" | "flagged" | "misbehave" | "unauthorised">("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState(() => getLocalIsoDate());
  const [toDate, setToDate] = useState(() => getLocalIsoDate());
  const [selectedReport, setSelectedReport] = useState<SecurityReport | null>(null);
  const [selectedAccessRow, setSelectedAccessRow] = useState<LogRecord | null>(null);

  const currentLogs = logs ?? [];

  useEffect(() => {
    let active = true;
    fetchReports()
      .then(data => {
        if (active && Array.isArray(data)) {
          setReports(data);
        }
      })
      .catch(() => {});

    (async () => {
      try {
        const stored = await getStoredSession();
        const token = stored?.token || localStorage.getItem("campus_token") || "";
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch(`${API_BASE_URL}/api/v1/access-logs/?limit=300`, { headers });
        if (!active || !res.ok) return;
        const data = await res.json();
        if (active && Array.isArray(data)) {
          setDbUnauthorizedLogs(
            data
              .filter((item: any) => item.verification_status === "Unauthorized" || item.review_status === "Unauthorised")
              .map(mapBackendAccessLogToRecord)
          );
        }
      } catch {
        // retain local entries fallback
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const mergedUnauthorizedEntries = useMemo(() => {
    const byKey = new Map<string, LogRecord>();
    const localUnauth = currentLogs.filter(
      row =>
        normalizeInstitutionName(row.institution || DEFAULT_INSTITUTION) === csoInstitution &&
        (row.accessCategory === "Unauthorized" || isRowUnauthorized(row, reviewFor(reviews, row))),
    );
    [
      ...dbUnauthorizedLogs.filter(
        row => normalizeInstitutionName(row.institution || DEFAULT_INSTITUTION) === csoInstitution,
      ),
      ...localUnauth,
    ].forEach(row => {
      const k = recordKey(row);
      const existing = byKey.get(k);
      if (!existing) {
        byKey.set(k, row);
      } else if (!existing.photo && row.photo) {
        byKey.set(k, { ...existing, photo: row.photo });
      }
    });
    return Array.from(byKey.values());
  }, [dbUnauthorizedLogs, currentLogs, reviews, csoInstitution]);

  const scopedReports = useMemo(
    () =>
      reports.filter(r => {
        const inst =
          r.institution_name ||
          (typeof r.institution_id === "number" ? institutionNameFromId(r.institution_id) : undefined);
        return !inst || normalizeInstitutionName(inst) === csoInstitution;
      }),
    [reports, csoInstitution],
  );

  const allIncidentRows = useMemo(
    () => buildUnifiedIncidentRows(scopedReports, mergedUnauthorizedEntries, reviews),
    [scopedReports, mergedUnauthorizedEntries, reviews]
  );

  const dateFilteredRows = useMemo(
    () =>
      allIncidentRows.filter(item => {
        if (item.dateIso && fromDate && item.dateIso < fromDate) return false;
        if (item.dateIso && toDate && item.dateIso > toDate) return false;
        return true;
      }),
    [allIncidentRows, fromDate, toDate]
  );

  const locationOptions = useMemo(() => {
    const liveForInst = (liveLocations || [])
      .filter(loc => {
        if (loc.is_active === false) return false;
        const locInst = normalizeInstitutionName(
          loc.institution_name || institutionNameFromId(loc.institution_id),
        );
        return locInst === csoInstitution;
      })
      .map(loc => (loc.name || "").trim())
      .filter(Boolean);
    const fallback = INSTITUTION_BLOCKS[csoInstitution as keyof typeof INSTITUTION_BLOCKS] || [];
    const scopedSource = liveForInst.length > 0 ? liveForInst : fallback;
    return Array.from(new Set(scopedSource)).sort((a, b) => a.localeCompare(b));
  }, [liveLocations, csoInstitution]);

  const locationFilteredRows = useMemo(
    () =>
      dateFilteredRows.filter(
        item => locationFilter === "all" || item.location.trim().toLowerCase() === locationFilter.trim().toLowerCase()
      ),
    [dateFilteredRows, locationFilter]
  );

  const formatCsoStatusLabel = (status: string) =>
    status.trim().toUpperCase() === "ESCALATED TO CSO" ? "Pending" : status;

  const statusOptions = useMemo(
    () => Array.from(new Set(allIncidentRows.map(item => item.statusLabel).filter(Boolean))),
    [allIncidentRows]
  );

  const categoryCounts = useMemo(
    () => ({
      all: locationFilteredRows.length,
      flagged: locationFilteredRows.filter(item => item.kind === "report" && item.isFlagged).length,
      misbehave: locationFilteredRows.filter(item => item.recordType === "misbehave").length,
      unauthorised: locationFilteredRows.filter(item => item.recordType === "unauthorised").length,
    }),
    [locationFilteredRows]
  );

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return locationFilteredRows.filter(item => {
      if (categoryFilter === "flagged" && !(item.kind === "report" && item.isFlagged)) return false;
      if (categoryFilter === "misbehave" && item.recordType !== "misbehave") return false;
      if (categoryFilter === "unauthorised" && item.recordType !== "unauthorised") return false;
      if (statusFilter !== "all" && item.statusLabel !== statusFilter) return false;
      const displayStatus = formatCsoStatusLabel(item.statusLabel);
      if (
        q &&
        !`${item.name} ${item.subId} ${item.contact} ${item.location} ${item.reportedBy} ${item.details} ${item.statusLabel} ${displayStatus} ${item.kind === "report" && item.isFlagged ? `flagged severity ${item.flagLabel || ""}` : ""}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [locationFilteredRows, categoryFilter, statusFilter, query]);

  const tableRows = useMemo(
    () =>
      filteredRows.map(item => ({
        ...item,
        statusLabel: formatCsoStatusLabel(item.statusLabel),
      })),
    [filteredRows],
  );

  const handleFromDateChange = (val: string) => {
    setFromDate(val);
    if (toDate && val > toDate) setToDate(val);
  };

  const handleToDateChange = (val: string) => {
    setToDate(val);
    if (fromDate && val < fromDate) setFromDate(val);
  };

  const resetFilters = () => {
    setCategoryFilter("all");
    setStatusFilter("all");
    setLocationFilter("all");
    setQuery("");
    setFromDate(getLocalIsoDate());
    setToDate(getLocalIsoDate());
  };

  const handleExportCsv = () => {
    const headers = [
      "S.No",
      "Type",
      "Severity / Flag",
      "Name",
      "Location",
      "Reported By",
      "Status",
      "Date & Time",
    ];
    const esc = (val: string) => `"${(val || "").replace(/"/g, '""')}"`;
    const csvLines = [headers.join(",")];
    filteredRows.forEach((item, idx) => {
      csvLines.push(
        [
          String(idx + 1),
          esc(item.recordType === "unauthorised" ? "Unauthorised" : "Misbehave"),
          esc(item.kind === "report" && item.isFlagged ? "Severe" : "Normal"),
          esc(item.name),
          esc(item.location),
          esc(item.reportedBy),
          esc(formatCsoStatusLabel(item.statusLabel)),
          esc(item.displayDateTime),
        ].join(",")
      );
    });
    const blob = new Blob(["\uFEFF" + csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    void saveOrShareBlob(
      blob,
      `cso_entries_${new Date().toISOString().slice(0, 10)}.csv`,
      "text/csv;charset=utf-8;"
    );
  };

  return (
    <div className="page-content cso-web-page">
      <section className="cso-web-toolbar-card">
        <div className="cso-toolbar-title-group">
          <h2>Campus Entries &amp; Incident Records</h2>
          <p>Unified view of all Unauthorised entries and Misbehaviour reports for {csoInstitution}.</p>
        </div>
        <button
          type="button"
          className="cso-primary-toolbar-btn"
          onClick={handleExportCsv}
          disabled={filteredRows.length === 0}
        >
          <Download size={15} />
          Export CSV ({filteredRows.length})
        </button>
      </section>

      <section className="filter-panel cso-web-filter-card cso-entries-filter-bar">
        <div className="cso-category-tabs" role="tablist" aria-label="Incident category filter">
          <button
            type="button"
            className={`cso-category-tab${categoryFilter === "all" ? " active" : ""}`}
            onClick={() => setCategoryFilter("all")}
          >
            <span>All Records ({categoryCounts.all})</span>
          </button>
          <button
            type="button"
            className={`cso-category-tab flagged${categoryFilter === "flagged" ? " active" : ""}`}
            onClick={() => setCategoryFilter("flagged")}
          >
            <Flag
              size={13}
              fill={categoryFilter === "flagged" ? "#ffffff" : "#991b1b"}
              color={categoryFilter === "flagged" ? "#ffffff" : "#991b1b"}
            />
            <span>Severe ({categoryCounts.flagged})</span>
          </button>
          <button
            type="button"
            className={`cso-category-tab${categoryFilter === "misbehave" ? " active" : ""}`}
            onClick={() => setCategoryFilter("misbehave")}
          >
            <span>Misbehave ({categoryCounts.misbehave})</span>
          </button>
          <button
            type="button"
            className={`cso-category-tab${categoryFilter === "unauthorised" ? " active" : ""}`}
            onClick={() => setCategoryFilter("unauthorised")}
          >
            <span>Unauthorised ({categoryCounts.unauthorised})</span>
          </button>
        </div>

        <div className="cso-entries-top-row">
          <div className="cso-entries-actions-right">
            <div className="cso-inline-search">
              <Search size={15} />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search person, location, reporter..."
              />
            </div>
            <button type="button" className="cso-bulk-toggle-btn" onClick={resetFilters}>
              <RefreshCw size={14} />
              Reset
            </button>
          </div>
        </div>

        <div className="filter-fields cso-entries-filter-grid">
          <Field label="Category">
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value as "all" | "flagged" | "misbehave" | "unauthorised")}
            >
              <option value="all">All Categories</option>
              <option value="flagged">Severe</option>
              <option value="misbehave">Misbehave</option>
              <option value="unauthorised">Unauthorised</option>
            </select>
          </Field>
          <Field label="Location">
            <select value={locationFilter} onChange={e => setLocationFilter(e.target.value)}>
              <option value="all">All Locations</option>
              {locationOptions.map(loc => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="all">All Statuses</option>
              {statusOptions.map(status => (
                <option key={status} value={status}>
                  {formatCsoStatusLabel(status)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="From Date">
            <input
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={e => handleFromDateChange(e.target.value)}
            />
          </Field>
          <Field label="To Date">
            <input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={e => handleToDateChange(e.target.value)}
            />
          </Field>
        </div>
      </section>

      <div className="cso-entries-table-stack">
        <div className="result-count cso-entries-result-bar">
          <strong>{filteredRows.length} records shown</strong>
          <span>Click any row to open full verification or report details.</span>
        </div>

        {tableRows.length > 0 ? (
          <UnifiedIncidentTable
            rows={tableRows}
            tableClassName="audit-table supervisor-records-table cso-entries-table"
            onOpenReport={report => setSelectedReport(report)}
            onOpenAccessRow={row => setSelectedAccessRow(row)}
          />
        ) : (
          <div className="empty-state">
            <FileClock size={25} />
            <strong>No matching entries found</strong>
            <span>Try adjusting the search text, location, status, or date range.</span>
          </div>
        )}
      </div>

      {selectedReport && (
        <ReportDetailModal
          report={selectedReport}
          role="cso"
          onClose={() => setSelectedReport(null)}
          onReportUpdated={updated => {
            setReports(prev => prev.map(item => (item.report_id === updated.report_id ? updated : item)));
            setSelectedReport(updated);
          }}
        />
      )}
      {selectedAccessRow && (
        <UnauthorizedEntryDetailModal
          row={selectedAccessRow}
          reviews={reviews}
          isCsoEntries
          onClose={() => setSelectedAccessRow(null)}
        />
      )}
    </div>
  );
}

function CampusEntries({
  go,
  reviews,
  scope = "admin",
  fieldVisibility = DEFAULT_LOG_FIELD_VISIBILITY,
  logs,
  liveLocations = [],
}: {
  go: (screen: Screen) => void;
  reviews: Record<string, ReviewRecord>;
  scope?: "admin" | "institution" | "cso";
  fieldVisibility?: LogFieldVisibility;
  logs?: LogRecord[];
  liveLocations?: CampusLocationItem[];
}) {
  const isCsoScope = scope === "cso";
  const isManagerScope = scope === "institution";
  const [institution, setInstitution] = useState(isManagerScope || isCsoScope ? DEFAULT_INSTITUTION : "All institutions");
  const [block, setBlock] = useState("All Locations");
  const [category, setCategory] = useState("All Categories");
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState(() => `${getLocalIsoDate()}T00:00`);
  const [toDate, setToDate] = useState(() => `${getLocalIsoDate()}T23:59`);
  const [dbLogs, setDbLogs] = useState<LogRecord[] | null>(null);
  const [misbehaviourRows, setMisbehaviourRows] = useState<LogRecord[]>([]);

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

    fetch(`${API_BASE_URL}/api/v1/access-logs/?limit=300`, { headers })
      .then(res => (res.ok ? res.json() : null))
      .then((data: any[]) => {
        if (!active || !Array.isArray(data)) return;
        const mapped: LogRecord[] = data.map(mapBackendAccessLogToRecord);
        setDbLogs(mapped);
      })
      .catch(() => {});

    fetchReports()
      .then(reports => {
        if (!active || !Array.isArray(reports)) return;
        const mappedMis: LogRecord[] = reports
          .filter(r => r.classification === "AUTHORISED")
          .map(r => {
            const { dateTime: dt, time: timePart } = backendTimestampToLocal(r.created_at);
            const details = r.authorisation_details || {};
            const isRevoked = r.status === "REVOKED";
            const matchedStudent = r.register_number
              ? studentMatches.find(s => s.registerNumber.toUpperCase() === r.register_number!.trim().toUpperCase())
              : undefined;
            return {
              initials: r.person_name ? r.person_name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "MB" : "MB",
              name: r.person_name,
              id: r.register_number || "Not available",
              institution: normalizeInstitutionName(matchedStudent?.institute || DEFAULT_INSTITUTION),
              department: details.department || matchedStudent?.department || "Not available",
              year: details.year || (matchedStudent?.year ? `Year ${matchedStudent.year}` : undefined),
              residence: details.residence_type === "Hosteller" || details.residence_type === "Hostel" ? "Hosteller" : "Day scholar",
              block: r.location_block || "Main Gate",
              time: timePart,
              dateTime: dt,
              event: "Denied",
              tone: isRevoked ? "green" : "amber",
              personType: details.person_type === "Staff" ? "Staff" : "Student",
              category: "Misbehaviour",
              accessCategory: "Misbehaviour",
              logId: r.report_id,
              phoneNumber: r.mobile_number,
              guard: r.reported_by_name,
              guardNumber: r.reported_by_identifier || r.reported_by_username,
              guardNotes: r.security_comments || "Misbehaviour reported",
              entries: 1,
              decision: "Denied",
              photo: r.proof_photo || matchedStudent?.photo || undefined,
              proofPhoto: r.proof_photo || undefined,
              voiceNote: r.voice_note || undefined,
              actionTaken: r.cso_comments || r.supervisor_comments || r.security_comments || r.status,
              reviewStatus:
                r.status === "REVOKED"
                  ? "Revoked"
                  : r.status === "ACTION TAKEN"
                  ? "Verified"
                  : "Pending Verification",
            };
          });
        setMisbehaviourRows(mappedMis);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isCsoScope, isManagerScope]);

  const blocksByInst: Record<string, string[]> = INSTITUTION_BLOCKS;

  const baseSourceLogs = dbLogs && dbLogs.length > 0 ? dbLogs : (logs ?? []);
  const currentSourceLogs = isCsoScope
    ? [
        ...misbehaviourRows,
        ...baseSourceLogs.filter(row => isRowUnauthorized(row, reviewFor(reviews, row)) || row.accessCategory === "Unauthorized"),
      ]
    : [
        ...misbehaviourRows,
        ...baseSourceLogs.filter(b => !misbehaviourRows.some(m => m.logId === b.logId)),
      ];

  const liveBlockList = liveLocations
    .filter(
      loc =>
        loc.is_active &&
        (institution === "All institutions" || normalizeInstitutionName(loc.institution_name) === normalizeInstitutionName(institution)),
    )
    .map(loc => loc.name.trim())
    .filter(Boolean);
  const staticBlocks = liveBlockList.length > 0
    ? liveBlockList
    : institution === "All institutions"
    ? ["Main Gate", "Block A", "Block B", "Library Block", "Bharathi Hostel", "Medical College Gate", "Engineering Block", "Hospital Gate"]
    : (blocksByInst[institution] || ["Main Gate", "Block A", "Block B"]);
  const dynamicBlocks = currentSourceLogs
    .filter(row =>
      isManagerScope
        ? isManagerInstitution(row.institution) || assignedGuardNumbers.has(row.guardNumber)
        : institution === "All institutions" || normalizeInstitutionName(row.institution) === institution
    )
    .map(row => (isRowUnauthorized(row, reviewFor(reviews, row)) ? getUnauthorizedLocation(row, reviews) : row.block))
    .filter(loc => Boolean(loc && loc !== "Not available"));
  const availableBlocks = ["All Locations", ...Array.from(new Set([...staticBlocks, ...dynamicBlocks])).sort()];

  const baseFilteredRows = currentSourceLogs.filter(row =>
    row.accessCategory !== "Visitors" &&
    (isManagerScope
      ? isManagerInstitution(row.institution) || assignedGuardNumbers.has(row.guardNumber)
      : (institution === "All institutions" || normalizeInstitutionName(row.institution) === institution)) &&
    (block === "All Locations" || row.block === block || (isRowUnauthorized(row, reviewFor(reviews, row)) && getUnauthorizedLocation(row, reviews) === block)) &&
    row.dateTime >= fromDate && row.dateTime <= toDate &&
    (!query || `${row.name} ${row.id} ${row.institution} ${row.department} ${row.guard} ${row.address || ""} ${row.phoneNumber || ""}`.toLowerCase().includes(query.toLowerCase()))
  );

  const isMisbehaveRow = (row: LogRecord) =>
    row.accessCategory === "Misbehaviour" || recordCategory(reviews, row) === "Misbehaviour";

  const rows = baseFilteredRows
    .filter(row =>
      category === "All Categories"
        ? true
        : category === "Misbehaviour"
        ? isMisbehaveRow(row)
        : recordCategory(reviews, row) === category,
    )
    .sort((a, b) => b.dateTime.localeCompare(a.dateTime));

  const authorizedTileCount = baseFilteredRows.filter(
    row => !isMisbehaveRow(row) && recordCategory(reviews, row) === "Authorized",
  ).length;
  const unauthorizedTileCount = baseFilteredRows.filter(
    row => recordCategory(reviews, row) === "Unauthorized",
  ).length;
  const misbehaveTileCount = baseFilteredRows.filter(isMisbehaveRow).length;

  const resetWebEntriesFilters = () => {
    setQuery("");
    if (!isManagerScope) {
      setInstitution("All institutions");
    }
    setBlock("All Locations");
    setCategory("All Categories");
    setFromDate(`${getLocalIsoDate()}T00:00`);
    setToDate(`${getLocalIsoDate()}T23:59`);
  };

  if (isManagerScope || !isCsoScope) {
    return (
      <div className="page-content cso-web-page">
        <section className="filter-panel cso-web-filter-card manager-entries-filter-card">
          <div className="manager-entries-top-row">
            <div className="cso-inline-search manager-entries-search">
              <Search size={15} />
              <input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder={isManagerScope ? "Search name, ID, department or security" : "Search person, institution, department or security"}
              />
              {query && (
                <button
                  type="button"
                  className="cso-inline-clear-btn"
                  onClick={() => setQuery("")}
                  aria-label="Clear entry log search"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="manager-entries-top-actions">
              <button type="button" className="cso-bulk-toggle-btn manager-filter-btn" onClick={resetWebEntriesFilters}>
                <RefreshCw size={14} />
                Reset
              </button>
              <button
                type="button"
                className="cso-primary-toolbar-btn manager-filter-btn"
                onClick={() => exportRecordsToCsv(rows, reviews, !isManagerScope && category === "Unauthorized")}
                disabled={rows.length === 0}
              >
                <Download size={15} />
                Export CSV ({rows.length})
              </button>
            </div>
          </div>

          <div className="filter-fields manager-entries-filter-grid">
            <Field label="Institution">
              {isManagerScope ? (
                <input
                  type="text"
                  readOnly
                  value={DEFAULT_INSTITUTION}
                  aria-label="Institution"
                  className="manager-fixed-inst-input"
                />
              ) : (
                <select
                  value={institution}
                  onChange={event => {
                    setInstitution(event.target.value);
                    setBlock("All Locations");
                  }}
                >
                  <option>All institutions</option>
                  {institutions.map(item => <option key={item}>{item}</option>)}
                </select>
              )}
            </Field>
            <Field label="Location">
              <select value={block} onChange={event => setBlock(event.target.value)}>
                {availableBlocks.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </Field>
            <Field label="Category">
              <select value={category} onChange={event => setCategory(event.target.value)}>
                <option value="All Categories">All Categories</option>
                <option value="Authorized">Authorized</option>
                <option value="Unauthorized">Unauthorised</option>
                <option value="Misbehaviour">Misbehave</option>
                <option value="Revoked">Revoked</option>
              </select>
            </Field>
            <Field label="From Date & Time">
              <input
                type="datetime-local"
                value={fromDate}
                onChange={event => setFromDate(event.target.value)}
              />
            </Field>
            <Field label="To Date & Time">
              <input
                type="datetime-local"
                value={toDate}
                onChange={event => setToDate(event.target.value)}
              />
            </Field>
          </div>
        </section>

        {!isManagerScope && (
          <div className="entry-overview three-column">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setCategory(category === "Authorized" ? "All Categories" : "Authorized")}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setCategory(category === "Authorized" ? "All Categories" : "Authorized"); } }}
              className={`overview-card-clickable ${category === "Authorized" ? "active-filter-green" : ""}`}
            >
              <strong>{authorizedTileCount}</strong>
              <span>Authorized</span>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setCategory(category === "Unauthorized" ? "All Categories" : "Unauthorized")}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setCategory(category === "Unauthorized" ? "All Categories" : "Unauthorized"); } }}
              className={`overview-card-clickable ${category === "Unauthorized" ? "active-filter-red" : ""}`}
            >
              <strong>{unauthorizedTileCount}</strong>
              <span>Unauthorized</span>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setCategory(category === "Misbehaviour" ? "All Categories" : "Misbehaviour")}
              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setCategory(category === "Misbehaviour" ? "All Categories" : "Misbehaviour"); } }}
              className={`overview-card-clickable ${category === "Misbehaviour" ? "active-filter-amber" : ""}`}
            >
              <strong>{misbehaveTileCount}</strong>
              <span>Misbehave</span>
            </div>
          </div>
        )}

        <div className="cso-entries-table-stack">
          <div className="manager-log-count cso-entries-result-bar">
            <div><strong>{rows.length}</strong> <span>matching records</span></div>
            <span>Click any name to view details</span>
          </div>
          {rows.length > 0 ? (
            <AuditTable
              rows={rows}
              reviews={reviews}
              title=""
              plainNames
              fieldVisibility={fieldVisibility}
              isUnauthorizedOnly={!isManagerScope && category === "Unauthorized"}
              hideInstituteColumn={isManagerScope}
            />
          ) : (
            <div className="empty-state">
              <DoorOpen size={25} />
              <strong>No matching campus records</strong>
              <span>Reset or change the filters.</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <>
    <TopBar
      title={isCsoScope ? "Campus entries" : "Campus records"}
      subtitle={isCsoScope ? `${institution} · Misbehaviour & Unauthorised` : "All 12 Institutions · Read-only"}
      back={() => go("home")}
      action={
        <div className="header-actions">
          <button className="icon-btn" onClick={() => exportRecordsToCsv(rows, reviews, category === "Unauthorized")} aria-label="Export records as CSV" title="Export CSV">
            <FileClock size={18} />
          </button>
        </div>
      }
    />
    <div className="page-content">
      <div className="search-input">
        <Search size={17} />
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search person, institution or department" />
        {query && <button onClick={() => setQuery("")}>Clear</button>}
      </div>
      <section className="filter-panel admin-filters">
        <div className="filter-fields">
          {!isCsoScope && (
            <Field label="Institution">
              <select
                value={institution}
                onChange={event => {
                  setInstitution(event.target.value);
                  setBlock("All Locations");
                }}
              >
                <option>All institutions</option>
                {institutions.map(item => <option key={item}>{item}</option>)}
              </select>
            </Field>
          )}
          <Field label="Location">
            <select value={block} onChange={event => setBlock(event.target.value)}>
              {availableBlocks.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </Field>
          <Field label="Category">
            <select value={category} onChange={event => setCategory(event.target.value)}>
              <option value="All Categories">All Categories</option>
              {isCsoScope ? (
                <>
                  <option value="Misbehaviour">Misbehaviour</option>
                  <option value="Unauthorized">Unauthorised</option>
                  <option value="Revoked">Revoked</option>
                </>
              ) : (
                <>
                  <option value="Authorized">Authorized</option>
                  <option value="Unauthorized">Unauthorized</option>
                  <option value="Revoked">Revoked</option>
                </>
              )}
            </select>
          </Field>
        </div>
      </section>
      <div className="date-filter admin-date">
        <label><CalendarDays size={15} /><span>From</span><input type="datetime-local" value={fromDate} onChange={event => setFromDate(event.target.value)} /></label>
        <span>to</span>
        <label><Clock3 size={15} /><span>To</span><input type="datetime-local" value={toDate} onChange={event => setToDate(event.target.value)} /></label>
      </div>
      {isCsoScope ? (
        <div className="entry-overview two-column">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setCategory(category === "Misbehaviour" ? "All Categories" : "Misbehaviour")}
            className={`overview-card-clickable ${category === "Misbehaviour" ? "active-filter-green" : ""}`}
          >
            <strong>{rows.filter(row => recordCategory(reviews, row) === "Misbehaviour").length}</strong>
            <span>Misbehaviour</span>
          </div>
          <div
            role="button"
            tabIndex={0}
            onClick={() => setCategory(category === "Unauthorized" ? "All Categories" : "Unauthorized")}
            className={`overview-card-clickable ${category === "Unauthorized" ? "active-filter-red" : ""}`}
          >
            <strong>{rows.filter(row => recordCategory(reviews, row) === "Unauthorized").length}</strong>
            <span>Unauthorised</span>
          </div>
        </div>
      ) : (
        <div className="entry-overview two-column">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setCategory(category === "Authorized" ? "All Categories" : "Authorized")}
            className={`overview-card-clickable ${category === "Authorized" ? "active-filter-green" : ""}`}
          >
            <strong>{rows.filter(row => recordCategory(reviews, row) === "Authorized").length}</strong>
            <span>Authorized</span>
          </div>
          <div
            role="button"
            tabIndex={0}
            onClick={() => setCategory(category === "Unauthorized" ? "All Categories" : "Unauthorized")}
            className={`overview-card-clickable ${category === "Unauthorized" ? "active-filter-red" : ""}`}
          >
            <strong>{rows.filter(row => recordCategory(reviews, row) === "Unauthorized").length}</strong>
            <span>Unauthorized</span>
          </div>
        </div>
      )}
      <div className="manager-log-count"><strong>{rows.length}</strong><span>matching records</span></div>
      <AuditTable
        rows={rows}
        reviews={reviews}
        title=""
        plainNames
        fieldVisibility={fieldVisibility}
        isUnauthorizedOnly={category === "Unauthorized"}
      />
      {rows.length === 0 && <div className="empty-state"><DoorOpen size={25} /><strong>No matching campus records</strong><span>Reset or change the filters.</span></div>}
    </div>
  </>;
}

function AssignSupervisor({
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
        editedBy: "A. Balaji",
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

type WelfareLog = { name: string; id: string; department: string; year: string; block: string; time: string; event: "Entry" | "Exit"; residence: "Hosteller" | "Day Scholar"; denied?: string };
const welfareBlocks = ["Main Gate", "Block A", "Block B", "Library Block", "Hostel Gate"];
const welfareLogs: WelfareLog[] = [];
function WelfareHome({ go, logs = [] }: { go: (screen: Screen) => void; logs?: LogRecord[] }) {
  const todayIso = getLocalIsoDate();
  const studentLogs = logs.filter(row => row.personType === "Student" && (row.dateTime || "").slice(0, 10) === todayIso);
  const unauthorized = studentLogs.filter(row => row.accessCategory === "Unauthorized" || row.event === "Denied").length;
  return <>
    <TopBar title="Campus Secure" subtitle="Student Welfare Portal" action={<Status tone="green">SRMIST</Status>} />
    <div className="page-content"><ProfileHead role="welfare" go={go} />
      <section className="admin-hero"><div><span>STUDENT MOVEMENTS TODAY</span><strong>{studentLogs.length}</strong></div><HeartHandshake size={50} /></section>
      <div className="dashboard-stats three"><div><strong>{studentLogs.length - unauthorized}</strong><small>Authorized</small></div><div><strong>{unauthorized}</strong><small>Unauthorized</small></div><div><strong>{welfareBlocks.length}</strong><small>Blocks</small></div></div>
      <div className="section-heading compact" style={{ marginTop: 22 }}>
        <div><h2>Student Residence Management</h2></div>
      </div>
      <div className="admin-list">
        <button onClick={() => go("accommodation-details")}>
          <span className="blue-icon"><Home size={21} /></span>
          <div>
            <strong>Accommodation Details</strong>
            <small>View and update student's residence (Hostel / PG / Day Scholar)</small>
          </div>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  </>;
}

const welfareRecords: LogRecord[] = [];

function WelfareBlockLogs({ reviews, logs = [] }: { reviews: Record<string, ReviewRecord>; logs?: LogRecord[] }) {
  const [block, setBlock] = useState("All Locations");
  const [category, setCategory] = useState("All Categories");
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState(() => `${getLocalIsoDate()}T00:00`);
  const [toDate, setToDate] = useState(() => `${getLocalIsoDate()}T23:59`);
  const sourceStudentLogs = logs.filter(row => row.personType === "Student" && row.accessCategory !== "Visitors");
  const rows = sourceStudentLogs.filter(row => {
    const rowLoc = isRowUnauthorized(row, reviewFor(reviews, row)) ? getUnauthorizedLocation(row, reviews) : row.block;
    return (
      (block === "All Locations" || rowLoc === block) &&
      (category === "All Categories" || row.accessCategory === category) &&
      row.dateTime >= fromDate &&
      row.dateTime <= toDate &&
      (!query || `${row.name} ${row.id} ${row.department}`.toLowerCase().includes(query.toLowerCase()))
    );
  });
  return <>
    <TopBar title="Student logs" subtitle={`${DEFAULT_INSTITUTION} · Students only`} />
    <div className="page-content"><div className="search-input"><Search size={17} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search student, register no. or department" />{query && <button onClick={() => setQuery("")}>Clear</button>}</div>
      <section className="filter-panel admin-filters"><div className="filter-fields"><Field label="Location"><select value={block} onChange={event => setBlock(event.target.value)}><option value="All Locations">All Locations</option>{welfareBlocks.map(item => <option key={item} value={item}>{item}</option>)}</select></Field><Field label="Category"><select value={category} onChange={event => setCategory(event.target.value)}><option>All Categories</option><option>Authorized</option><option>Unauthorized</option></select></Field></div></section>
      <div className="date-filter admin-date"><label><CalendarDays size={15} /><span>From</span><input type="datetime-local" value={fromDate} onChange={event => setFromDate(event.target.value)} /></label><span>to</span><label><Clock3 size={15} /><span>To</span><input type="datetime-local" value={toDate} onChange={event => setToDate(event.target.value)} /></label></div>
      <div className="entry-overview two-column">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setCategory(category === "Authorized" ? "All Categories" : "Authorized")}
          className={`overview-card-clickable ${category === "Authorized" ? "active-filter-green" : ""}`}
        >
          <strong>{rows.filter(row => row.accessCategory === "Authorized").length}</strong>
          <span>Authorized</span>
        </div>
        <div
          role="button"
          tabIndex={0}
          onClick={() => setCategory(category === "Unauthorized" ? "All Categories" : "Unauthorized")}
          className={`overview-card-clickable ${category === "Unauthorized" ? "active-filter-red" : ""}`}
        >
          <strong>{rows.filter(row => row.accessCategory === "Unauthorized").length}</strong>
          <span>Unauthorized</span>
        </div>
      </div>
      <AuditTable
        rows={rows}
        reviews={reviews}
        title="STUDENT LOGS"
        plainNames
        isUnauthorizedOnly={category === "Unauthorized"}
      />
      {rows.length === 0 && <div className="empty-state"><Users size={25} /><strong>No matching student logs</strong><span>Reset or change the filters.</span></div>}
    </div>
  </>;
}

interface AccommodationHistoryItem {
  id: number;
  register_number: string;
  previous_residence_type?: string;
  previous_details?: Record<string, any>;
  new_residence_type: string;
  new_details: Record<string, any>;
  effective_date: string;
  updated_by: string;
  updated_timestamp: string;
}

function AccommodationDetails({
  go,
  back,
  role,
  students,
  onUpdateStudent,
}: {
  go: (screen: Screen) => void;
  back: () => void;
  role: Role;
  students: StudentMatch[];
  onUpdateStudent?: (
    student: StudentMatch,
    changeMeta?: { actionDetails: string; comments: string; changes: { field: string; oldVal: string; newVal: string }[] }
  ) => void;
}) {
  const { tr } = useLanguage();
  const [selectedReg, setSelectedReg] = useState<string>(students[0]?.registerNumber ?? "");
  useEffect(() => {
    if (!selectedReg && students.length > 0 && students[0]?.registerNumber) {
      setSelectedReg(students[0].registerNumber);
    }
  }, [students, selectedReg]);
  const [selectedStudentOverride, setSelectedStudentOverride] = useState<StudentMatch | null>(null);
  const student = (selectedStudentOverride && selectedStudentOverride.registerNumber === selectedReg)
    ? selectedStudentOverride
    : (students.find(s => s.registerNumber === selectedReg) || students[0]);

  // Section A Phone Number (actual student phone retrieved from PostgreSQL)
  const [studentPhone, setStudentPhone] = useState<string>("");

  // Searchable student selection state
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [apiSearchResults, setApiSearchResults] = useState<StudentMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Permitted institutional scope filter (Dr. Kavitha Rao: Student Welfare for Institution B / SRM GROUP OF INSTITUTIONS TRICHY)
  const isInPermittedScope = (s: { institute?: string; department?: string; registerNumber?: string }) => {
    if (!s.institute) return true;
    const inst = s.institute.toLowerCase();
    return inst.includes("institution b") || inst.includes("srm") || inst.includes("trichy");
  };

  const permittedStudents = useMemo(() => {
    return students.filter(isInPermittedScope);
  }, [students]);

  // Dynamic search from PostgreSQL backend with institutional scope restriction
  useEffect(() => {
    if (!isSearchOpen) return;
    let active = true;

    const fetchResults = async () => {
      setIsSearching(true);
      try {
        const q = searchQuery.trim();
        const url = q
          ? `${API_BASE_URL}/api/v1/students/?query=${encodeURIComponent(q)}&institution_id=1`
          : `${API_BASE_URL}/api/v1/students/?institution_id=1`;
        const res = await fetch(url);
        if (res.ok && active) {
          const data = await res.json();
          if (Array.isArray(data)) {
            const mapped: StudentMatch[] = data.map((item: any) => ({
              initials: item.initials || item.name.slice(0, 2).toUpperCase(),
              name: item.name,
              registerNumber: item.register_number,
              dateOfBirth: item.date_of_birth,
              department: item.department,
              year: item.year_roman || "I Year",
              batch: item.batch,
              institute: normalizeInstitutionName(item.institution_name || institutionNameFromId(item.institution_id)),
              similarity: 100,
              accommodationType: (item.residence_type === "PG" ? "PG" : item.residence_type?.toLowerCase().includes("day") ? "Day Scholar" : "Hosteller") as any,
              hostelName: item.hostel_name,
              roomNumber: item.room_number,
              routeNumber: item.bus_route,
              boardingPoint: item.bus_boarding_point,
              vehicleNumber: item.vehicle_number,
              photo: item.photo_url,
              phoneNumber: item.phone_number || item.contact_number,
              contactNumber: item.contact_number,
            }));
            setApiSearchResults(mapped);
          }
        }
      } catch (e) {
        // offline/fallback to local students
      } finally {
        if (active) setIsSearching(false);
      }
    };

    const debounce = setTimeout(fetchResults, 150);
    return () => {
      active = false;
      clearTimeout(debounce);
    };
  }, [searchQuery, isSearchOpen]);

  // Combined, deduplicated, case-insensitive filtered results for dropdown
  const displayedResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map = new Map<string, StudentMatch>();

    // Add API PostgreSQL results within permitted scope
    apiSearchResults.forEach(s => {
      if (isInPermittedScope(s)) {
        map.set(s.registerNumber.toUpperCase(), s);
      }
    });

    // Also include matching local permitted students
    permittedStudents.forEach(s => {
      const regUpper = s.registerNumber.toUpperCase();
      if (!map.has(regUpper)) {
        if (!q || s.name.toLowerCase().includes(q) || s.registerNumber.toLowerCase().includes(q)) {
          map.set(regUpper, s);
        }
      }
    });

    return Array.from(map.values()).filter(s => {
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.registerNumber.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, apiSearchResults, permittedStudents]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectStudent = (s: StudentMatch) => {
    setSelectedStudentOverride(s);
    setSelectedReg(s.registerNumber);
    setIsSearchOpen(false);
    setSearchQuery("");
    setIsEditing(false);
    setErrors({});
    setApiError(null);
    setSaveSuccess(null);
  };

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [historyList, setHistoryList] = useState<AccommodationHistoryItem[]>([]);

  // Residence Type
  const [residenceType, setResidenceType] = useState<"Hosteller" | "PG" | "Day Scholar">("Hosteller");

  // Hosteller Fields
  const [hostelName, setHostelName] = useState("");
  const [hostelBlock, setHostelBlock] = useState("");
  const [roomNumber, setRoomNumber] = useState("");
  const [hostelAddress, setHostelAddress] = useState("");
  const [hostelNotes, setHostelNotes] = useState("");

  // PG Fields
  const [pgName, setPgName] = useState("");
  const [pgAddress, setPgAddress] = useState("");
  const [pgContact, setPgContact] = useState("");
  const [distanceFromCampus, setDistanceFromCampus] = useState("");
  const [pgNotes, setPgNotes] = useState("");

  // Day Scholar Fields
  const [residentialAddress, setResidentialAddress] = useState("");
  const [contactNumber, setContactNumber] = useState("");
  const [transportationType, setTransportationType] = useState<"College Bus" | "Own Vehicle" | "Other">("College Bus");
  const [routeNumber, setRouteNumber] = useState("");
  const [boardingPoint, setBoardingPoint] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [transportDescription, setTransportDescription] = useState("");
  const [dayScholarNotes, setDayScholarNotes] = useState("");

  // Inline Validation Errors
  const [errors, setErrors] = useState<Record<string, string>>({});

  const populateFields = (targetStudent: StudentMatch, apiData?: any) => {
    if (!targetStudent) return;
    const rawType = (apiData?.residence_type || targetStudent.accommodationType || "Hosteller") as string;
    const normType = rawType === "PG" ? "PG" : rawType.toLowerCase().includes("day") ? "Day Scholar" : "Hosteller";
    setResidenceType(normType);

    setHostelName(apiData?.hostel_name ?? targetStudent.hostelName ?? "");
    setHostelBlock(apiData?.hostel_block ?? targetStudent.hostelBlock ?? "");
    setRoomNumber(apiData?.room_number ?? targetStudent.roomNumber ?? "");
    setHostelAddress(apiData?.hostel_address ?? targetStudent.hostelAddress ?? "");
    setHostelNotes(apiData?.accommodation_notes ?? targetStudent.accommodationNotes ?? "");

    setPgName(apiData?.pg_name ?? targetStudent.pgName ?? "");
    setPgAddress(apiData?.pg_address ?? targetStudent.pgAddress ?? "");
    setPgContact(apiData?.pg_contact ?? targetStudent.pgContact ?? "");
    setDistanceFromCampus(apiData?.distance_from_campus ?? targetStudent.distanceFromCampus ?? "");
    setPgNotes(apiData?.accommodation_notes ?? targetStudent.accommodationNotes ?? "");

    setResidentialAddress(apiData?.residential_address ?? targetStudent.residentialAddress ?? "");
    setContactNumber(apiData?.contact_number ?? targetStudent.contactNumber ?? "");
    const trans = (apiData?.transportation_type || targetStudent.transportationType || "College Bus") as string;
    setTransportationType(trans === "Own Vehicle" ? "Own Vehicle" : trans === "Other" ? "Other" : "College Bus");
    setRouteNumber(apiData?.bus_route ?? targetStudent.routeNumber ?? "");
    setBoardingPoint(apiData?.bus_boarding_point ?? targetStudent.boardingPoint ?? "");
    setVehicleType(apiData?.vehicle_type ?? targetStudent.vehicleType ?? "");
    setVehicleNumber(apiData?.vehicle_number ?? targetStudent.vehicleNumber ?? "");
    setTransportDescription(apiData?.transport_description ?? targetStudent.transportDescription ?? "");
    setDayScholarNotes(apiData?.accommodation_notes ?? targetStudent.accommodationNotes ?? "");
  };

  const fetchBackendData = async (reg: string) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/students/accommodation/${encodeURIComponent(reg)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.history && Array.isArray(data.history)) {
          setHistoryList(data.history);
        }
        const ph = data.phone_number || data.contact_number || student?.phoneNumber || student?.contactNumber || "";
        setStudentPhone(ph);
        populateFields(student, data);
        return;
      }
    } catch (e) {
      // Backend unavailable or offline
    }
    const ph = student?.phoneNumber || student?.contactNumber || "";
    setStudentPhone(ph);
    populateFields(student);
  };

  useEffect(() => {
    setIsEditing(false);
    setErrors({});
    setApiError(null);
    setSaveSuccess(null);
    if (student) {
      fetchBackendData(student.registerNumber);
    }
  }, [selectedReg]);

  const handleStartEdit = () => {
    populateFields(student);
    setErrors({});
    setApiError(null);
    setSaveSuccess(null);
    setIsEditing(true);
  };

  const handleCancel = () => {
    populateFields(student);
    setErrors({});
    setApiError(null);
    setIsEditing(false);
  };

  const handleSave = async () => {
    const errs: Record<string, string> = {};

    if (residenceType === "Hosteller") {
      if (!hostelName.trim()) errs.hostelName = "Hostel name is required.";
      if (!roomNumber.trim()) errs.roomNumber = "Room number is required.";
    } else if (residenceType === "PG") {
      if (!pgName.trim()) errs.pgName = "PG name is required.";
      if (!pgAddress.trim()) errs.pgAddress = "Complete PG address is required.";
      if (!pgContact.trim()) {
        errs.pgContact = "Contact number is required.";
      } else if (!isValidPhoneNumber(pgContact)) {
        errs.pgContact = "Please enter a valid 10-digit contact number.";
      }
    } else if (residenceType === "Day Scholar") {
      if (!residentialAddress.trim()) errs.residentialAddress = "Complete residential address is required.";
      if (!contactNumber.trim()) {
        errs.contactNumber = "Contact number is required.";
      } else if (!isValidPhoneNumber(contactNumber)) {
        errs.contactNumber = "Please enter a valid 10-digit contact number.";
      }
      if (!transportationType) {
        errs.transportationType = "Transportation type is required.";
      } else if (transportationType === "College Bus") {
        if (!routeNumber.trim()) errs.routeNumber = "Bus route number is required.";
        if (!boardingPoint.trim()) errs.boardingPoint = "Boarding point is required.";
      } else if (transportationType === "Own Vehicle") {
        if (!vehicleType.trim()) errs.vehicleType = "Vehicle type is required.";
      } else if (transportationType === "Other") {
        if (!transportDescription.trim()) errs.transportDescription = "Description of travel mode is required.";
      }
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setErrors({});
    setIsSaving(true);
    setApiError(null);

    const updaterName = roleMeta["welfare"]?.name || "Dr. R. Karthik";
    const todayFormatted = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
    const nowStr = new Date().toLocaleString();

    const payload = {
      residence_type: residenceType,
      hostel_name: residenceType === "Hosteller" ? hostelName.trim() : null,
      hostel_block: residenceType === "Hosteller" ? (hostelBlock.trim() || null) : null,
      room_number: residenceType === "Hosteller" ? roomNumber.trim() : null,
      hostel_address: residenceType === "Hosteller" ? (hostelAddress.trim() || null) : null,
      pg_name: residenceType === "PG" ? pgName.trim() : null,
      pg_address: residenceType === "PG" ? pgAddress.trim() : null,
      pg_contact: residenceType === "PG" ? pgContact.trim() : null,
      distance_from_campus: residenceType === "PG" ? (distanceFromCampus.trim() || null) : null,
      residential_address: residenceType === "Day Scholar" ? residentialAddress.trim() : null,
      contact_number: residenceType === "Day Scholar" ? contactNumber.trim() : null,
      transportation_type: residenceType === "Day Scholar" ? transportationType : null,
      bus_route: residenceType === "Day Scholar" && transportationType === "College Bus" ? routeNumber.trim() : null,
      bus_boarding_point: residenceType === "Day Scholar" && transportationType === "College Bus" ? boardingPoint.trim() : null,
      vehicle_type: residenceType === "Day Scholar" && transportationType === "Own Vehicle" ? vehicleType.trim() : null,
      vehicle_number: residenceType === "Day Scholar" && transportationType === "Own Vehicle" ? vehicleNumber.trim() : null,
      transport_description: residenceType === "Day Scholar" && transportationType === "Other" ? transportDescription.trim() : null,
      notes: (residenceType === "PG" ? pgNotes.trim() : residenceType === "Day Scholar" ? dayScholarNotes.trim() : hostelNotes.trim()) || null,
      effective_date: todayFormatted,
      updated_by: updaterName,
    };

    let updatedBackendHistory: AccommodationHistoryItem[] | null = null;
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/students/accommodation/${encodeURIComponent(student.registerNumber)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.history && Array.isArray(data.history)) {
          updatedBackendHistory = data.history;
        }
      } else {
        const errJson = await res.json().catch(() => null);
        if (errJson?.detail) {
          setApiError(errJson.detail);
          setIsSaving(false);
          return;
        }
      }
    } catch (e) {
      // offline/fallback
    }

    const updatedStudent: StudentMatch = {
      ...student,
      accommodationType: residenceType,
      hostelName: residenceType === "Hosteller" ? hostelName.trim() : undefined,
      hostelBlock: residenceType === "Hosteller" ? (hostelBlock.trim() || undefined) : undefined,
      roomNumber: residenceType === "Hosteller" ? roomNumber.trim() : undefined,
      hostelAddress: residenceType === "Hosteller" ? (hostelAddress.trim() || undefined) : undefined,
      pgName: residenceType === "PG" ? pgName.trim() : undefined,
      pgAddress: residenceType === "PG" ? pgAddress.trim() : undefined,
      pgContact: residenceType === "PG" ? pgContact.trim() : undefined,
      distanceFromCampus: residenceType === "PG" ? (distanceFromCampus.trim() || undefined) : undefined,
      residentialAddress: residenceType === "Day Scholar" ? residentialAddress.trim() : undefined,
      contactNumber: residenceType === "Day Scholar" ? contactNumber.trim() : undefined,
      transportationType: residenceType === "Day Scholar" ? transportationType : undefined,
      routeNumber: (residenceType === "Day Scholar" && transportationType === "College Bus") ? routeNumber.trim() : undefined,
      boardingPoint: (residenceType === "Day Scholar" && transportationType === "College Bus") ? boardingPoint.trim() : undefined,
      vehicleType: (residenceType === "Day Scholar" && transportationType === "Own Vehicle") ? vehicleType.trim() : undefined,
      vehicleNumber: (residenceType === "Day Scholar" && transportationType === "Own Vehicle") ? vehicleNumber.trim() : undefined,
      transportDescription: (residenceType === "Day Scholar" && transportationType === "Other") ? transportDescription.trim() : undefined,
      accommodationNotes: (residenceType === "PG" ? pgNotes.trim() : residenceType === "Day Scholar" ? dayScholarNotes.trim() : hostelNotes.trim()) || undefined,
      residenceUpdatedAt: nowStr,
      residenceUpdatedBy: updaterName,
    };

    const changes: { field: string; oldVal: string; newVal: string }[] = [];
    const checkAccDiff = (field: string, oldV?: string, newV?: string) => {
      if ((oldV || "") !== (newV || "")) {
        changes.push({ field, oldVal: oldV || "(empty)", newVal: newV || "(empty)" });
      }
    };
    checkAccDiff("Residence Type", student.accommodationType, residenceType);
    if (residenceType === "Hosteller") {
      checkAccDiff("Hostel Name", student.hostelName, updatedStudent.hostelName);
      checkAccDiff("Room Number", student.roomNumber, updatedStudent.roomNumber);
    } else if (residenceType === "PG") {
      checkAccDiff("PG Name", student.pgName, updatedStudent.pgName);
      checkAccDiff("PG Contact", student.pgContact, updatedStudent.pgContact);
    } else {
      checkAccDiff("Transportation Type", student.transportationType, updatedStudent.transportationType);
      checkAccDiff("Residential Address", student.residentialAddress, updatedStudent.residentialAddress);
    }
    const actionDetailsLine =
      student.accommodationType !== residenceType
        ? `Changed residence (${student.accommodationType} → ${residenceType}) for ${updatedStudent.name} (${updatedStudent.registerNumber})`
        : `Updated ${residenceType} accommodation details for ${updatedStudent.name} (${updatedStudent.registerNumber})`;
    const enteredComment = updatedStudent.accommodationNotes || `Updated ${residenceType} residence details.`;

    if (onUpdateStudent) {
      onUpdateStudent(updatedStudent, {
        actionDetails: actionDetailsLine,
        comments: enteredComment,
        changes,
      });
    }

    if (updatedBackendHistory) {
      setHistoryList(updatedBackendHistory);
    } else {
      const mockHist: AccommodationHistoryItem = {
        id: Date.now(),
        register_number: student.registerNumber,
        previous_residence_type: student.accommodationType,
        previous_details: {
          hostelName: student.hostelName,
          roomNumber: student.roomNumber,
          pgName: student.pgName,
          residentialAddress: student.residentialAddress,
        },
        new_residence_type: residenceType,
        new_details: payload,
        effective_date: todayFormatted,
        updated_by: updaterName,
        updated_timestamp: new Date().toISOString(),
      };
      setHistoryList(prev => [mockHist, ...prev]);
    }

    setIsSaving(false);
    setIsEditing(false);
    setSaveSuccess(`Accommodation details for ${student.name} (${student.registerNumber}) updated to ${residenceType}.`);
  };

  if (!student) {
    return (
      <>
        <TopBar title="Accommodation Details" subtitle="Update student residence information" back={back} />
        <div className="page-content">
          <div className="empty-state">
            <Users size={32} />
            <strong>{students.length === 0 ? "No students enrolled yet" : "No student selected"}</strong>
            <span>{students.length === 0 ? "Add or bulk-import students first to manage accommodation details." : "Select a student above to view or update accommodation details."}</span>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar title="Accommodation Details" subtitle="Update student residence information" back={back} />
      <div className="page-content">
        {/* Searchable Student Selector */}
        <section className="student-selector-panel" ref={searchContainerRef}>
          <div className="field">
            <span>Select Student</span>
            <div
              className={`searchable-student-trigger ${isSearchOpen ? "open" : ""} ${isEditing ? "disabled" : ""}`}
              onClick={() => {
                if (!isEditing) {
                  setIsSearchOpen(prev => !prev);
                }
              }}
              tabIndex={0}
              role="button"
              aria-expanded={isSearchOpen}
              aria-label="Select Student"
            >
              <div className="trigger-student-info">
                <strong>{student.name}</strong>
                <span className="trigger-reg">({student.registerNumber})</span>
                <span className="trigger-dept">— {student.department}</span>
              </div>
              <ChevronRight
                size={16}
                className={`trigger-arrow ${isSearchOpen ? "rotated" : ""}`}
              />
            </div>

            {isSearchOpen && (
              <div className="searchable-student-dropdown">
                <div className="searchable-input-wrapper">
                  <Search size={15} className="search-icon" />
                  <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search by student name or register number..."
                    className="searchable-search-input"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="search-clear-btn"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="searchable-results-list">
                  {isSearching && (
                    <div className="search-loading">
                      <span>Searching PostgreSQL database...</span>
                    </div>
                  )}

                  {!isSearching && displayedResults.length === 0 && (
                    <div className="search-no-results">
                      <span>No matching student found.</span>
                    </div>
                  )}

                  {displayedResults.map(s => {
                    const isSelected = s.registerNumber === selectedReg;
                    return (
                      <div
                        key={s.registerNumber}
                        className={`searchable-item ${isSelected ? "selected" : ""}`}
                        onClick={() => handleSelectStudent(s)}
                      >
                        <div className="searchable-item-primary">
                          <span className="searchable-name">{s.name}</span>
                          <span className="searchable-reg">{s.registerNumber}</span>
                        </div>
                        <div className="searchable-item-dept">{s.department}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {saveSuccess && (
          <div className="accommodation-toast success">
            <Check size={18} />
            <span>{saveSuccess}</span>
            <button type="button" onClick={() => setSaveSuccess(null)} className="toast-dismiss">
              <X size={15} />
            </button>
          </div>
        )}

        {apiError && (
          <div className="accommodation-toast error">
            <AlertTriangle size={18} />
            <span>{apiError}</span>
            <button type="button" onClick={() => setApiError(null)} className="toast-dismiss">
              <X size={15} />
            </button>
          </div>
        )}

        {/* SECTION A: STUDENT DETAILS (READ-ONLY) */}
        <section className="card accommodation-section-card">
          <div className="card-header-row">
            <div>
              <span className="card-kicker">SECTION A</span>
              <h2 className="card-heading">STUDENT DETAILS</h2>
            </div>
            <span className="read-only-pill">Read-only academic record</span>
          </div>

          <div className="read-only-grid">
            <div className="data-item">
              <span className="data-label">Student Name</span>
              <strong className="data-value">{student.name}</strong>
            </div>
            <div className="data-item">
              <span className="data-label">Register Number</span>
              <strong className="data-value">{student.registerNumber}</strong>
            </div>
            <div className="data-item">
              <span className="data-label">Phone Number</span>
              <strong className="data-value">
                {studentPhone || student?.phoneNumber || student?.contactNumber || "Not Available"}
              </strong>
            </div>
            <div className="data-item">
              <span className="data-label">Department</span>
              <strong className="data-value">{student.department}</strong>
            </div>
          </div>
        </section>

        {/* SECTION B: RESIDENCE INFORMATION */}
        <section className="card accommodation-section-card" style={{ marginTop: 16 }}>
          <div className="card-header-row">
            <div>
              <span className="card-kicker">SECTION B</span>
              <h2 className="card-heading">RESIDENCE INFORMATION</h2>
            </div>
            {!isEditing && (
              <button
                type="button"
                className="edit-residence-btn"
                onClick={handleStartEdit}
                aria-label="Edit residence information"
              >
                <Pencil size={14} />
                <span>Edit</span>
              </button>
            )}
          </div>

          {!isEditing ? (
            /* READ-ONLY RESIDENCE VIEW */
            <div className="residence-readonly-view">
              <div className="current-residence-bar">
                <span className="current-residence-label">Current Residence</span>
                <Status tone={student.accommodationType === "Hosteller" ? "green" : student.accommodationType === "PG" ? "purple" : "blue"}>
                  {student.accommodationType}
                </Status>
              </div>

              <div className="residence-details-list">
                {student.accommodationType === "Hosteller" && (
                  <>
                    <div className="residence-detail-row">
                      <span>Hostel Name</span>
                      <strong>{student.hostelName || "Bharathi Hostel"}</strong>
                    </div>
                    {student.hostelBlock && (
                      <div className="residence-detail-row">
                        <span>Hostel Block</span>
                        <strong>{student.hostelBlock}</strong>
                      </div>
                    )}
                    <div className="residence-detail-row">
                      <span>Room Number</span>
                      <strong>{student.roomNumber || "B-204"}</strong>
                    </div>
                    {student.hostelAddress && (
                      <div className="residence-detail-row multiline">
                        <span>Hostel Address</span>
                        <strong>{student.hostelAddress}</strong>
                      </div>
                    )}
                    {student.accommodationNotes && (
                      <div className="residence-detail-row multiline">
                        <span>Comments / Notes</span>
                        <strong>{student.accommodationNotes}</strong>
                      </div>
                    )}
                  </>
                )}

                {student.accommodationType === "PG" && (
                  <>
                    <div className="residence-detail-row">
                      <span>PG Name</span>
                      <strong>{student.pgName || "Not specified"}</strong>
                    </div>
                    <div className="residence-detail-row multiline">
                      <span>Complete PG Address</span>
                      <strong>{student.pgAddress || "Not specified"}</strong>
                    </div>
                    <div className="residence-detail-row">
                      <span>Contact Number</span>
                      <strong>{student.pgContact || "Not specified"}</strong>
                    </div>
                    {student.distanceFromCampus && (
                      <div className="residence-detail-row">
                        <span>Distance from Campus</span>
                        <strong>{student.distanceFromCampus}</strong>
                      </div>
                    )}
                    {student.accommodationNotes && (
                      <div className="residence-detail-row multiline">
                        <span>Additional Notes</span>
                        <strong>{student.accommodationNotes}</strong>
                      </div>
                    )}
                  </>
                )}

                {student.accommodationType === "Day Scholar" && (
                  <>
                    <div className="residence-detail-row multiline">
                      <span>Complete Residential Address</span>
                      <strong>{student.residentialAddress || "Trichy City"}</strong>
                    </div>
                    <div className="residence-detail-row">
                      <span>Contact Number</span>
                      <strong>{student.contactNumber || "+91 98765 00000"}</strong>
                    </div>
                    <div className="residence-detail-row">
                      <span>Transportation Type</span>
                      <strong>{student.transportationType || student.transport || "College Bus"}</strong>
                    </div>
                    {(student.transportationType === "College Bus" || (!student.transportationType && student.transport === "College Bus")) && (
                      <>
                        <div className="residence-detail-row">
                          <span>Bus Route Number</span>
                          <strong>{student.routeNumber || "Route 12"}</strong>
                        </div>
                        <div className="residence-detail-row">
                          <span>Boarding Point</span>
                          <strong>{student.boardingPoint || "Central Bus Stand"}</strong>
                        </div>
                      </>
                    )}
                    {student.transportationType === "Own Vehicle" && (
                      <>
                        <div className="residence-detail-row">
                          <span>Vehicle Type</span>
                          <strong>{student.vehicleType || "Two-Wheeler"}</strong>
                        </div>
                      </>
                    )}
                    {student.transportationType === "Other" && (
                      <div className="residence-detail-row">
                        <span>Description of Travel Mode</span>
                        <strong>{student.transportDescription || "Walking / Public transit"}</strong>
                      </div>
                    )}
                    {student.accommodationNotes && (
                      <div className="residence-detail-row multiline">
                        <span>Additional Notes</span>
                        <strong>{student.accommodationNotes}</strong>
                      </div>
                    )}
                  </>
                )}
              </div>

              {(student.residenceUpdatedAt || student.residenceUpdatedBy) && (
                <div className="residence-meta-footer">
                  <Clock3 size={13} />
                  <span>
                    Last updated {student.residenceUpdatedAt ? `on ${student.residenceUpdatedAt}` : ""} {student.residenceUpdatedBy ? `by ${student.residenceUpdatedBy}` : ""}
                  </span>
                </div>
              )}
            </div>
          ) : (
            /* RESIDENCE UPDATE FORM */
            <div className="residence-edit-form">
              <div className="edit-form-notice">
                <span>Select new residence type and enter required details below.</span>
              </div>

              {/* Residence Type Selection */}
              <div className="field">
                <span className="field-title">Residence Type *</span>
                <div className="residence-type-selector">
                  {(["Hosteller", "PG", "Day Scholar"] as const).map(type => (
                    <button
                      key={type}
                      type="button"
                      className={`residence-type-option ${residenceType === type ? "selected" : ""}`}
                      onClick={() => {
                        setResidenceType(type);
                        setErrors({});
                      }}
                    >
                      <span className="residence-radio-indicator">
                        {residenceType === type && <span className="residence-radio-dot" />}
                      </span>
                      <span className="residence-type-title">{type}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* CASE 1: HOSTELLER FIELDS */}
              {residenceType === "Hosteller" && (
                <div className="residence-fields-group">
                  <label className="field">
                    <span>Hostel Name *</span>
                    <input
                      type="text"
                      value={hostelName}
                      onChange={e => {
                        setHostelName(e.target.value);
                        if (e.target.value.trim()) setErrors(prev => ({ ...prev, hostelName: "" }));
                      }}
                      placeholder="e.g. Bharathi Hostel, Cauvery Hostel"
                    />
                    {errors.hostelName && <small className="field-error">{errors.hostelName}</small>}
                  </label>

                  <label className="field">
                    <span>Hostel Block (Optional)</span>
                    <input
                      type="text"
                      value={hostelBlock}
                      onChange={e => setHostelBlock(e.target.value)}
                      placeholder="e.g. Block A, East Wing"
                    />
                  </label>

                  <label className="field">
                    <span>Room Number *</span>
                    <input
                      type="text"
                      value={roomNumber}
                      onChange={e => {
                        setRoomNumber(e.target.value);
                        if (e.target.value.trim()) setErrors(prev => ({ ...prev, roomNumber: "" }));
                      }}
                      placeholder="e.g. B-204"
                    />
                    {errors.roomNumber && <small className="field-error">{errors.roomNumber}</small>}
                  </label>

                  <label className="field">
                    <span>Hostel Address (Optional)</span>
                    <textarea
                      rows={2}
                      value={hostelAddress}
                      onChange={e => setHostelAddress(e.target.value)}
                      placeholder="Enter hostel campus location or full address"
                    />
                  </label>

                  <label className="field">
                    <span>{tr("Comments / Reason", "கருத்துகள் / காரணம்")}</span>
                    <VoiceCommentField
                      fieldId="warden-hostel-notes"
                      rows={2}
                      value={hostelNotes}
                      onChangeValue={setHostelNotes}
                      placeholder={tr("Reason or remarks for hostel allocation or change...", "விடுதி ஒதுக்கீடு அல்லது மாற்றத்திற்கான கருத்து / காரணம்...")}
                    />
                  </label>
                </div>
              )}

              {/* CASE 2: PG FIELDS */}
              {residenceType === "PG" && (
                <div className="residence-fields-group">
                  <label className="field">
                    <span>PG Name *</span>
                    <input
                      type="text"
                      value={pgName}
                      onChange={e => {
                        setPgName(e.target.value);
                        if (e.target.value.trim()) setErrors(prev => ({ ...prev, pgName: "" }));
                      }}
                      placeholder="e.g. Sri Sai Deluxe PG for Men / Women"
                    />
                    {errors.pgName && <small className="field-error">{errors.pgName}</small>}
                  </label>

                  <label className="field">
                    <span>Complete PG Address *</span>
                    <textarea
                      rows={3}
                      value={pgAddress}
                      onChange={e => {
                        setPgAddress(e.target.value);
                        if (e.target.value.trim()) setErrors(prev => ({ ...prev, pgAddress: "" }));
                      }}
                      placeholder="Enter full postal address, street, landmark, pincode..."
                    />
                    {errors.pgAddress && <small className="field-error">{errors.pgAddress}</small>}
                  </label>

                  <label className="field">
                    <span>Contact Number *</span>
                    <input
                      type="tel"
                      value={pgContact}
                      onChange={e => {
                        setPgContact(e.target.value);
                        if (e.target.value.trim()) setErrors(prev => ({ ...prev, pgContact: "" }));
                      }}
                      placeholder="e.g. 9876543210 or +91 98765 43210"
                    />
                    {errors.pgContact && <small className="field-error">{errors.pgContact}</small>}
                  </label>

                  <label className="field">
                    <span>Distance from Campus (Optional)</span>
                    <input
                      type="text"
                      value={distanceFromCampus}
                      onChange={e => setDistanceFromCampus(e.target.value)}
                      placeholder="e.g. 1.2 km or 500 m"
                    />
                  </label>

                  <label className="field">
                    <span>{tr("Comments / Reason (Optional)", "கருத்துகள் / காரணம் (விருப்பம்)")}</span>
                    <VoiceCommentField
                      fieldId="warden-pg-notes"
                      rows={2}
                      value={pgNotes}
                      onChangeValue={setPgNotes}
                      placeholder={tr("Any relevant warden remarks or reason for change...", "விடுதி காப்பாளர் கருத்துகள் அல்லது மாற்றத்திற்கான காரணம்...")}
                    />
                  </label>
                </div>
              )}

              {/* CASE 3: DAY SCHOLAR FIELDS */}
              {residenceType === "Day Scholar" && (
                <div className="residence-fields-group">
                  <label className="field">
                    <span>Complete Residential Address *</span>
                    <textarea
                      rows={3}
                      value={residentialAddress}
                      onChange={e => {
                        setResidentialAddress(e.target.value);
                        if (e.target.value.trim()) setErrors(prev => ({ ...prev, residentialAddress: "" }));
                      }}
                      placeholder="Enter student's permanent or home address with pincode..."
                    />
                    {errors.residentialAddress && <small className="field-error">{errors.residentialAddress}</small>}
                  </label>

                  <label className="field">
                    <span>Contact Number *</span>
                    <input
                      type="tel"
                      value={contactNumber}
                      onChange={e => {
                        setContactNumber(e.target.value);
                        if (e.target.value.trim()) setErrors(prev => ({ ...prev, contactNumber: "" }));
                      }}
                      placeholder="e.g. 9876543210 or +91 98765 43210"
                    />
                    {errors.contactNumber && <small className="field-error">{errors.contactNumber}</small>}
                  </label>

                  <label className="field">
                    <span>Transportation Type *</span>
                    <select
                      value={transportationType}
                      onChange={e => {
                        setTransportationType(e.target.value as "College Bus" | "Own Vehicle" | "Other");
                        setErrors(prev => ({
                          ...prev,
                          transportationType: "",
                          routeNumber: "",
                          boardingPoint: "",
                          vehicleType: "",
                          vehicleNumber: "",
                          transportDescription: "",
                        }));
                      }}
                    >
                      <option value="College Bus">College Bus</option>
                      <option value="Own Vehicle">Own Vehicle</option>
                      <option value="Other">Other</option>
                    </select>
                    {errors.transportationType && <small className="field-error">{errors.transportationType}</small>}
                  </label>

                  {/* Conditional Transport Fields */}
                  {transportationType === "College Bus" && (
                    <>
                      <label className="field">
                        <span>Bus Route Number *</span>
                        <input
                          type="text"
                          value={routeNumber}
                          onChange={e => {
                            setRouteNumber(e.target.value);
                            if (e.target.value.trim()) setErrors(prev => ({ ...prev, routeNumber: "" }));
                          }}
                          placeholder="e.g. Route 14 or Bus #8"
                        />
                        {errors.routeNumber && <small className="field-error">{errors.routeNumber}</small>}
                      </label>

                      <label className="field">
                        <span>Boarding Point *</span>
                        <input
                          type="text"
                          value={boardingPoint}
                          onChange={e => {
                            setBoardingPoint(e.target.value);
                            if (e.target.value.trim()) setErrors(prev => ({ ...prev, boardingPoint: "" }));
                          }}
                          placeholder="e.g. Trichy Junction or Thillai Nagar"
                        />
                        {errors.boardingPoint && <small className="field-error">{errors.boardingPoint}</small>}
                      </label>
                    </>
                  )}

                  {transportationType === "Own Vehicle" && (
                    <>
                      <label className="field">
                        <span>Vehicle Type *</span>
                        <input
                          type="text"
                          value={vehicleType}
                          onChange={e => {
                            setVehicleType(e.target.value);
                            if (e.target.value.trim()) setErrors(prev => ({ ...prev, vehicleType: "" }));
                          }}
                          placeholder="e.g. Two-Wheeler (Motorcycle / Scooter) or Four-Wheeler"
                        />
                        {errors.vehicleType && <small className="field-error">{errors.vehicleType}</small>}
                      </label>
                    </>
                  )}

                  {transportationType === "Other" && (
                    <label className="field">
                      <span>Description of Travel Mode *</span>
                      <input
                        type="text"
                        value={transportDescription}
                        onChange={e => {
                          setTransportDescription(e.target.value);
                          if (e.target.value.trim()) setErrors(prev => ({ ...prev, transportDescription: "" }));
                        }}
                        placeholder="e.g. Walking, City Bus, Bicycle, Auto"
                      />
                      {errors.transportDescription && <small className="field-error">{errors.transportDescription}</small>}
                    </label>
                  )}

                  <label className="field">
                    <span>{tr("Comments / Reason (Optional)", "கருத்துகள் / காரணம் (விருப்பம்)")}</span>
                    <VoiceCommentField
                      fieldId="warden-dayscholar-notes"
                      rows={2}
                      value={dayScholarNotes}
                      onChangeValue={setDayScholarNotes}
                      placeholder={tr("Reason or notes for day scholar residence details...", "தினசரி மாணவர் இருப்பிட விவரங்களுக்கான கருத்து / காரணம்...")}
                    />
                  </label>
                </div>
              )}

              {/* Form Action Buttons */}
              <div className="residence-form-actions">
                <Button variant="secondary" onClick={handleCancel} disabled={isSaving}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={handleSave} disabled={isSaving}>
                  {isSaving ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* ACCOMMODATION HISTORY (AUDIT TRAIL) */}
        {historyList.length > 0 && (
          <section className="card accommodation-section-card" style={{ marginTop: 16 }}>
            <div className="card-header-row">
              <div>
                <span className="card-kicker">AUDIT TRAIL</span>
                <h2 className="card-heading">ACCOMMODATION CHANGE HISTORY</h2>
              </div>
            </div>
            <div className="history-timeline-list">
              {historyList.map(item => (
                <div key={item.id} className="history-timeline-item">
                  <div className="history-item-top">
                    <span className="history-transition">
                      <span className="prev-type">{item.previous_residence_type || "Hosteller"}</span>
                      <ChevronRight size={14} />
                      <span className="new-type">{item.new_residence_type}</span>
                    </span>
                    <span className="history-date">{item.effective_date}</span>
                  </div>
                  <div className="history-item-meta">
                    <span>Updated by {item.updated_by}</span>
                  </div>
                  {item.new_details && (
                    <div className="history-item-details">
                      {item.new_residence_type === "PG" && item.new_details.pg_name && (
                        <div>PG: {item.new_details.pg_name} {item.new_details.pg_contact ? `(${item.new_details.pg_contact})` : ""}</div>
                      )}
                      {item.new_residence_type === "Hosteller" && item.new_details.hostel_name && (
                        <div>Hostel: {item.new_details.hostel_name} - Room {item.new_details.room_number || "N/A"}</div>
                      )}
                      {item.new_residence_type === "Day Scholar" && (
                        <div>Transport: {item.new_details.transportation_type || "Day Scholar"}</div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function Profile({ role, session, back, onLogout }: { role: Role; session: StoredSession | null; back: () => void; onLogout: () => void | Promise<void> }) {
  const { isTamil, tr } = useLanguage();
  const [loggingOut, setLoggingOut] = useState(false);
  const meta = roleMeta[role];
  const displayName = session?.fullName || meta.name;
  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .map(w => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || meta.initials;
  const triggerLogout = () => {
    if (loggingOut) return;
    setLoggingOut(true);
    Promise.resolve(onLogout()).finally(() => {
      setLoggingOut(false);
    });
  };
  return <>
    <TopBar title={tr("Profile", "சுயவிவரம்")} subtitle={tr("Account & access tools", "கணக்கு & அணுகல் கருவிகள்")} back={back} />
    <div className="page-content">
      <div className="profile-institution-banner">
        <div className="inst-banner-logo">
          <img src="/srm-logo.png" alt="SRM Institute of Science and Technology" />
        </div>
        <div className="inst-banner-copy">
          <span className="overline">{tr("AFFILIATED INSTITUTION", "இணைக்கப்பட்ட நிறுவனம்")}</span>
          <strong>{tr("SRM GROUP OF INSTITUTIONS", "எஸ்.ஆர்.எம் கல்வி நிறுவனக் குழுமம்")}</strong>
          <small>{tr("TRICHY", "திருச்சி")}</small>
        </div>
      </div>
      <section className="profile-card"><div className="profile-avatar large">{initials}</div><h1>{displayName}</h1><p>{translateRoleLabel(isTamil, role, meta.label)}</p><Status tone="green">{tr("Active session", "செயலில் உள்ள அமர்வு")}</Status></section>
      {session?.email && role !== "security" && role !== "supervisor" && <div className="profile-detail-row"><span>{tr("Mail ID", "மின்னஞ்சல்")}</span><strong>{session.email}</strong></div>}
      {(role === "security" || role === "warden" || role === "staff") && <div className="profile-detail-row"><span>{tr("Phone Number", "தொலைபேசி எண்")}</span><strong>{session?.phoneNumber || meta.phoneNumber}</strong></div>}
      {role === "supervisor" && <div className="profile-detail-row"><span>{tr("Phone Number", "தொலைபேசி எண்")}</span><strong>{session?.phoneNumber || meta.phoneNumber}</strong></div>}
      {(role === "students" || role === "welfare" || role === "admin" || role === "cso" || role === "manager" || role === "access-supervisor") && <div className="profile-detail-row"><span>Phone Number</span><strong>{session?.phoneNumber || meta.phoneNumber}</strong></div>}
      <Button variant="danger" onClick={triggerLogout} disabled={loggingOut} icon={<LogOut size={17} />}>{loggingOut ? tr("Logging out...", "வெளியேறுகிறது...") : tr("Log out", "வெளியேறு")}</Button>
    </div>
  </>;
}

function UnauthorizedNotifiedScreen({ go }: { go: (screen: Screen) => void }) {
  const { tr } = useLanguage();
  return (
    <div className="success-page">
      <div className="success-symbol warning-symbol">
        <ShieldAlert size={38} />
      </div>
      <Status tone="amber">{tr("CSO NOTIFIED", "CSO-க்குத் தெரிவிக்கப்பட்டது")}</Status>
      <h1>{tr("Unauthorized Event Recorded", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது")}</h1>
      <p>{tr("Chief Security Officer (CSO) has been notified.", "தலைமைப் பாதுகாப்பு அதிகாரிக்கு (CSO) தகவல் அனுப்பப்பட்டது.")}</p>
      <Button onClick={() => go("scan")}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button>
      <Button variant="secondary" onClick={() => go("home")}>{tr("Return home", "முகப்புக்குத் திரும்பு")}</Button>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<StoredSession | null>(() => getInitialLocalSession());
  const [role, setRole] = useState<Role>(() => getInitialLocalSession()?.role || "security");
  const [screen, setScreen] = useState<Screen>(() => (getInitialLocalSession() ? "home" : "login"));
  const [loginNotice, setLoginNotice] = useState("");

  useEffect(() => {
    let active = true;
    getStoredSession().then(async saved => {
      if (!active || !saved || !saved.role) return;
      if (!saved.token) {
        await clearSession();
        if (!active) return;
        setSession(null);
        setStack([]);
        setLoginNotice("Your session expired. Please sign in again.");
        setScreen("login");
        return;
      }
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/auth/me`, {
          headers: { Authorization: `Bearer ${saved.token}` },
        });
        if (!active) return;
        if (res.status === 401) {
          await clearSession();
          if (!active) return;
          setSession(null);
          setStack([]);
          setLoginNotice("Your session expired or was signed out. Please sign in again.");
          setScreen("login");
          return;
        }
        if (res.ok) {
          const meData = await res.json().catch(() => null);
          if (meData && active) {
            const hydrated: StoredSession = {
              ...saved,
              fullName: meData.full_name || saved.fullName,
              email: meData.email || saved.email,
              phoneNumber: meData.phone || saved.phoneNumber,
              institutionId: meData.institution_id ?? saved.institutionId ?? null,
              institutionName:
                typeof meData.institution_id === "number"
                  ? institutionNameFromId(meData.institution_id)
                  : saved.institutionName,
            };
            await saveSession(hydrated);
            if (!active) return;
            setSession(hydrated);
            setRole(hydrated.role);
            setScreen(prev => (prev === "login" ? "home" : prev));
            return;
          }
        }
      } catch {
        // Keep session if backend is temporarily unreachable
      }
      setSession(prev => prev || saved);
      setRole(saved.role);
      setScreen(prev => (prev === "login" ? "home" : prev));
    });
    return () => { active = false; };
  }, []);
  const [identityCase, setIdentityCase] = useState<IdentityCase>("student");
  const [verificationMethod, setVerificationMethod] = useState<VerificationMethod>("face");
  const [matchedStudent, setMatchedStudent] = useState<StudentMatch>(EMPTY_STUDENT_MATCH);
  const [scanAttempts, setScanAttempts] = useState(0);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [biometricScores, setBiometricScores] = useState<Record<string, number> | null>(null);
  const [lowMatchCandidate, setLowMatchCandidate] = useState<LowMatchScanCandidate | null>(null);
  const [liveLocations, setLiveLocations] = useState<CampusLocationItem[]>([]);

  useEffect(() => {
    let active = true;
    if (!session?.token) {
      setLiveLocations([]);
      return;
    }
    fetchScopedLocations(session.token, true)
      .then(items => {
        if (active) setLiveLocations(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session?.token]);

  // Dynamic students list with persistence
  const [studentsList, setStudentsList] = useState<StudentMatch[]>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_students");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return studentMatches;
  });

  useEffect(() => {
    if (role === "cso") return;
    let active = true;
    const token = localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    fetch(`${API_BASE_URL}/api/v1/students/?limit=500`, { headers })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!active || !Array.isArray(data)) return;
        const dbMapped: StudentMatch[] = data.map((item: any) => {
          const nextAccomm = normalizeAccommodationType(item.residence_type);
          const nextTransport: StudentMatch["transportationType"] =
            nextAccomm !== "Day Scholar"
              ? undefined
              : (item.transportation_type as StudentMatch["transportationType"]) ||
                (item.vehicle_number ? "Own Vehicle" : item.bus_route || item.bus_boarding_point ? "College Bus" : undefined);
          return {
          initials:
            item.initials ||
            (item.name
              ? item.name
                  .split(" ")
                  .map((w: string) => w[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()
              : "ST"),
          name: item.name,
          registerNumber: item.register_number,
          dateOfBirth: item.date_of_birth || "",
          department: item.department,
          year: item.year_roman || "",
          batch: item.batch || "",
      institute: institutionNameFromId(item.institution_id),
          similarity: 100,
          accommodationType: nextAccomm,
          hostelName: nextAccomm === "Hosteller" ? (item.hostel_name || undefined) : undefined,
          roomNumber: nextAccomm === "Hosteller" ? (item.room_number || undefined) : undefined,
          transportationType: nextTransport,
          transport: nextTransport === "College Bus" || nextTransport === "Own Vehicle" ? nextTransport : undefined,
          routeNumber: nextAccomm === "Day Scholar" ? (item.bus_route || undefined) : undefined,
          boardingPoint: nextAccomm === "Day Scholar" ? (item.bus_boarding_point || undefined) : undefined,
          vehicleNumber: nextAccomm === "Day Scholar" ? (item.vehicle_number || undefined) : undefined,
          residentialAddress: nextAccomm === "Day Scholar" ? (item.residential_address || undefined) : undefined,
          residentialLocation: nextAccomm === "Day Scholar" ? (item.residential_address || item.local_address || undefined) : undefined,
          photo: item.photo_url,
          phoneNumber: item.phone_number || item.contact_number,
          contactNumber: item.contact_number,
          localAddress: item.local_address,
          permanentAddress: item.permanent_address,
        };
        });
        dbMapped.forEach(s => {
          const idx = studentMatches.findIndex(
            existing => existing.registerNumber.toUpperCase() === s.registerNumber.toUpperCase(),
          );
          if (idx === -1) {
            studentMatches.unshift(s);
          } else {
            studentMatches[idx] = { ...studentMatches[idx], ...s, photo: s.photo || studentMatches[idx].photo };
          }
        });
        setStudentsList(prev => {
          const map = new Map<string, StudentMatch>();
          prev.forEach(s => map.set(s.registerNumber.toUpperCase(), s));
          dbMapped.forEach(s => {
            const key = s.registerNumber.toUpperCase();
            const existing = map.get(key);
            map.set(key, existing ? { ...existing, ...s, photo: s.photo || existing.photo } : s);
          });
          const merged = Array.from(map.values());
          try {
            localStorage.setItem("campus_secure_students", JSON.stringify(merged));
          } catch (e) {}
          return merged;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Audit logs state with persistence (normalizing any legacy stored entries)
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_audit_logs");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((item: any) => ({
            id: item.id || `AUD-${Date.now()}`,
            timestamp: item.timestamp || new Date().toISOString().replace("T", " ").slice(0, 19),
            dateTime: item.dateTime || new Date().toISOString(),
            editedBy: item.editedBy || item.actor || item.userName || "System",
            editorRole: ((item.editorRole || item.actorRole) === "Admin" ? "Super admin" : (item.editorRole || item.actorRole)) || (item.module === "Student Welfare" ? "Student Welfare" : "Super admin"),
            action: item.action === "UPDATE_ACCOMMODATION" ? "Accommodation Updated" : item.action || "Student Details Updated",
            institution: item.institution ? normalizeInstitutionName(item.institution) : DEFAULT_INSTITUTION,
            block: item.block,
            actionDetails:
              item.actionDetails ||
              item.details ||
              (item.target && item.summary
                ? `${item.target} — ${item.summary}`
                : item.summary || item.target || "Record modified"),
            comments: item.comments || "—",
            changes: Array.isArray(item.changes) ? item.changes : undefined,
            details: item.details && typeof item.details === "object" ? item.details : undefined,
          }));
        }
      }
    } catch (e) {}
    return [];
  });

  const addAuditLog = (auditLog: AuditLogItem) => {
    setAuditLogs(prev => {
      const updated = [auditLog, ...prev];
      try { localStorage.setItem("campus_secure_audit_logs", JSON.stringify(updated)); } catch (e) {}
      return updated;
    });
  };

  // Admin log field display visibility settings
  const [adminLogFieldVisibility, setAdminLogFieldVisibility] = useState<LogFieldVisibility>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_log_field_visibility");
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return DEFAULT_LOG_FIELD_VISIBILITY;
  });

  const [roleFieldVisibility, setRoleFieldVisibility] = useState<RoleFieldVisibilityMap>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_role_field_visibility");
      if (saved) return { ...DEFAULT_ROLE_FIELD_VISIBILITY, ...JSON.parse(saved) };
    } catch (e) {}
    return DEFAULT_ROLE_FIELD_VISIBILITY;
  });

  // Admin-controlled Institute Manager & CSO edit permissions
  const [managerEditPermissions, setManagerEditPermissions] = useState<ManagerEditPermissions>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_manager_edit_permissions");
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return DEFAULT_MANAGER_EDIT_PERMISSIONS;
  });

  const [csoEditPermissions, setCsoEditPermissions] = useState<CsoEditPermissions>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_cso_edit_permissions");
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return DEFAULT_CSO_EDIT_PERMISSIONS;
  });

  const resolveVisibilityRoleKey = (r: Role): VisibilityRoleKey => {
    if (r === "staff" || r === "access-supervisor") return "supervisor";
    if (r === "students") return "welfare";
    if (r in DEFAULT_ROLE_FIELD_VISIBILITY) return r as VisibilityRoleKey;
    return "security";
  };

  const effectiveFieldVisibility: LogFieldVisibility =
    roleFieldVisibility[resolveVisibilityRoleKey(role)] || adminLogFieldVisibility;

  useEffect(() => {
    let active = true;
    const loadPermissions = async () => {
      try {
        const storedSession = await getStoredSession().catch(() => null);
        const tok = storedSession?.token || session?.token || localStorage.getItem("campus_token") || "";
        const headers: Record<string, string> = tok ? { Authorization: `Bearer ${tok}` } : {};
        const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/permissions`, { headers });
        if (!active || !res.ok) return;
        const data = await res.json();
        if (data?.log_field_visibility && typeof data.log_field_visibility === "object") {
          const nextVis: LogFieldVisibility = { ...DEFAULT_LOG_FIELD_VISIBILITY, ...data.log_field_visibility };
          setAdminLogFieldVisibility(nextVis);
          try { localStorage.setItem("campus_secure_log_field_visibility", JSON.stringify(nextVis)); } catch {}
        }
        if (data?.role_field_visibility && typeof data.role_field_visibility === "object") {
          const mergedRoles: RoleFieldVisibilityMap = { ...DEFAULT_ROLE_FIELD_VISIBILITY };
          (Object.keys(DEFAULT_ROLE_FIELD_VISIBILITY) as VisibilityRoleKey[]).forEach(rk => {
            mergedRoles[rk] = {
              ...DEFAULT_LOG_FIELD_VISIBILITY,
              ...(data.role_field_visibility[rk] || {}),
            };
          });
          setRoleFieldVisibility(mergedRoles);
          try { localStorage.setItem("campus_secure_role_field_visibility", JSON.stringify(mergedRoles)); } catch {}
        }
        if (data?.manager_edit_permissions && typeof data.manager_edit_permissions === "object") {
          const nextPerm: ManagerEditPermissions = { ...DEFAULT_MANAGER_EDIT_PERMISSIONS, ...data.manager_edit_permissions };
          setManagerEditPermissions(nextPerm);
          try { localStorage.setItem("campus_secure_manager_edit_permissions", JSON.stringify(nextPerm)); } catch {}
        }
        if (data?.cso_edit_permissions && typeof data.cso_edit_permissions === "object") {
          const nextCsoPerm: CsoEditPermissions = { ...DEFAULT_CSO_EDIT_PERMISSIONS, ...data.cso_edit_permissions };
          setCsoEditPermissions(nextCsoPerm);
          try { localStorage.setItem("campus_secure_cso_edit_permissions", JSON.stringify(nextCsoPerm)); } catch {}
        }
      } catch {}
    };
    loadPermissions();
    return () => { active = false; };
  }, [session?.token, screen]);

  const handleAddStudent = async (newStudent: StudentMatch, auditLog: AuditLogItem): Promise<StudentMatch> => {
    let savedStudent: StudentMatch = newStudent;
    let storedToken = "";
    try {
      const storedSession = await getStoredSession();
      storedToken = storedSession?.token || localStorage.getItem("campus_token") || "";
    } catch {
      try {
        storedToken = localStorage.getItem("campus_token") || "";
      } catch {}
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (storedToken) headers["Authorization"] = `Bearer ${storedToken}`;

    let res: Response | null = null;
    try {
      res = await fetch(`${API_BASE_URL}/api/v1/students/`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          register_number: newStudent.registerNumber,
          name: newStudent.name,
          initials: newStudent.initials,
          department: newStudent.department,
          year_roman: newStudent.year,
          batch: newStudent.batch,
          residence_type: newStudent.accommodationType,
          hostel_name: newStudent.accommodationType === "Hosteller" ? (newStudent.hostelName || null) : null,
          room_number: newStudent.accommodationType === "Hosteller" ? (newStudent.roomNumber || null) : null,
          transportation_type: newStudent.accommodationType === "Day Scholar" ? (newStudent.transportationType || newStudent.transport || null) : null,
          bus_route: newStudent.accommodationType === "Day Scholar" ? newStudent.routeNumber : null,
          bus_boarding_point: newStudent.accommodationType === "Day Scholar" ? newStudent.boardingPoint : null,
          residential_address: newStudent.residentialAddress || newStudent.residentialLocation || newStudent.location || newStudent.localAddress || null,
          photo_url: newStudent.photo,
          institution_id: institutionIdFromName(newStudent.institute),
          phone_number: newStudent.phoneNumber || newStudent.contactNumber || null,
          contact_number: newStudent.contactNumber || newStudent.phoneNumber || null,
          local_address: newStudent.localAddress,
          permanent_address: newStudent.permanentAddress,
        }),
      });
    } catch (e) {
      console.warn("Could not reach backend API during student creation, retaining local record:", e);
    }

    if (res) {
      if (!res.ok) {
        let message = `Could not enroll student (${res.status})`;
        try {
          const body = await res.json();
          if (typeof body?.detail === "string") message = body.detail;
        } catch {}
        throw new Error(message);
      }
      const created = await res.json();
      savedStudent = {
        ...newStudent,
        registerNumber: created.register_number || newStudent.registerNumber,
        photo: created.photo_url || newStudent.photo,
      };
    }

    setStudentsList(prev => {
      const updated = [savedStudent, ...prev.filter(s => s.registerNumber.toUpperCase() !== savedStudent.registerNumber.toUpperCase())];
      try { localStorage.setItem("campus_secure_students", JSON.stringify(updated)); } catch (e) {}
      return updated;
    });
    const existingIdx = studentMatches.findIndex(
      s => s.registerNumber.toUpperCase() === savedStudent.registerNumber.toUpperCase(),
    );
    if (existingIdx !== -1) {
      studentMatches[existingIdx] = savedStudent;
    } else {
      studentMatches.unshift(savedStudent);
    }
    setAuditLogs(prev => {
      const updated = [auditLog, ...prev];
      try { localStorage.setItem("campus_secure_audit_logs", JSON.stringify(updated)); } catch (e) {}
      return updated;
    });

    return savedStudent;
  };

  const handleUpdateStudent = async (updatedStudent: StudentMatch, auditLog: AuditLogItem) => {
    const normAccomm = normalizeAccommodationType(updatedStudent.accommodationType);
    const cleanedTransport =
      normAccomm === "Day Scholar"
        ? (updatedStudent.transportationType || updatedStudent.transport || (updatedStudent.routeNumber || updatedStudent.boardingPoint ? "Transport" : undefined))
        : undefined;
    const normalizedStudent: StudentMatch = {
      ...updatedStudent,
      accommodationType: normAccomm,
      hostelName: normAccomm === "Hosteller" ? updatedStudent.hostelName : undefined,
      hostelBlock: normAccomm === "Hosteller" ? updatedStudent.hostelBlock : undefined,
      roomNumber: normAccomm === "Hosteller" ? updatedStudent.roomNumber : undefined,
      hostelAddress: normAccomm === "Hosteller" ? updatedStudent.hostelAddress : undefined,
      pgName: normAccomm === "PG" ? updatedStudent.pgName : undefined,
      pgAddress: normAccomm === "PG" ? updatedStudent.pgAddress : undefined,
      pgContact: normAccomm === "PG" ? updatedStudent.pgContact : undefined,
      distanceFromCampus: normAccomm === "PG" ? updatedStudent.distanceFromCampus : undefined,
      transportationType: cleanedTransport,
      transport: cleanedTransport === "College Bus" || cleanedTransport === "Transport" || cleanedTransport === "Own Vehicle" ? cleanedTransport : undefined,
      routeNumber: normAccomm === "Day Scholar" ? updatedStudent.routeNumber : undefined,
      boardingPoint: normAccomm === "Day Scholar" ? updatedStudent.boardingPoint : undefined,
      vehicleType: normAccomm === "Day Scholar" ? updatedStudent.vehicleType : undefined,
      residentialAddress: updatedStudent.residentialAddress || updatedStudent.residentialLocation || updatedStudent.location || updatedStudent.localAddress,
      residentialLocation: updatedStudent.residentialLocation || updatedStudent.location || updatedStudent.residentialAddress,
      location: updatedStudent.location || updatedStudent.residentialLocation || updatedStudent.residentialAddress,
    };

    const targetRegUpper = normalizedStudent.registerNumber.trim().toUpperCase();
    setStudentsList(prev => {
      const updated = prev.map(s => s.registerNumber.trim().toUpperCase() === targetRegUpper ? normalizedStudent : s);
      try { localStorage.setItem("campus_secure_students", JSON.stringify(updated)); } catch (e) {}
      return updated;
    });
    const idx = studentMatches.findIndex(s => s.registerNumber.trim().toUpperCase() === targetRegUpper);
    if (idx !== -1) studentMatches[idx] = normalizedStudent;
    setAuditLogs(prev => {
      const updated = [auditLog, ...prev];
      try { localStorage.setItem("campus_secure_audit_logs", JSON.stringify(updated)); } catch (e) {}
      return updated;
    });

    try {
      let storedToken = "";
      try {
        const storedSession = await getStoredSession();
        storedToken = storedSession?.token || localStorage.getItem("campus_token") || "";
      } catch {
        try { storedToken = localStorage.getItem("campus_token") || ""; } catch {}
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (storedToken) headers["Authorization"] = `Bearer ${storedToken}`;

      const updatePayload = {
        name: normalizedStudent.name,
        initials: normalizedStudent.initials,
        department: normalizedStudent.department,
        year_roman: normalizedStudent.year,
        batch: normalizedStudent.batch,
        residence_type: normalizedStudent.accommodationType,
        hostel_name: normalizedStudent.hostelName || null,
        hostel_block: normalizedStudent.hostelBlock || null,
        room_number: normalizedStudent.roomNumber || null,
        hostel_address: normalizedStudent.hostelAddress || null,
        pg_name: normalizedStudent.pgName || null,
        pg_address: normalizedStudent.pgAddress || null,
        pg_contact: normalizedStudent.pgContact || null,
        distance_from_campus: normalizedStudent.distanceFromCampus || null,
        residential_address: normalizedStudent.residentialAddress || null,
        transportation_type: normalizedStudent.transportationType || null,
        bus_route: normalizedStudent.routeNumber || null,
        bus_boarding_point: normalizedStudent.boardingPoint || null,
        vehicle_type: normalizedStudent.vehicleType || null,
        transport_description: normalizedStudent.transportDescription || null,
        local_address: normalizedStudent.localAddress || null,
        permanent_address: normalizedStudent.permanentAddress || null,
        contact_number: normalizedStudent.contactNumber || normalizedStudent.phoneNumber || null,
        phone_number: normalizedStudent.phoneNumber || normalizedStudent.contactNumber || null,
        accommodation_notes: normalizedStudent.accommodationNotes || auditLog.comments || null,
        updated_by: roleMeta[role]?.name || "Institute Manager",
      };

      let res = await fetch(`${API_BASE_URL}/api/v1/students/${encodeURIComponent(normalizedStudent.registerNumber)}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(updatePayload),
      });

      if (res.status === 404) {
        res = await fetch(`${API_BASE_URL}/api/v1/students/`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            register_number: normalizedStudent.registerNumber,
            name: normalizedStudent.name,
            initials: normalizedStudent.initials,
            department: normalizedStudent.department || "General",
            year_roman: normalizedStudent.year || "I Year",
            batch: normalizedStudent.batch || "2023 - 2027",
            residence_type: normalizedStudent.accommodationType,
            hostel_name: normalizedStudent.hostelName || null,
            room_number: normalizedStudent.roomNumber || null,
            transportation_type: normalizedStudent.transportationType || null,
            bus_route: normalizedStudent.routeNumber || null,
            bus_boarding_point: normalizedStudent.boardingPoint || null,
            residential_address: normalizedStudent.residentialAddress || null,
            local_address: normalizedStudent.localAddress || null,
            permanent_address: normalizedStudent.permanentAddress || null,
            contact_number: normalizedStudent.contactNumber || normalizedStudent.phoneNumber || null,
            phone_number: normalizedStudent.phoneNumber || normalizedStudent.contactNumber || null,
            photo_url: normalizedStudent.photo || null,
            institution_id: 1,
          }),
        });
      }

      if (res.ok) {
        const savedDb = await res.json();
        const synced = buildAuthoritativeStudentMatch(normalizedStudent, savedDb);
        setStudentsList(prev => {
          const updated = prev.map(s => s.registerNumber.trim().toUpperCase() === targetRegUpper ? synced : s);
          try { localStorage.setItem("campus_secure_students", JSON.stringify(updated)); } catch (e) {}
          return updated;
        });
        const syncIdx = studentMatches.findIndex(s => s.registerNumber.trim().toUpperCase() === targetRegUpper);
        if (syncIdx !== -1) studentMatches[syncIdx] = synced;
      } else {
        const errBody = await res.json().catch(() => null);
        console.warn("Backend student update rejected:", res.status, errBody);
      }
    } catch (e) {
      console.warn("Could not update student record in backend API:", e);
    }
  };

  const handleBulkImportStudents = async (newStudents: StudentMatch[], auditLog: AuditLogItem) => {
    let summary = {
      created_count: 0,
      updated_count: 0,
      trained_count: 0,
      failed_count: 0,
      errors: [] as Array<{ register_number: string; name?: string | null; error: string }>,
    };

    const storedSession = await getStoredSession().catch(() => null);
    const token = storedSession?.token || localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const mappedRecords = newStudents.map(st => ({
      register_number: st.registerNumber,
      name: st.name,
      initials: st.initials,
      department: st.department || "General",
      year_roman: st.year || "I Year",
      batch: st.batch || "2026-2030",
      institution: normalizeInstitutionName(st.institute),
      institution_id: institutionIdFromName(st.institute),
      residence_type: st.accommodationType || "Day Scholar",
      hostel_name: st.accommodationType === "Hosteller" ? st.hostelName : null,
      room_number: st.accommodationType === "Hosteller" ? st.roomNumber : null,
      transportation_type: st.accommodationType === "Day Scholar" ? (st.transportationType || st.transport || null) : null,
      bus_route: st.accommodationType === "Day Scholar" ? st.routeNumber : null,
      bus_boarding_point: st.accommodationType === "Day Scholar" ? st.boardingPoint : null,
      residential_address: st.residentialAddress || st.residentialLocation || st.location || null,
      photo_url: st.photo,
      phone_number: st.phoneNumber || st.contactNumber,
      contact_number: st.contactNumber || st.phoneNumber,
    }));

    // Chunk batches cleanly so embedded < 1 MB photos stay well under serverless body limits
    const batches: typeof mappedRecords[] = [];
    let currentBatch: typeof mappedRecords = [];
    let currentBytes = 0;
    mappedRecords.forEach(rec => {
      const recSize = JSON.stringify(rec).length;
      if (currentBatch.length > 0 && (currentBatch.length >= 10 || currentBytes + recSize > 2_000_000)) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBytes = 0;
      }
      currentBatch.push(rec);
      currentBytes += recSize;
    });
    if (currentBatch.length > 0) batches.push(currentBatch);

    const allEnrolledItems: any[] = [];
    for (const batchRecords of batches) {
      const resp = await fetch(`${API_BASE_URL}/api/v1/students/bulk-import`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          upsert_existing: true,
          updated_by: roleMeta[role]?.name || "A. Balaji",
          records: batchRecords,
        }),
      });

      if (!resp.ok) {
        const errJson = await resp.json().catch(() => null);
        throw new Error(errJson?.detail || `Bulk student import failed (${resp.status}).`);
      }

      const data = await resp.json();
      summary.created_count += Number(data?.created_count || 0);
      summary.updated_count += Number(data?.updated_count || 0);
      summary.trained_count += Number(data?.trained_count || 0);
      summary.failed_count += Number(data?.failed_count || 0);
      if (Array.isArray(data?.errors)) summary.errors.push(...data.errors);
      if (Array.isArray(data?.enrolled_students)) allEnrolledItems.push(...data.enrolled_students);
    }

    const dbEnrolled: StudentMatch[] = allEnrolledItems.length > 0
      ? allEnrolledItems.map((item: any) => {
          const orig = newStudents.find(
            s => s.registerNumber.toUpperCase() === String(item.register_number || "").toUpperCase(),
          );
          const nextAccomm = normalizeAccommodationType(item.residence_type, orig?.accommodationType || "Day Scholar");
          return {
            ...(orig || {}),
            initials: item.initials || orig?.initials || "ST",
            name: item.name,
            registerNumber: item.register_number,
            department: item.department,
            year: item.year_roman || orig?.year || "I Year",
            batch: item.batch || orig?.batch || "2023–2027",
            institute: normalizeInstitutionName(item.institution_name || institutionNameFromId(item.institution_id)),
            similarity: 100,
            accommodationType: nextAccomm,
            hostelName: nextAccomm === "Hosteller" ? (item.hostel_name || undefined) : undefined,
            roomNumber: nextAccomm === "Hosteller" ? (item.room_number || undefined) : undefined,
            transportationType: nextAccomm === "Day Scholar" ? (item.transportation_type || orig?.transportationType) : undefined,
            transport: nextAccomm === "Day Scholar" ? (item.transportation_type || orig?.transport) : undefined,
            routeNumber: nextAccomm === "Day Scholar" ? (item.bus_route || undefined) : undefined,
            boardingPoint: nextAccomm === "Day Scholar" ? (item.bus_boarding_point || undefined) : undefined,
            residentialAddress: item.residential_address || orig?.residentialAddress || orig?.residentialLocation,
            residentialLocation: item.residential_address || orig?.residentialLocation,
            location: item.residential_address || orig?.location,
            photo: item.photo_url || orig?.photo,
          };
        })
      : [];

    if (dbEnrolled.length > 0) {
      setStudentsList(prev => {
        const regSet = new Set(dbEnrolled.map(s => s.registerNumber.toUpperCase()));
        const filtered = prev.filter(s => !regSet.has(s.registerNumber.toUpperCase()));
        const updated = [...dbEnrolled, ...filtered];
        try { localStorage.setItem("campus_secure_students", JSON.stringify(updated)); } catch (e) {}
        return updated;
      });
      dbEnrolled.forEach(s => {
        const idx = studentMatches.findIndex(existing => existing.registerNumber.toUpperCase() === s.registerNumber.toUpperCase());
        if (idx !== -1) studentMatches[idx] = s;
        else studentMatches.unshift(s);
      });
    }

    setAuditLogs(prev => {
      const updated = [auditLog, ...prev];
      try { localStorage.setItem("campus_secure_audit_logs", JSON.stringify(updated)); } catch (e) {}
      return updated;
    });

    return summary;
  };

  const handleSaveFieldVisibility = async (next: LogFieldVisibility, comment?: string) => {
    const prev = adminLogFieldVisibility;
    const storedSession = await getStoredSession().catch(() => null);
    const tok = storedSession?.token || session?.token || localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tok) headers["Authorization"] = `Bearer ${tok}`;

    const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/field-visibility`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ config: next, comments: comment?.trim() || null }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.detail || `Failed to save visibility settings (${res.status})`);
    }
    const saved = await res.json().catch(() => null);
    const syncedVis: LogFieldVisibility = saved?.log_field_visibility
      ? { ...DEFAULT_LOG_FIELD_VISIBILITY, ...saved.log_field_visibility }
      : next;

    const changes: { field: string; oldVal: string; newVal: string }[] = [];
    (Object.keys(syncedVis) as (keyof LogFieldVisibility)[]).forEach(key => {
      if (prev[key] !== syncedVis[key]) {
        changes.push({
          field: String(key),
          oldVal: prev[key] ? "Visible" : "Hidden",
          newVal: syncedVis[key] ? "Visible" : "Hidden",
        });
      }
    });
    setAdminLogFieldVisibility(syncedVis);
    try { localStorage.setItem("campus_secure_log_field_visibility", JSON.stringify(syncedVis)); } catch (e) {}
    const { timestamp, dateTime } = nowLocalAuditTimestamps();
    addAuditLog({
      id: `AUD-VIS-${Date.now()}`,
      timestamp,
      dateTime,
      editedBy: roleMeta.admin.name || "A. Balaji",
      editorRole: "Super admin",
      action: "Settings Modified",
      institution: DEFAULT_INSTITUTION,
      block: "Campus Wide",
      actionDetails: changes.length > 0
        ? `Updated log display visibility (${changes.length} field${changes.length > 1 ? "s" : ""})`
        : "Saved student log field visibility configuration",
      comments: (comment && comment.trim()) || "Updated Student Log & Scan Field Visibility settings.",
      changes,
    });
  };

  const handleSaveManagerPermissions = async (next: ManagerEditPermissions, comment?: string) => {
    const prev = managerEditPermissions;
    const storedSession = await getStoredSession().catch(() => null);
    const tok = storedSession?.token || session?.token || localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tok) headers["Authorization"] = `Bearer ${tok}`;

    const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/manager-permissions`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ config: next, comments: comment?.trim() || null }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.detail || `Failed to save manager permissions (${res.status})`);
    }
    const saved = await res.json().catch(() => null);
    const syncedPerms: ManagerEditPermissions = saved?.manager_edit_permissions
      ? { ...DEFAULT_MANAGER_EDIT_PERMISSIONS, ...saved.manager_edit_permissions }
      : next;

    const changes: { field: string; oldVal: string; newVal: string }[] = [];
    (Object.keys(syncedPerms) as (keyof ManagerEditPermissions)[]).forEach(key => {
      if (prev[key] !== syncedPerms[key]) {
        changes.push({
          field: String(key),
          oldVal: prev[key] ? "Editable" : "Locked",
          newVal: syncedPerms[key] ? "Editable" : "Locked",
        });
      }
    });
    setManagerEditPermissions(syncedPerms);
    try { localStorage.setItem("campus_secure_manager_edit_permissions", JSON.stringify(syncedPerms)); } catch (e) {}
    const { timestamp, dateTime } = nowLocalAuditTimestamps();
    addAuditLog({
      id: `AUD-PERM-${Date.now()}`,
      timestamp,
      dateTime,
      editedBy: roleMeta.admin.name || "A. Balaji",
      editorRole: "Super admin",
      action: "Access Permissions Updated",
      institution: DEFAULT_INSTITUTION,
      block: "Campus Wide",
      actionDetails: changes.length > 0
        ? `Updated Institute Manager permissions (${changes.length} field${changes.length > 1 ? "s" : ""})`
        : "Saved edit access permissions for Institute Manager role",
      comments: (comment && comment.trim()) || "Updated field editing permissions for Institute Manager portal.",
      changes,
    });
  };

  const handleSaveRoleFieldVisibility = async (nextRoles: RoleFieldVisibilityMap, comment?: string) => {
    const storedSession = await getStoredSession().catch(() => null);
    const tok = storedSession?.token || session?.token || localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tok) headers["Authorization"] = `Bearer ${tok}`;

    const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/field-visibility`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        config: nextRoles.security || adminLogFieldVisibility,
        role_configs: nextRoles,
        comments: comment?.trim() || null,
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.detail || `Failed to save visibility settings (${res.status})`);
    }
    const saved = await res.json().catch(() => null);
    const syncedRoles: RoleFieldVisibilityMap = { ...DEFAULT_ROLE_FIELD_VISIBILITY };
    (Object.keys(DEFAULT_ROLE_FIELD_VISIBILITY) as VisibilityRoleKey[]).forEach(rk => {
      syncedRoles[rk] = {
        ...DEFAULT_LOG_FIELD_VISIBILITY,
        ...(saved?.role_field_visibility?.[rk] || nextRoles[rk] || {}),
      };
    });
    setRoleFieldVisibility(syncedRoles);
    setAdminLogFieldVisibility(syncedRoles.security);
    try {
      localStorage.setItem("campus_secure_role_field_visibility", JSON.stringify(syncedRoles));
      localStorage.setItem("campus_secure_log_field_visibility", JSON.stringify(syncedRoles.security));
    } catch (e) {}
    const { timestamp, dateTime } = nowLocalAuditTimestamps();
    addAuditLog({
      id: `AUD-VIS-${Date.now()}`,
      timestamp,
      dateTime,
      editedBy: roleMeta.admin.name || "A. Balaji",
      editorRole: "Super admin",
      action: "Settings Modified",
      institution: DEFAULT_INSTITUTION,
      block: "Campus Wide",
      actionDetails: "Updated role-based student field visibility settings",
      comments: (comment && comment.trim()) || "Updated role-based field visibility configuration.",
    });
  };

  const handleSaveCsoPermissions = async (next: CsoEditPermissions, comment?: string) => {
    const prev = csoEditPermissions;
    const storedSession = await getStoredSession().catch(() => null);
    const tok = storedSession?.token || session?.token || localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tok) headers["Authorization"] = `Bearer ${tok}`;

    const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/cso-permissions`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ config: next, comments: comment?.trim() || null }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => null);
      throw new Error(errBody?.detail || `Failed to save CSO permissions (${res.status})`);
    }
    const saved = await res.json().catch(() => null);
    const syncedPerms: CsoEditPermissions = saved?.cso_edit_permissions
      ? { ...DEFAULT_CSO_EDIT_PERMISSIONS, ...saved.cso_edit_permissions }
      : next;

    const changes: { field: string; oldVal: string; newVal: string }[] = [];
    (Object.keys(syncedPerms) as (keyof CsoEditPermissions)[]).forEach(key => {
      if (prev[key] !== syncedPerms[key]) {
        changes.push({
          field: String(key),
          oldVal: prev[key] ? "Editable" : "Locked",
          newVal: syncedPerms[key] ? "Editable" : "Locked",
        });
      }
    });
    setCsoEditPermissions(syncedPerms);
    try { localStorage.setItem("campus_secure_cso_edit_permissions", JSON.stringify(syncedPerms)); } catch (e) {}
    const { timestamp, dateTime } = nowLocalAuditTimestamps();
    addAuditLog({
      id: `AUD-CSO-PERM-${Date.now()}`,
      timestamp,
      dateTime,
      editedBy: roleMeta.admin.name || "A. Balaji",
      editorRole: "Super admin",
      action: "Access Permissions Updated",
      institution: DEFAULT_INSTITUTION,
      block: "Campus Wide",
      actionDetails: changes.length > 0
        ? `Updated CSO edit permissions (${changes.length} field${changes.length > 1 ? "s" : ""})`
        : "Saved edit access permissions for CSO role",
      comments: (comment && comment.trim()) || "Updated edit access permissions for CSO portal.",
      changes,
    });
  };
  const [logs, setLogs] = useState<LogRecord[]>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_custom_logs");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered = parsed.filter((p: any) => {
            if (!p || typeof p !== "object") return false;
            const hasIntruderPhoto = typeof p.photo === "string" && (p.photo.includes("intruder_20261101") || p.photo.startsWith("data:image"));
            const isTodayTest = typeof p.dateTime === "string" && p.dateTime.startsWith("2026-11-01") && p.name === "Unrecognized person";
            return !hasIntruderPhoto && !isTodayTest;
          });
          localStorage.setItem("campus_secure_custom_logs", JSON.stringify(filtered));
          return [...filtered, ...logRows.filter(r => !filtered.some((p: LogRecord) => p.logId === r.logId))];
        }
      }
    } catch (e) {
      console.warn("Could not read custom logs from storage", e);
    }
    return logRows;
  });

  const deleteLog = (rowToDelete: LogRecord) => {
    const keyToDelete = recordKey(rowToDelete);
    setLogs(current => {
      const updated = current.filter(r => recordKey(r) !== keyToDelete);
      try {
        const saved = localStorage.getItem("campus_secure_custom_logs");
        if (saved) {
          const parsed = JSON.parse(saved);
          const filtered = parsed.filter((p: LogRecord) => recordKey(p) !== keyToDelete);
          localStorage.setItem("campus_secure_custom_logs", JSON.stringify(filtered));
        }
      } catch (e) {}
      return updated;
    });
  };

  const recordUnauthorizedEvent = (
    photo: string | null,
    notes?: string,
    phoneNumber?: string,
    fullName?: string,
    purpose?: string,
    voiceNote?: string | null,
    proofPhoto?: string | null,
  ) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const dateStr = getLocalIsoDate(now);
    const dateTimeStr = `${dateStr}T${timeStr}`;
    const randNum = Date.now().toString().slice(-4) + Math.floor(10 + Math.random() * 90);
    const logId = `DEN-•••-${randNum}`;
    const personName = fullName?.trim() || "External Visitor";
    const initials = fullName?.trim() ? (fullName.trim().split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "UP") : "UP";
    const combinedNotes = [
      purpose?.trim() ? `Purpose of Visit: ${purpose.trim()}` : "",
      notes?.trim() || "",
    ].filter(Boolean).join(" · ");

    const newRecord: LogRecord = {
      initials: initials,
      name: personName,
      id: "Not available",
      institution: role === "cso" ? getSessionInstitution(session) : DEFAULT_INSTITUTION,
      department: "Not available",
      block: role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate",
      time: timeStr,
      dateTime: dateTimeStr,
      event: "Denied",
      tone: "red",
      personType: "Unauthorised",
      category: "Unauthorised visitor",
      accessCategory: "Unauthorized",
      logId: logId,
      phoneNumber: phoneNumber,
      guard: role === "warden" ? roleMeta.warden.name : role === "staff" ? roleMeta.staff.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? roleMeta.supervisor.name : "G. Selvam",
      guardNumber: role === "warden" ? (roleMeta.warden.supervisorNumber || "WRD-B-0011") : role === "cso" ? (roleMeta.cso.supervisorNumber || "CSO-0001") : role === "supervisor" ? (roleMeta.supervisor.supervisorNumber || "SUP-B-0004") : "SG-101",
      guardNotes: combinedNotes || (role === "warden" ? "Identity could not be verified by Warden at Bharathi Hostel." : "Identity could not be verified at the Main Gate."),
      entries: 1,
      decision: "Denied",
      photo: photo || proofPhoto || undefined,
      proofPhoto: proofPhoto || undefined,
      voiceNote: voiceNote || undefined,
    };

    setLogs(current => {
      const updated = [newRecord, ...current.filter(c => c.logId !== logId)];
      try {
        localStorage.setItem("campus_secure_custom_logs", JSON.stringify(updated.slice(0, 30)));
      } catch (e) {
        console.warn("Could not save custom logs to storage", e);
      }
      return updated;
    });

    const postPayload = {
      name: personName,
      phone_number: phoneNumber,
      location_block:
        session?.workLocation ||
        (role === "warden"
          ? "Bharathi Hostel"
          : role === "staff"
          ? "Block A"
          : role === "cso"
          ? "Central Security Office"
          : role === "supervisor"
          ? "Main Campus"
          : "Gate 1 Main Entrance"),
      guard_name:
        session?.fullName ||
        (role === "warden"
          ? roleMeta.warden.name
          : role === "cso"
          ? roleMeta.cso.name
          : role === "supervisor"
          ? roleMeta.supervisor.name
          : "G. Selvam"),
      notes: combinedNotes || (role === "warden" ? "Identity could not be verified by Warden at Bharathi Hostel." : "Identity could not be verified at the Main Gate."),
      image_base64: photo || null,
      proof_photo: proofPhoto || null,
      voice_note: voiceNote || null,
      log_id: logId,
    };

    fetch(`${API_BASE_URL}/api/v1/access-logs/unauthorized`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(postPayload),
    }).catch(err => console.warn("Background log save to API failed:", err));
  };
  const [authorizedFaces, setAuthorizedFaces] = useState<AuthorizedFaceProfile[]>([]);
  const [visitorPasses, setVisitorPasses] = useState<VisitorPass[]>(initialVisitorPasses);
  const [selectedVisitorPass, setSelectedVisitorPass] = useState<VisitorPass>(blankVisitorPass);
  const [passDetailBack, setPassDetailBack] = useState<Screen>("visitor-pass");
  const [visitorPassFilters, setVisitorPassFilters] = useState<VisitorPassFilters>({ query: "", status: "All statuses", eventDate: "" });
  const [bulkEventDetails, setBulkEventDetails] = useState<EventDetails>(blankEventDetails);
  const [unreadPassNotifications, setUnreadPassNotifications] = useState<string[]>([]);
  const [reviews, setReviews] = useState<Record<string, ReviewRecord>>({});

  useEffect(() => {
    let active = true;
    const token = session?.token || localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    fetch(`${API_BASE_URL}/api/v1/access-logs/?limit=300`, { headers })
      .then(res => res.ok ? res.json() : [])
      .then((data: any[]) => {
        if (!active || !Array.isArray(data)) return;
        const mappedLogs = data.map(mapBackendAccessLogToRecord);
        setLogs(prevLogs => {
          const prevByKey = new Map(prevLogs.map(local => [recordKey(local), local]));
          const hydratedMapped = mappedLogs.map(item => {
            if (item.photo) return item;
            const fallbackPhoto = prevByKey.get(recordKey(item))?.photo;
            return fallbackPhoto ? { ...item, photo: fallbackPhoto } : item;
          });
          const apiKeys = new Set(hydratedMapped.map(recordKey));
          const preservedLocal = prevLogs.filter(local => {
            if (apiKeys.has(recordKey(local))) return false;
            if (local.accessCategory === "Unauthorized" && !local.photo && !local.proofPhoto) return false;
            return true;
          });
          const combined = [...hydratedMapped, ...preservedLocal];
          const seenCaptured = new Map<string, number>();
          const result: LogRecord[] = [];
          combined.forEach(item => {
            if (item.accessCategory === "Unauthorized" && item.photo && (item.photo.includes("/faces/captured/") || item.photo.startsWith("data:image/"))) {
              const sig = item.photo.trim();
              const prevIdx = seenCaptured.get(sig);
              const score = (item.voiceNote ? 4 : 0) + (item.proofPhoto ? 3 : 0) + (item.phoneNumber ? 2 : 0) + (item.guardNotes && !item.guardNotes.startsWith("Face does not match") ? 1 : 0);
              if (prevIdx !== undefined) {
                const prevItem = result[prevIdx];
                const prevScore = (prevItem.voiceNote ? 4 : 0) + (prevItem.proofPhoto ? 3 : 0) + (prevItem.phoneNumber ? 2 : 0) + (prevItem.guardNotes && !prevItem.guardNotes.startsWith("Face does not match") ? 1 : 0);
                if (score > prevScore) result[prevIdx] = item;
                return;
              }
              seenCaptured.set(sig, result.length);
            }
            result.push(item);
          });
          return result;
        });
        setReviews(prevReviews => {
          const next = { ...prevReviews };
          data.forEach(item => {
            const key = item.record_identifier || item.id?.toString();
            if (key && item.review_actions && item.review_actions.length > 0) {
              next[key] = {
                status: (item.review_status as ReviewStatus) || "Pending Verification",
                actions: item.review_actions,
              };
            }
          });
          return next;
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [session?.token, role]);
  const [stack, setStack] = useState<Screen[]>([]);
  const go = (next: Screen) => {
    if (next === screen) return;
    const pushed = next === "alerts" || next === "profile" || next === "access-notifications" || next === "accommodation-details";
    setStack(current => next === "home" || next === "login" ? [] : pushed ? [...current, screen] : current);
    setScreen(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const back = () => {
    const previous = stack[stack.length - 1] ?? "home";
    setStack(current => current.slice(0, -1));
    setScreen(previous);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const enter = (nextRole: Role, nextSession?: StoredSession) => {
    setLoginNotice("");
    if (nextSession) setSession(nextSession);
    setRole(nextRole);
    go("home");
  };
  const forceReauthenticate = async (noticeMsg = "Your session expired or was signed out. Please sign in again.") => {
    await clearSession();
    setSession(null);
    setStack([]);
    setLoginNotice(noticeMsg);
    go("login");
  };
  const handleLogout = async () => {
    const activeToken = session?.token || (() => {
      try { return localStorage.getItem("campus_token") || undefined; } catch { return undefined; }
    })();
    const deviceId = session?.deviceId || getOrCreateDeviceId();
    const logoutFetch = fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
      },
      body: JSON.stringify({ device_id: deviceId }),
    }).catch(() => {});
    await Promise.race([logoutFetch, new Promise(resolve => setTimeout(resolve, 1800))]);
    await clearSession();
    setSession(null);
    setStack([]);
    setLoginNotice("");
    setScreen("login");
  };
  const appendScanAccessLog = (opts: {
    logId?: string;
    name: string;
    identifier: string;
    institute?: string;
    department?: string;
    photo?: string | null;
    authorized: boolean;
    notes?: string;
    student?: StudentMatch;
  }) => {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const dateStr = getLocalIsoDate(now);
    const dateTimeStr = `${dateStr}T${timeStr}`;
    const recordId = opts.logId || `${opts.authorized ? "ENT" : "SEC"}-${Date.now()}`;
    const initials = opts.name
      .split(" ")
      .map(w => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || (opts.authorized ? "ST" : "EV");

    const newRecord: LogRecord = {
      initials,
      name: opts.name,
      id: opts.identifier || "Not available",
      institution: normalizeInstitutionName(opts.institute || DEFAULT_INSTITUTION),
      department: opts.department || "Not available",
      year: opts.student?.year ? `Year ${opts.student.year}` : undefined,
      batch: opts.student?.batch,
      residence: opts.student?.accommodationType === "Hosteller" ? "Hosteller" : opts.student?.accommodationType ? "Day scholar" : undefined,
      hostel: opts.student?.hostelName,
      room: opts.student?.roomNumber,
      block: role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate",
      time: timeStr,
      dateTime: dateTimeStr,
      event: opts.authorized ? "Entry" : "Denied",
      tone: opts.authorized ? "green" : "red",
      personType: opts.authorized ? "Student" : "Unauthorised",
      category: opts.authorized ? "Internal · Campus" : "Unauthorised visitor",
      accessCategory: opts.authorized ? "Authorized" : "Unauthorized",
      logId: recordId,
      guard: role === "warden" ? roleMeta.warden.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? roleMeta.supervisor.name : "G. Selvam",
      guardNumber: role === "warden" ? (roleMeta.warden.supervisorNumber || "WRD-B-0011") : role === "cso" ? (roleMeta.cso.supervisorNumber || "CSO-0001") : role === "supervisor" ? (roleMeta.supervisor.supervisorNumber || "SUP-B-0004") : "SG-101",
      guardNotes: opts.notes,
      entries: 1,
      decision: opts.authorized ? "Authorised" : "Denied",
      photo: opts.photo || undefined,
    };

    setLogs(current => [newRecord, ...current.filter(c => c.logId !== recordId)]);
  };

  const completeScan = (
    capturedImage: string | null,
    matchResult?: StudentMatch | null,
    scores?: Record<string, number> | null,
    lowMatch?: LowMatchScanCandidate | null,
    backendLogId?: string,
    snapshotUrl?: string,
  ) => {
    setCapturedPhoto(capturedImage);
    setBiometricScores(scores ?? null);
    const nextAttempt = scanAttempts + 1;
    setScanAttempts(nextAttempt);

    if (matchResult && matchResult.similarity >= FACE_MATCH_AUTH_THRESHOLD) {
      setLowMatchCandidate(null);
      setIdentityCase("student");
      setMatchedStudent(matchResult);
      setVerificationMethod("face");
      appendScanAccessLog({
        logId: backendLogId,
        name: matchResult.name,
        identifier: matchResult.registerNumber,
        institute: matchResult.institute,
        department: matchResult.department,
        photo: snapshotUrl || capturedImage || matchResult.photo,
        authorized: true,
        notes: `Face Matched ${matchResult.similarity}% - Authorised - Access Granted`,
        student: matchResult,
      });
      go("identity");
      return;
    }

    setLowMatchCandidate(lowMatch ?? null);
    // < 75% rejects directly; 75% - < 85% opens Register No verification
    go("unrecognized");
  };
  const verifyRegister = async (registerNumber: string) => {
    const regTrimmed = registerNumber.trim().toUpperCase();
    const expectedIdentifier = lowMatchCandidate?.registerNumber?.trim().toUpperCase() || undefined;
    if (role === "security" || role === "warden" || role === "supervisor" || role === "cso") {
      try {
        const resp = await fetch(`${API_BASE_URL}/api/v1/ai/verify-face`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            register_number: regTrimmed,
            expected_identifier: expectedIdentifier,
            image_base64: capturedPhoto,
            location_block:
              session?.workLocation ||
              (role === "cso"
                ? "Central Security Office"
                : role === "supervisor"
                ? "Main Campus"
                : role === "warden"
                ? "Bharathi Hostel"
                : "Gate 1 Main Entrance"),
            guard_name:
              session?.fullName ||
              (role === "warden"
                ? roleMeta.warden.name
                : role === "cso"
                ? roleMeta.cso.name
                : role === "supervisor"
                ? roleMeta.supervisor.name
                : "G. Selvam"),
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.is_recognized && data.matched_person && data.verification_status === "Authorized") {
            const mp = data.matched_person;
            const found = studentMatches.find(s => s.registerNumber.toUpperCase() === regTrimmed) || {
              initials: mp.initials || "ST",
              name: mp.name,
              registerNumber: mp.identifier,
              dateOfBirth: mp.date_of_birth || "",
              department: mp.department,
              year: mp.year_roman || "",
              batch: mp.batch || "",
              institute: normalizeInstitutionName(mp.institution_name || institutionNameFromId(mp.institution_id)),
              similarity: 100,
              accommodationType: (mp.residence_type as any) || "Hosteller",
              hostelName: mp.hostel_name,
              roomNumber: mp.room_number,
              photo: mp.photo_url || capturedPhoto || "",
            };
            const authMatch = buildAuthoritativeStudentMatch(found, mp, {
              similarity: 100,
              photoOverride: capturedPhoto,
            });
            setLowMatchCandidate(null);
            setIdentityCase("student");
            setMatchedStudent(authMatch);
            setVerificationMethod("register");
            appendScanAccessLog({
              logId: data.log_id,
              name: authMatch.name,
              identifier: authMatch.registerNumber,
              institute: authMatch.institute,
              department: authMatch.department,
              photo: data.snapshot_url || capturedPhoto || authMatch.photo,
              authorized: true,
              notes: "Authorised (Verified via Register No)",
              student: authMatch,
            });
            go("identity");
            return true;
          }
          appendScanAccessLog({
            logId: data.log_id,
            name: "External Visitor",
            identifier: regTrimmed,
            photo: data.snapshot_url || capturedPhoto,
            authorized: false,
            notes: data.message || `Register No "${regTrimmed}" did not match database`,
          });
          return false;
        }
      } catch (err) {
        console.warn("Backend register verification error:", err);
      }
    }

    const expectedReg = lowMatchCandidate?.registerNumber?.trim().toUpperCase();
    if (expectedReg && regTrimmed !== expectedReg) {
      return false;
    }
    const match = studentMatches.find(person => person.registerNumber.toUpperCase() === regTrimmed);
    if (!match) return false;
    setLowMatchCandidate(null);
    setIdentityCase("student");
    setMatchedStudent({
      ...match,
      photo: capturedPhoto || match.photo,
    });
    setVerificationMethod("register");
    go("identity");
    return true;
  };
  const updateReview = (
    row: LogRecord,
    type: "Authorised" | "Unauthorised" | "Revoked",
    reason?: string,
    incidentData?: IncidentData
  ) => {
    const key = recordKey(row);
    const isCsoActor = role === "cso" || role === "admin";
    const actorName = session?.fullName || roleMeta[role].name;
    const actorNumber = isCsoActor
      ? (roleMeta.cso.supervisorNumber || "CSO-0001")
      : (roleMeta[role].supervisorNumber ?? "SUP-B-0004");
    const timestamp = new Date().toLocaleString("en-GB", { hour12: false }).replace(",", "");
    const incDate = incidentData?.dateTime ? incidentData.dateTime.split("T")[0] : undefined;
    const incTime = incidentData?.dateTime ? incidentData.dateTime.split("T")[1] : undefined;
    const cleanReason = reason?.trim() ? reason.trim() : undefined;
    const actionReason = cleanReason || incidentData?.actionTaken;

    const action: ReviewAction = {
      type,
      actor: actorName,
      actorNumber: actorNumber,
      actor_role: role,
      is_final_decision: isCsoActor,
      timestamp,
      reason: actionReason,
      event_id: row.logId || key,
      verification_status: type === "Authorised" ? "Authorized" : "Unauthorized",
      decision_made_by: actorName,
      supervisor_id: actorNumber,
      supervisor_name: actorName,
      action_taken: (type === "Unauthorised" || type === "Authorised") ? (incidentData?.actionTaken || cleanReason) : undefined,
      decision_timestamp: timestamp,
      previous_status: reviewFor(reviews, row).status,
      updated_status: type,
      full_name: incidentData?.fullName,
      address: incidentData?.address,
      contact_number: incidentData?.contactNumber,
      vehicle_number: incidentData?.vehicleNumber,
      location: incidentData?.location,
      incident_date: incDate,
      incident_time: incTime,
      incident_datetime: incidentData?.dateTime,
    };
    setReviews(current => {
      const existing = reviewFor(current, row);
      if (
        existing.status === "Revoked" ||
        hasCsoFinalDecision(existing) ||
        (!isCsoActor && type === "Unauthorised" && hasSupervisorReviewDecision(existing)) ||
        (type === "Authorised" && (existing.status === "Authorised" || existing.status === "Verified"))
      ) {
        return current;
      }
      const retainedActions = existing.actions.filter(
        a =>
          a.actorNumber !== "GUARD-AUTO" &&
          !(isCsoActor
            ? isCsoFinalReviewAction(a)
            : (!isCsoFinalReviewAction(a) && a.type === type)),
      );
      return { ...current, [key]: { status: type, actions: [...retainedActions, action] } };
    });
    setLogs(current =>
      current.map(l => {
        if (recordKey(l) === key) {
          return {
            ...l,
            name: incidentData?.fullName || l.name,
            phoneNumber: incidentData?.contactNumber || l.phoneNumber,
            vehicleNumber: incidentData?.vehicleNumber || l.vehicleNumber,
            proofPhoto: incidentData?.proofPhoto || l.proofPhoto,
            voiceNote: incidentData?.voiceNote || l.voiceNote,
            decision: type === "Authorised" ? "Authorised" : "Denied",
            accessCategory: type === "Authorised" ? "Authorized" : l.accessCategory,
          };
        }
        return l;
      })
    );

    const token = session?.token || localStorage.getItem("campus_token") || "";
    const authHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (token) authHeaders["Authorization"] = `Bearer ${token}`;

    // Persist to PostgreSQL backend database
    const targetId = row.logId || key;
    fetch(`${API_BASE_URL}/api/v1/access-logs/${encodeURIComponent(targetId)}/review`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        action_type: type,
        reason: actionReason,
        action_taken: (type === "Unauthorised" || type === "Authorised") ? (incidentData?.actionTaken || cleanReason) : undefined,
        full_name: incidentData?.fullName,
        address: incidentData?.address,
        contact_number: incidentData?.contactNumber,
        vehicle_number: incidentData?.vehicleNumber,
        location: incidentData?.location,
        incident_date: incDate,
        incident_time: incTime,
        incident_datetime: incidentData?.dateTime,
        supervisor_id: actorNumber,
        supervisor_name: actorName,
        event_id: targetId,
        name: row.name,
        location_block: row.block,
        guard_name: row.guard,
        guard_number: row.guardNumber,
        proof_photo: incidentData?.proofPhoto,
        voice_note: incidentData?.voiceNote,
      }),
    })
      .then(res => (res.ok ? res.json() : null))
      .then(saved => {
        if (saved && Array.isArray(saved.review_actions) && saved.review_actions.length > 0) {
          setReviews(current => ({
            ...current,
            [key]: {
              status: (saved.review_status as ReviewStatus) || type,
              actions: saved.review_actions,
            },
          }));
        }
      })
      .catch(err => {
        console.warn("Could not sync supervisor review to backend:", err);
      });
  };
  const createVisitorPass = (draft: VisitorPassDraft) => {
    const pass: VisitorPass = {
      ...draft,
      passNumber: nextVisitorPassNumber(visitorPasses),
      createdAt: new Date().toISOString(),
      status: "Active",
      supervisor: roleMeta["access-supervisor"].name,
    };
    setVisitorPasses(current => [pass, ...current]);
    setSelectedVisitorPass(pass);
    setUnreadPassNotifications(current => current.includes("created") ? current : ["created", ...current]);
    go("pass-records");
  };
  const issueBulkVisitorPasses = (drafts: VisitorPassDraft[]) => {
    if (drafts.length === 0) return [];
    const now = new Date().toISOString();
    const allPasses = [...visitorPasses];
    const issued = drafts.map(draft => {
      const pass: VisitorPass = { ...draft, passNumber: nextVisitorPassNumber(allPasses), createdAt: now, status: "Active", supervisor: roleMeta["access-supervisor"].name };
      allPasses.push(pass);
      return pass;
    });
    setVisitorPasses(current => [...issued, ...current]);
    setUnreadPassNotifications(current => current.includes("created") ? current : ["created", ...current]);
    return issued;
  };
  const openVisitorPass = (pass: VisitorPass, returnTo: Screen = "visitor-pass") => {
    setSelectedVisitorPass(pass);
    setPassDetailBack(returnTo);
    go("pass-detail");
  };
  const returnFromPassDetail = () => {
    if (passDetailBack === "access-notifications") {
      setScreen("access-notifications");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    go(passDetailBack);
  };
  const cancelVisitorPass = (pass: VisitorPass, reason: string) => {
    if (pass.status === "Cancelled") return;
    const cancelled: VisitorPass = {
      ...pass,
      status: "Cancelled",
      cancellationReason: reason,
      cancelledAt: new Date().toISOString(),
      cancelledBy: roleMeta["access-supervisor"].name,
      cancelledByNumber: roleMeta["access-supervisor"].supervisorNumber,
    };
    setVisitorPasses(current => current.map(item => item.passNumber === pass.passNumber && item.status !== "Cancelled" ? cancelled : item));
    setSelectedVisitorPass(cancelled);
    setUnreadPassNotifications(current => current.includes("cancelled") ? current : ["cancelled", ...current]);
  };
  const todayPassCount = visitorPasses.filter(pass => pass.createdAt.slice(0, 10) === new Date().toISOString().slice(0, 10) && pass.supervisor === roleMeta["access-supervisor"].name).length;

  let content: ReactNode;
  if (screen === "login") content = <Login enter={enter} go={go} notice={loginNotice} />;
  else if (screen === "forgot") content = <ForgotPassword go={go} />;
  else if (screen === "users" && role !== "admin") content = <AccessDenied role={role} go={go} />;
  else if (["assign-supervisor", "admin-securities"].includes(screen)) content = <AccessDenied role={role} go={go} />;
  else if (["create-guard", "create-supervisor"].includes(screen) && role !== "cso") content = <AccessDenied role={role} go={go} />;
  else if (screen === "add-student" && role === "cso") content = <AccessDenied role={role} go={go} />;
  else if (screen === "login-logs" && role !== "admin" && role !== "cso") content = <AccessDenied role={role} go={go} />;
  else if (screen === "profile") content = <Profile role={role} session={session} back={back} onLogout={() => { void handleLogout(); }} />;
  else if (screen === "alerts") content = <Alerts role={role} go={go} back={back} reviews={reviews} updateReview={updateReview} logs={logs} deleteLog={deleteLog} onAddAuditLog={addAuditLog} institutionName={role === "cso" ? getSessionInstitution(session) : undefined} />;
  else if (role === "security" || role === "warden" || role === "staff") {
    if (screen === "home") content = <LevelOneHome role={role} go={go} session={session} />;
    else if (screen === "scan") content = <LevelOneScan role={role} go={go} completeScan={completeScan} logs={logs} />;
    else if (screen === "logs") content = <Logs role={role} reviews={reviews} logs={logs} />;
    else if (screen === "unrecognized") content = <UnrecognizedResult role={role} go={go} verifyRegister={verifyRegister} capturedPhoto={capturedPhoto} biometricScores={biometricScores} lowMatchCandidate={lowMatchCandidate} onRecordEvent={recordUnauthorizedEvent} onSessionExpired={() => { void forceReauthenticate(); }} />;
    else if (screen === "identity") content = <IdentityResult role={role} go={go} identityCase={identityCase} verificationMethod={verificationMethod} student={matchedStudent} capturedPhoto={capturedPhoto} fieldVisibility={effectiveFieldVisibility} onSessionExpired={() => { void forceReauthenticate(); }} />;
    else if (screen === "unauthorised") {
      if (role === "security" || role === "warden") {
        content = <UnauthorizedNotifiedScreen go={go} />;
      } else {
        content = <UnauthorizedForm role={role} go={go} capturedPhoto={capturedPhoto} onRecordEvent={recordUnauthorizedEvent} />;
      }
    }
    else if (screen === "success") content = <Success role={role} go={go} session={session} />;
    else content = <LevelOneHome role={role} go={go} session={session} />;
  } else if (role === "access-supervisor") {
    if (screen === "visitor-pass") content = <VisitorPassAction go={go} createPass={createVisitorPass} continueToBulk={details => { setBulkEventDetails(details); go("bulk-pass"); }} />;
    else if (screen === "pass-records") content = <VisitorPassRecords passes={visitorPasses} openPass={pass => openVisitorPass(pass, "pass-records")} filters={visitorPassFilters} setFilters={setVisitorPassFilters} />;
    else if (screen === "bulk-pass") content = <BulkVisitorPass go={go} initialEvent={bulkEventDetails} issuePasses={issueBulkVisitorPasses} />;
    else if (screen === "pass-detail") content = <VisitorPassDetails pass={selectedVisitorPass} back={returnFromPassDetail} cancelPass={cancelVisitorPass} />;
    else if (screen === "access-notifications") content = <AccessNotifications passes={visitorPasses} unread={unreadPassNotifications} setUnread={setUnreadPassNotifications} openPass={pass => openVisitorPass(pass, "access-notifications")} back={back} />;
    else content = <AccessSupervisorHome go={go} todayCount={todayPassCount} />;
  } else if (role === "supervisor") {
    if (screen === "scan") content = <LevelOneScan role="supervisor" go={go} completeScan={completeScan} logs={logs} />;
    else if (screen === "unrecognized") content = <UnrecognizedResult role="supervisor" go={go} verifyRegister={verifyRegister} capturedPhoto={capturedPhoto} biometricScores={biometricScores} lowMatchCandidate={lowMatchCandidate} onRecordEvent={recordUnauthorizedEvent} onAddAuditLog={addAuditLog} />;
    else if (screen === "identity") content = <IdentityResult role="supervisor" go={go} identityCase={identityCase} verificationMethod={verificationMethod} student={matchedStudent} capturedPhoto={capturedPhoto} fieldVisibility={effectiveFieldVisibility} onAddAuditLog={addAuditLog} />;
    else if (screen === "unauthorised") content = <UnauthorizedForm role="supervisor" go={go} capturedPhoto={capturedPhoto} onRecordEvent={recordUnauthorizedEvent} />;
    else if (screen === "success") content = <Success role="supervisor" go={go} session={session} />;
    else if (screen === "assignments") content = <Assignments go={go} onAddAuditLog={addAuditLog} editorName={roleMeta.supervisor.name} editorRole="Campus Supervisor" />;
    else if (screen === "audit" || screen === "logs") content = <Audit go={go} reviews={reviews} logs={logs} />;
    else content = <SupervisorHome go={go} reviews={reviews} logs={logs} session={session} />;
  } else if (role === "cso") {
    const csoInst = getSessionInstitution(session);
    const csoActorName = session?.fullName || roleMeta.cso.name;
    if (screen === "scan") content = <LevelOneScan role="cso" go={go} completeScan={completeScan} logs={logs} institutionName={csoInst} />;
    else if (screen === "unrecognized") content = <UnrecognizedResult role="cso" go={go} verifyRegister={verifyRegister} capturedPhoto={capturedPhoto} biometricScores={biometricScores} lowMatchCandidate={lowMatchCandidate} onRecordEvent={recordUnauthorizedEvent} onAddAuditLog={addAuditLog} />;
    else if (screen === "identity") content = <IdentityResult role="cso" go={go} identityCase={identityCase} verificationMethod={verificationMethod} student={matchedStudent} capturedPhoto={capturedPhoto} fieldVisibility={effectiveFieldVisibility} onAddAuditLog={addAuditLog} />;
    else if (screen === "unauthorised") content = <UnauthorizedForm role="cso" go={go} capturedPhoto={capturedPhoto} onRecordEvent={recordUnauthorizedEvent} />;
    else if (screen === "success") content = <Success role="cso" go={go} session={session} />;
    else if (screen === "assignments") content = <Assignments go={go} onAddAuditLog={addAuditLog} editorName={csoActorName} editorRole="CSO" institutionName={csoInst} liveLocations={liveLocations} csoPermissions={csoEditPermissions} />;
    else if (screen === "create-guard") content = <CreateGuard accountType="security" backScreen="home" go={go} onAddAuditLog={addAuditLog} editorName={csoActorName} editorRole="CSO" institutionName={csoInst} liveLocations={liveLocations} csoPermissions={csoEditPermissions} />;
    else if (screen === "create-supervisor") content = <CreateGuard accountType="supervisor" backScreen="home" go={go} onAddAuditLog={addAuditLog} editorName={csoActorName} editorRole="CSO" institutionName={csoInst} liveLocations={liveLocations} csoPermissions={csoEditPermissions} />;
    else if (screen === "campus-entries") content = <CsoEntries reviews={reviews} logs={logs} institutionName={csoInst} liveLocations={liveLocations} />;
    else if (screen === "audit" || screen === "logs" || screen === "manager-students" || screen === "add-student") content = <AccessDenied role={role} go={go} />;
    else if (screen === "login-logs") content = <Worklog go={go} scope="cso" session={session} logs={logs} institutionName={csoInst} />;
    else content = <OversightHome role="cso" go={go} logs={logs} reviews={reviews} institutionName={csoInst} liveLocations={liveLocations} />;
  } else if (role === "welfare") {
    if (screen === "welfare-logs") content = <WelfareBlockLogs reviews={reviews} logs={logs} />;
    else if (screen === "accommodation-details") content = (
      <AccommodationDetails
        go={go}
        back={back}
        role={role}
        students={studentsList}
        onUpdateStudent={(updatedStudent, changeMeta) => {
          const { timestamp, dateTime } = nowLocalAuditTimestamps();
          const auditLog: AuditLogItem = {
            id: `AUD-ACC-${Date.now()}`,
            timestamp,
            dateTime,
            editedBy: roleMeta["welfare"]?.name || "Dr. R. Karthik",
            editorRole: "Student Welfare",
            action: "Accommodation Updated",
            institution: DEFAULT_INSTITUTION,
            block: updatedStudent.hostelName || "Main Campus",
            actionDetails:
              changeMeta?.actionDetails ||
              `Updated residence to ${updatedStudent.accommodationType} for ${updatedStudent.name} (${updatedStudent.registerNumber})`,
            comments:
              changeMeta?.comments ||
              updatedStudent.accommodationNotes ||
              `Updated ${updatedStudent.accommodationType} residence details.`,
            changes: changeMeta?.changes,
          };
          handleUpdateStudent(updatedStudent, auditLog);
        }}
      />
    );
    else content = <WelfareHome go={go} logs={logs} />;
  } else if (role === "manager") {
    if (screen === "manager-students") content = <ManagerStudentDirectory go={go} students={studentsList} onUpdateStudent={handleUpdateStudent} permissions={managerEditPermissions} editorName={roleMeta.manager.name} editorRole="Institute Manager" onAddAuditLog={addAuditLog} />;
    else if (screen === "add-student") content = <ManualAddStudent go={go} onAddStudent={handleAddStudent} editorName={roleMeta.manager.name} editorRole="Institute Manager" />;
    else if (screen === "campus-entries") content = <CampusEntries go={go} reviews={reviews} scope="institution" fieldVisibility={effectiveFieldVisibility} logs={logs} />;
    else if (screen === "institution-users") content = <InstitutionUserDirectory go={go} />;
    else if (screen === "admin-audit-logs") content = <AuditLogsTable go={go} auditLogs={auditLogs} scope="institution" />;
    else content = <OversightHome role={role} go={go} logs={logs} reviews={reviews} />;
  } else if (role === "admin") {
    if (screen === "users") content = <UserAdministration go={go} onAddAuditLog={addAuditLog} />;
    else if (screen === "admin-locations") content = <AdminLocationsDirectory go={(s: string) => go(s as Screen)} onLocationsChanged={setLiveLocations} onAddAuditLog={addAuditLog} />;
    else if (screen === "campus-entries") content = <CampusEntries go={go} reviews={reviews} fieldVisibility={effectiveFieldVisibility} logs={logs} liveLocations={liveLocations} />;
    else if (screen === "login-logs") content = <Worklog go={go} session={session} logs={logs} />;
    else if (screen === "admin-bulk-students") content = <AdminBulkStudentImport go={go} onBulkImport={handleBulkImportStudents} />;
    else if (screen === "admin-audit-logs") content = <AuditLogsTable go={go} auditLogs={auditLogs} scope="admin" />;
    else if (screen === "admin-access-settings") content = <AdminAccessSettings go={go} fieldVisibility={adminLogFieldVisibility} onSaveFieldVisibility={handleSaveFieldVisibility} roleFieldVisibility={roleFieldVisibility} onSaveRoleFieldVisibility={handleSaveRoleFieldVisibility} permissions={managerEditPermissions} onSavePermissions={handleSaveManagerPermissions} csoPermissions={csoEditPermissions} onSaveCsoPermissions={handleSaveCsoPermissions} />;
    else if (screen === "admin-db-clearance") content = <AdminDbClearance go={(s: string) => go(s as Screen)} onAddAuditLog={addAuditLog} onDataCleared={scope => {
      if (scope === "all_data") {
        setLogs([]);
        setReviews({});
        setAuditLogs([]);
        setStudentsList([]);
        studentMatches.length = 0;
        try {
          localStorage.removeItem("campus_secure_custom_logs");
          localStorage.removeItem("campus_secure_reviews");
          localStorage.removeItem("campus_secure_audit_logs");
          localStorage.removeItem("campus_secure_students");
        } catch (e) {}
        return;
      }
      if (scope === "audit_logs") {
        setAuditLogs([]);
        try { localStorage.removeItem("campus_secure_audit_logs"); } catch (e) {}
        return;
      }
      if (scope === "entry_records") {
        setLogs([]);
        setReviews({});
        try {
          localStorage.removeItem("campus_secure_custom_logs");
          localStorage.removeItem("campus_secure_reviews");
        } catch (e) {}
        return;
      }
      if (scope === "non_severe_entries" || scope === "unauthorised_only" || scope === "flagged_only" || scope === "auto") {
        try { localStorage.removeItem("campus_secure_custom_logs"); } catch (e) {}
        const token = session?.token || localStorage.getItem("campus_token") || "";
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        fetch(`${API_BASE_URL}/api/v1/access-logs/?limit=300`, { headers })
          .then(res => (res.ok ? res.json() : null))
          .then((data: any[] | null) => {
            if (Array.isArray(data)) setLogs(data.map(mapBackendAccessLogToRecord));
          })
          .catch(() => {});
      }
    }} />;
    else content = <AdminHome go={go} logs={logs} reviews={reviews} liveLocations={liveLocations} />;
  } else {
    if (screen === "logs") content = <Logs role="students" reviews={reviews} logs={logs} />;
    else if (screen === "workload") content = <Worklog go={go} scope="student-affairs" session={session} logs={logs} />;
    else content = <StudentAffairsHome go={go} logs={logs} />;
  }

  const isAuthScreen = screen === "login" || screen === "forgot";
  const isWebPortal = !isAuthScreen && isWebPortalRole(role);
  const hasPortalReports =
    screen !== "login" &&
    screen !== "forgot" &&
    ["security", "supervisor", "cso", "manager", "admin"].includes(role);
  const [webReports, setWebReports] = useState<SecurityReport[]>([]);
  const [webAdminRequests, setWebAdminRequests] = useState<any[]>([]);
  useEffect(() => {
    if (!hasPortalReports || !session?.token) {
      setWebReports([]);
      setWebAdminRequests([]);
      return;
    }
    let active = true;
    fetchReports()
      .then(data => {
        if (active && Array.isArray(data)) {
          setWebReports(data);
        }
      })
      .catch(() => {});
    if (role === "admin") {
      fetch(`${API_BASE_URL}/api/v1/manager-requests/`)
        .then(res => (res.ok ? res.json() : []))
        .then(data => {
          if (active && Array.isArray(data)) {
            setWebAdminRequests(data);
          }
        })
        .catch(() => {});
    } else {
      setWebAdminRequests([]);
    }
    return () => {
      active = false;
    };
  }, [hasPortalReports, session?.token, role, screen, logs, reviews]);

  const webNotifications = useMemo<WebAlertNotification[]>(() => {
    const reportItems: WebAlertNotification[] = webReports
      .filter(r => r.status !== "ACTION TAKEN" && r.status !== "REVOKED")
      .map(r => ({
        id: `rpt-${r.report_id}`,
        kind: r.classification === "UNAUTHORISED" ? "unauthorised" : "misbehave",
        title: r.person_name || "Incident Alert",
        subtitle:
          r.classification === "UNAUTHORISED"
            ? r.security_comments || "Unauthorised entry escalated for review"
            : r.security_comments || "Misbehaviour report awaiting CSO review",
        location: r.location_block || "Main Gate",
        time: formatUnauthorizedDateTime(backendTimestampToLocal(r.created_at).dateTime),
        status: r.status,
        tone: r.classification === "UNAUTHORISED" ? "red" : "amber",
      }));
    const accessItems: WebAlertNotification[] = logs
      .filter(row => row.accessCategory === "Unauthorized")
      .slice(0, 12)
      .map(row => {
        const rev = reviewFor(reviews, row);
        const pending = rev.status === "Pending Verification";
        return {
          id: `acc-${recordKey(row)}`,
          kind: "unauthorised",
          title: getUnauthorizedName(row, reviews),
          subtitle: getUnauthorizedAction(reviews, row),
          location: getUnauthorizedLocation(row, reviews),
          time: getUnauthorizedDateTime(row, reviews),
          status: pending ? "Pending Verification" : rev.status,
          tone: pending ? "red" : reviewTone(rev.status),
        };
      });
    return [...reportItems, ...accessItems].slice(0, 15);
  }, [webReports, logs, reviews]);

  const portalAlertsCount = useMemo(() => {
    const reportCount = getDedupedPortalReports(webReports, role).length;
    const alertRowCount = getDedupedAlertRows(logs, role).length;
    const requestCount = role === "admin" ? webAdminRequests.length : 0;
    return reportCount + alertRowCount + requestCount;
  }, [webReports, logs, role, webAdminRequests]);
  const navScreens: Screen[] = ["home", "scan", "logs", "workload", "assignments", "audit", "users", "institution-users", "campus-entries", "login-logs", "visitor-pass", "pass-records", "welfare-logs", "manager-students", "admin-locations", "admin-audit-logs", "admin-access-settings", "admin-db-clearance", "admin-bulk-students", "admin-securities", "accommodation-details"];
  const showNav = !isWebPortal && screen !== "login" && (navScreens.includes(screen) || (role === "manager" && screen === "profile"));
  return (
    <LanguageProvider activeRole={isAuthScreen ? "" : role}>
      <div className={isWebPortal ? "app-shell web-portal-shell" : isAuthScreen ? "app-shell auth-portal-shell" : "app-shell"}>
        <Page
          role={role}
          active={screen}
          go={go}
          nav={showNav}
          webLayout={isWebPortal}
          session={session}
          onLogout={() => { void handleLogout(); }}
          alertCount={portalAlertsCount}
          notifications={webNotifications}
        >
          {content}
        </Page>
      </div>
    </LanguageProvider>
  );
}
