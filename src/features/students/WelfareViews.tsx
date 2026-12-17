import { useEffect, useMemo, useRef, useState } from "react";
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
import { roleMeta } from "@/core/auth/roleMeta";
import { DEFAULT_INSTITUTION, institutionNameFromId, normalizeInstitutionName } from "@/core/config/institutions";
import { useLanguage } from "@/core/i18n/i18n";
import { getLocalIsoDate, nowLocalAuditTimestamps } from "@/core/utils/timeUtils";
import { normalizeAccommodationType, studentMatches } from "@/core/utils/formatters";
import type { LogRecord, ReviewRecord, Role, Screen, StudentMatch } from "@/core/types";
import { Button, Field, ProfileHead, Status, TopBar, isValidPhoneNumber } from "@/core/ui/primitives";
import type { AuditLogItem } from "@/features/admin/managerAdminComponents";
import { AuditTable } from "@/features/access-logs/AccessLogViews";
import { getUnauthorizedLocation, isRowUnauthorized, reviewFor } from "@/features/access-logs/logHelpers";
import { VoiceCommentField } from "@/features/voice/voiceToText";

type WelfareLog = { name: string; id: string; department: string; year: string; block: string; time: string; event: "Entry" | "Exit"; residence: "Hosteller" | "Day Scholar"; denied?: string };
const welfareBlocks = ["Main Gate", "Block A", "Block B", "Library Block", "Hostel Gate"];
const welfareLogs: WelfareLog[] = [];
export function WelfareHome({ go, logs = [] }: { go: (screen: Screen) => void; logs?: LogRecord[] }) {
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

export function WelfareBlockLogs({ reviews, logs = [] }: { reviews: Record<string, ReviewRecord>; logs?: LogRecord[] }) {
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
    <TopBar title="Student logs" subtitle="SRM Institute of Science and Technology · Students only" />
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

export function AccommodationDetails({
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
        const res = await apiFetch(url);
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
      const res = await apiFetch(`${API_BASE_URL}/api/v1/students/accommodation/${encodeURIComponent(reg)}`);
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

    const updaterName = roleMeta["welfare"]?.name || "Dr. Kavitha Rao";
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
      const res = await apiFetch(`${API_BASE_URL}/api/v1/students/accommodation/${encodeURIComponent(student.registerNumber)}`, {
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

