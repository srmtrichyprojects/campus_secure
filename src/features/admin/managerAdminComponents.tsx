import { useState, useRef, useEffect, useMemo, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import * as XLSX from "xlsx";
import { API_BASE_URL } from "@/core/api/apiConfig"
import { apiFetch } from "@/core/api/httpClient"
import { MAX_EXCEL_FILE_BYTES } from "@/core/security/excelSafe"
import { sanitizeMediaSrc } from "@/core/security/mediaSanitize";
import { getStoredSession } from "@/core/auth/authSession";
import { saveOrShareBlob } from "@/core/platform/mobileDownloads";
import { ensureCameraPermission } from "@/core/platform/cameraPermissions";
import { getPhotoDeviationClass } from "@/core/config/photoTheme";
import { nowLocalAuditTimestamps } from "@/core/utils/timeUtils";
import {
  CANONICAL_INSTITUTIONS,
  DEFAULT_INSTITUTION,
  INSTITUTION_BLOCKS,
  INSTITUTION_DEPARTMENTS,
  institutionIdFromName,
  institutionNameFromId,
  isManagerInstitution,
  normalizeInstitutionName,
  type CampusLocationItem,
  type CanonicalInstitution,
} from "@/core/config/institutions";
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  CircleUserRound,
  Clock3,
  Database,
  DoorOpen,
  Download,
  Edit2,
  Eye,
  EyeOff,
  FileClock,
  FileSpreadsheet,
  History,
  IdCard,
  ImagePlus,
  Lock,
  MapPin,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  Trash2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  TicketCheck,
  Upload,
  UploadCloud,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { StudentMatch, Screen, Role } from "@/core/types";

export type AuditLogItem = {
  id: string;
  requestId?: string;
  timestamp: string;
  dateTime: string;
  editedBy: string;
  editorRole: "Institute Manager" | "Super admin" | "Campus Supervisor" | "CSO" | "System";
  action:
    | "Student Added"
    | "Student Details Updated"
    | "Accommodation Updated"
    | "Bulk Students Imported"
    | "User Created"
    | "User Details Updated"
    | "User Status Changed"
    | "Security Assignment Updated"
    | "Settings Modified"
    | "Access Permissions Updated"
    | "Request Sent to Admin"
    | "Request Viewed by Admin"
    | "Admin Reply Sent"
    | "Notification Delivered"
    | "Action Report Submitted"
    | "Location Created"
    | "Location Updated"
    | "Location Deleted"
    | "DB Clearance Executed"
    | "DB Clearance Policy Updated";
  institution: string;
  block?: string;
  actionDetails: string;
  comments: string;
  changes?: { field: string; oldVal: string; newVal: string }[];
  details?: Record<string, any>;
};

export type LogFieldVisibility = {
  name: boolean;
  registerNumber: boolean;
  class: boolean;
  department: boolean;
  year: boolean;
  batch: boolean;
  institute: boolean;
  accommodationType: boolean;
  hostelName: boolean;
  roomNumber: boolean;
  transportationType: boolean;
  location: boolean;
  boardingPoint: boolean;
  routeNumber: boolean;
};

export const DEFAULT_LOG_FIELD_VISIBILITY: LogFieldVisibility = {
  name: true,
  registerNumber: true,
  class: true,
  department: true,
  year: true,
  batch: true,
  institute: true,
  accommodationType: true,
  hostelName: true,
  roomNumber: true,
  transportationType: true,
  location: true,
  boardingPoint: true,
  routeNumber: true,
};

export type VisibilityRoleKey =
  | "security"
  | "supervisor"
  | "cso"
  | "manager"
  | "warden"
  | "welfare"
  | "admin";

export const VISIBILITY_ROLE_OPTIONS: Array<{ key: VisibilityRoleKey; label: string }> = [
  { key: "security", label: "Security" },
  { key: "supervisor", label: "Campus Supervisor" },
  { key: "cso", label: "CSO" },
  { key: "manager", label: "Institute Manager" },
  { key: "warden", label: "Hostel Warden" },
  { key: "welfare", label: "Student Welfare" },
  { key: "admin", label: "Super Admin" },
];

export type RoleFieldVisibilityMap = Record<VisibilityRoleKey, LogFieldVisibility>;

export const DEFAULT_ROLE_FIELD_VISIBILITY: RoleFieldVisibilityMap = {
  security: { ...DEFAULT_LOG_FIELD_VISIBILITY },
  supervisor: { ...DEFAULT_LOG_FIELD_VISIBILITY },
  cso: { ...DEFAULT_LOG_FIELD_VISIBILITY },
  manager: { ...DEFAULT_LOG_FIELD_VISIBILITY },
  warden: { ...DEFAULT_LOG_FIELD_VISIBILITY },
  welfare: { ...DEFAULT_LOG_FIELD_VISIBILITY },
  admin: { ...DEFAULT_LOG_FIELD_VISIBILITY },
};

export type ManagerEditPermissions = {
  name: boolean;
  department: boolean;
  year: boolean;
  batch: boolean;
  section: boolean;
  accommodationType: boolean;
  hostelName: boolean;
  roomNumber: boolean;
  transportationType: boolean;
  residentialLocation: boolean;
  boardingPoint: boolean;
  routeNumber: boolean;
};

export const DEFAULT_MANAGER_EDIT_PERMISSIONS: ManagerEditPermissions = {
  name: true,
  department: true,
  year: true,
  batch: true,
  section: true,
  accommodationType: true,
  hostelName: true,
  roomNumber: true,
  transportationType: true,
  residentialLocation: true,
  boardingPoint: true,
  routeNumber: true,
};

export type CsoEditPermissions = {
  name: boolean;
  employeeId: boolean;
  phone: boolean;
  currentGate: boolean;
  shiftName: boolean;
  shiftTiming: boolean;
  dutyStatus: boolean;
  accountStatus: boolean;
};

export const DEFAULT_CSO_EDIT_PERMISSIONS: CsoEditPermissions = {
  name: true,
  employeeId: true,
  phone: true,
  currentGate: true,
  shiftName: true,
  shiftTiming: true,
  dutyStatus: true,
  accountStatus: true,
};

export const DEFAULT_AUDIT_LOGS: AuditLogItem[] = [];

// Helper: auto-compute academic batch from Year of study
export function computeBatchFromYear(yr?: string): string {
  const norm = (yr || "I").replace(/year/gi, "").trim().toUpperCase();
  if (norm === "1" || norm === "I" || norm === "FIRST") return "2026-2030";
  if (norm === "2" || norm === "II" || norm === "SECOND") return "2025-2029";
  if (norm === "3" || norm === "III" || norm === "THIRD") return "2024-2028";
  if (norm === "4" || norm === "IV" || norm === "FOURTH") return "2023-2027";
  return "2026-2030";
}

function extractDriveFileIdFromValue(raw?: string | null): string | null {
  const val = (raw || "").trim();
  if (!val) return null;
  const first = val.includes(",") && !val.startsWith("data:") ? val.split(",")[0].trim() : val;
  if (/^[A-Za-z0-9_-]{24,64}$/.test(first)) return first;
  const dMatch = first.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
  if (dMatch?.[1]) return dMatch[1];
  const qMatch = first.match(/[?&]id=([^&#]+)/i);
  if (qMatch?.[1] && /google\.com/i.test(first)) return qMatch[1];
  return null;
}

function formatPhotoPreviewSrc(photo?: string | null): string {
  const val = (photo || "").trim();
  if (!val) return "";
  const id = extractDriveFileIdFromValue(val);
  if (id) return `https://drive.google.com/thumbnail?id=${id}&sz=w256`;
  return sanitizeMediaSrc(val);
}

function getFallbackMediaSrc(photo?: string | null): string | null {
  const val = (photo || "").trim();
  if (!val) return null;
  if (val.startsWith("/faces/enrolled/")) {
    const filename = val.slice("/faces/enrolled/".length);
    if (filename) return `${API_BASE_URL}/media/student_photos/${filename}`;
  }
  if (val.startsWith("/faces/captured/")) {
    const filename = val.slice("/faces/captured/".length);
    const subdir = filename.startsWith("proof_") ? "proofs" : "intruders";
    if (filename) return `${API_BASE_URL}/media/${subdir}/${filename}`;
  }
  return null;
}

// Helper: dynamic class code formatter
export function computeClassCode(dept: string, yr: string, sec: string, reg?: string): string {
  let deptCode = "GEN";
  const d = (dept || "").trim();
  const r = (reg || "").toUpperCase();

  if (/information technology|\bit\b/i.test(d)) {
    deptCode = "IT";
  } else if (/computer science|\bcse\b/i.test(d)) {
    deptCode = "CSE";
  } else if (/electronics|\bece\b/i.test(d)) {
    deptCode = "ECE";
  } else if (/medicine|surgery|\bmbbs\b/i.test(d)) {
    deptCode = "MED";
  } else if (/laboratory|technology|\bmlt\b|\bahs\b/i.test(d)) {
    deptCode = "MLT";
  } else if (/mechanical|\bmech\b/i.test(d)) {
    deptCode = "MECH";
  } else if (/nursing/i.test(d)) {
    deptCode = "NUR";
  } else if (/physiotherapy|\bbpt\b/i.test(d)) {
    deptCode = "BPT";
  } else {
    const match = r.match(/^[0-9]{2}([A-Za-z]+)/);
    if (match && match[1]) {
      deptCode = match[1].toUpperCase();
    } else if (d.length >= 2) {
      deptCode = d.slice(0, 3).toUpperCase();
    }
  }

  let y = (yr || "II").replace(/year/gi, "").trim();
  if (y === "1" || y === "First") y = "I";
  else if (y === "2" || y === "Second") y = "II";
  else if (y === "3" || y === "Third") y = "III";
  else if (y === "4" || y === "Fourth") y = "IV";

  const s = (sec || "C").trim().toUpperCase();
  return `${deptCode}-${y}-${s}`;
}

// -------------------------------------------------------------
// 1. MANUAL ADD STUDENT COMPONENT (Institute Manager)
// -------------------------------------------------------------
export function ManualAddStudent({
  go,
  onAddStudent,
  editorName = "Priya Raman",
  editorRole = "Institute Manager",
  institutionName,
}: {
  go: (screen: Screen) => void;
  onAddStudent: (student: StudentMatch, auditLog: AuditLogItem) => Promise<StudentMatch | void> | void;
  editorName?: string;
  editorRole?: AuditLogItem["editorRole"];
  institutionName?: string;
}) {
  const managerInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const [name, setName] = useState("");
  const [registerNumber, setRegisterNumber] = useState("");
  const [institute, setInstitute] = useState<string>(managerInstitution);
  const availableDepartments =
    INSTITUTION_DEPARTMENTS[normalizeInstitutionName(institute) as CanonicalInstitution] ||
    INSTITUTION_DEPARTMENTS[DEFAULT_INSTITUTION];
  const [department, setDepartment] = useState<string>(
    INSTITUTION_DEPARTMENTS[DEFAULT_INSTITUTION]?.[0] || "B.Tech Computer Science and Engineering",
  );
  const [year, setYear] = useState("I");
  const [batch, setBatch] = useState("2026-2030");
  const [section, setSection] = useState("A");
  const [accommodationType, setAccommodationType] = useState<"Day Scholar" | "Hosteller">("Day Scholar");
  const [hostelName, setHostelName] = useState("Bharathi Hostel");
  const [roomNumber, setRoomNumber] = useState("");
  const [transportationType, setTransportationType] = useState<"Own Vehicle" | "Transport">("Own Vehicle");
  const [residentialLocation, setResidentialLocation] = useState("");
  const [boardingPoint, setBoardingPoint] = useState("");
  const [routeNumber, setRouteNumber] = useState("");
  const [localAddress, setLocalAddress] = useState("");
  const [permanentAddress, setPermanentAddress] = useState("");
  const [sameAsLocalAddress, setSameAsLocalAddress] = useState(false);
  const [enrollmentComment, setEnrollmentComment] = useState("");

  // Photo state
  const [photoSource, setPhotoSource] = useState<"file" | "camera">("file");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Training & feedback
  const [training, setTraining] = useState(false);
  const [trainingStep, setTrainingStep] = useState(0);
  const [enrollmentError, setEnrollmentError] = useState<string | null>(null);
  const [createdStudent, setCreatedStudent] = useState<StudentMatch | null>(null);

  const classCode = computeClassCode(department, year, section, registerNumber);

  // Initialize camera when camera tab is selected
  useEffect(() => {
    if (photoSource === "camera") {
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [photoSource]);

  const startCamera = async () => {
    setCameraError("");
    try {
      await ensureCameraPermission();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch (e: any) {
      setCameraError("Camera access unavailable. You can choose a photo from your gallery.");
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const capturePhotoFromCamera = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth || 480;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
      setPhotoUrl(dataUrl);
      setEnrollmentError(null);
      stopCamera();
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = evt => {
      setPhotoUrl(evt.target?.result as string);
      setEnrollmentError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setEnrollmentError(null);
    if (!name.trim() || !registerNumber.trim()) {
      setEnrollmentError("Please enter Name and Register Number.");
      return;
    }

    const finalPhoto = photoUrl || undefined;
    setTraining(true);
    setTrainingStep(1);

    const stepTimer1 = window.setTimeout(() => setTrainingStep(2), 350);

    try {
      const initials = name
        .split(" ")
        .map(part => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "ST";

      const resolvedAddress = residentialLocation.trim() || localAddress.trim() || undefined;
      const newStudent: StudentMatch = {
        initials,
        name: name.trim(),
        registerNumber: registerNumber.trim().toUpperCase(),
        department,
        year,
        batch,
        section,
        classCode,
        institute: editorRole === "Institute Manager" ? managerInstitution : normalizeInstitutionName(institute),
        similarity: 98,
        accommodationType,
        hostelName: accommodationType === "Hosteller" ? hostelName : undefined,
        roomNumber: accommodationType === "Hosteller" ? roomNumber : undefined,
        transportationType: accommodationType === "Day Scholar" ? transportationType : undefined,
        transport: accommodationType === "Day Scholar" ? transportationType : undefined,
        residentialAddress: resolvedAddress,
        residentialLocation: resolvedAddress,
        location: resolvedAddress,
        boardingPoint: accommodationType === "Day Scholar" && transportationType === "Transport" ? boardingPoint : undefined,
        routeNumber: accommodationType === "Day Scholar" && transportationType === "Transport" ? routeNumber : undefined,
        localAddress: localAddress.trim() || resolvedAddress || undefined,
        permanentAddress: (sameAsLocalAddress ? localAddress : permanentAddress).trim() || undefined,
        photo: finalPhoto,
      };

      const { timestamp: timeStr, dateTime: isoDateTime } = nowLocalAuditTimestamps();

      const auditLog: AuditLogItem = {
        id: `AUD-ADD-${Date.now()}`,
        timestamp: timeStr,
        dateTime: isoDateTime,
        editedBy: editorName,
        editorRole,
        action: "Student Added",
        institution: editorRole === "Institute Manager" ? managerInstitution : normalizeInstitutionName(institute),
        block: "Main Campus",
        actionDetails: `Added student ${newStudent.name}`,
        comments: formatAuditComment(enrollmentComment),
        changes: [
          { field: "Full Name", oldVal: "(New Record)", newVal: newStudent.name },
          { field: "Register Number", oldVal: "(New Record)", newVal: newStudent.registerNumber },
          { field: "Institution", oldVal: "(New Record)", newVal: newStudent.institute },
          { field: "Class", oldVal: "(New Record)", newVal: classCode },
          { field: "Department", oldVal: "(New Record)", newVal: department },
          { field: "Year", oldVal: "(New Record)", newVal: year },
          { field: "Batch", oldVal: "(New Record)", newVal: batch },
          { field: "Section", oldVal: "(New Record)", newVal: section },
          { field: "Accommodation", oldVal: "(New Record)", newVal: accommodationType },
          ...(resolvedAddress ? [{ field: "Location", oldVal: "(New Record)", newVal: resolvedAddress }] : []),
          ...(accommodationType === "Day Scholar" && transportationType === "Own Vehicle"
            ? [{ field: "Mode of Transport", oldVal: "(New Record)", newVal: "Own Vehicle" }]
            : accommodationType === "Day Scholar"
            ? [
                { field: "Mode of Transport", oldVal: "(New Record)", newVal: "Transport" },
                { field: "Boarding Point", oldVal: "(New Record)", newVal: boardingPoint },
                { field: "Route Number", oldVal: "(New Record)", newVal: routeNumber },
              ]
            : [
                { field: "Hostel Name", oldVal: "(New Record)", newVal: hostelName },
                { field: "Room Number", oldVal: "(New Record)", newVal: roomNumber },
              ]),
          ...(localAddress.trim() ? [{ field: "Local Address", oldVal: "(New Record)", newVal: localAddress.trim() }] : []),
          ...((sameAsLocalAddress ? localAddress : permanentAddress).trim()
            ? [{ field: "Permanent Address", oldVal: "(New Record)", newVal: (sameAsLocalAddress ? localAddress : permanentAddress).trim() }]
            : []),
        ],
      };

      const persisted = await onAddStudent(newStudent, auditLog);
      window.clearTimeout(stepTimer1);
      setTrainingStep(3);
      setTraining(false);
      setCreatedStudent((persisted as StudentMatch) || newStudent);
    } catch (err: any) {
      window.clearTimeout(stepTimer1);
      setTraining(false);
      setTrainingStep(0);
      setEnrollmentError(err?.message || "Failed to enroll student biometrics. Please check the photo and try again.");
    }
  };

  if (createdStudent) {
    return (
      <>
        <div className="top-bar">
          <button className="top-bar-back" onClick={() => go("manager-students")}>
            <ChevronRight style={{ transform: "rotate(180deg)" }} size={20} />
          </button>
          <div>
            <h1>Student Enrolled</h1>
            <p>Biometric Model Trained</p>
          </div>
        </div>
        <div className="page-content">
          <div className="success-page" style={{ paddingTop: "20px" }}>
            <div className="success-symbol">
              <ShieldCheck size={38} />
            </div>
            <div className="status green">FACE MODEL TRAINED</div>
            <h1 style={{ marginTop: "12px" }}>{createdStudent.name}</h1>
            <p>{createdStudent.registerNumber} · Enrolled into Campus Secure</p>

            {createdStudent.photo && (
              <div style={{ margin: "16px 0", textAlign: "center" }}>
                <img
                  src={createdStudent.photo}
                  alt={createdStudent.name}
                  className={getPhotoDeviationClass({
                    accommodationType: createdStudent.accommodationType,
                    transportationType: createdStudent.transportationType,
                    routeNumber: createdStudent.routeNumber,
                  })}
                  style={{ width: "110px", height: "110px", borderRadius: "14px", objectFit: "cover" }}
                />
              </div>
            )}

            <section className="success-receipt" style={{ textAlign: "left" }}>
              <div><span>Class Code</span><strong>{createdStudent.classCode}</strong></div>
              <div><span>Department</span><strong>{createdStudent.department}</strong></div>
              <div><span>Institution</span><strong>{createdStudent.institute}</strong></div>
              <div><span>Accommodation</span><strong>{createdStudent.accommodationType}</strong></div>
              {createdStudent.transportationType === "Own Vehicle" && (
                <>
                  <div><span>Transport</span><strong>Own Vehicle</strong></div>
                  {(createdStudent.residentialAddress || createdStudent.location) && (
                    <div><span>Location</span><strong>{createdStudent.residentialAddress || createdStudent.location}</strong></div>
                  )}
                </>
              )}
              {(createdStudent.transportationType === "College Bus" || createdStudent.transportationType === "Transport") && (
                <>
                  <div><span>Transport</span><strong>{createdStudent.transportationType}</strong></div>
                  <div><span>Boarding</span><strong>{createdStudent.boardingPoint}</strong></div>
                  <div><span>Route</span><strong>{createdStudent.routeNumber}</strong></div>
                </>
              )}
              {createdStudent.accommodationType === "Hosteller" && (
                <>
                  <div><span>Hostel</span><strong>{createdStudent.hostelName}</strong></div>
                  <div><span>Room</span><strong>{createdStudent.roomNumber}</strong></div>
                </>
              )}
              <div><span>Biometric Status</span><strong>Trained & Active</strong></div>
            </section>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", width: "100%", marginTop: "16px" }}>
              <button
                className="btn primary"
                onClick={() => {
                  setCreatedStudent(null);
                  setName("");
                  setRegisterNumber("");
                  setPhotoUrl(null);
                  setLocalAddress("");
                  setPermanentAddress("");
                  setSameAsLocalAddress(false);
                  setEnrollmentComment("");
                }}
              >
                <Plus size={17} /> Add another student
              </button>
              <button className="btn secondary" onClick={() => go("manager-students")}>
                View all students
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="page-content cso-web-page">
      <section className="cso-web-toolbar-card">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <button
            type="button"
            className="cso-bulk-toggle-btn"
            onClick={() => go("manager-students")}
          >
            <ChevronRight style={{ transform: "rotate(180deg)" }} size={15} />
            Back to Student Directory
          </button>
          <div className="cso-toolbar-title-group">
            <h2>Add Student</h2>
            <p>{editorRole === "Institute Manager" ? managerInstitution : normalizeInstitutionName(institute)} · Manual Entry &amp; Face Enrollment</p>
          </div>
        </div>
      </section>

      <form className="form-page manager-add-student-form" onSubmit={handleSubmit}>
        <div className="form-stack guard-form">
          <label className="field">
            <span>Full Name <b>*</b></span>
            <input
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Arun Kumar"
            />
          </label>

          <label className="field">
            <span>Register Number <b>*</b></span>
            <input
              required
              value={registerNumber}
              onChange={e => setRegisterNumber(e.target.value)}
              placeholder="e.g. 23IT1042"
              autoCapitalize="characters"
            />
          </label>

          <label className="field">
            <span>Institution</span>
            {editorRole === "Institute Manager" ? (
              <input readOnly value={managerInstitution} className="locked-input" />
            ) : (
              <select
                value={institute}
                onChange={e => {
                  const nextInst = e.target.value;
                  setInstitute(nextInst);
                  const nextDepts = INSTITUTION_DEPARTMENTS[normalizeInstitutionName(nextInst) as CanonicalInstitution] || [];
                  if (nextDepts.length > 0 && !nextDepts.includes(department)) {
                    setDepartment(nextDepts[0]);
                  }
                }}
              >
                {CANONICAL_INSTITUTIONS.map(inst => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </select>
            )}
          </label>

          <label className="field">
            <span>Department <b>*</b></span>
            <select value={department} onChange={e => setDepartment(e.target.value)}>
              {availableDepartments.map(dept => (
                <option key={dept} value={dept}>{dept}</option>
              ))}
            </select>
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
            <label className="field">
              <span>Year</span>
              <select
                value={year}
                onChange={e => {
                  const nextYear = e.target.value;
                  setYear(nextYear);
                  setBatch(computeBatchFromYear(nextYear));
                }}
              >
                <option value="I">I Year</option>
                <option value="II">II Year</option>
                <option value="III">III Year</option>
                <option value="IV">IV Year</option>
              </select>
            </label>

            <label className="field">
              <span>Section</span>
              <select value={section} onChange={e => setSection(e.target.value)}>
                {["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"].map(sec => (
                  <option key={sec} value={sec}>Sec {sec}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Batch</span>
              <input value={batch} onChange={e => setBatch(e.target.value)} placeholder="2026-2030" />
            </label>
          </div>

          <label className="field">
            <span>Accommodation Type</span>
            <select
              value={accommodationType}
              onChange={e => setAccommodationType(e.target.value as "Day Scholar" | "Hosteller")}
            >
              <option value="Hosteller">Hosteller</option>
              <option value="Day Scholar">Day Scholar</option>
            </select>
          </label>

          {accommodationType === "Hosteller" && (
            <>
              <label className="field">
                <span>Hostel Name</span>
                <select value={hostelName} onChange={e => setHostelName(e.target.value)}>
                  <option value="Bharathi Hostel">Bharathi Hostel</option>
                  <option value="Cauvery Hostel">Cauvery Hostel</option>
                  <option value="Ganga Hostel">Ganga Hostel</option>
                </select>
              </label>

              <label className="field">
                <span>Room Number</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={roomNumber}
                  onChange={e => setRoomNumber(e.target.value.replace(/\D/g, ""))}
                  placeholder="e.g. 204"
                />
              </label>
            </>
          )}

          {accommodationType === "Day Scholar" && (
            <>
              <label className="field">
                <span>Mode of Transport</span>
                <select
                  value={transportationType}
                  onChange={e => setTransportationType(e.target.value as "Own Vehicle" | "Transport")}
                >
                  <option value="Own Vehicle">Own Vehicle</option>
                  <option value="Transport">Transport</option>
                </select>
              </label>

              {transportationType === "Transport" && (
                <>
                  <label className="field">
                    <span>Boarding Point</span>
                    <input
                      value={boardingPoint}
                      onChange={e => setBoardingPoint(e.target.value)}
                      placeholder="e.g. Trichy Central Junction"
                    />
                  </label>

                  <label className="field">
                    <span>Route Number</span>
                    <input
                      value={routeNumber}
                      onChange={e => setRouteNumber(e.target.value)}
                      placeholder="e.g. Route M-14"
                    />
                  </label>
                </>
              )}
            </>
          )}

          <label className="field">
            <span>Location</span>
            <input
              value={residentialLocation}
              onChange={e => setResidentialLocation(e.target.value)}
              placeholder="e.g. Thillai Nagar, Trichy"
            />
          </label>

          <label className="field">
            <span>Local Address</span>
            <textarea
              rows={2}
              value={localAddress}
              onChange={e => {
                const nextLocal = e.target.value;
                setLocalAddress(nextLocal);
                if (sameAsLocalAddress) {
                  setPermanentAddress(nextLocal);
                }
              }}
              placeholder="Enter current / local residential address"
            />
          </label>

          <div className="field">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
              <span>Permanent Address</span>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "11.5px",
                  fontWeight: "600",
                  color: "#2563eb",
                  cursor: "pointer",
                  textTransform: "none",
                  whiteSpace: "nowrap",
                }}
              >
                <input
                  type="checkbox"
                  className="same-address-checkbox"
                  checked={sameAsLocalAddress}
                  onChange={e => {
                    const checked = e.target.checked;
                    setSameAsLocalAddress(checked);
                    if (checked) {
                      setPermanentAddress(localAddress);
                    }
                  }}
                />
                Same as Local Address
              </label>
            </div>
            <textarea
              rows={2}
              value={sameAsLocalAddress ? localAddress : permanentAddress}
              onChange={e => {
                setSameAsLocalAddress(false);
                setPermanentAddress(e.target.value);
              }}
              placeholder="Enter permanent home address"
            />
          </div>

          {/* Student Photo Upload & Live Camera Options */}
          <div className="form-span-full" style={{ marginTop: "6px" }}>
            <span style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "6px" }}>
              Student Photo (for Face Recognition Training) <b>*</b>
            </span>

            <div className="photo-source-tabs">
              <button
                type="button"
                className={`photo-tab-btn ${photoSource === "file" ? "active" : ""}`}
                onClick={() => setPhotoSource("file")}
              >
                <ImagePlus size={16} /> Choose from Gallery
              </button>
              <button
                type="button"
                className={`photo-tab-btn ${photoSource === "camera" ? "active" : ""}`}
                onClick={() => setPhotoSource("camera")}
              >
                <Camera size={16} /> Take Photo Now
              </button>
            </div>

            {photoSource === "file" && (
              <div className="photo-preview-wrap">
                {photoUrl ? (
                  <>
                    <img
                      src={photoUrl}
                      alt="Preview"
                      className={`photo-preview-img ${getPhotoDeviationClass({
                        accommodationType,
                        transportationType: accommodationType === "Day Scholar" ? transportationType : undefined,
                        routeNumber: accommodationType === "Day Scholar" && transportationType === "Transport" ? routeNumber : undefined,
                      })}`}
                    />
                    <button type="button" className="text-action" onClick={() => setPhotoUrl(null)}>
                      Remove / Choose another photo
                    </button>
                  </>
                ) : (
                  <>
                    <UploadCloud size={32} color="#64748b" />
                    <span style={{ fontSize: "12px", color: "#475569" }}>
                      Select face photo from your gallery
                    </span>
                    <label className="btn secondary" style={{ cursor: "pointer", marginTop: "4px" }}>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileUpload}
                        style={{ display: "none" }}
                      />
                      Choose Image from Gallery
                    </label>
                  </>
                )}
              </div>
            )}

            {photoSource === "camera" && (
              <div style={{ marginBottom: "14px" }}>
                {photoUrl ? (
                  <div className="photo-preview-wrap">
                    <img
                      src={photoUrl}
                      alt="Captured"
                      className={`photo-preview-img ${getPhotoDeviationClass({
                        accommodationType,
                        transportationType: accommodationType === "Day Scholar" ? transportationType : undefined,
                        routeNumber: accommodationType === "Day Scholar" && transportationType === "Transport" ? routeNumber : undefined,
                      })}`}
                    />
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        setPhotoUrl(null);
                        startCamera();
                      }}
                    >
                      <RefreshCw size={14} /> Retake Photo
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="camera-snap-box">
                      {cameraError ? (
                        <p style={{ color: "#ef4444", padding: "12px", textAlign: "center", fontSize: "12px" }}>
                          {cameraError}
                        </p>
                      ) : (
                        <video ref={videoRef} autoPlay playsInline muted className="camera-snap-video" />
                      )}
                    </div>
                    {cameraActive && (
                      <button
                        type="button"
                        className="btn primary"
                        style={{ width: "100%" }}
                        onClick={capturePhotoFromCamera}
                      >
                        <Camera size={16} /> Snap Photo Now
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <label className="field" style={{ marginTop: "8px" }}>
            <span>Comments / Reason</span>
            <textarea
              rows={2}
              value={enrollmentComment}
              onChange={e => setEnrollmentComment(e.target.value)}
              placeholder="Reason or notes for enrolling this student (e.g. New admission / Transfer)..."
            />
          </label>
        </div>

        {training && (
          <div className="training-progress-card">
            <Sparkles size={24} color="#3b82f6" />
            <h3 style={{ margin: "6px 0 2px" }}>Training AI Biometric Model...</h3>
            <p style={{ fontSize: "12px", color: "#64748b" }}>
              {trainingStep === 1 && "Extracting 128-d face embedding vector..."}
              {trainingStep === 2 && "Enrolling profile in SFace & YuNet gallery..."}
              {trainingStep === 3 && "Model optimization & database sync complete!"}
            </p>
            <div className="training-bar-wrap">
              <div
                className="training-bar-fill"
                style={{ width: trainingStep === 1 ? "35%" : trainingStep === 2 ? "75%" : "100%" }}
              />
            </div>
          </div>
        )}

        {enrollmentError && (
          <div className="report-error-banner" style={{ marginTop: "10px" }}>
            <AlertTriangle size={15} />
            <span>{enrollmentError}</span>
          </div>
        )}

        <button type="submit" className="btn primary" disabled={training} style={{ marginTop: "14px" }}>
          <ShieldCheck size={18} /> {training ? "Training Model..." : "Enroll Student"}
        </button>
      </form>
    </div>
  );
}

// -------------------------------------------------------------
// 2. MANAGE INSTITUTION STUDENTS (Institute Manager)
// -------------------------------------------------------------
export function normalizeYear(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (/^iv(\s+year)?$/i.test(trimmed) || /^4(th)?(\s+year)?$/i.test(trimmed)) return "IV Year";
  if (/^iii(\s+year)?$/i.test(trimmed) || /^3(rd)?(\s+year)?$/i.test(trimmed)) return "III Year";
  if (/^ii(\s+year)?$/i.test(trimmed) || /^2(nd)?(\s+year)?$/i.test(trimmed)) return "II Year";
  if (/^i(\s+year)?$/i.test(trimmed) || /^1(st)?(\s+year)?$/i.test(trimmed)) return "I Year";
  return trimmed.includes("Year") ? trimmed : `${trimmed} Year`;
}

export const MANAGER_REQUEST_SUBJECTS = [
  "Student Data Update",
  "Access / Permission Request",
  "Accommodation Update",
  "Report / Record Correction",
  "Other",
] as const;

export function ManagerStudentDirectory({
  go,
  students,
  onUpdateStudent,
  permissions,
  editorName = "Priya Raman",
  editorRole = "Institute Manager",
  onAddAuditLog,
  allowAddStudent,
  institutionName,
}: {
  go: (screen: Screen) => void;
  students: StudentMatch[];
  onUpdateStudent: (student: StudentMatch, auditLog: AuditLogItem) => void;
  permissions: ManagerEditPermissions;
  editorName?: string;
  editorRole?: AuditLogItem["editorRole"];
  onAddAuditLog?: (log: AuditLogItem) => void;
  allowAddStudent?: boolean;
  institutionName?: string;
}) {
  const canAddStudent = allowAddStudent ?? editorRole !== "CSO";
  const showAllInstitutions = editorRole === "Super admin" || editorRole === "CSO";
  const isAdminView = editorRole === "Super admin";
  const managerInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const managerInstitutionId = institutionIdFromName(managerInstitution);
  const [query, setQuery] = useState("");
  const [institutionFilter, setInstitutionFilter] = useState("All");
  const [deptFilter, setDeptFilter] = useState("All");
  const [yearFilter, setYearFilter] = useState("All");
  const [editingStudent, setEditingStudent] = useState<StudentMatch | null>(null);
  const [dbStudents, setDbStudents] = useState<StudentMatch[]>([]);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});

  // Send Request to Admin Modal State
  const [showSendRequest, setShowSendRequest] = useState(false);
  const [requestSubject, setRequestSubject] = useState("");
  const [requestMessage, setRequestMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestSuccess, setRequestSuccess] = useState<string | null>(null);

  // Form draft
  const [draft, setDraft] = useState<StudentMatch | null>(null);
  const [editSameAsLocal, setEditSameAsLocal] = useState(false);
  const [editComment, setEditComment] = useState("");
  const [commentError, setCommentError] = useState("");

  // Dynamically fetch students from backend database API
  useEffect(() => {
    let active = true;
    const mapInstitutionLabel = (instId?: number | null) => institutionNameFromId(instId);
    const fetchDbStudents = async () => {
      try {
        const url = showAllInstitutions
          ? `${API_BASE_URL}/api/v1/students/?limit=1000`
          : `${API_BASE_URL}/api/v1/students/?institution_id=${managerInstitutionId}&limit=1000`;
        const resp = await apiFetch(url);
        if (resp.ok && active) {
          const data = await resp.json();
          if (Array.isArray(data)) {
            const mapped: StudentMatch[] = data.map((item: any) => {
              const accommRaw = (item.residence_type || "").trim().toLowerCase();
              const accommType: StudentMatch["accommodationType"] =
                accommRaw === "pg"
                  ? "PG"
                  : accommRaw.includes("hostel")
                  ? "Hosteller"
                  : "Day Scholar";
              const transportType: StudentMatch["transportationType"] =
                accommType !== "Day Scholar"
                  ? undefined
                  : (item.transportation_type as StudentMatch["transportationType"]) ||
                    (item.vehicle_number ? "Own Vehicle" : item.bus_route || item.bus_boarding_point ? "College Bus" : undefined);
              return {
              initials: item.initials || (item.name ? item.name.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase() : "ST"),
              name: item.name,
              registerNumber: item.register_number,
              dateOfBirth: item.date_of_birth,
              department: item.department,
              year: item.year_roman || "I Year",
              batch: item.batch,
              institute: mapInstitutionLabel(item.institution_id),
              similarity: 100,
              accommodationType: accommType,
              hostelName: accommType === "Hosteller" ? (item.hostel_name || undefined) : undefined,
              roomNumber: accommType === "Hosteller" ? (item.room_number || undefined) : undefined,
              transportationType: transportType,
              transport: transportType === "College Bus" || transportType === "Own Vehicle" ? transportType : undefined,
              routeNumber: accommType === "Day Scholar" ? (item.bus_route || undefined) : undefined,
              boardingPoint: accommType === "Day Scholar" ? (item.bus_boarding_point || undefined) : undefined,
              vehicleNumber: accommType === "Day Scholar" ? (item.vehicle_number || undefined) : undefined,
              residentialAddress: accommType === "Day Scholar" ? (item.residential_address || undefined) : undefined,
              residentialLocation: accommType === "Day Scholar" ? (item.residential_address || item.local_address || undefined) : undefined,
              photo: item.photo_url,
              phoneNumber: item.phone_number || item.contact_number,
              contactNumber: item.contact_number,
              localAddress: item.local_address,
              permanentAddress: item.permanent_address,
              section: item.section || "A",
              classCode: item.class_code || computeClassCode(item.department, item.year_roman, item.section || "A", item.register_number),
            };
            });
            setDbStudents(mapped);
          }
        }
      } catch (err) {
        // Fallback gracefully to props students
      }
    };
    fetchDbStudents();
    return () => {
      active = false;
    };
  }, [showAllInstitutions, managerInstitutionId]);

  const institutionStudents = useMemo(() => {
    const propStudents = showAllInstitutions
      ? students.map(s => ({ ...s, institute: normalizeInstitutionName(s.institute) }))
      : students
          .filter(s => normalizeInstitutionName(s.institute) === managerInstitution)
          .map(s => ({ ...s, institute: managerInstitution }));
    const map = new Map<string, StudentMatch>();
    // First seed with backend database students
    dbStudents.forEach(s => map.set(s.registerNumber.trim().toUpperCase(), s));
    // Overlay props students (which include any recently added/edited students)
    propStudents.forEach(s => map.set(s.registerNumber.trim().toUpperCase(), s));
    return Array.from(map.values());
  }, [students, dbStudents, showAllInstitutions, managerInstitution]);

  const availableInstitutions = useMemo(() => {
    const set = new Set<string>(CANONICAL_INSTITUTIONS);
    institutionStudents.forEach(s => {
      if (s.institute && s.institute.trim()) {
        set.add(normalizeInstitutionName(s.institute));
      }
    });
    return Array.from(set);
  }, [institutionStudents]);

  // Dynamically load available departments from canonical catalog & enrolled students
  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    const addDeptsForInst = (instName: string) => {
      const list = INSTITUTION_DEPARTMENTS[normalizeInstitutionName(instName) as CanonicalInstitution];
      if (Array.isArray(list)) list.forEach(d => set.add(d));
    };
    if (showAllInstitutions) {
      if (institutionFilter !== "All") {
        addDeptsForInst(institutionFilter);
      } else {
        CANONICAL_INSTITUTIONS.forEach(addDeptsForInst);
      }
    } else {
      addDeptsForInst(managerInstitution);
    }
    institutionStudents.forEach(s => {
      if (
        showAllInstitutions &&
        institutionFilter !== "All" &&
        (s.institute || "").trim().toLowerCase() !== institutionFilter.trim().toLowerCase()
      ) {
        return;
      }
      if (s.department && s.department.trim()) {
        set.add(s.department.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [institutionStudents, showAllInstitutions, institutionFilter, managerInstitution]);

  // Dynamically load available academic years
  const availableYears = useMemo(() => {
    const standardYears = ["I Year", "II Year", "III Year", "IV Year"];
    const set = new Set<string>(standardYears);
    institutionStudents.forEach(s => {
      const ny = normalizeYear(s.year);
      if (ny) set.add(ny);
    });
    return Array.from(set);
  }, [institutionStudents]);

  const filtered = useMemo(() => {
    return institutionStudents.filter(s => {
      const q = query.trim().toLowerCase();
      const matchQuery =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.registerNumber.toLowerCase().includes(q) ||
        (s.department && s.department.toLowerCase().includes(q)) ||
        (s.classCode && s.classCode.toLowerCase().includes(q)) ||
        (showAllInstitutions && s.institute && s.institute.toLowerCase().includes(q));

      const matchDept =
        deptFilter === "All" ||
        s.department.trim().toLowerCase() === deptFilter.trim().toLowerCase();

      const normYear = normalizeYear(s.year);
      const matchYear =
        yearFilter === "All" ||
        normYear.toLowerCase() === yearFilter.toLowerCase();

      const matchInstitution =
        !showAllInstitutions ||
        institutionFilter === "All" ||
        (s.institute || "").trim().toLowerCase() === institutionFilter.trim().toLowerCase();

      return matchQuery && matchDept && matchYear && matchInstitution;
    });
  }, [institutionStudents, query, deptFilter, yearFilter, institutionFilter, showAllInstitutions]);

  const handleResetFilters = () => {
    setInstitutionFilter("All");
    setDeptFilter("All");
    setYearFilter("All");
    setQuery("");
  };

  const startEdit = (s: StudentMatch) => {
    setEditingStudent(s);
    setDraft({ ...s });
    setEditSameAsLocal(Boolean(s.localAddress && s.permanentAddress === s.localAddress));
    setEditComment("");
    setCommentError("");
  };

  const handleSaveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingStudent || !draft) return;

    if (!editComment.trim()) {
      setCommentError("Please enter a comment or reason for editing this student's details.");
      return;
    }

    // Compute diffs for audit log
    const changes: { field: string; oldVal: string; newVal: string }[] = [];
    const checkField = (field: string, oldV?: string, newV?: string) => {
      if ((oldV || "") !== (newV || "")) {
        changes.push({ field, oldVal: oldV || "(empty)", newVal: newV || "(empty)" });
      }
    };

    checkField("Full Name", editingStudent.name, draft.name);
    checkField("Department", editingStudent.department, draft.department);
    checkField("Year", editingStudent.year, draft.year);
    checkField("Batch", editingStudent.batch, draft.batch);
    checkField("Section", editingStudent.section, draft.section);
    checkField("Accommodation Type", editingStudent.accommodationType, draft.accommodationType);
    checkField("Hostel Name", editingStudent.hostelName, draft.hostelName);
    checkField("Room Number", editingStudent.roomNumber, draft.roomNumber);
    checkField("Mode of Transport", editingStudent.transportationType, draft.transportationType);
    checkField("Residential Address", editingStudent.residentialAddress || editingStudent.residentialLocation || editingStudent.location, draft.residentialAddress || draft.residentialLocation || draft.location);
    checkField("Boarding Point", editingStudent.boardingPoint, draft.boardingPoint);
    checkField("Route Number", editingStudent.routeNumber, draft.routeNumber);
    checkField("Local Address", editingStudent.localAddress, draft.localAddress);
    checkField("Permanent Address", editingStudent.permanentAddress, draft.permanentAddress);
    if ((editingStudent.photo || "") !== (draft.photo || "") && draft.photo) {
      changes.push({
        field: "Student Photo",
        oldVal: editingStudent.photo ? "Existing photo" : "(empty)",
        newVal: "Updated photo",
      });
    }

    // Recompute class code & normalize category-specific fields
    const updatedClass = computeClassCode(draft.department, draft.year, draft.section || "C", draft.registerNumber);
    const nextAccomm = draft.accommodationType;
    const resolvedTransport =
      nextAccomm === "Day Scholar"
        ? (draft.transportationType || draft.transport || "Own Vehicle")
        : undefined;
    const resolvedAddr = draft.residentialAddress || draft.residentialLocation || draft.location || draft.localAddress;
    const updatedStudent: StudentMatch = {
      ...draft,
      classCode: updatedClass,
      hostelName: nextAccomm === "Hosteller" ? draft.hostelName : undefined,
      hostelBlock: nextAccomm === "Hosteller" ? draft.hostelBlock : undefined,
      roomNumber: nextAccomm === "Hosteller" ? draft.roomNumber : undefined,
      hostelAddress: nextAccomm === "Hosteller" ? draft.hostelAddress : undefined,
      transportationType: resolvedTransport,
      transport: resolvedTransport === "Own Vehicle" || resolvedTransport === "College Bus" || resolvedTransport === "Transport" ? resolvedTransport : undefined,
      location: resolvedAddr,
      residentialLocation: resolvedAddr,
      residentialAddress: resolvedAddr,
      routeNumber: nextAccomm === "Day Scholar" && (resolvedTransport === "College Bus" || resolvedTransport === "Transport") ? draft.routeNumber : undefined,
      boardingPoint: nextAccomm === "Day Scholar" && (resolvedTransport === "College Bus" || resolvedTransport === "Transport") ? draft.boardingPoint : undefined,
    };

    const { timestamp: timeStr, dateTime: isoDateTime } = nowLocalAuditTimestamps();

    const singleLineAction =
      changes.length === 1
        ? `Updated ${changes[0].field} for ${updatedStudent.name}`
        : changes.length > 1
        ? `Updated ${changes.length} fields for ${updatedStudent.name}`
        : `Updated ${updatedStudent.name}`;

    const auditLog: AuditLogItem = {
      id: `AUD-EDIT-${Date.now()}`,
      timestamp: timeStr,
      dateTime: isoDateTime,
      editedBy: editorName,
      editorRole,
      action: "Student Details Updated",
      institution: normalizeInstitutionName(updatedStudent.institute),
      block: "Main Campus",
      actionDetails: singleLineAction,
      comments: formatAuditComment(editComment),
      changes,
    };

    onUpdateStudent(updatedStudent, auditLog);
    setFailedPhotos(prev => ({ ...prev, [updatedStudent.registerNumber]: false }));
    setDbStudents(prev => prev.map(s => (s.registerNumber === updatedStudent.registerNumber ? updatedStudent : s)));
    setEditingStudent(null);
    setDraft(null);
    setEditComment("");
    setCommentError("");
  };

  const handleSendRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (isSending) return;
    setRequestError(null);

    if (!requestSubject) {
      setRequestError("Please select a subject.");
      return;
    }
    const trimmed = requestMessage.trim();
    if (!trimmed) {
      setRequestError("Query / Message is mandatory and cannot be empty.");
      return;
    }
    if (trimmed.length > 500) {
      setRequestError("Query / Message exceeds maximum 500 characters.");
      return;
    }

    setIsSending(true);
    try {
      const resp = await apiFetch(`${API_BASE_URL}/api/v1/manager-requests/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: requestSubject,
          message: trimmed,
          manager_name: editorName,
          manager_username: "manager",
          institution: managerInstitution,
        }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.detail || "Failed to send request.");
      }

      const data = await resp.json();
      setRequestSuccess("Request sent successfully. You will be notified once Admin replies.");

      if (data.audit_logs && Array.isArray(data.audit_logs)) {
        data.audit_logs.forEach((log: AuditLogItem) => {
          if (onAddAuditLog) onAddAuditLog(log);
        });
      }

      setRequestSubject("");
      setRequestMessage("");
    } catch (err: any) {
      setRequestError(err.message || "Could not connect to backend server. Please try again.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="page-content cso-web-page">
      <div className="manager-page-actions-bar">
        {!isAdminView && editorRole !== "CSO" && (
          <button
            type="button"
            className="cso-bulk-toggle-btn"
            onClick={() => {
              setShowSendRequest(true);
              setRequestError(null);
              setRequestSuccess(null);
            }}
            title="Send Request to Admin"
            aria-label="Send Request to Admin"
          >
            <Send size={14} />
            <span>Send Request to Admin</span>
          </button>
        )}
        {canAddStudent && (
          <button
            type="button"
            className="cso-primary-toolbar-btn"
            onClick={() => go("add-student")}
            title="Add Student"
          >
            <Plus size={15} />
            <span>Add Student</span>
          </button>
        )}
      </div>

      <section className="filter-panel cso-web-filter-card">
        <div className={`manager-students-filter-row ${showAllInstitutions ? "with-inst" : ""}`}>
          <div className="field">
            <span>Search</span>
            <div className="cso-inline-search">
              <Search size={15} />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search student, register number, class..."
              />
              {query && (
                <button
                  type="button"
                  className="cso-inline-clear-btn"
                  onClick={() => setQuery("")}
                  aria-label="Clear student search"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {showAllInstitutions && (
            <div className="field">
              <span>Institution</span>
              <select
                id="student-institution-filter"
                aria-label="Institution"
                value={institutionFilter}
                onChange={e => {
                  setInstitutionFilter(e.target.value);
                  setDeptFilter("All");
                }}
              >
                <option value="All">All Institutions ({availableInstitutions.length})</option>
                {availableInstitutions.map(inst => (
                  <option key={inst} value={inst}>
                    {inst}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <span>Department</span>
            <select
              id="student-dept-filter"
              aria-label="Department"
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
            >
              <option value="All">All Departments ({availableDepartments.length})</option>
              {availableDepartments.map(dept => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <span>Year</span>
            <select
              id="student-year-filter"
              aria-label="Year"
              value={yearFilter}
              onChange={e => setYearFilter(e.target.value)}
            >
              <option value="All">All Years</option>
              {availableYears.map(yr => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="cso-filter-reset-cell">
            <button
              type="button"
              className="cso-bulk-toggle-btn manager-filter-btn"
              onClick={handleResetFilters}
              disabled={institutionFilter === "All" && deptFilter === "All" && yearFilter === "All" && !query}
              title="Reset filters"
            >
              <RotateCcw size={14} />
              Reset
            </button>
          </div>
        </div>
      </section>

      <div className="cso-entries-table-stack">
        {/* Dynamic Enrolled Student Count & Action */}
        <div className="cso-entries-result-bar">
          <div>
            <strong>{filtered.length}</strong>{" "}
            <span>
              {filtered.length === 1 ? "student enrolled" : "students enrolled"}
              {(institutionFilter !== "All" || deptFilter !== "All" || yearFilter !== "All" || query) && (
                <em style={{ fontStyle: "normal", color: "#64748b", marginLeft: "4px" }}>
                  (filtered from {institutionStudents.length} total)
                </em>
              )}
            </span>
          </div>
          <span>Click Edit on any row to update student profile</span>
        </div>

        {/* STRUCTURED RESPONSIVE STUDENTS TABLE */}
        <div
          className="student-table-container audit-table-wrap"
          style={{
            overflowX: "auto",
            backgroundColor: "#ffffff",
            borderRadius: "10px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
            marginBottom: "20px",
          }}
        >
          <table
            className="manager-students-table"
            style={{
              width: "100%",
              minWidth: showAllInstitutions ? "860px" : "760px",
              borderCollapse: "collapse",
              textAlign: "left",
              fontSize: "12.5px",
            }}
          >
            <thead>
              <tr
                style={{
                  backgroundColor: "#f8fafc",
                  borderBottom: "2px solid #e2e8f0",
                  height: "40px",
                }}
              >
                <th style={{ width: "44px", textAlign: "center", padding: "8px 8px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  S.No
                </th>
                <th style={{ width: "52px", textAlign: "center", padding: "8px 8px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Photo
                </th>
                <th style={{ minWidth: "120px", padding: "8px 10px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Name
                </th>
                <th style={{ minWidth: "118px", padding: "8px 10px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Register Number
                </th>
                {showAllInstitutions && (
                  <th style={{ minWidth: "145px", padding: "8px 10px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                    Institution
                  </th>
                )}
                <th style={{ minWidth: "130px", padding: "8px 10px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Department
                </th>
                <th style={{ minWidth: "70px", padding: "8px 8px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Year
                </th>
                <th style={{ minWidth: "95px", padding: "8px 8px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Class / Section
                </th>
                <th style={{ minWidth: "105px", padding: "8px 8px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Accommodation
                </th>
                <th style={{ width: "80px", textAlign: "center", padding: "8px 8px", color: "#475569", fontWeight: "700", fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={showAllInstitutions ? 10 : 9} style={{ textAlign: "center", padding: "36px 16px", color: "#64748b" }}>
                    <div style={{ fontSize: "14px", fontWeight: "600", marginBottom: "4px" }}>No students match your criteria</div>
                    <div style={{ fontSize: "12px", color: "#94a3b8" }}>Try adjusting the Department, Year, or Search filter</div>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={handleResetFilters}
                      style={{ width: "auto", minHeight: "34px", marginTop: "12px", padding: "0 14px", fontSize: "12px", borderRadius: "8px" }}
                    >
                      Reset Filters
                    </button>
                  </td>
                </tr>
              ) : (
                filtered.map((student, idx) => {
                  const classSec =
                    student.classCode ||
                    (student.section ? `Sec ${student.section}` : computeClassCode(student.department, student.year, student.section || "C", student.registerNumber)) ||
                    "—";
                  const displayYear = normalizeYear(student.year) || student.year || "—";
                  const accomType = student.accommodationType || "Day Scholar";
                  const isHosteller = accomType === "Hosteller" || accomType.toLowerCase().includes("hostel");
                  const isPG = accomType === "PG";

                  return (
                    <tr
                      key={student.registerNumber}
                      style={{
                        borderBottom: "1px solid #edf0f4",
                        height: "54px",
                        transition: "background 0.15s ease",
                      }}
                      className="manager-student-row"
                    >
                      <td style={{ textAlign: "center", padding: "8px 8px", color: "#64748b", fontWeight: "600", fontSize: "12px" }}>
                        {idx + 1}
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 8px" }}>
                        {student.photo && !failedPhotos[student.registerNumber] ? (
                          <img
                            src={formatPhotoPreviewSrc(student.photo)}
                            alt={student.name}
                            referrerPolicy="no-referrer"
                            className={getPhotoDeviationClass({
                              accommodationType: student.accommodationType,
                              transportationType: student.transportationType,
                              routeNumber: student.routeNumber,
                            })}
                            style={{
                              width: "36px",
                              height: "36px",
                              borderRadius: "50%",
                              objectFit: "cover",
                              display: "inline-block",
                            }}
                            onError={e => {
                              const imgEl = e.currentTarget;
                              const id = extractDriveFileIdFromValue(student.photo);
                              if (id && !imgEl.dataset.fallbackTried) {
                                imgEl.dataset.fallbackTried = "1";
                                imgEl.src = `https://lh3.googleusercontent.com/d/${id}=s256`;
                                return;
                              }
                              const mediaFallback = getFallbackMediaSrc(student.photo);
                              if (mediaFallback && !imgEl.dataset.mediaFallbackTried) {
                                imgEl.dataset.mediaFallbackTried = "1";
                                imgEl.src = mediaFallback;
                                return;
                              }
                              setFailedPhotos(prev => ({ ...prev, [student.registerNumber]: true }));
                            }}
                          />
                        ) : (
                          <div
                            className={getPhotoDeviationClass({
                              accommodationType: student.accommodationType,
                              transportationType: student.transportationType,
                              routeNumber: student.routeNumber,
                            })}
                            style={{
                              width: "36px",
                              height: "36px",
                              borderRadius: "50%",
                              backgroundColor: "#e0e7ff",
                              color: "#3730a3",
                              fontWeight: "700",
                              fontSize: "12px",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            {student.initials || student.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "8px 10px" }}>
                        <strong style={{ color: "#0f172a", fontSize: "12.5px" }}>{student.name}</strong>
                      </td>
                      <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                        <code
                          style={{
                            fontSize: "11.5px",
                            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                            backgroundColor: "#f1f5f9",
                            color: "#1e293b",
                            padding: "3px 6px",
                            borderRadius: "4px",
                            fontWeight: "600",
                          }}
                        >
                          {student.registerNumber}
                        </code>
                      </td>
                      {showAllInstitutions && (
                        <td style={{ padding: "8px 10px", color: "#334155", fontWeight: "500" }}>
                          {student.institute || "—"}
                        </td>
                      )}
                      <td style={{ padding: "8px 10px", color: "#334155", fontWeight: "500" }}>
                        {student.department}
                      </td>
                      <td style={{ padding: "8px 8px", whiteSpace: "nowrap", color: "#475569", fontWeight: "600" }}>
                        {displayYear}
                      </td>
                      <td style={{ padding: "8px 8px", whiteSpace: "nowrap" }}>
                        <span
                          style={{
                            backgroundColor: "#f1f5f9",
                            color: "#334155",
                            padding: "2px 7px",
                            borderRadius: "6px",
                            fontSize: "11.5px",
                            fontWeight: "600",
                          }}
                        >
                          {classSec}
                        </span>
                      </td>
                      <td style={{ padding: "8px 8px", whiteSpace: "nowrap" }}>
                        <span
                          style={{
                            display: "inline-block",
                            padding: "3px 8px",
                            borderRadius: "12px",
                            fontSize: "11px",
                            fontWeight: "700",
                            backgroundColor: isHosteller ? "#ede9fe" : isPG ? "#fef3c7" : "#dcfce7",
                            color: isHosteller ? "#6d28d9" : isPG ? "#b45309" : "#15803d",
                          }}
                        >
                          {isHosteller ? "Hosteller" : isPG ? "PG" : "Day Scholar"}
                        </span>
                      </td>
                      <td style={{ textAlign: "center", padding: "8px 8px", whiteSpace: "nowrap" }}>
                        <button
                          type="button"
                          className="btn secondary"
                          style={{
                            width: "auto",
                            minHeight: "32px",
                            padding: "4px 10px",
                            fontSize: "12px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            borderRadius: "8px",
                            cursor: "pointer",
                          }}
                          onClick={() => startEdit(student)}
                          title={`Edit ${student.name}`}
                        >
                          <Edit2 size={12} />
                          <span>Edit</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

        {/* EDIT STUDENT MODAL WITH ADMIN PERMISSION ENFORCEMENT */}
        {editingStudent && draft && (
          <div className="audit-modal-overlay" onClick={() => setEditingStudent(null)}>
            <div className="audit-modal-content manager-edit-student-modal" onClick={e => e.stopPropagation()}>
              <div className="audit-modal-head">
                <div>
                  <span style={{ fontSize: "11px", color: "#64748b", fontWeight: "700" }}>EDIT STUDENT</span>
                  <h2 style={{ fontSize: "16px", margin: "2px 0 0" }}>{draft.name} ({draft.registerNumber})</h2>
                </div>
                <button onClick={() => setEditingStudent(null)} className="icon-btn">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="form-stack guard-form manager-edit-form-grid">
                <div className="field form-span-full" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", padding: "10px 12px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    {draft.photo && !failedPhotos[`edit:${draft.registerNumber}`] ? (
                      <img
                        src={formatPhotoPreviewSrc(draft.photo)}
                        alt={draft.name}
                        referrerPolicy="no-referrer"
                        style={{ width: "52px", height: "52px", borderRadius: "50%", objectFit: "cover", border: "2px solid #cbd5e1" }}
                        onError={e => {
                          const imgEl = e.currentTarget;
                          const mediaFallback = getFallbackMediaSrc(draft.photo);
                          if (mediaFallback && !imgEl.dataset.mediaFallbackTried) {
                            imgEl.dataset.mediaFallbackTried = "1";
                            imgEl.src = mediaFallback;
                            return;
                          }
                          setFailedPhotos(prev => ({ ...prev, [`edit:${draft.registerNumber}`]: true }));
                        }}
                      />
                    ) : (
                      <div style={{ width: "52px", height: "52px", borderRadius: "50%", backgroundColor: "#e0e7ff", color: "#3730a3", fontWeight: "700", fontSize: "15px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                        {draft.initials || draft.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div style={{ fontSize: "12.5px", fontWeight: "700", color: "#0f172a" }}>Student Photo</div>
                      <div style={{ fontSize: "11.5px", color: "#64748b" }}>
                        {draft.photo ? "Enrolled face photo on file" : "No photo uploaded yet"}
                      </div>
                    </div>
                  </div>
                  <label className="btn secondary" style={{ width: "auto", minHeight: "34px", padding: "0 12px", fontSize: "12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px", borderRadius: "8px" }}>
                    <ImagePlus size={14} />
                    <span>{draft.photo ? "Change Photo" : "Upload Photo"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = ev => {
                          const result = typeof ev.target?.result === "string" ? ev.target.result : "";
                          if (result) {
                            setFailedPhotos(prev => ({ ...prev, [`edit:${draft.registerNumber}`]: false, [draft.registerNumber]: false }));
                            setDraft(prev => (prev ? { ...prev, photo: result } : prev));
                          }
                        };
                        reader.readAsDataURL(file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                <label className="field">
                  <span>
                    Full Name
                    {!permissions.name && <span className="lock-tag"><Lock size={12} /> Locked by Super admin</span>}
                  </span>
                  <input
                    disabled={!permissions.name}
                    className={!permissions.name ? "locked-input" : ""}
                    value={draft.name}
                    onChange={e => setDraft({ ...draft, name: e.target.value })}
                  />
                </label>

                <label className="field">
                  <span>Register Number (Permanent)</span>
                  <input readOnly value={draft.registerNumber} className="locked-input" />
                </label>

                <label className="field">
                  <span>
                    Department
                    {!permissions.department && <span className="lock-tag"><Lock size={12} /> Locked by Super admin</span>}
                  </span>
                  <input
                    disabled={!permissions.department}
                    className={!permissions.department ? "locked-input" : ""}
                    value={draft.department}
                    onChange={e => setDraft({ ...draft, department: e.target.value })}
                  />
                </label>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <label className="field">
                    <span>
                      Year
                      {!permissions.year && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                    </span>
                    <select
                      disabled={!permissions.year}
                      className={!permissions.year ? "locked-input" : ""}
                      value={draft.year}
                      onChange={e => setDraft({ ...draft, year: e.target.value })}
                    >
                      <option value="I">I Year</option>
                      <option value="II">II Year</option>
                      <option value="III">III Year</option>
                      <option value="IV">IV Year</option>
                    </select>
                  </label>

                  <label className="field">
                    <span>
                      Section
                      {!permissions.section && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                    </span>
                    <input
                      disabled={!permissions.section}
                      className={!permissions.section ? "locked-input" : ""}
                      value={draft.section || "C"}
                      onChange={e => setDraft({ ...draft, section: e.target.value })}
                    />
                  </label>
                </div>

                <label className="field">
                  <span>
                    Batch
                    {!permissions.batch && <span className="lock-tag"><Lock size={12} /> Locked by Super admin</span>}
                  </span>
                  <input
                    disabled={!permissions.batch}
                    className={!permissions.batch ? "locked-input" : ""}
                    value={draft.batch || ""}
                    onChange={e => setDraft({ ...draft, batch: e.target.value })}
                    placeholder="e.g. 2024-2028"
                  />
                </label>

                <label className="field">
                  <span>
                    Accommodation Type
                    {!permissions.accommodationType && <span className="lock-tag"><Lock size={12} /> Locked by Super admin</span>}
                  </span>
                  <select
                    disabled={!permissions.accommodationType}
                    className={!permissions.accommodationType ? "locked-input" : ""}
                    value={draft.accommodationType}
                    onChange={e => setDraft({ ...draft, accommodationType: e.target.value as "Day Scholar" | "Hosteller" })}
                  >
                    <option value="Day Scholar">Day Scholar</option>
                    <option value="Hosteller">Hosteller</option>
                  </select>
                </label>

                {draft.accommodationType === "Hosteller" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <label className="field">
                      <span>
                        Hostel Name
                        {!permissions.hostelName && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                      </span>
                      <input
                        disabled={!permissions.hostelName}
                        className={!permissions.hostelName ? "locked-input" : ""}
                        value={draft.hostelName || ""}
                        onChange={e => setDraft({ ...draft, hostelName: e.target.value })}
                      />
                    </label>

                    <label className="field">
                      <span>
                        Room Number
                        {!permissions.roomNumber && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                      </span>
                      <input
                        disabled={!permissions.roomNumber}
                        className={!permissions.roomNumber ? "locked-input" : ""}
                        value={draft.roomNumber || ""}
                        onChange={e => setDraft({ ...draft, roomNumber: e.target.value })}
                      />
                    </label>
                  </div>
                )}

                {draft.accommodationType === "Day Scholar" && (
                  <>
                    <label className="field">
                      <span>
                        Mode of Transport
                        {!permissions.transportationType && <span className="lock-tag"><Lock size={12} /> Locked by Super admin</span>}
                      </span>
                      <select
                        disabled={!permissions.transportationType}
                        className={!permissions.transportationType ? "locked-input" : ""}
                        value={draft.transportationType || "Own Vehicle"}
                        onChange={e => setDraft({ ...draft, transportationType: e.target.value as "Own Vehicle" | "College Bus" })}
                      >
                        <option value="Own Vehicle">Own Vehicle</option>
                        <option value="College Bus">College Bus</option>
                      </select>
                    </label>

                    <label className="field">
                      <span>
                        Location (Residential Area)
                        {!permissions.residentialLocation && <span className="lock-tag"><Lock size={12} /> Locked by Super admin</span>}
                      </span>
                      <input
                        disabled={!permissions.residentialLocation}
                        className={!permissions.residentialLocation ? "locked-input" : ""}
                        value={draft.residentialLocation || draft.location || ""}
                        onChange={e => setDraft({ ...draft, residentialLocation: e.target.value, location: e.target.value })}
                      />
                    </label>

                    {(draft.transportationType || "Own Vehicle") === "College Bus" ? (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                        <label className="field">
                          <span>
                            Bus Route Number
                            {!permissions.routeNumber && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                          </span>
                          <input
                            disabled={!permissions.routeNumber}
                            className={!permissions.routeNumber ? "locked-input" : ""}
                            value={draft.routeNumber || ""}
                            onChange={e => setDraft({ ...draft, routeNumber: e.target.value })}
                            placeholder="e.g. Route M-14"
                          />
                        </label>
                        <label className="field">
                          <span>
                            Boarding Point
                            {!permissions.boardingPoint && <span className="lock-tag"><Lock size={12} /> Locked</span>}
                          </span>
                          <input
                            disabled={!permissions.boardingPoint}
                            className={!permissions.boardingPoint ? "locked-input" : ""}
                            value={draft.boardingPoint || ""}
                            onChange={e => setDraft({ ...draft, boardingPoint: e.target.value })}
                            placeholder="e.g. Trichy Junction"
                          />
                        </label>
                      </div>
                    ) : null}
                  </>
                )}

                <label className="field form-span-full" style={{ marginTop: "4px" }}>
                  <span>Local Address</span>
                  <textarea
                    rows={2}
                    value={draft.localAddress || ""}
                    onChange={e => {
                      const nextLocal = e.target.value;
                      setDraft({
                        ...draft,
                        localAddress: nextLocal,
                        ...(editSameAsLocal ? { permanentAddress: nextLocal } : {}),
                      });
                    }}
                    placeholder="Enter local address"
                  />
                </label>

                <div className="field form-span-full" style={{ marginTop: "4px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                    <span>Permanent Address</span>
                    <label
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "11.5px",
                        fontWeight: "600",
                        color: "#2563eb",
                        cursor: "pointer",
                        textTransform: "none",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <input
                        type="checkbox"
                        className="same-address-checkbox"
                        checked={editSameAsLocal}
                        onChange={e => {
                          const checked = e.target.checked;
                          setEditSameAsLocal(checked);
                          if (checked) {
                            setDraft({ ...draft, permanentAddress: draft.localAddress || "" });
                          }
                        }}
                      />
                      Same as Local Address
                    </label>
                  </div>
                  <textarea
                    rows={2}
                    value={editSameAsLocal ? draft.localAddress || "" : draft.permanentAddress || ""}
                    onChange={e => {
                      setEditSameAsLocal(false);
                      setDraft({ ...draft, permanentAddress: e.target.value });
                    }}
                    placeholder="Enter permanent address"
                  />
                </div>

                <label className="field form-span-full" style={{ marginTop: "4px" }}>
                  <span>Comment / Reason for Edit <b>*</b></span>
                  <textarea
                    rows={2}
                    value={editComment}
                    onChange={e => {
                      setEditComment(e.target.value);
                      if (e.target.value.trim()) setCommentError("");
                    }}
                    placeholder="Enter the reason or comment for modifying this student's details..."
                  />
                  {commentError && <small className="field-error">{commentError}</small>}
                </label>

                <div className="form-span-full" style={{ display: "flex", gap: "10px", marginTop: "8px", justifyContent: "flex-end" }}>
                  <button type="button" className="btn secondary" style={{ width: "auto", padding: "0 18px" }} onClick={() => setEditingStudent(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn primary" style={{ width: "auto", padding: "0 20px" }}>
                    Save Student Changes
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* SEND REQUEST TO ADMIN POPUP MODAL */}
        {showSendRequest && (
          <div className="audit-modal-overlay" onClick={() => { if (!isSending) setShowSendRequest(false); }}>
            <div className="audit-modal-content request-modal-content" onClick={e => e.stopPropagation()}>
              <div className="audit-modal-head">
                <div>
                  <span style={{ fontSize: "11px", color: "#3b82f6", fontWeight: "700", letterSpacing: "0.5px" }}>MANAGER TO ADMIN</span>
                  <h2 style={{ fontSize: "16px", margin: "2px 0 0" }}>Send Request to Admin</h2>
                </div>
                <button
                  type="button"
                  onClick={() => { if (!isSending) setShowSendRequest(false); }}
                  className="icon-btn"
                  disabled={isSending}
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              {requestSuccess ? (
                <div className="request-success-box" style={{ padding: "16px", textAlign: "center" }}>
                  <div style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "50%",
                    backgroundColor: "#ecfdf5",
                    color: "#059669",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 12px auto"
                  }}>
                    <CheckCircle2 size={28} />
                  </div>
                  <h3 style={{ fontSize: "15px", fontWeight: "600", color: "#0f172a", marginBottom: "6px" }}>
                    Request Sent Successfully
                  </h3>
                  <p style={{ fontSize: "13px", color: "#475569", lineHeight: "1.5", margin: "0 0 16px 0" }}>
                    {requestSuccess}
                  </p>
                  <button
                    type="button"
                    className="btn primary"
                    style={{ width: "100%", justifyContent: "center" }}
                    onClick={() => {
                      setShowSendRequest(false);
                      setRequestSuccess(null);
                    }}
                  >
                    Done
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSendRequest} className="form-stack guard-form" style={{ padding: "4px 0" }}>
                  <div className="request-sender-preview" style={{
                    backgroundColor: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    padding: "10px 12px",
                    marginBottom: "10px",
                    fontSize: "12px",
                    color: "#475569"
                  }}>
                    <div><strong>From:</strong> {editorName} ({editorRole})</div>
                    <div><strong>Institution:</strong> {managerInstitution}</div>
                  </div>

                  <label className="field">
                    <span>Subject <b>*</b></span>
                    <select
                      value={requestSubject}
                      onChange={e => {
                        setRequestSubject(e.target.value);
                        if (requestError) setRequestError(null);
                      }}
                      disabled={isSending}
                      required
                    >
                      <option value="">-- Select Request Subject --</option>
                      {MANAGER_REQUEST_SUBJECTS.map(subj => (
                        <option key={subj} value={subj}>{subj}</option>
                      ))}
                    </select>
                  </label>

                  <label className="field" style={{ marginTop: "8px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Query / Message <b>*</b></span>
                      <span className="char-counter" style={{
                        fontSize: "11px",
                        fontWeight: "600",
                        color: requestMessage.length > 500 ? "#dc2626" : requestMessage.length > 450 ? "#d97706" : "#64748b"
                      }}>
                        {500 - requestMessage.length} characters left ({requestMessage.length}/500)
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      maxLength={500}
                      value={requestMessage}
                      disabled={isSending}
                      onChange={e => {
                        setRequestMessage(e.target.value);
                        if (requestError) setRequestError(null);
                      }}
                      placeholder="Type your request or message to Admin (maximum 500 characters)..."
                      required
                    />
                  </label>

                  {requestError && (
                    <div style={{
                      backgroundColor: "#fef2f2",
                      color: "#b91c1c",
                      padding: "8px 12px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      marginTop: "6px",
                      border: "1px solid #fecaca"
                    }}>
                      {requestError}
                    </div>
                  )}

                  <div style={{ display: "flex", gap: "10px", marginTop: "14px", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        setShowSendRequest(false);
                        setRequestError(null);
                      }}
                      disabled={isSending}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn primary"
                      disabled={isSending || !requestSubject || !requestMessage.trim()}
                      style={{ display: "flex", alignItems: "center", gap: "6px" }}
                    >
                      <Send size={15} />
                      {isSending ? "Sending Request..." : "Send Request"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
    </div>
  );
}

// -------------------------------------------------------------
// 3. ADMIN BULK STUDENT IMPORT (Spreadsheet & Face Training)
// -------------------------------------------------------------
type BulkImportHistoryStudent = {
  register_number: string;
  name: string;
  initials?: string | null;
  department: string;
  year_roman?: string | null;
  batch?: string | null;
  institution_id?: number | null;
  institution_name?: string | null;
  residence_type?: string | null;
  hostel_name?: string | null;
  room_number?: string | null;
  transportation_type?: string | null;
  bus_route?: string | null;
  bus_boarding_point?: string | null;
  residential_address?: string | null;
  photo_url?: string | null;
  imported_at?: string | null;
  imported_by?: string | null;
};

type BulkImportHistoryBatch = {
  id: string;
  batch_id: string;
  file_name: string;
  institution: string;
  imported_by: string;
  imported_role: string;
  comments?: string | null;
  created_count: number;
  updated_count: number;
  trained_count: number;
  failed_count: number;
  student_count: number;
  imported_at: string;
  students: BulkImportHistoryStudent[];
};

export function AdminBulkStudentImport({
  go,
  onBulkImport,
  auditLogs = [],
  students = [],
}: {
  go: (screen: Screen) => void;
  onBulkImport: (
    students: StudentMatch[],
    auditLog: AuditLogItem,
    importMeta?: { fileName?: string; comments?: string },
  ) => Promise<{
    created_count?: number;
    updated_count?: number;
    trained_count?: number;
    failed_count?: number;
    errors?: Array<{ register_number: string; name?: string | null; error: string }>;
  } | void> | void;
  auditLogs?: AuditLogItem[];
  students?: StudentMatch[];
}) {
  const [parsedRows, setParsedRows] = useState<StudentMatch[]>([]);
  const [fileName, setFileName] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [rowErrors, setRowErrors] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [training, setTraining] = useState(false);
  const [trainProgress, setTrainProgress] = useState(0);
  const [importDone, setImportDone] = useState(false);
  const [importComment, setImportComment] = useState("");
  const [importStats, setImportStats] = useState<{
    created: number;
    updated: number;
    trained: number;
    failed: number;
    errors: string[];
  } | null>(null);
  const [historyBatches, setHistoryBatches] = useState<BulkImportHistoryBatch[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadedFromApi, setHistoryLoadedFromApi] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [selectedHistoryLog, setSelectedHistoryLog] = useState<AuditLogItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadBulkHistory = async () => {
    setHistoryLoading(true);
    try {
      const storedSession = await getStoredSession().catch(() => null);
      const token = storedSession?.token || localStorage.getItem("campus_token") || "";
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const resp = await fetch(`${API_BASE_URL}/api/v1/students/bulk-import-history?limit=100`, { headers });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data)) {
          setHistoryBatches(data);
          setHistoryLoadedFromApi(true);
        }
      }
    } catch {
      // keep local audit log / enrolled student fallback when offline
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    void loadBulkHistory();
  }, []);

  const resolvedBatches = useMemo<BulkImportHistoryBatch[]>(() => {
    if (historyLoadedFromApi) return historyBatches;

    const studentsByReg = new Map<string, StudentMatch>();
    students.forEach(s => {
      studentsByReg.set(s.registerNumber.trim().toUpperCase(), s);
    });

    const bulkAudits = auditLogs.filter(l => l.action === "Bulk Students Imported");
    const coveredRegs = new Set<string>();
    const fallbackBatches: BulkImportHistoryBatch[] = bulkAudits.map(log => {
      const fileMatch = /via\s+'([^']+)'/i.exec(log.actionDetails || "");
      const parsedFile = fileMatch?.[1] || "Spreadsheet Import";
      const batchStudents: BulkImportHistoryStudent[] = (log.changes || []).map(ch => {
        const reg = ch.field.trim().toUpperCase();
        coveredRegs.add(reg);
        const match = studentsByReg.get(reg);
        const fallbackName = ch.newVal.split("·")[0]?.trim() || reg;
        const fallbackDept = ch.newVal.split("·")[1]?.trim() || "General";
        return {
          register_number: reg,
          name: match?.name || fallbackName,
          initials: match?.initials,
          department: match?.department || fallbackDept,
          year_roman: match?.year,
          batch: match?.batch,
          institution_name: match?.institute || (log.institution !== "All Institutions" ? log.institution : DEFAULT_INSTITUTION),
          residence_type: match?.accommodationType,
          hostel_name: match?.hostelName,
          room_number: match?.roomNumber,
          transportation_type: match?.transportationType,
          bus_route: match?.routeNumber,
          bus_boarding_point: match?.boardingPoint,
          residential_address: match?.residentialAddress || match?.residentialLocation || match?.location,
          photo_url: match?.photo,
          imported_at: log.dateTime || log.timestamp,
          imported_by: log.editedBy,
        };
      });
      return {
        id: log.id,
        batch_id: log.id,
        file_name: parsedFile,
        institution: log.institution || DEFAULT_INSTITUTION,
        imported_by: log.editedBy || "A. Balaji",
        imported_role: log.editorRole || "Super admin",
        comments: log.comments,
        created_count: batchStudents.length,
        updated_count: 0,
        trained_count: batchStudents.length,
        failed_count: 0,
        student_count: batchStudents.length,
        imported_at: log.dateTime || log.timestamp,
        students: batchStudents,
      };
    });

    const unlinkedStudents = students.filter(s => !coveredRegs.has(s.registerNumber.trim().toUpperCase()));
    if (unlinkedStudents.length > 0 && fallbackBatches.length === 0) {
      fallbackBatches.push({
        id: "LOCAL-STUDENTS",
        batch_id: "LOCAL-STUDENTS",
        file_name: "Enrolled Student Records",
        institution:
          new Set(unlinkedStudents.map(s => normalizeInstitutionName(s.institute))).size === 1
            ? normalizeInstitutionName(unlinkedStudents[0].institute)
            : "All Institutions",
        imported_by: "Super admin",
        imported_role: "Super admin",
        comments: "NA",
        created_count: unlinkedStudents.length,
        updated_count: 0,
        trained_count: unlinkedStudents.length,
        failed_count: 0,
        student_count: unlinkedStudents.length,
        imported_at: new Date().toISOString(),
        students: unlinkedStudents.map(s => ({
          register_number: s.registerNumber,
          name: s.name,
          initials: s.initials,
          department: s.department,
          year_roman: s.year,
          batch: s.batch,
          institution_name: normalizeInstitutionName(s.institute),
          residence_type: s.accommodationType,
          hostel_name: s.hostelName,
          room_number: s.roomNumber,
          transportation_type: s.transportationType,
          bus_route: s.routeNumber,
          bus_boarding_point: s.boardingPoint,
          residential_address: s.residentialAddress || s.residentialLocation || s.location,
          photo_url: s.photo,
        })),
      });
    }
    return fallbackBatches;
  }, [historyLoadedFromApi, historyBatches, auditLogs, students]);

  const historyAuditItems = useMemo<AuditLogItem[]>(() => {
    const q = historyQuery.trim().toLowerCase();
    return resolvedBatches
      .map(batch => {
        const dtIso = batch.imported_at || new Date().toISOString();
        const studentCount = batch.students?.length ?? batch.student_count ?? 0;
        const changes = (batch.students || []).map(st => {
          const classLabel = computeClassCode(
            st.department || "General",
            st.year_roman || "I",
            "A",
            st.register_number,
          );
          return {
            field: st.register_number,
            oldVal: "(New Enrollee)",
            newVal: `${st.name} · ${classLabel || st.department}`,
          };
        });
        return {
          id: batch.id,
          timestamp: dtIso,
          dateTime: dtIso,
          editedBy: batch.imported_by || "A. Balaji",
          editorRole: (batch.imported_role as AuditLogItem["editorRole"]) || "Super admin",
          action: "Bulk Students Imported" as const,
          institution: batch.institution || DEFAULT_INSTITUTION,
          block: "All Blocks",
          actionDetails: `Imported ${studentCount} student${studentCount === 1 ? "" : "s"}`,
          comments: formatAuditComment(batch.comments),
          changes,
        };
      })
      .map(normalizeAuditLogItem)
      .filter(log => {
        if (!q) return true;
        const dt = formatAuditDateParts(log.timestamp, log.dateTime);
        const changesText = (log.changes || []).map(c => `${c.field} ${c.newVal}`).join(" ");
        return `${dt.full} ${log.editedBy} ${log.editorRole} ${log.action} ${log.institution} ${log.actionDetails} ${log.comments} ${changesText}`
          .toLowerCase()
          .includes(q);
      });
  }, [resolvedBatches, historyQuery]);

  // Template download & cleaned Google-Form workbook generator
  const buildTemplateWorkbookBlob = (rowsData: any[][] = []): Blob => {
    const headers = [
      "Name",
      "Register Number",
      "Institution",
      "Department",
      "Year",
      "Batch",
      "Section",
      "Accommodation Type",
      "Hostel Name",
      "Room Number",
      "Mode of Transport",
      "Location",
      "Boarding Point",
      "Route Number",
      "Photo",
    ];

    const instructionsRows = [
      ["Column", "Requirement", "Accepted Format / Example"],
      ["Name", "Required", "Student legal name (min 2 letters), e.g. Arun Kumar"],
      ["Register Number", "Required", "Unique alphanumeric ID containing digits, e.g. 26IT1080"],
      ["Institution", "Required", `One of: ${CANONICAL_INSTITUTIONS.join(", ")}`],
      ["Department", "Required", "Department matching the chosen Institution"],
      ["Year", "Required", "I, II, III, or IV"],
      ["Batch", "Auto / Optional", "Auto-filled from Year (I->2026-2030, II->2025-2029, III->2024-2028, IV->2023-2027)"],
      ["Section", "Required", "Single letter A through J"],
      ["Accommodation Type", "Required", "Hosteller or Day Scholar"],
      ["Hostel Name", "Required if Hosteller", "e.g. Bharathi Hostel"],
      ["Room Number", "Required if Hosteller", "Numbers only, e.g. 310"],
      ["Mode of Transport", "Required if Day Scholar", "Own Vehicle or Transport"],
      ["Location", "Required if Day Scholar (Optional for Hosteller)", "e.g. Thillai Nagar, Trichy"],
      ["Boarding Point", "Required if Transport", "e.g. Trichy Central Junction"],
      ["Route Number", "Required if Transport", "e.g. Route M-14"],
      ["Photo", "Required (< 1 MB)", "Google Form uploaded image (Drive link) or image pasted directly in Excel cell (< 1 MB)"],
    ];

    const sheetAoa = rowsData.length > 0 ? [headers, ...rowsData] : [headers];
    const wsStudents = XLSX.utils.aoa_to_sheet(sheetAoa);
    wsStudents["!cols"] = headers.map(h => ({
      wch: Math.max(Math.ceil(h.length * 1.45) + 12, 26),
    }));
    wsStudents["!rows"] = sheetAoa.map((_, i) => ({ hpt: i === 0 ? 36 : 24 }));

    const wsGuide = XLSX.utils.aoa_to_sheet(instructionsRows);
    wsGuide["!cols"] = [{ wch: 30 }, { wch: 32 }, { wch: 76 }];
    wsGuide["!rows"] = instructionsRows.map((_, i) => ({ hpt: i === 0 ? 34 : 24 }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsStudents, "Students");
    XLSX.utils.book_append_sheet(wb, wsGuide, "Instructions");

    try {
      const cfb = XLSX.CFB;
      const rawBuf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
      const pkg = cfb.read(new Uint8Array(rawBuf), { type: "array" });
      const enc = new TextEncoder();
      const dec = new TextDecoder();

      // Bold 14pt centered headings with light blue header fill & borders; spacious 11pt vertically centered body cells
      const customStyles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF1E293B"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F0FE"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="medium"><color rgb="FF2563EB"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="0"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

      const stylesEntry = cfb.find(pkg, "/xl/styles.xml");
      if (stylesEntry) {
        stylesEntry.content = enc.encode(customStyles);
      }

      const styleWorksheet = (pathInPkg: string, freezeTopRow: boolean) => {
        const entry = cfb.find(pkg, pathInPkg);
        if (!entry) return;
        let xml = dec.decode(Uint8Array.from(entry.content));
        if (freezeTopRow) {
          xml = xml.replace(
            "<sheetView workbookViewId=\"0\"/>",
            "<sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/></sheetView>"
          );
        }
        xml = xml.replace("</sheetViews>", "</sheetViews><sheetFormatPr defaultRowHeight=\"24\" customHeight=\"1\"/>");
        xml = xml.replace(/(<row r="1"[^>]*>)([\s\S]*?)(<\/row>)/, (_m, open, inner, close) => {
          return open + inner.replace(/<c r="([A-Z]+1)" /g, '<c r="$1" s="1" ') + close;
        });
        entry.content = enc.encode(xml);
      };

      styleWorksheet("/xl/worksheets/sheet1.xml", true);
      styleWorksheet("/xl/worksheets/sheet2.xml", true);

      const styledBuf = cfb.write(pkg, { type: "array", fileType: "zip" });
      return new Blob([new Uint8Array(styledBuf)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    } catch {
      const wbOut = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      return new Blob([new Uint8Array(wbOut)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    }
  };

  const downloadTemplate = () => {
    const blob = buildTemplateWorkbookBlob();
    void saveOrShareBlob(
      blob,
      "CampusSecure_Student_Bulk_Template.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
  };

  const downloadCleanedWorkbook = () => {
    if (parsedRows.length === 0) return;
    const rowsData = parsedRows.map(s => [
      s.name,
      s.registerNumber,
      s.institute,
      s.department,
      s.year,
      s.batch,
      s.section || "A",
      s.accommodationType,
      s.accommodationType === "Hosteller" ? (s.hostelName || "") : "",
      s.accommodationType === "Hosteller" ? (s.roomNumber || "") : "",
      s.accommodationType === "Day Scholar" ? (s.transportationType || "") : "",
      s.residentialAddress || s.residentialLocation || s.location || "",
      s.accommodationType === "Day Scholar" && (s.transportationType === "Transport" || s.transportationType === "College Bus") ? (s.boardingPoint || "") : "",
      s.accommodationType === "Day Scholar" && (s.transportationType === "Transport" || s.transportationType === "College Bus") ? (s.routeNumber || "") : "",
      s.photo || "",
    ]);
    const blob = buildTemplateWorkbookBlob(rowsData);
    void saveOrShareBlob(
      blob,
      "CampusSecure_Students_Clean_With_Photos.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
  };

  const resetUploadState = () => {
    setParsedRows([]);
    setFileName("");
    setUploadError("");
    setRowErrors([]);
    setImportDone(false);
    setTraining(false);
    setTrainProgress(0);
    setImportComment("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const processUploadedFile = (file: File) => {
    setParsedRows([]);
    setUploadError("");
    setRowErrors([]);
    setImportDone(false);
    setTraining(false);
    setTrainProgress(0);

    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["xlsx", "xls", "csv"].includes(ext)) {
      setFileName("");
      setUploadError("Invalid file type. Please upload a valid Excel (.xlsx, .xls) or CSV (.csv) file.");
      return;
    }

    setFileName(file.name);

    const reader = new FileReader();
    reader.onerror = () => {
      setParsedRows([]);
      setUploadError("Could not read the selected file. Please verify it is a valid spreadsheet.");
    };
    reader.onload = async evt => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        const data = new Uint8Array(buffer);

        // Reject spoofed/non-zip .xlsx files (real .xlsx is a ZIP starting with PK 0x50 0x4B)
        if (ext === "xlsx" && (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b)) {
          setParsedRows([]);
          setUploadError("Invalid .xlsx file detected. The file is corrupted or not a genuine Excel workbook.");
          return;
        }

        if (file.size > MAX_EXCEL_FILE_BYTES) {
          setParsedRows([]);
          setUploadError("Excel file exceeds the 15 MB upload limit.");
          return;
        }
        const workbook = XLSX.read(data, { type: "array", cellFormula: false, cellHTML: false });
        if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
          setParsedRows([]);
          setUploadError("The uploaded workbook contains no sheets.");
          return;
        }

        // Extract embedded images from .xlsx if any rows lack a text Photo URL
        let embeddedRowPhotos: Record<string, string> = {};
        if (ext === "xlsx") {
          try {
            const fd = new FormData();
            fd.append("file", file);
            const imgResp = await apiFetch(`${API_BASE_URL}/api/v1/students/extract-excel-photos`, {
              method: "POST",
              body: fd,
            });
            if (imgResp.ok) {
              const imgJson = await imgResp.json();
              if (imgJson?.row_images && typeof imgJson.row_images === "object") {
                embeddedRowPhotos = imgJson.row_images;
              }
            }
          } catch {}
        }

        const hasEmbeddedImages = Object.keys(embeddedRowPhotos).length > 0;

        // Parse and score each non-Instruction sheet so multi-tab Google Sheets workbooks
        // ("Campus Secure Import" + "Form Responses 1") automatically pull complete rows & photo links.
        const normalizeHeaderText = (h: any) =>
          String(h ?? "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .trim();

        const inspectSheet = (sheetName: string) => {
          const ws = workbook.Sheets[sheetName];
          const rawJson: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
          const indexed = rawJson
            .map((row, rIdx) => ({ row, rIdx }))
            .filter(entry => Array.isArray(entry.row) && entry.row.some(cell => String(cell ?? "").trim() !== ""));
          if (indexed.length === 0) return null;
          const headers = indexed[0].row.map(normalizeHeaderText);
          const findCol = (aliases: string[]): number => headers.findIndex(h => aliases.includes(h));
          const findCols = (aliases: string[]): number[] =>
            headers.reduce<number[]>((acc, h, i) => (aliases.includes(h) ? [...acc, i] : acc), []);
          const photoCols = headers.reduce<number[]>((acc, h, i) => {
            if (
              [
                "photo",
                "photo upload",
                "upload photo",
                "student photo",
                "photo url",
                "image",
                "image upload",
                "upload image",
                "image url",
                "passport photo",
                "face photo",
              ].includes(h) ||
              h.includes("photo") ||
              h.includes("image") ||
              h.includes("selfie")
            ) {
              acc.push(i);
            }
            return acc;
          }, []);
          const locationCols = headers.reduce<number[]>((acc, h, i) => {
            if (["residential address", "residential location", "location", "address", "area"].includes(h) || h.includes("location")) {
              acc.push(i);
            }
            return acc;
          }, []);
          const cols = {
            name: findCol(["name", "full name", "student name"]),
            regNo: findCol(["register number", "register no", "reg no", "reg number"]),
            institution: findCol(["institution", "institute"]),
            deptCols: findCols(["department", "dept"]),
            year: findCol(["year", "year of study", "academic year"]),
            batch: findCol(["batch"]),
            section: findCol(["section", "sec"]),
            accommodation: findCol(["accommodation type", "accommodation", "residence type", "residence"]),
            hostelName: findCol(["hostel name", "hostel"]),
            roomNumber: findCol(["room number", "room no", "room"]),
            transport: findCol(["mode of transport", "transportation type", "transport mode", "transport"]),
            locationCols,
            boardingPoint: findCol(["boarding point", "bus boarding point"]),
            routeNumber: findCol(["route number", "bus route", "route no"]),
            photoCols,
          };
          const missing: string[] = [];
          if (cols.name === -1) missing.push("Name");
          if (cols.regNo === -1) missing.push("Register Number");
          if (cols.institution === -1) missing.push("Institution");
          if (cols.deptCols.length === 0) missing.push("Department");
          if (cols.year === -1) missing.push("Year");
          if (cols.section === -1) missing.push("Section");
          if (cols.accommodation === -1) missing.push("Accommodation Type");
          if (cols.photoCols.length === 0 && !hasEmbeddedImages) missing.push("Photo");

          const dataRows = indexed.slice(1);
          let photoCount = 0;
          dataRows.forEach(({ row, rIdx }) => {
            for (const cIdx of cols.photoCols) {
              const link = String(ws[XLSX.utils.encode_cell({ r: rIdx, c: cIdx })]?.l?.Target || "").trim();
              const txt = String(row[cIdx] ?? "").trim();
              if (link || txt) {
                photoCount++;
                break;
              }
            }
          });
          return {
            sheetName,
            ws,
            indexed,
            dataRows,
            cols,
            missing,
            photoCount,
          };
        };

        const candidateNames = workbook.SheetNames.filter(n => n.trim().toLowerCase() !== "instructions");
        const inspected = (candidateNames.length > 0 ? candidateNames : workbook.SheetNames)
          .map(inspectSheet)
          .filter((x): x is NonNullable<ReturnType<typeof inspectSheet>> => Boolean(x));

        if (inspected.length === 0) {
          setParsedRows([]);
          setUploadError("The uploaded spreadsheet is empty.");
          return;
        }

        // Build cross-sheet lookup maps (photos & departments by Register Number) so even if
        // Sheet 1 ("Campus Secure Import") missed photos, we pull them directly from "Form Responses 1".
        const photoFallbackByReg: Record<string, string> = {};
        const photoFallbackByName: Record<string, string> = {};
        inspected.forEach(info => {
          info.dataRows.forEach(({ row, rIdx }) => {
            const regVal = info.cols.regNo >= 0 ? String(row[info.cols.regNo] ?? "").trim().toUpperCase() : "";
            const nameVal = info.cols.name >= 0 ? String(row[info.cols.name] ?? "").trim().toLowerCase() : "";
            let foundPhoto = "";
            for (const cIdx of info.cols.photoCols) {
              const link = String(info.ws[XLSX.utils.encode_cell({ r: rIdx, c: cIdx })]?.l?.Target || "").trim();
              const txt = String(row[cIdx] ?? "").trim();
              const candidate = link || (txt.includes(",") && !txt.startsWith("data:") ? txt.split(",")[0].trim() : txt);
              if (candidate) {
                foundPhoto = candidate;
                break;
              }
            }
            if (foundPhoto) {
              if (regVal && !photoFallbackByReg[regVal]) photoFallbackByReg[regVal] = foundPhoto;
              if (nameVal && !photoFallbackByName[nameVal]) photoFallbackByName[nameVal] = foundPhoto;
            }
          });
        });

        const validHeaderSheets = inspected.filter(s => s.missing.length === 0 && s.dataRows.length > 0);
        const primarySheet =
          validHeaderSheets.sort((a, b) => {
            const scoreA = a.photoCount * 1000 + a.dataRows.length * 10 + (a.sheetName.toLowerCase().includes("import") ? 1 : 0);
            const scoreB = b.photoCount * 1000 + b.dataRows.length * 10 + (b.sheetName.toLowerCase().includes("import") ? 1 : 0);
            return scoreB - scoreA;
          })[0] ||
          inspected.find(s => s.missing.length === 0) ||
          inspected[0];

        const { ws: worksheet, dataRows: dataEntries, cols: colIdx, missing: missingHeaders } = primarySheet;

        if (missingHeaders.length > 0) {
          setParsedRows([]);
          setUploadError(
            `Invalid spreadsheet format — missing required column header(s): ${missingHeaders.join(", ")}. Please download and fill the official template or export responses from the Google Form.`
          );
          return;
        }

        if (dataEntries.length === 0) {
          setParsedRows([]);
          setUploadError("No student rows found below the header row. Please enter student details before uploading.");
          return;
        }

        const seenRegs = new Set<string>();
        const validStudents: StudentMatch[] = [];
        const errors: string[] = [];

        dataEntries.forEach(({ row: r, rIdx }, idx) => {
          const excelRowNum = idx + 2;
          const cell = (cIdx: number) => (cIdx >= 0 ? String(r[cIdx] ?? "").trim() : "");
          const cellHyperlink = (cIdx: number): string => {
            if (cIdx < 0) return "";
            const addr = XLSX.utils.encode_cell({ r: rIdx, c: cIdx });
            return String(worksheet[addr]?.l?.Target || "").trim();
          };
          const firstNonEmptyCell = (cols: number[]) => {
            for (const cIdx of cols) {
              const v = cell(cIdx);
              if (v) return v;
            }
            return "";
          };

          const name = cell(colIdx.name);
          const registerNumber = cell(colIdx.regNo).toUpperCase();
          const department = firstNonEmptyCell(colIdx.deptCols);
          const rawYear = cell(colIdx.year);
          const section = cell(colIdx.section).toUpperCase();
          const rawInst = cell(colIdx.institution);
          const institute = normalizeInstitutionName(rawInst);
          const accRaw = cell(colIdx.accommodation);
          const hostelName = cell(colIdx.hostelName);
          const roomNumber = cell(colIdx.roomNumber);
          const transportRaw = cell(colIdx.transport);
          const residentialAddress = firstNonEmptyCell(colIdx.locationCols);
          const boardingPoint = cell(colIdx.boardingPoint);
          const routeNumber = cell(colIdx.routeNumber);

          let rowPhotoRaw = "";
          for (const pIdx of colIdx.photoCols) {
            const pLink = cellHyperlink(pIdx);
            const pText = cell(pIdx);
            const candidate =
              pLink ||
              (pText.includes(",") && !pText.startsWith("data:") ? pText.split(",")[0].trim() : pText);
            if (candidate) {
              rowPhotoRaw = candidate;
              break;
            }
          }
          const resolvedPhotoRaw = (
            rowPhotoRaw ||
            (registerNumber ? photoFallbackByReg[registerNumber] : "") ||
            (name ? photoFallbackByName[name.toLowerCase()] : "") ||
            embeddedRowPhotos[String(rIdx)] ||
            ""
          ).trim();
          const driveIdFromRaw = extractDriveFileIdFromValue(resolvedPhotoRaw);
          const photo =
            driveIdFromRaw && !resolvedPhotoRaw.startsWith("http")
              ? `https://drive.google.com/uc?export=view&id=${driveIdFromRaw}`
              : resolvedPhotoRaw;

          const rowErrs: string[] = [];

          if (!name || !/[a-zA-Z]{2,}/.test(name)) {
            rowErrs.push("invalid Name");
          }
          if (!registerNumber || !/^[A-Z0-9\-\/]{4,20}$/.test(registerNumber) || !/\d/.test(registerNumber)) {
            rowErrs.push("invalid Register Number (must contain alphanumeric ID with digits)");
          } else if (seenRegs.has(registerNumber)) {
            rowErrs.push(`duplicate Register Number (${registerNumber})`);
          }
          if (!department || !/[a-zA-Z]{2,}/.test(department)) {
            rowErrs.push("missing/invalid Department");
          }

          const yearNorm = rawYear.replace(/year/gi, "").trim().toUpperCase();
          const yearMap: Record<string, string> = { "1": "I", "I": "I", "2": "II", "II": "II", "3": "III", "III": "III", "4": "IV", "IV": "IV" };
          const year = yearMap[yearNorm];
          if (!year) {
            rowErrs.push(`invalid Year ('${rawYear || "empty"}', expected I/II/III/IV)`);
          }
          const batch = cell(colIdx.batch) || computeBatchFromYear(year || "I");

          if (!section || !/^[A-Z0-9]{1,4}$/.test(section)) {
            rowErrs.push("missing/invalid Section");
          }
          if (!rawInst || rawInst.length < 3) {
            rowErrs.push("missing Institution");
          } else if (
            !CANONICAL_INSTITUTIONS.some(ci => ci.toLowerCase() === rawInst.toLowerCase()) &&
            !/srm|trp|tsrm|mchrc|flabs|engineering|management|physiotherapy|occupational|allied|hotel|nursing|arts|institution/i.test(rawInst)
          ) {
            rowErrs.push(
              `invalid Institution ('${rawInst}', allowed: ${CANONICAL_INSTITUTIONS.join(", ")})`,
            );
          }

          const accLower = accRaw.toLowerCase();
          let accommodationType: "Hosteller" | "Day Scholar" | "PG" | null = null;
          if (accLower === "hosteller" || accLower === "hostel") accommodationType = "Hosteller";
          else if (accLower === "day scholar" || accLower === "dayscholar") accommodationType = "Day Scholar";
          else if (accLower === "pg") accommodationType = "PG";
          else rowErrs.push(`invalid Accommodation Type ('${accRaw || "empty"}')`);

          let transportationType: "Transport" | "College Bus" | "Own Vehicle" | undefined = undefined;
          if (accommodationType === "Hosteller") {
            if (!hostelName) rowErrs.push("missing Hostel Name");
            if (!roomNumber) rowErrs.push("missing Room Number");
            else if (!/^\d+$/.test(roomNumber)) rowErrs.push(`invalid Room Number ('${roomNumber}', numbers only)`);
          } else if (accommodationType === "Day Scholar") {
            const trLower = transportRaw.toLowerCase();
            if (trLower.includes("bus") || trLower.includes("transport")) {
              transportationType = "Transport";
              if (!boardingPoint) rowErrs.push("missing Boarding Point");
              if (!routeNumber) rowErrs.push("missing Route Number");
            } else if (trLower.includes("own") || trLower.includes("vehicle")) {
              transportationType = "Own Vehicle";
            } else {
              rowErrs.push(`invalid Mode of Transport ('${transportRaw || "empty"}', expected 'Own Vehicle' or 'Transport')`);
            }
          }

          if (accommodationType === "Day Scholar" && !residentialAddress) {
            rowErrs.push("missing Location");
          }

          const isValidPhoto =
            Boolean(photo) &&
            (photo.startsWith("http://") ||
              photo.startsWith("https://") ||
              photo.startsWith("data:image/") ||
              photo.startsWith("/faces/") ||
              Boolean(extractDriveFileIdFromValue(photo)) ||
              /\.(jpe?g|png|webp)$/i.test(photo));
          if (!isValidPhoto) {
            rowErrs.push("missing or invalid Photo (upload an image < 1 MB in Google Forms/Excel or provide a valid image link)");
          }

          if (rowErrs.length > 0) {
            errors.push(`Row ${excelRowNum}: ${rowErrs.join("; ")}`);
            return;
          }

          seenRegs.add(registerNumber);
          const initials = name.split(" ").map(p => p[0]).join("").slice(0, 2).toUpperCase() || "ST";
          const classCode = computeClassCode(department, year!, section, registerNumber);

          validStudents.push({
            initials,
            name,
            registerNumber,
            department,
            year: year!,
            batch,
            section,
            classCode,
            institute,
            similarity: 97,
            accommodationType: accommodationType!,
            hostelName: accommodationType === "Hosteller" ? hostelName : undefined,
            roomNumber: accommodationType === "Hosteller" ? roomNumber : undefined,
            transportationType,
            transport: transportationType,
            residentialAddress: residentialAddress || undefined,
            residentialLocation: residentialAddress || undefined,
            location: residentialAddress || undefined,
            boardingPoint: accommodationType === "Day Scholar" && transportationType === "Transport" ? boardingPoint : undefined,
            routeNumber: accommodationType === "Day Scholar" && transportationType === "Transport" ? routeNumber : undefined,
            photo,
          });
        });

        setRowErrors(errors);
        if (validStudents.length === 0) {
          setParsedRows([]);
          setUploadError(
            `No valid student records found in '${file.name}'. ${errors.length} row(s) failed validation.`
          );
          return;
        }

        setParsedRows(validStudents);
      } catch (err) {
        console.error("Error reading spreadsheet", err);
        setParsedRows([]);
        setUploadError("Failed to parse file. Please upload a genuine .xlsx, .xls, or .csv student spreadsheet.");
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    processUploadedFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processUploadedFile(file);
  };

  const handleStartImport = async () => {
    if (parsedRows.length === 0 || training) return;
    setTraining(true);
    setUploadError("");
    setTrainProgress(20);

    const interval = window.setInterval(() => {
      setTrainProgress(prev => (prev >= 88 ? 88 : prev + 12));
    }, 350);

    try {
      const { timestamp: timeStr, dateTime: isoDateTime } = nowLocalAuditTimestamps();

      const auditLog: AuditLogItem = {
        id: `AUD-BULK-${Date.now()}`,
        timestamp: timeStr,
        dateTime: isoDateTime,
        editedBy: "A. Balaji",
        editorRole: "Super admin",
        action: "Bulk Students Imported",
        institution: parsedRows.length === 1 ? parsedRows[0].institute : "All Institutions",
        block: "All Blocks",
        actionDetails: `Imported ${parsedRows.length} student${parsedRows.length === 1 ? "" : "s"}`,
        comments: importComment.trim() || "NA",
        changes: parsedRows.map(s => ({
          field: s.registerNumber,
          oldVal: "(New Enrollee)",
          newVal: `${s.name} · ${s.classCode || s.department}`,
        })),
      };

      const res = await onBulkImport(parsedRows, auditLog, {
        fileName: fileName || "spreadsheet.xlsx",
        comments: importComment.trim() || undefined,
      });
      window.clearInterval(interval);
      setTrainProgress(100);

      const errList = (res?.errors || []).map(e => `${e.register_number}${e.name ? ` (${e.name})` : ""}: ${e.error}`);
      const trainedCount = res?.trained_count ?? parsedRows.length;
      const failedCount = res?.failed_count ?? 0;

      if (res && trainedCount === 0 && failedCount > 0) {
        setTraining(false);
        setRowErrors(errList);
        setUploadError(`Face model training failed for all ${failedCount} student(s). Fix the photo URLs or images below and retry.`);
        return;
      }

      setImportStats({
        created: res?.created_count ?? trainedCount,
        updated: res?.updated_count ?? 0,
        trained: trainedCount,
        failed: failedCount,
        errors: errList,
      });
      setTraining(false);
      setImportDone(true);
      setImportComment("");
      void loadBulkHistory();
    } catch (err: any) {
      window.clearInterval(interval);
      setTraining(false);
      setTrainProgress(0);
      setUploadError(err?.message || "Bulk student import and face model training failed.");
    }
  };

  const historySection = (
    <div className="cso-entries-table-stack bulk-history-audit-wrap">
      <div className="bulk-history-audit-toolbar">
        <div className="cso-inline-search" style={{ minWidth: "240px" }}>
          <Search size={15} />
          <input
            type="text"
            value={historyQuery}
            onChange={e => setHistoryQuery(e.target.value)}
            placeholder="Search student, reg no, edited by, details or comments..."
          />
          {historyQuery && (
            <button
              type="button"
              className="cso-inline-clear-btn"
              onClick={() => setHistoryQuery("")}
              aria-label="Clear bulk import history search"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <button
          type="button"
          className="cso-bulk-toggle-btn manager-filter-btn"
          style={{ height: "38px", padding: "0 12px", fontSize: "12px" }}
          onClick={() => void loadBulkHistory()}
          disabled={historyLoading}
          title="Refresh import history"
        >
          <RefreshCw size={13} />
          {historyLoading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="cso-entries-result-bar">
        <div>
          <strong>{historyAuditItems.length}</strong> <span>audit records</span>
        </div>
        <span>Click any row to view field differences</span>
      </div>

      {historyAuditItems.length > 0 ? (
        <div className="audit-table-wrap audit-logs-sticky-wrap">
          <table className="audit-table audit-logs-sticky-table">
            <thead>
              <tr>
                <th className="sticky-col-sno">S.No</th>
                <th className="sticky-col-action">Action</th>
                <th className="audit-col-edited-by">Edited by</th>
                <th className="audit-col-details">Action details</th>
                <th className="audit-col-comments">Comments</th>
                <th className="audit-col-time">Date &amp; Time</th>
              </tr>
            </thead>
            <tbody>
              {historyAuditItems.map((log, idx) => {
                const dt = formatAuditDateParts(log.timestamp, log.dateTime);
                return (
                  <tr key={log.id} onClick={() => setSelectedHistoryLog(log)}>
                    <td className="sticky-col-sno">{idx + 1}</td>
                    <td className="sticky-col-action">
                      <span className="action-badge bulk">{log.action}</span>
                    </td>
                    <td className="audit-col-edited-by">
                      <strong>{log.editedBy}</strong>
                      <small style={{ color: "#64748b", display: "block" }}>{log.editorRole}</small>
                    </td>
                    <td className="audit-single-line-cell audit-col-details" title={log.actionDetails}>
                      {log.actionDetails}
                    </td>
                    <td className="audit-single-line-cell audit-col-comments" title={log.comments || "NA"}>
                      {log.comments || "NA"}
                    </td>
                    <td className="audit-col-time">
                      <strong style={{ display: "block", color: "#1e2d43" }}>{dt.date}</strong>
                      {dt.time && <small style={{ color: "#64748b", display: "block" }}>{dt.time}</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="cso-overview-card">
          <div className="empty-state" style={{ padding: "24px 16px" }}>
            <FileClock size={24} />
            <strong>{historyQuery ? "No matching import records" : "No bulk student import history yet"}</strong>
            <span>
              {historyQuery
                ? "Try clearing the search query above."
                : "Imported spreadsheet batches will appear here just like Audit Logs History."}
            </span>
          </div>
        </div>
      )}

      {selectedHistoryLog && (
        <AuditLogDetailModal
          selectedLog={selectedHistoryLog}
          serialNumber={historyAuditItems.findIndex(l => l.id === selectedHistoryLog.id) + 1}
          onClose={() => setSelectedHistoryLog(null)}
        />
      )}
    </div>
  );

  if (importDone) {
    const trainedCount = importStats?.trained ?? parsedRows.length;
    const failedCount = importStats?.failed ?? 0;
    return (
      <div className="page-content cso-web-page">
        <section className="cso-web-toolbar-card">
          <div className="cso-toolbar-title-group">
            <h2>Import Complete</h2>
            <p>Super admin Portal · Bulk Student Creation &amp; Biometric Enrollment</p>
          </div>
          <span className="status green">DATABASE UPDATED</span>
        </section>
        <div className="cso-overview-card">
          <div className="success-page" style={{ paddingTop: "12px" }}>
            <div className="success-symbol">
              <UserCheck size={38} />
            </div>
            <div className="status green">DATABASE UPDATED &amp; MODEL TRAINED</div>
            <h1 style={{ marginTop: "12px" }}>{trainedCount} Students Enrolled &amp; Trained</h1>
            <p>All student records and YuNet/SFace biometric embeddings are stored and ready for live scan matching.</p>

            <section className="success-receipt" style={{ textAlign: "left" }}>
              <div><span>Spreadsheet</span><strong>{fileName}</strong></div>
              <div><span>Created / Updated</span><strong>{(importStats?.created ?? 0)} created · {(importStats?.updated ?? 0)} updated</strong></div>
              <div><span>Face Model Trained</span><strong>{trainedCount} student{trainedCount === 1 ? "" : "s"} (YuNet / SFace)</strong></div>
              {failedCount > 0 && <div><span>Skipped / Failed</span><strong style={{ color: "#dc2626" }}>{failedCount}</strong></div>}
              <div><span>Audit Log</span><strong>Recorded</strong></div>
            </section>

            {importStats && importStats.errors.length > 0 && (
              <div style={{ marginTop: "12px", padding: "10px 12px", background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", borderRadius: "10px", fontSize: "12px", textAlign: "left" }}>
                <strong>Rows skipped during training:</strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
                  {importStats.errors.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </div>
            )}

            <div className="editor-actions" style={{ marginTop: "16px", justifyContent: "center" }}>
              <button
                className="btn secondary"
                onClick={() => {
                  setImportDone(false);
                  setParsedRows([]);
                  setFileName("");
                }}
              >
                Import another sheet
              </button>
              <button className="btn primary" onClick={() => go("campus-entries")}>
                View Campus Records
              </button>
            </div>
          </div>
        </div>
        {historySection}
      </div>
    );
  }

  return (
    <div className="page-content cso-web-page">
      <section className="cso-web-toolbar-card">
        <div className="cso-toolbar-title-group">
          <h2>Bulk Student Creation</h2>
          <p>Upload Excel (.xlsx, .xls, .csv) from Google Form responses or with embedded photos (&lt; 1 MB) to enroll &amp; train face recognition</p>
        </div>
        <button type="button" className="cso-bulk-toggle-btn manager-filter-btn" onClick={downloadTemplate}>
          <Download size={15} />
          Download Template (.xlsx)
        </button>
      </section>

      <div className="cso-overview-card">
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx, .xls, .csv"
          onChange={handleFileChange}
          style={{ display: "none" }}
        />

        <div
          className={`bulk-dropzone ${isDragging ? "dragging" : ""}`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={e => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
        >
          <FileSpreadsheet size={42} color="#3b82f6" />
          <strong style={{ fontSize: "14px", color: "#1e293b" }}>
            {fileName ? fileName : "Upload Student Spreadsheet"}
          </strong>
          <span style={{ fontSize: "12px", color: "#64748b" }}>
            Click or drop an Excel (.xlsx, .xls, .csv) sheet exported from Google Form responses or containing uploaded student photos (&lt; 1 MB)
          </span>
        </div>

        {uploadError && (
          <div style={{ padding: "12px 14px", background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: "12px", fontSize: "12px", marginBottom: "12px" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: "1px" }} />
              <div style={{ flex: 1 }}>
                <strong style={{ display: "block", marginBottom: rowErrors.length > 0 ? "6px" : 0 }}>{uploadError}</strong>
                {rowErrors.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: "16px", fontSize: "11px", lineHeight: 1.5 }}>
                    {rowErrors.slice(0, 6).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                    {rowErrors.length > 6 && <li>...and {rowErrors.length - 6} more row error(s)</li>}
                  </ul>
                )}
              </div>
              <button type="button" className="text-action" style={{ color: "#b91c1c" }} onClick={resetUploadState}>
                Clear
              </button>
            </div>
          </div>
        )}

        {!uploadError && rowErrors.length > 0 && (
          <div style={{ padding: "10px 12px", background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", borderRadius: "10px", fontSize: "11.5px", marginBottom: "12px" }}>
            <strong style={{ display: "block", marginBottom: "4px" }}>
              Skipped {rowErrors.length} invalid row(s):
            </strong>
            <ul style={{ margin: 0, paddingLeft: "16px", lineHeight: 1.45 }}>
              {rowErrors.slice(0, 4).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
              {rowErrors.length > 4 && <li>...and {rowErrors.length - 4} more</li>}
            </ul>
          </div>
        )}

        {parsedRows.length > 0 && (
          <div style={{ marginTop: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", fontWeight: "700", color: "#334155" }}>
                Found {parsedRows.length} Valid Student{parsedRows.length === 1 ? "" : "s"} Ready for Import
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <button type="button" className="cso-bulk-toggle-btn" style={{ height: "30px", padding: "0 10px", fontSize: "12px" }} onClick={downloadCleanedWorkbook}>
                  <Download size={13} />
                  Download Clean Template (.xlsx)
                </button>
                <button className="text-action" onClick={resetUploadState}>
                  Clear
                </button>
              </div>
            </div>

            <div className="audit-table-wrap">
              <table className="audit-table" style={{ width: "100%", minWidth: "660px" }}>
                <thead>
                  <tr>
                    <th>Photo</th>
                    <th>Name</th>
                    <th>Reg No</th>
                    <th>Class</th>
                    <th>Department</th>
                    <th>Accommodation / Transport</th>
                  </tr>
                </thead>
                <tbody>
                  {parsedRows.map((s, idx) => (
                    <tr key={`${s.registerNumber}-${idx}`}>
                      <td>
                        {s.photo ? (
                          <img
                            src={formatPhotoPreviewSrc(s.photo)}
                            alt=""
                            referrerPolicy="no-referrer"
                            onError={e => {
                              const imgEl = e.currentTarget;
                              const id = extractDriveFileIdFromValue(s.photo);
                              if (id && !imgEl.dataset.fallbackTried) {
                                imgEl.dataset.fallbackTried = "1";
                                imgEl.src = `https://lh3.googleusercontent.com/d/${id}=s256`;
                              }
                            }}
                            style={{ width: "32px", height: "32px", borderRadius: "6px", objectFit: "cover" }}
                          />
                        ) : (
                          <span>{s.initials}</span>
                        )}
                      </td>
                      <td><strong>{s.name}</strong></td>
                      <td>{s.registerNumber}</td>
                      <td><span className="class-badge-preview" style={{ fontSize: "11px" }}>{s.classCode}</span></td>
                      <td>{s.department}</td>
                      <td>
                        {s.accommodationType === "Hosteller"
                          ? `Hostel (${s.roomNumber || "310"})`
                          : s.transportationType === "Own Vehicle"
                          ? `Own Vehicle · ${s.residentialAddress || s.residentialLocation || s.location || "Trichy"}`
                          : s.transportationType || "Transport"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {training ? (
              <div className="training-progress-card">
                <Sparkles size={24} color="#3b82f6" />
                <h3 style={{ margin: "6px 0 2px" }}>Training Face Recognition Model...</h3>
                <p style={{ fontSize: "12px", color: "#64748b" }}>
                  Enrolling face images for {parsedRows.length} students into YuNet & SFace...
                </p>
                <div className="training-bar-wrap">
                  <div className="training-bar-fill" style={{ width: `${trainProgress}%` }} />
                </div>
              </div>
            ) : (
              <>
                <label className="field" style={{ marginTop: "12px" }}>
                  <span>Comments / Reason for Import</span>
                  <textarea
                    rows={2}
                    value={importComment}
                    onChange={e => setImportComment(e.target.value)}
                    placeholder="Enter reason or notes for this bulk student import (e.g. Semester intake batch)..."
                  />
                </label>
                <button className="btn primary" style={{ width: "100%", marginTop: "10px" }} onClick={handleStartImport}>
                  <ShieldCheck size={18} /> Import All & Train Face Model ({parsedRows.length} students)
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {historySection}
    </div>
  );
}

// -------------------------------------------------------------
// 4. AUDIT LOGS TABLE & DETAIL INSPECTION (Admin & Manager)
// -------------------------------------------------------------
type HideableAuditColumn = "editedBy" | "actionDetails" | "comments";

function formatAuditDateParts(timestamp?: string, dateTime?: string): { date: string; time: string; full: string } {
  const dtRaw = (dateTime || "").trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(dtRaw)) {
    const parsedUtc = new Date(dtRaw);
    if (!Number.isNaN(parsedUtc.getTime())) {
      const pad = (n: number) => String(n).padStart(2, "0");
      const date = `${pad(parsedUtc.getDate())}/${pad(parsedUtc.getMonth() + 1)}/${parsedUtc.getFullYear()}`;
      const time = `${pad(parsedUtc.getHours())}:${pad(parsedUtc.getMinutes())}`;
      const full = `${date} ${time}:${pad(parsedUtc.getSeconds())}`;
      return { date, time, full };
    }
  }
  const raw = (timestamp || dateTime || "").trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?)?/);
  if (isoMatch) {
    const [, yyyy, mm, dd, hhmm = "00:00", ss = "00"] = isoMatch;
    const date = `${dd}/${mm}/${yyyy}`;
    return { date, time: hhmm, full: `${date} ${hhmm}:${ss}` };
  }
  const dmyMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2})(?::(\d{2}))?)?/);
  if (dmyMatch) {
    const [, dd, mm, yyyy, hhmm = "00:00", ss = "00"] = dmyMatch;
    const date = `${dd}/${mm}/${yyyy}`;
    return { date, time: hhmm, full: `${date} ${hhmm}:${ss}` };
  }
  const parsed = new Date(dateTime || timestamp || "");
  if (!Number.isNaN(parsed.getTime())) {
    const pad = (n: number) => String(n).padStart(2, "0");
    const date = `${pad(parsed.getDate())}/${pad(parsed.getMonth() + 1)}/${parsed.getFullYear()}`;
    const time = `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
    const full = `${date} ${time}:${pad(parsed.getSeconds())}`;
    return { date, time, full };
  }
  return { date: raw.slice(0, 10) || "—", time: raw.slice(11, 16) || "", full: raw || "—" };
}

const DEFAULT_AUDIT_VISIBLE_COLUMNS: Record<HideableAuditColumn, boolean> = {
  editedBy: true,
  actionDetails: true,
  comments: true,
};

const AUDIT_COLUMN_LABELS: { key: HideableAuditColumn; label: string }[] = [
  { key: "editedBy", label: "Edited by" },
  { key: "actionDetails", label: "Action details" },
  { key: "comments", label: "Comments" },
];

const AUTO_AUDIT_COMMENT_PATTERNS: RegExp[] = [
  /^Bulk spreadsheet import\s*\(/i,
  /^Previously enrolled students stored in database\.?$/i,
  /^Enrolled students in local store\.?$/i,
  /^Portal account provisioned and role assigned\.?$/i,
  /^Manual student enrollment\s*&\s*biometric face training\.?$/i,
  /^Assigned block\/location to institution via Admin portal\.?$/i,
  /^Updated Student Log\s*&\s*Scan Field Visibility settings\.?$/i,
  /^Updated field editing permissions for Institute Manager portal\.?$/i,
  /^Security officer details updated via CSO portal\.?$/i,
  /^Campus supervisor details updated via CSO portal\.?$/i,
  /^New campus supervisor account onboarding and scope assignment\.?$/i,
  /^New security account onboarding and shift allocation\.?$/i,
  /^Campus supervisor rotation scheduled for \d+ days\.?$/i,
  /^Spreadsheet import from /i,
  /^Action recorded$/i,
  /^Opened request:\s*/i,
];

/**
 * Returns user-supplied audit comments verbatim, or "NA" when blank or an auto-generated placeholder.
 */
export function formatAuditComment(rawComment?: string | null, action?: string): string {
  const trimmed = (rawComment || "").trim();
  if (
    !trimmed ||
    trimmed === "—" ||
    trimmed === "-" ||
    /^n\/?a$/i.test(trimmed) ||
    /^none$/i.test(trimmed)
  ) {
    return "NA";
  }
  if (AUTO_AUDIT_COMMENT_PATTERNS.some(rx => rx.test(trimmed))) {
    return "NA";
  }
  if (action === "Notification Delivered" && /^Subject:\s*/i.test(trimmed)) {
    return "NA";
  }
  return trimmed;
}

function stripParensSuffix(value: string): string {
  return value.replace(/\s*\([^)]*\)/g, "").replace(/\s{2,}/g, " ").trim();
}

/**
 * Condenses verbose audit log action descriptions into short, scannable summaries.
 */
export function simplifyAuditActionDetails(log: AuditLogItem): string {
  const raw = (log.actionDetails || "").trim();
  const action = (log.action || "").trim();
  const changeCount = Array.isArray(log.changes) ? log.changes.length : 0;

  if (action === "Bulk Students Imported") {
    const m = /^(Imported\s+\d+\s+students?)\b/i.exec(raw);
    return m ? m[1] : "Imported students";
  }

  if (action === "Student Added") {
    const cleaned = raw.replace(/\s*·\s*Class\s+.*$/i, "").trim();
    const m = /^Added(?:\s+student)?\s+(.+)$/i.exec(cleaned);
    if (m) {
      const nameOnly = stripParensSuffix(m[1]);
      if (nameOnly) return `Added student ${nameOnly}`;
    }
    return stripParensSuffix(cleaned) || "Added student";
  }

  if (action === "Student Details Updated" || action === "Accommodation Updated") {
    const mReviewed = /^Reviewed student details for\s+(.+)$/i.exec(raw);
    if (mReviewed) {
      return `Updated ${stripParensSuffix(mReviewed[1]) || "student"}`;
    }
    const mUpdated = /^Updated\s+(.+?)\s+for\s+(.+)$/i.exec(raw);
    if (mUpdated) {
      const targetName = stripParensSuffix(mUpdated[2]) || "student";
      if (changeCount === 1 && log.changes?.[0]?.field) {
        return `Updated ${log.changes[0].field} for ${targetName}`;
      }
      if (changeCount > 1) {
        return `Updated ${changeCount} fields for ${targetName}`;
      }
      const fieldSummary = stripParensSuffix(mUpdated[1]);
      if (fieldSummary && !/^details?$/i.test(fieldSummary)) {
        return `Updated ${fieldSummary} for ${targetName}`;
      }
      return `Updated ${targetName}`;
    }
    return stripParensSuffix(raw) || "Updated student";
  }

  if (action === "User Created") {
    const mBulk = /^Bulk imported\s+(\d+)\s+(supervisor|security)\s+account\(s\)/i.exec(raw);
    if (mBulk) {
      const n = Number(mBulk[1]);
      const kind =
        mBulk[2].toLowerCase() === "supervisor"
          ? `supervisor${n === 1 ? "" : "s"}`
          : `security officer${n === 1 ? "" : "s"}`;
      return `Imported ${n} ${kind}`;
    }
    const mPortal = /^Created portal user\s+(.+)$/i.exec(raw);
    if (mPortal) {
      return `Created user ${stripParensSuffix(mPortal[1]) || "account"}`;
    }
    const mStaff = /^Created\s+(supervisor|security)\s+account\s+(.+?)(?:\s+(?:for|at)\s+.+)?$/i.exec(raw);
    if (mStaff) {
      return `Created ${mStaff[1].toLowerCase()} ${stripParensSuffix(mStaff[2])}`;
    }
    return stripParensSuffix(raw) || "Created user";
  }

  if (action === "User Details Updated" || action === "User Status Changed") {
    const mRoleStaff = /^Updated\s+(security|supervisor)\s+details for\s+(.+)$/i.exec(raw);
    if (mRoleStaff) {
      const nameOnly = stripParensSuffix(mRoleStaff[2]);
      if (action === "User Status Changed") return `Updated status for ${nameOnly}`;
      return `Updated ${mRoleStaff[1].toLowerCase()} ${nameOnly}`;
    }
    const mUserAcct = /^Updated user account details for\s+(.+)$/i.exec(raw);
    if (mUserAcct) {
      const nameOnly = stripParensSuffix(mUserAcct[1]);
      return action === "User Status Changed" ? `Updated status for ${nameOnly}` : `Updated user ${nameOnly}`;
    }
    const mUpdated = /^Updated\s+(.+?)\s+for\s+(.+)$/i.exec(raw);
    if (mUpdated) {
      const targetName = stripParensSuffix(mUpdated[2]);
      if (action === "User Status Changed") {
        return `Updated status for ${targetName}`;
      }
      if (changeCount === 1 && log.changes?.[0]?.field) {
        return `Updated ${log.changes[0].field} for ${targetName}`;
      }
      if (changeCount > 1) {
        return `Updated ${changeCount} fields for ${targetName}`;
      }
      return `Updated ${stripParensSuffix(mUpdated[1])} for ${targetName}`;
    }
    return stripParensSuffix(raw) || "Updated user";
  }

  if (action === "Location Created" || action === "Location Updated" || action === "Location Deleted") {
    const mLoc = /^Added block\/location\s+(.+?)\s+for\s+.+$/i.exec(raw);
    if (mLoc) {
      return `Added location ${mLoc[1].replace(/^["']|["']$/g, "").trim()}`;
    }
    return stripParensSuffix(raw).replace(/^["']|["']$/g, "") || action;
  }

  if (action === "Security Assignment Updated") {
    const mReassign = /^Reassigned\s+(.+?)\s+from\s+.+?\s+to\s+(.+)$/i.exec(raw);
    if (mReassign) {
      return `Assigned ${stripParensSuffix(mReassign[2])} to ${mReassign[1].trim()}`;
    }
    const mSup = /^Assigned supervisor\s+(.+?)\s+to\s+(.+)$/i.exec(raw);
    if (mSup) {
      return `Assigned ${stripParensSuffix(mSup[1])} to ${stripParensSuffix(mSup[2])}`;
    }
    return stripParensSuffix(raw) || "Updated assignment";
  }

  if (action === "Settings Modified") {
    const mVis = /^Updated log display visibility\s*\((\d+\s+fields?)\)$/i.exec(raw);
    if (mVis) return `Updated ${mVis[1].replace(/field/i, "visibility field")}`;
    if (/^Saved student log field visibility configuration$/i.test(raw)) {
      return "Updated visibility settings";
    }
  }

  if (action === "Access Permissions Updated") {
    const mPerm = /^Updated Institute Manager permissions\s*\((\d+\s+fields?)\)$/i.exec(raw);
    if (mPerm) {
      return `Updated ${mPerm[1].replace(/\bfields?\b/i, match => (match.endsWith("s") ? "permissions" : "permission"))}`;
    }
    if (/^Saved edit access permissions for Institute Manager role$/i.test(raw)) {
      return "Updated manager permissions";
    }
  }

  if (action === "Action Report Submitted") {
    const mAct = /^ACT-\S+\s*·\s*(.+)$/i.exec(raw);
    if (mAct) {
      return `Action taken on ${stripParensSuffix(mAct[1])}`;
    }
  }

  if (action === "Request Sent to Admin") {
    const mReq = /^Sent request\s+(\S+)(?:\s*\([^)]*\))?\s+to Admin$/i.exec(raw);
    if (mReq) return `Sent request ${mReq[1]}`;
  }

  if (action === "Request Viewed by Admin") {
    const mView = /^Super admin viewed request\s+(\S+)$/i.exec(raw);
    if (mView) return `Viewed request ${mView[1]}`;
  }

  if (action === "Admin Reply Sent") {
    const mRep = /^Admin replied to request\s+(\S+)(?:\s*\([^)]*\))?$/i.exec(raw);
    if (mRep) return `Replied to request ${mRep[1]}`;
  }

  if (action === "Notification Delivered") {
    const mNotifAdmin = /^Delivered notification for request\s+(\S+)\s+to Admin Portal$/i.exec(raw);
    if (mNotifAdmin) return `Notified Admin (${mNotifAdmin[1]})`;
    const mNotifMgr = /^Delivered Admin reply notification for\s+(\S+)\s+to Manager Portal$/i.exec(raw);
    if (mNotifMgr) return `Notified Manager (${mNotifMgr[1]})`;
  }

  return raw || action || "Record modified";
}

/**
 * Normalizes an AuditLogItem for short Action Details and "NA" when no user comment was provided.
 */
export function normalizeAuditLogItem(log: AuditLogItem): AuditLogItem {
  return {
    ...log,
    actionDetails: simplifyAuditActionDetails(log),
    comments: formatAuditComment(log.comments, log.action),
  };
}

function AuditLogDetailModal({
  selectedLog,
  serialNumber,
  onClose,
}: {
  selectedLog: AuditLogItem;
  serialNumber: number;
  onClose: () => void;
}) {
  const displayLog = normalizeAuditLogItem(selectedLog);
  return (
    <div className="audit-modal-overlay" onClick={onClose}>
      <div className="audit-modal-content" onClick={e => e.stopPropagation()}>
        <div className="audit-modal-head">
          <div>
            <span style={{ fontSize: "11px", color: "#64748b", fontWeight: "700" }}>
              AUDIT RECORD · {displayLog.id}
            </span>
            <h2 style={{ fontSize: "16px", margin: "2px 0 0" }}>{displayLog.action}</h2>
          </div>
          <button onClick={onClose} className="icon-btn">
            <X size={18} />
          </button>
        </div>

        <section className="info-card" style={{ marginBottom: "14px" }}>
          <dl>
            <div><dt>S.No</dt><dd>{serialNumber}</dd></div>
            {displayLog.requestId && (
              <div><dt>Request ID</dt><dd><strong style={{ color: "#2563eb" }}>{displayLog.requestId}</strong></dd></div>
            )}
            <div><dt>Date &amp; Time</dt><dd>{formatAuditDateParts(displayLog.timestamp, displayLog.dateTime).full}</dd></div>
            <div><dt>User Name</dt><dd>{displayLog.editedBy}</dd></div>
            <div><dt>User Role</dt><dd>{displayLog.editorRole}</dd></div>
            <div><dt>Action</dt><dd><strong>{displayLog.action}</strong></dd></div>
            <div><dt>Institution</dt><dd>{displayLog.institution}</dd></div>
            {displayLog.block && <div><dt>Location Block</dt><dd>{displayLog.block}</dd></div>}
            <div><dt>Description / Details</dt><dd style={{ whiteSpace: "normal", textAlign: "right" }}>{displayLog.actionDetails}</dd></div>
            <div><dt>Comments</dt><dd style={{ whiteSpace: "normal", textAlign: "right" }}>{displayLog.comments || "NA"}</dd></div>
          </dl>
        </section>

        {displayLog.changes && displayLog.changes.length > 0 && (
          <div>
            <h4 style={{ fontSize: "13px", fontWeight: "700", color: "#334155", margin: "10px 0 6px" }}>
              Field Modifications / Differences
            </h4>
            <div className="diff-table-wrap">
              <table className="diff-table">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Previous Value</th>
                    <th>New Value</th>
                  </tr>
                </thead>
                <tbody>
                  {displayLog.changes.map((c, i) => (
                    <tr key={i}>
                      <td><strong>{c.field}</strong></td>
                      <td><span className="diff-old">{c.oldVal}</span></td>
                      <td><span className="diff-new">{c.newVal}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <button className="btn secondary" style={{ width: "100%", marginTop: "12px" }} onClick={onClose}>
          Close Audit Details
        </button>
      </div>
    </div>
  );
}

export function AuditLogsTable({
  go,
  auditLogs,
  scope = "admin",
}: {
  go: (screen: Screen) => void;
  auditLogs: AuditLogItem[];
  scope?: "admin" | "institution";
}) {
  const [query, setQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("All Actions");
  const [institutionFilter, setInstitutionFilter] = useState(scope === "institution" ? DEFAULT_INSTITUTION : "All institutions");
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);
  const [visibleColumns, setVisibleColumns] = useState<Record<HideableAuditColumn, boolean>>(() => {
    try {
      const saved = localStorage.getItem("campus_secure_audit_log_columns");
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_AUDIT_VISIBLE_COLUMNS, ...parsed };
      }
    } catch {}
    return DEFAULT_AUDIT_VISIBLE_COLUMNS;
  });

  const toggleColumn = (col: HideableAuditColumn) => {
    setVisibleColumns(prev => {
      const next = { ...prev, [col]: !prev[col] };
      try {
        localStorage.setItem("campus_secure_audit_log_columns", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const hiddenColumnList = AUDIT_COLUMN_LABELS.filter(c => !visibleColumns[c.key]);
  const visibleOptionalCount = AUDIT_COLUMN_LABELS.length - hiddenColumnList.length;

  const renderMovableHeader = (col: HideableAuditColumn, label: string, className: string) => {
    if (!visibleColumns[col]) return null;
    return (
      <th className={className}>
        <div className="audit-th-inner">
          <span>{label}</span>
          <button
            type="button"
            className="audit-th-eye-btn"
            onClick={() => toggleColumn(col)}
            aria-label={`Hide ${label} field`}
            title={`Hide ${label}`}
          >
            <Eye size={12} />
          </button>
        </div>
      </th>
    );
  };

  const isManagersInstitutionLog = (inst: string) => isManagerInstitution(inst);

  const ACTION_GROUPS: Record<string, string[]> = {
    "Student Updates": [
      "Student Added",
      "Student Details Updated",
      "Accommodation Updated",
      "Bulk Students Imported",
    ],
    "User & Security": [
      "User Created",
      "User Details Updated",
      "User Status Changed",
      "Security Assignment Updated",
    ],
    "Requests & Settings": [
      "Request Sent to Admin",
      "Request Viewed by Admin",
      "Admin Reply Sent",
      "Notification Delivered",
      "Settings Modified",
      "Access Permissions Updated",
      "Location Created",
      "Location Updated",
      "Location Deleted",
    ],
    "Action Reports": ["Action Report Submitted"],
  };

  const normalizedAuditLogs = useMemo(
    () => auditLogs.map(normalizeAuditLogItem),
    [auditLogs],
  );

  const filteredLogs = normalizedAuditLogs.filter(log => {
    const dt = formatAuditDateParts(log.timestamp, log.dateTime);
    const text = `${dt.full} ${log.editedBy} ${log.editorRole} ${log.action} ${log.institution} ${log.actionDetails} ${log.comments}`.toLowerCase();
    const matchQuery = !query || text.includes(query.toLowerCase());
    const matchAction =
      actionFilter === "All Actions" ||
      log.action === actionFilter ||
      Boolean(ACTION_GROUPS[actionFilter]?.includes(log.action));
    const normLogInst = normalizeInstitutionName(log.institution);
    const matchInst =
      scope === "institution"
        ? isManagersInstitutionLog(log.institution)
        : institutionFilter === "All institutions" ||
          normLogInst === institutionFilter;
    return matchQuery && matchAction && matchInst;
  });

  const resetAuditFilters = () => {
    setQuery("");
    setActionFilter("All Actions");
    if (scope !== "institution") {
      setInstitutionFilter("All institutions");
    }
  };

  return (
    <div className="page-content cso-web-page">
      <section className="filter-panel cso-web-filter-card">
        <div className="manager-audit-filter-row">
          <div className="field">
            <span>Search</span>
            <div className="cso-inline-search">
              <Search size={15} />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search action, edited by, details or comments..."
              />
              {query && (
                <button
                  type="button"
                  className="cso-inline-clear-btn"
                  onClick={() => setQuery("")}
                  aria-label="Clear audit search"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="field">
            <span>Institution</span>
            <select
              disabled={scope === "institution"}
              value={institutionFilter}
              onChange={e => setInstitutionFilter(e.target.value)}
            >
              <option>All institutions</option>
              {CANONICAL_INSTITUTIONS.map(inst => (
                <option key={inst} value={inst}>{inst}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <span>Action Type</span>
            <select value={actionFilter} onChange={e => setActionFilter(e.target.value)}>
              <option>All Actions</option>
              <option>Student Updates</option>
              <option>User &amp; Security</option>
              <option>Requests &amp; Settings</option>
              <option>Action Reports</option>
            </select>
          </div>

          <div className="cso-filter-reset-cell">
            <button
              type="button"
              className="cso-bulk-toggle-btn manager-filter-btn"
              onClick={resetAuditFilters}
              disabled={!query && actionFilter === "All Actions" && (scope === "institution" || institutionFilter === "All institutions")}
            >
              <RotateCcw size={14} />
              Reset
            </button>
          </div>
        </div>
      </section>

      <div className="cso-entries-table-stack">
        <div className="cso-entries-result-bar">
          <div>
            <strong>{filteredLogs.length}</strong> <span>audit records</span>
          </div>
          <span>
            {visibleOptionalCount > 0 ? "Click any row to view field differences" : "Click any row for details"}
          </span>
        </div>

        {hiddenColumnList.length > 0 && (
          <div className="audit-hidden-restore-bar">
            <span className="audit-hidden-label">Hidden fields:</span>
            {hiddenColumnList.map(col => (
              <button
                key={col.key}
                type="button"
                className="audit-hidden-chip"
                onClick={() => toggleColumn(col.key)}
                aria-label={`Show ${col.label} field`}
                title={`Show ${col.label}`}
              >
                <EyeOff size={12} />
                <span>{col.label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="audit-table-wrap audit-logs-sticky-wrap">
          <table className="audit-table audit-logs-sticky-table">
            <thead>
              <tr>
                <th className="sticky-col-sno">S.No</th>
                <th className="sticky-col-action">Action</th>
                {renderMovableHeader("editedBy", "Edited by", "audit-col-edited-by")}
                {renderMovableHeader("actionDetails", "Action details", "audit-col-details")}
                {renderMovableHeader("comments", "Comments", "audit-col-comments")}
                <th className="audit-col-time">Date &amp; Time</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((log, idx) => {
                const badgeClass =
                  log.action === "Student Added" || log.action === "User Created" || log.action === "Location Created"
                    ? "add"
                    : log.action === "Student Details Updated" || log.action === "Accommodation Updated" || log.action === "User Details Updated" || log.action === "Security Assignment Updated" || log.action === "Location Updated"
                    ? "edit"
                    : log.action === "Bulk Students Imported"
                    ? "bulk"
                    : log.action === "User Status Changed"
                    ? "user"
                    : log.action === "Request Sent to Admin" || log.action === "Request Viewed by Admin" || log.action === "Admin Reply Sent"
                    ? "request"
                    : log.action === "Notification Delivered"
                    ? "notification"
                    : "settings";

                const dt = formatAuditDateParts(log.timestamp, log.dateTime);
                return (
                  <tr key={log.id} onClick={() => setSelectedLog(log)}>
                    <td className="sticky-col-sno">
                      {idx + 1}
                    </td>
                    <td className="sticky-col-action">
                      <span className={`action-badge ${badgeClass}`}>{log.action}</span>
                    </td>
                    {visibleColumns.editedBy && (
                      <td className="audit-col-edited-by">
                        <strong>{log.editedBy}</strong>
                        <small style={{ color: "#64748b", display: "block" }}>{log.editorRole}</small>
                      </td>
                    )}
                    {visibleColumns.actionDetails && (
                      <td className="audit-single-line-cell audit-col-details" title={log.actionDetails}>
                        {log.actionDetails}
                      </td>
                    )}
                    {visibleColumns.comments && (
                      <td className="audit-single-line-cell audit-col-comments" title={log.comments || "NA"}>
                        {log.comments || "NA"}
                      </td>
                    )}
                    <td className="audit-col-time">
                      <strong style={{ display: "block", color: "#1e2d43" }}>{dt.date}</strong>
                      {dt.time && <small style={{ color: "#64748b", display: "block" }}>{dt.time}</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

        {/* LOG DETAIL INSPECTION MODAL */}
        {selectedLog && (
          <AuditLogDetailModal
            selectedLog={selectedLog}
            serialNumber={filteredLogs.findIndex(l => l.id === selectedLog.id) + 1}
            onClose={() => setSelectedLog(null)}
          />
        )}
    </div>
  );
}

// -------------------------------------------------------------
// 5. ADMIN DYNAMIC ACCESS & VISIBILITY CONTROLS
// -------------------------------------------------------------
export function AdminAccessSettings({
  roleFieldVisibility,
  onSaveRoleFieldVisibility,
  permissions,
  onSavePermissions,
  csoPermissions,
  onSaveCsoPermissions,
}: {
  go: (screen: Screen) => void;
  fieldVisibility?: LogFieldVisibility;
  onSaveFieldVisibility?: (next: LogFieldVisibility, comment: string) => Promise<void> | void;
  roleFieldVisibility: RoleFieldVisibilityMap;
  onSaveRoleFieldVisibility: (next: RoleFieldVisibilityMap, comment: string) => Promise<void> | void;
  permissions: ManagerEditPermissions;
  onSavePermissions: (next: ManagerEditPermissions, comment: string) => Promise<void> | void;
  csoPermissions: CsoEditPermissions;
  onSaveCsoPermissions: (next: CsoEditPermissions, comment: string) => Promise<void> | void;
}) {
  const [activeTab, setActiveTab] = useState<"visibility" | "editAccess">("visibility");
  const [visRole, setVisRole] = useState<VisibilityRoleKey>("security");
  const [editRole, setEditRole] = useState<"manager" | "cso">("manager");

  // Local drafts synced with backend state
  const [roleVisDraft, setRoleVisDraft] = useState<RoleFieldVisibilityMap>({ ...roleFieldVisibility });
  const [permDraft, setPermDraft] = useState<ManagerEditPermissions>({ ...permissions });
  const [csoPermDraft, setCsoPermDraft] = useState<CsoEditPermissions>({ ...csoPermissions });
  const [visComment, setVisComment] = useState("");
  const [permComment, setPermComment] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setRoleVisDraft({ ...roleFieldVisibility });
  }, [roleFieldVisibility]);

  useEffect(() => {
    setPermDraft({ ...permissions });
  }, [permissions]);

  useEffect(() => {
    setCsoPermDraft({ ...csoPermissions });
  }, [csoPermissions]);

  const activeVis = roleVisDraft[visRole] || { ...DEFAULT_LOG_FIELD_VISIBILITY };

  const toggleVis = (key: keyof LogFieldVisibility) => {
    setRoleVisDraft(prev => ({
      ...prev,
      [visRole]: {
        ...(prev[visRole] || DEFAULT_LOG_FIELD_VISIBILITY),
        [key]: !(prev[visRole]?.[key] ?? true),
      },
    }));
  };

  const togglePerm = (key: keyof ManagerEditPermissions) => {
    setPermDraft(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleCsoPerm = (key: keyof CsoEditPermissions) => {
    setCsoPermDraft(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const saveVisibility = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError("");
    try {
      await onSaveRoleFieldVisibility(roleVisDraft, visComment.trim());
      setVisComment("");
      setSavedNotice("Field visibility settings saved!");
      setTimeout(() => setSavedNotice(""), 3000);
    } catch (err: any) {
      setSaveError(err?.message || "Failed to save field visibility settings.");
    } finally {
      setIsSaving(false);
    }
  };

  const savePermissions = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError("");
    try {
      if (editRole === "cso") {
        await onSaveCsoPermissions(csoPermDraft, permComment.trim());
        setSavedNotice("CSO edit access saved!");
      } else {
        await onSavePermissions(permDraft, permComment.trim());
        setSavedNotice("Institute Manager edit access saved!");
      }
      setPermComment("");
      setTimeout(() => setSavedNotice(""), 3000);
    } catch (err: any) {
      setSaveError(err?.message || "Failed to save edit permissions.");
    } finally {
      setIsSaving(false);
    }
  };

  const fieldLabels: Record<keyof LogFieldVisibility, string> = {
    name: "Student Name",
    registerNumber: "Register Number",
    class: "Class Code (e.g. IT-I-A)",
    department: "Department",
    year: "Year of Study",
    batch: "Batch",
    institute: "Institute Name",
    accommodationType: "Accommodation Type",
    hostelName: "Hostel Name",
    roomNumber: "Room Number",
    transportationType: "Mode of Transport",
    location: "Location",
    boardingPoint: "Bus Boarding Point",
    routeNumber: "Bus Route Number",
  };

  const managerFieldLabels: Record<keyof ManagerEditPermissions, string> = {
    name: "Student Name",
    department: "Department",
    year: "Year of Study",
    batch: "Batch",
    section: "Section",
    accommodationType: "Accommodation Type",
    hostelName: "Hostel Name",
    roomNumber: "Room Number",
    transportationType: "Mode of Transport",
    residentialLocation: "Location",
    boardingPoint: "Bus Boarding Point",
    routeNumber: "Bus Route Number",
  };

  const csoFieldLabels: Record<keyof CsoEditPermissions, string> = {
    name: "Officer / Supervisor Name",
    employeeId: "Employee ID",
    phone: "Mobile Number",
    currentGate: "Assigned Block / Location",
    shiftName: "Shift Name",
    shiftTiming: "Shift Timings",
    dutyStatus: "Duty Status",
    accountStatus: "Account Active Status",
  };

  return (
    <div className="page-content cso-web-page">
      <div className="cso-overview-card">
        <div className="photo-source-tabs admin-settings-tabs" style={{ marginBottom: "16px" }}>
          <button
            className={`photo-tab-btn ${activeTab === "visibility" ? "active" : ""}`}
            onClick={() => setActiveTab("visibility")}
          >
            <Eye size={15} /> Field Visibility
          </button>
          <button
            className={`photo-tab-btn ${activeTab === "editAccess" ? "active" : ""}`}
            onClick={() => setActiveTab("editAccess")}
          >
            <SlidersHorizontal size={15} /> Edit Access
          </button>
        </div>

        {savedNotice && (
          <div style={{ padding: "10px 14px", background: "#dcfce7", color: "#166534", borderRadius: "10px", fontSize: "12px", marginBottom: "14px", display: "flex", alignItems: "center", gap: "8px" }}>
            <Check size={16} /> {savedNotice}
          </div>
        )}

        {saveError && (
          <div style={{ padding: "10px 14px", background: "#fee2e2", color: "#991b1b", borderRadius: "10px", fontSize: "12px", marginBottom: "14px", display: "flex", alignItems: "center", gap: "8px" }}>
            <AlertTriangle size={16} /> {saveError}
          </div>
        )}

        {activeTab === "visibility" && (
          <div>
            <div className="cso-category-tabs" role="tablist" aria-label="Select role for field visibility">
              {VISIBILITY_ROLE_OPTIONS.map(r => (
                <button
                  key={r.key}
                  type="button"
                  className={`cso-category-tab${visRole === r.key ? " active" : ""}`}
                  onClick={() => setVisRole(r.key)}
                >
                  <span>{r.label}</span>
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
              <button
                className="text-action"
                onClick={() => {
                  const allTrue = Object.keys(activeVis).reduce(
                    (acc, k) => ({ ...acc, [k]: true }),
                    {} as LogFieldVisibility,
                  );
                  setRoleVisDraft(prev => ({ ...prev, [visRole]: allTrue }));
                }}
              >
                Select All
              </button>
              <button
                className="text-action"
                onClick={() =>
                  setRoleVisDraft(prev => ({ ...prev, [visRole]: { ...DEFAULT_LOG_FIELD_VISIBILITY } }))
                }
              >
                Reset Default
              </button>
            </div>

            <div className="permission-grid">
              {(Object.keys(fieldLabels) as (keyof LogFieldVisibility)[]).map(key => {
                const checked = Boolean(activeVis[key]);
                return (
                  <div
                    key={key}
                    className={`permission-checkbox-card ${checked ? "checked" : ""}`}
                    onClick={() => toggleVis(key)}
                  >
                    <span>{fieldLabels[key]}</span>
                    {checked ? <CheckSquare size={18} color="#16a34a" /> : <Square size={18} color="#94a3b8" />}
                  </div>
                );
              })}
            </div>

            <label className="field" style={{ marginBottom: "10px" }}>
              <span>Comments / Reason</span>
              <textarea
                rows={2}
                value={visComment}
                onChange={e => setVisComment(e.target.value)}
                placeholder="Reason or notes..."
              />
            </label>

            <div className="admin-settings-submit-row">
              <button className="cso-primary-toolbar-btn manager-filter-btn" disabled={isSaving} onClick={() => { void saveVisibility(); }}>
                <Check size={16} /> {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        )}

        {activeTab === "editAccess" && (
          <div>
            <div className="cso-category-tabs" role="tablist" aria-label="Select role for edit access">
              <button
                type="button"
                className={`cso-category-tab${editRole === "manager" ? " active" : ""}`}
                onClick={() => setEditRole("manager")}
              >
                <span>Institute Manager</span>
              </button>
              <button
                type="button"
                className={`cso-category-tab${editRole === "cso" ? " active" : ""}`}
                onClick={() => setEditRole("cso")}
              >
                <span>CSO</span>
              </button>
            </div>

            <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
              <button
                className="text-action"
                onClick={() => {
                  if (editRole === "cso") {
                    const allTrue = Object.keys(csoPermDraft).reduce(
                      (acc, k) => ({ ...acc, [k]: true }),
                      {} as CsoEditPermissions,
                    );
                    setCsoPermDraft(allTrue);
                  } else {
                    const allTrue = Object.keys(permDraft).reduce(
                      (acc, k) => ({ ...acc, [k]: true }),
                      {} as ManagerEditPermissions,
                    );
                    setPermDraft(allTrue);
                  }
                }}
              >
                Allow All Fields
              </button>
              <button
                className="text-action"
                onClick={() => {
                  if (editRole === "cso") {
                    setCsoPermDraft({ ...DEFAULT_CSO_EDIT_PERMISSIONS });
                  } else {
                    setPermDraft({ ...DEFAULT_MANAGER_EDIT_PERMISSIONS });
                  }
                }}
              >
                Reset Default
              </button>
            </div>

            {editRole === "manager" ? (
              <div className="permission-grid">
                {(Object.keys(managerFieldLabels) as (keyof ManagerEditPermissions)[]).map(key => {
                  const checked = permDraft[key];
                  return (
                    <div
                      key={key}
                      className={`permission-checkbox-card ${checked ? "checked" : ""}`}
                      onClick={() => togglePerm(key)}
                    >
                      <div>
                        <span>{managerFieldLabels[key]}</span>
                        {!checked && <small style={{ color: "#dc2626", display: "block", fontSize: "10px" }}>Locked for Institute Manager</small>}
                      </div>
                      {checked ? <CheckSquare size={18} color="#16a34a" /> : <Square size={18} color="#94a3b8" />}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="permission-grid">
                {(Object.keys(csoFieldLabels) as (keyof CsoEditPermissions)[]).map(key => {
                  const checked = csoPermDraft[key];
                  return (
                    <div
                      key={key}
                      className={`permission-checkbox-card ${checked ? "checked" : ""}`}
                      onClick={() => toggleCsoPerm(key)}
                    >
                      <div>
                        <span>{csoFieldLabels[key]}</span>
                        {!checked && <small style={{ color: "#dc2626", display: "block", fontSize: "10px" }}>Locked for CSO</small>}
                      </div>
                      {checked ? <CheckSquare size={18} color="#16a34a" /> : <Square size={18} color="#94a3b8" />}
                    </div>
                  );
                })}
              </div>
            )}

            <label className="field" style={{ marginBottom: "10px" }}>
              <span>Comments / Reason</span>
              <textarea
                rows={2}
                value={permComment}
                onChange={e => setPermComment(e.target.value)}
                placeholder="Reason or notes..."
              />
            </label>

            <div className="admin-settings-submit-row">
              <button className="cso-primary-toolbar-btn manager-filter-btn" disabled={isSaving} onClick={() => { void savePermissions(); }}>
                <Check size={16} /> {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// -------------------------------------------------------------
// 6. ADMIN SECURITIES DIRECTORY (Institution & Block filtering)
// -------------------------------------------------------------
export function AdminSecuritiesDirectory({ go }: { go: (screen: Screen) => void }) {
  const [institution, setInstitution] = useState("All institutions");
  const [block, setBlock] = useState("All blocks");
  const [query, setQuery] = useState("");
  const [guards, setGuards] = useState<
    Array<{
      name: string;
      id: string;
      institution: string;
      gate: string;
      shift: string;
      status: string;
      phone: string;
    }>
  >([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = localStorage.getItem("campus_token") || "";
        const res = await fetch(`${API_BASE_URL}/api/v1/guards/`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!active || !res.ok) return;
        const rows = await res.json();
        if (Array.isArray(rows)) {
          setGuards(
            rows.map((g: any) => ({
              name: String(g.name || "Security Officer"),
              id: String(g.guard_code || `SG-${g.id}`),
              institution: normalizeInstitutionName(g.institution || DEFAULT_INSTITUTION),
              gate: String(g.current_gate || "Main Gate"),
              shift: g.shift_start && g.shift_end ? `${g.shift_name || "Shift"} (${g.shift_start} - ${g.shift_end})` : String(g.shift_name || "General Shift"),
              status: g.status || (g.is_active === false ? "Off Duty" : "On Duty"),
              phone: String(g.phone || ""),
            })),
          );
        }
      } catch {
        // leave empty when backend is offline
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const blocksByInst: Record<string, string[]> = INSTITUTION_BLOCKS;

  const availableBlocks = institution === "All institutions"
    ? ["All blocks", ...Array.from(new Set(Object.values(blocksByInst).flat()))]
    : ["All blocks", ...(blocksByInst[institution] || ["Main Gate"])];

  const filtered = guards.filter(g => {
    const matchInst = institution === "All institutions" || g.institution === institution;
    const matchBlock = block === "All blocks" || g.gate === block;
    const matchQuery = !query || `${g.name} ${g.id} ${g.gate} ${g.institution}`.toLowerCase().includes(query.toLowerCase());
    return matchInst && matchBlock && matchQuery;
  });

  return (
    <>
      <div className="top-bar">
        <button className="top-bar-back" onClick={() => go("home")}>
          <ChevronRight style={{ transform: "rotate(180deg)" }} size={20} />
        </button>
        <div>
          <h1>Campus Securities</h1>
          <p>Oversight by Institution & Block</p>
        </div>
      </div>

      <div className="page-content">
        <div className="search-input">
          <Search size={17} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search security officer, ID, gate..."
          />
          {query && <button onClick={() => setQuery("")}>Clear</button>}
        </div>

        <section className="filter-panel admin-filters">
          <div className="filter-fields">
            <div className="field">
              <span>Institution</span>
              <select
                value={institution}
                onChange={e => {
                  setInstitution(e.target.value);
                  setBlock("All blocks");
                }}
              >
                <option>All institutions</option>
                {CANONICAL_INSTITUTIONS.map(inst => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <span>Block / Gate</span>
              <select value={block} onChange={e => setBlock(e.target.value)}>
                {availableBlocks.map(b => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <div style={{ margin: "10px 0", fontSize: "12px", color: "#64748b", fontWeight: "600" }}>
          {filtered.length} security personnel deployed
        </div>

        <div className="directory-list">
          {filtered.map(g => (
            <section key={g.id} style={{ padding: "12px 14px", marginBottom: "8px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <strong style={{ fontSize: "13.5px" }}>{g.name}</strong>
                  <span style={{ fontSize: "12px", color: "#64748b", display: "block" }}>
                    {g.id} · {g.institution}
                  </span>
                  <small style={{ color: "#3b82f6", fontWeight: "600" }}>
                    <MapPin size={11} style={{ display: "inline", verticalAlign: "middle" }} /> {g.gate} · {g.shift}
                  </small>
                </div>
                <span className={`status ${g.status === "On Duty" ? "green" : "gray"}`}>
                  {g.status}
                </span>
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

export function AdminLocationsDirectory({
  onLocationsChanged,
  onAddAuditLog,
}: {
  go?: (screen: string) => void;
  onLocationsChanged?: (locations: CampusLocationItem[]) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
}) {
  const [locations, setLocations] = useState<CampusLocationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [instFilter, setInstFilter] = useState<string>("All Institutions");
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newInstitution, setNewInstitution] = useState<string>(CANONICAL_INSTITUTIONS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [editingLoc, setEditingLoc] = useState<CampusLocationItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editInstitution, setEditInstitution] = useState<string>(CANONICAL_INSTITUTIONS[0]);

  const loadLocations = async () => {
    setLoading(true);
    try {
      const session = await getStoredSession().catch(() => null);
      const token = session?.token || localStorage.getItem("campus_token") || "";
      const res = await fetch(`${API_BASE_URL}/api/v1/locations/?active_only=false`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : [];
        setLocations(rows);
        onLocationsChanged?.(rows.filter((r: CampusLocationItem) => r.is_active));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLocations();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) {
      setErrorMsg("Please enter a block or location name.");
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    try {
      const session = await getStoredSession().catch(() => null);
      const token = session?.token || localStorage.getItem("campus_token") || "";
      const instId = institutionIdFromName(newInstitution);
      const res = await fetch(`${API_BASE_URL}/api/v1/locations/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name: cleanName,
          category: "Campus Block",
          institution_id: instId,
          is_active: true,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setErrorMsg(body?.detail || `Failed to create location (${res.status}).`);
        return;
      }
      const created: CampusLocationItem = await res.json();
      setNewName("");
      setShowCreate(false);
      await loadLocations();
      if (onAddAuditLog) {
        const createdInst = normalizeInstitutionName(
          created.institution_name || institutionNameFromId(created.institution_id),
        );
        const { timestamp, dateTime } = nowLocalAuditTimestamps();
        onAddAuditLog({
          id: `AUD-LOC-ADD-${Date.now()}`,
          timestamp,
          dateTime,
          editedBy: session?.fullName || "A. Balaji",
          editorRole: "Super admin",
          action: "Location Created",
          institution: createdInst,
          block: created.name,
          actionDetails: `Added location ${created.name}`,
          comments: "NA",
        });
      }
    } catch {
      setErrorMsg("Unable to reach server while saving block/location.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingLoc) return;
    const cleanName = editName.trim();
    if (!cleanName) {
      setErrorMsg("Block/Location name cannot be empty.");
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    try {
      const session = await getStoredSession().catch(() => null);
      const token = session?.token || localStorage.getItem("campus_token") || "";
      const res = await fetch(`${API_BASE_URL}/api/v1/locations/${editingLoc.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name: cleanName,
          institution_id: institutionIdFromName(editInstitution),
          is_active: true,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setErrorMsg(body?.detail || `Failed to update location (${res.status}).`);
        return;
      }
      setEditingLoc(null);
      await loadLocations();
    } catch {
      setErrorMsg("Unable to update block/location.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (loc: CampusLocationItem) => {
    try {
      const session = await getStoredSession().catch(() => null);
      const token = session?.token || localStorage.getItem("campus_token") || "";
      const res = await fetch(`${API_BASE_URL}/api/v1/locations/${loc.id}`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        await loadLocations();
      }
    } catch {}
  };

  const filtered = locations.filter(loc => {
    const matchesInst =
      instFilter === "All Institutions" ||
      normalizeInstitutionName(loc.institution_name) === instFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      `${loc.name} ${loc.institution_name}`.toLowerCase().includes(q);
    return matchesInst && matchesQuery;
  });

  const hasActiveFilters =
    Boolean(query.trim()) ||
    instFilter !== "All Institutions";

  const resetFilters = () => {
    setQuery("");
    setInstFilter("All Institutions");
  };

  return (
    <div className="page-content cso-web-page">
      <section className="cso-web-filter-card admin-locations-filter-card">
        <div className="admin-locations-toolbar">
          <div className="cso-inline-search admin-locations-search">
            <Search size={15} />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search block, gate, or institution..."
            />
            {query && (
              <button type="button" className="cso-inline-clear-btn" onClick={() => setQuery("")} aria-label="Clear search">
                <X size={13} />
              </button>
            )}
          </div>

          <select
            className="cso-toolbar-select admin-locations-select"
            value={instFilter}
            onChange={e => setInstFilter(e.target.value)}
            aria-label="Filter by institution"
          >
            <option value="All Institutions">All 12 Institutions</option>
            {CANONICAL_INSTITUTIONS.map(inst => (
              <option key={inst} value={inst}>{inst}</option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              className="cso-bulk-toggle-btn manager-filter-btn"
              onClick={resetFilters}
            >
              <RefreshCw size={14} />
              Reset
            </button>
          )}

          <button
            type="button"
            className="cso-primary-toolbar-btn"
            onClick={() => {
              setErrorMsg("");
              setEditingLoc(null);
              if (!showCreate && instFilter !== "All Institutions") {
                setNewInstitution(instFilter);
              }
              setShowCreate(prev => !prev);
            }}
          >
            {showCreate ? <X size={15} /> : <Plus size={15} />}
            {showCreate ? "Close Form" : "Add Block / Location"}
          </button>
        </div>
      </section>

      {showCreate && (
        <form className="admin-locations-form-card" onSubmit={handleCreate}>
          <div className="admin-locations-form-head">
            <div>
              <h3>Add New Block / Location</h3>
              <p>Select the institution this block, gate, hostel, or entry point belongs to.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setShowCreate(false)} aria-label="Close create form">
              <X size={17} />
            </button>
          </div>
          <div className="admin-locations-form-grid">
            <label className="field">
              <span>Institution <b>*</b></span>
              <select
                required
                value={newInstitution}
                onChange={e => setNewInstitution(e.target.value)}
              >
                {CANONICAL_INSTITUTIONS.map(inst => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Block / Location Name <b>*</b></span>
              <input
                required
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="e.g. Main Gate, Block A, Bharathi Hostel"
              />
            </label>
          </div>
          {errorMsg && <div className="login-error" style={{ marginTop: "10px" }}><AlertTriangle size={14} />{errorMsg}</div>}
          <div className="admin-locations-form-actions">
            <button type="button" className="cso-bulk-toggle-btn" onClick={() => setShowCreate(false)}>
              Cancel
            </button>
            <button type="submit" className="cso-primary-toolbar-btn" disabled={submitting}>
              <Check size={15} />
              {submitting ? "Saving..." : "Save Block / Location"}
            </button>
          </div>
        </form>
      )}

      {editingLoc && (
        <form className="admin-locations-form-card" onSubmit={handleSaveEdit}>
            <div className="admin-locations-form-head">
            <div>
              <h3>Edit Block / Location</h3>
              <p>Update block/location name or institution assignment.</p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setEditingLoc(null)} aria-label="Close edit form">
              <X size={17} />
            </button>
          </div>
          <div className="admin-locations-form-grid">
            <label className="field">
              <span>Institution <b>*</b></span>
              <select required value={editInstitution} onChange={e => setEditInstitution(e.target.value)}>
                {CANONICAL_INSTITUTIONS.map(inst => (
                  <option key={inst} value={inst}>{inst}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Block / Location Name <b>*</b></span>
              <input required value={editName} onChange={e => setEditName(e.target.value)} />
            </label>
          </div>
          {errorMsg && <div className="login-error" style={{ marginTop: "10px" }}><AlertTriangle size={14} />{errorMsg}</div>}
          <div className="admin-locations-form-actions">
            <button type="button" className="cso-bulk-toggle-btn" onClick={() => setEditingLoc(null)}>
              Cancel
            </button>
            <button type="submit" className="cso-primary-toolbar-btn" disabled={submitting}>
              <Check size={15} />
              {submitting ? "Updating..." : "Update"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="empty-state"><strong>Loading campus blocks &amp; locations...</strong></div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <MapPin size={26} />
          <strong>{hasActiveFilters ? "No matching blocks or locations" : "No blocks or locations added yet"}</strong>
          <span>
            {hasActiveFilters
              ? "Try clearing or adjusting your search and institution filters."
              : 'Click "Add Block / Location" above to create blocks, gates, hostels, or hospital points per institution.'}
          </span>
        </div>
      ) : (
        <div className="cso-web-table-card">
          <div className="manager-entries-meta-strip">
            <span>
              <strong>{filtered.length}</strong> {filtered.length === 1 ? "block / location" : "blocks / locations"}
            </span>
          </div>
          <div className="cso-directory-table-wrap">
            <table className="cso-directory-table admin-locations-table">
              <thead>
                <tr>
                  <th style={{ width: "64px", textAlign: "center" }}>S.No</th>
                  <th>Block / Location</th>
                  <th>Institution</th>
                  <th className="cso-action-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((loc, idx) => (
                  <tr key={loc.id}>
                    <td style={{ textAlign: "center", fontWeight: 700, color: "#64748b" }}>{idx + 1}</td>
                    <td><strong>{loc.name}</strong></td>
                    <td>
                      <span className="admin-role-pill">
                        {normalizeInstitutionName(loc.institution_name || institutionNameFromId(loc.institution_id))}
                      </span>
                    </td>
                    <td className="cso-action-col">
                      <div className="cso-row-actions">
                        <button
                          type="button"
                          className="cso-bulk-toggle-btn"
                          style={{ height: "32px", padding: "0 10px" }}
                          onClick={() => {
                            setErrorMsg("");
                            setShowCreate(false);
                            setEditingLoc(loc);
                            setEditName(loc.name);
                            setEditInstitution(normalizeInstitutionName(loc.institution_name));
                          }}
                          title="Edit location"
                          aria-label={`Edit ${loc.name}`}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          className="cso-bulk-toggle-btn"
                          style={{ height: "32px", padding: "0 10px", color: "#dc2626" }}
                          onClick={() => handleDelete(loc)}
                          title="Delete location"
                          aria-label={`Delete ${loc.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

type DbClearanceRuleKey =
  | "all_entry_records"
  | "normal_records"
  | "flagged_severe_records"
  | "unauthorised_records"
  | "audit_logs";

type DbClearanceUnit = "days" | "weeks" | "months" | "years";

type DbClearanceRule = {
  enabled: boolean;
  value: number;
  unit: DbClearanceUnit;
};

type DbClearancePolicy = {
  auto_enabled: boolean;
  apply_all_including_severe: boolean;
  rules: Record<DbClearanceRuleKey, DbClearanceRule>;
  last_run_at?: string | null;
  last_run_deleted?: Record<string, number>;
  updated_by?: string | null;
  updated_at?: string | null;
};

type DbClearanceStatusResponse = {
  policy: DbClearancePolicy;
  counts: {
    access_logs: number;
    misbehave_reports: number;
    unauthorised_reports: number;
    flagged_reports: number;
    normal_reports: number;
    entry_records_total: number;
    students: number;
    biometric_templates: number;
    audit_logs: number;
    visitor_passes: number;
  };
  eligible: {
    access_logs: number;
    normal_reports: number;
    unauthorised_reports: number;
    flagged_reports: number;
    audit_logs: number;
    total: number;
  };
};

const DEFAULT_DB_CLEARANCE_POLICY: DbClearancePolicy = {
  auto_enabled: true,
  apply_all_including_severe: false,
  rules: {
    all_entry_records: { enabled: false, value: 1, unit: "months" },
    normal_records: { enabled: true, value: 1, unit: "months" },
    flagged_severe_records: { enabled: true, value: 3, unit: "months" },
    unauthorised_records: { enabled: true, value: 1, unit: "months" },
    audit_logs: { enabled: false, value: 3, unit: "months" },
  },
};

export function AdminDbClearance({
  onDataCleared,
  onAddAuditLog,
}: {
  go?: (screen: string) => void;
  onDataCleared?: (scope: string) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
}) {
  const [statusData, setStatusData] = useState<DbClearanceStatusResponse | null>(null);
  const [policyDraft, setPolicyDraft] = useState<DbClearancePolicy>(DEFAULT_DB_CLEARANCE_POLICY);
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [runningScope, setRunningScope] = useState<"non_severe_entries" | "flagged_only" | null>(null);
  const [confirmScope, setConfirmScope] = useState<"non_severe_entries" | "flagged_only" | null>(null);
  const [notice, setNotice] = useState<{ tone: "green" | "red"; text: string } | null>(null);

  const authHeaders = async () => {
    const session = await getStoredSession().catch(() => null);
    const token = session?.token || localStorage.getItem("campus_token") || "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    return { headers, session };
  };

  const loadStatus = async () => {
    setLoading(true);
    try {
      const { headers } = await authHeaders();
      const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/db-clearance`, { headers });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || `Failed to load DB status (${res.status}).`);
      }
      const data: DbClearanceStatusResponse = await res.json();
      setStatusData(data);
      if (data?.policy) {
        setPolicyDraft(data.policy);
      }
    } catch (err: any) {
      setNotice({ tone: "red", text: err?.message || "Unable to load DB Clearance settings." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const normalRule = policyDraft.rules.normal_records || { enabled: true, value: 1, unit: "months" as DbClearanceUnit };
  const severeRule = policyDraft.rules.flagged_severe_records || { enabled: true, value: 3, unit: "months" as DbClearanceUnit };

  const updateClearanceRule = (
    target: "normal_records" | "flagged_severe_records",
    patch: Partial<DbClearanceRule>,
  ) => {
    setPolicyDraft(prev => {
      const updated = { ...prev.rules[target], ...patch };
      return {
        ...prev,
        rules: {
          ...prev.rules,
          [target]: updated,
          ...(target === "normal_records" ? { unauthorised_records: updated } : {}),
        },
      };
    });
  };

  const handleSaveSchedule = async () => {
    setSavingPolicy(true);
    setNotice(null);
    try {
      const { headers, session } = await authHeaders();
      const nextRules = {
        ...policyDraft.rules,
        all_entry_records: { ...policyDraft.rules.all_entry_records, enabled: false },
        normal_records: { ...normalRule, enabled: true },
        unauthorised_records: { ...normalRule, enabled: true },
        flagged_severe_records: { ...severeRule, enabled: true },
      };
      const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/db-clearance`, {
        method: "PUT",
        headers,
        body: JSON.stringify({
          auto_enabled: policyDraft.auto_enabled,
          apply_all_including_severe: false,
          rules: nextRules,
          comments: `Normal: ${normalRule.value} ${normalRule.unit}, Severe: ${severeRule.value} ${severeRule.unit}`,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || `Failed to save schedule (${res.status}).`);
      }
      const nextStatus: DbClearanceStatusResponse = await res.json();
      setStatusData(nextStatus);
      setPolicyDraft(nextStatus.policy);
      setNotice({ tone: "green", text: "DB Clearance schedule saved." });

      if (onAddAuditLog) {
        const { timestamp, dateTime } = nowLocalAuditTimestamps();
        onAddAuditLog({
          id: `AUD-DBC-POL-${Date.now()}`,
          timestamp,
          dateTime,
          editedBy: session?.fullName || "A. Balaji",
          editorRole: "Super admin",
          action: "DB Clearance Policy Updated",
          institution: "All 12 Institutions",
          block: "Database Governance",
          actionDetails: `Normal: ${normalRule.value} ${normalRule.unit} · Severe: ${severeRule.value} ${severeRule.unit}`,
          comments: nextStatus.policy.auto_enabled ? "Auto-clearance enabled" : "Auto-clearance paused",
        });
      }
    } catch (err: any) {
      setNotice({ tone: "red", text: err?.message || "Could not save schedule." });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleClearNow = async (scope: "non_severe_entries" | "flagged_only") => {
    setRunningScope(scope);
    setNotice(null);
    try {
      const { headers, session } = await authHeaders();
      const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/db-clearance/run`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          mode: "manual",
          scope,
          comments: scope === "flagged_only" ? "Manual Severe Clearance" : "Manual Normal Clearance",
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || `Clearance failed (${res.status}).`);
      }
      const result = await res.json();
      if (result?.db_status) {
        setStatusData(result.db_status);
        setPolicyDraft(result.db_status.policy);
      } else {
        await loadStatus();
      }
      setConfirmScope(null);

      const deletedMap: Record<string, number> = result?.deleted || {};
      const totalDeleted = Object.values(deletedMap).reduce((sum, n) => sum + Number(n || 0), 0);
      setNotice({
        tone: "green",
        text: `${scope === "flagged_only" ? "Severe" : "Normal"} clearance completed: removed ${totalDeleted} record(s).`,
      });
      onDataCleared?.(scope);

      if (onAddAuditLog) {
        const { timestamp, dateTime } = nowLocalAuditTimestamps();
        onAddAuditLog({
          id: `AUD-DBC-RUN-${Date.now()}`,
          timestamp,
          dateTime,
          editedBy: session?.fullName || "A. Balaji",
          editorRole: "Super admin",
          action: "DB Clearance Executed",
          institution: "All 12 Institutions",
          block: "Database Governance",
          actionDetails: `${scope === "flagged_only" ? "Severe Clearance" : "Normal Clearance"} removed ${totalDeleted} record(s)`,
          comments: "Executed from DB Clearance page.",
        });
      }
    } catch (err: any) {
      setNotice({ tone: "red", text: err?.message || "Failed to execute DB clearance." });
    } finally {
      setRunningScope(null);
    }
  };

  const counts = statusData?.counts;
  const normalCount = counts ? counts.access_logs + counts.normal_reports : 0;
  const severeCount = counts ? counts.flagged_reports : 0;

  return (
    <div className="page-content cso-web-page">
      {notice && (
        <div className={`db-clearance-notice ${notice.tone === "green" ? "success" : "error"}`}>
          {notice.tone === "green" ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{notice.text}</span>
        </div>
      )}

      <section className="cso-overview-card db-simple-card">
        <div className="db-clearance-head">
          <div>
            <h3>DB Clearance</h3>
            <p>Set automatic clearance cycles or clear Normal and Severe entry records immediately.</p>
          </div>
          <label className="db-auto-master-toggle">
            <input
              type="checkbox"
              checked={policyDraft.auto_enabled}
              onChange={e => setPolicyDraft(prev => ({ ...prev, auto_enabled: e.target.checked }))}
            />
            <span>{policyDraft.auto_enabled ? "Auto-Clearance On" : "Auto-Clearance Off"}</span>
          </label>
        </div>

        <div className="db-simple-grid">
          <div className="db-simple-tile">
            <div className="db-simple-tile-top">
              <div>
                <strong>Normal Clearance</strong>
                <p>Clears all routine entry records (scan logs, unauthorised entries &amp; unflagged reports).</p>
              </div>
              <span className="db-count-pill">
                {loading ? "—" : `${normalCount} records`}
              </span>
            </div>

            <div className="db-simple-cycle-row">
              <span>Clear every</span>
              <input
                type="number"
                min={1}
                max={365}
                value={normalRule.value}
                onChange={e =>
                  updateClearanceRule("normal_records", { value: Math.max(1, Number(e.target.value || 1)) })
                }
                aria-label="Normal clearance interval"
              />
              <select
                value={normalRule.unit}
                onChange={e =>
                  updateClearanceRule("normal_records", { unit: e.target.value as DbClearanceUnit })
                }
                aria-label="Normal clearance unit"
              >
                <option value="weeks">Weeks</option>
                <option value="months">Months</option>
                <option value="days">Days</option>
              </select>
            </div>

            <div className="db-simple-tile-actions">
              {confirmScope === "non_severe_entries" ? (
                <>
                  <button
                    type="button"
                    className="cso-bulk-toggle-btn"
                    disabled={Boolean(runningScope)}
                    onClick={() => setConfirmScope(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="db-danger-btn"
                    disabled={Boolean(runningScope)}
                    onClick={() => void handleClearNow("non_severe_entries")}
                  >
                    <Trash2 size={14} />
                    {runningScope === "non_severe_entries" ? "Clearing..." : "Confirm Clear"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="cso-bulk-toggle-btn"
                  disabled={loading || Boolean(runningScope) || normalCount === 0}
                  onClick={() => setConfirmScope("non_severe_entries")}
                >
                  <Trash2 size={14} />
                  Clear Normal Records Now
                </button>
              )}
            </div>
          </div>

          <div className="db-simple-tile severe">
            <div className="db-simple-tile-top">
              <div>
                <strong>Severe Clearance</strong>
                <p>Clears misbehave entry records marked as Severe (Flagged) by CSO.</p>
              </div>
              <span className="db-count-pill severe">
                {loading ? "—" : `${severeCount} records`}
              </span>
            </div>

            <div className="db-simple-cycle-row">
              <span>Clear every</span>
              <input
                type="number"
                min={1}
                max={365}
                value={severeRule.value}
                onChange={e =>
                  updateClearanceRule("flagged_severe_records", { value: Math.max(1, Number(e.target.value || 1)) })
                }
                aria-label="Severe clearance interval"
              />
              <select
                value={severeRule.unit}
                onChange={e =>
                  updateClearanceRule("flagged_severe_records", { unit: e.target.value as DbClearanceUnit })
                }
                aria-label="Severe clearance unit"
              >
                <option value="weeks">Weeks</option>
                <option value="months">Months</option>
                <option value="days">Days</option>
              </select>
            </div>

            <div className="db-simple-tile-actions">
              {confirmScope === "flagged_only" ? (
                <>
                  <button
                    type="button"
                    className="cso-bulk-toggle-btn"
                    disabled={Boolean(runningScope)}
                    onClick={() => setConfirmScope(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="db-danger-btn"
                    disabled={Boolean(runningScope)}
                    onClick={() => void handleClearNow("flagged_only")}
                  >
                    <Trash2 size={14} />
                    {runningScope === "flagged_only" ? "Clearing..." : "Confirm Clear"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="cso-bulk-toggle-btn"
                  disabled={loading || Boolean(runningScope) || severeCount === 0}
                  onClick={() => setConfirmScope("flagged_only")}
                >
                  <Trash2 size={14} />
                  Clear Severe Records Now
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="db-simple-footer">
          <button
            type="button"
            className="cso-primary-toolbar-btn manager-filter-btn"
            disabled={savingPolicy || Boolean(runningScope)}
            onClick={() => void handleSaveSchedule()}
          >
            <Check size={16} />
            {savingPolicy ? "Saving..." : "Save"}
          </button>
        </div>
      </section>
    </div>
  );
}
