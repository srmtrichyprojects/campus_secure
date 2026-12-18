import { useEffect, useMemo, useState, type ReactNode } from "react";
import { API_BASE_URL } from "@/core/api/apiConfig";
import { apiFetch } from "@/core/api/httpClient";
import {
  clearSession,
  getInitialLocalSession,
  getOrCreateDeviceId,
  getStoredSession,
  saveSession,
  type StoredSession,
} from "@/core/auth/authSession";
import { roleMeta } from "@/core/auth/roleMeta";
import {
  DEFAULT_INSTITUTION,
  fetchScopedLocations,
  getSessionInstitution,
  institutionIdFromName,
  institutionNameFromId,
  normalizeInstitutionName,
  type CampusLocationItem,
} from "@/core/config/institutions";
import { LanguageProvider } from "@/core/i18n/i18n";
import { buildAuthoritativeStudentMatch, EMPTY_STUDENT_MATCH, FACE_MATCH_AUTH_THRESHOLD, normalizeAccommodationType, studentMatches } from "@/core/utils/formatters";
import { backendTimestampToLocal, getLocalIsoDate, nowLocalAuditTimestamps } from "@/core/utils/timeUtils";
import type {
  AuthorizedFaceProfile,
  IdentityCase,
  IncidentData,
  LogRecord,
  LowMatchScanCandidate,
  ReviewAction,
  ReviewRecord,
  ReviewStatus,
  Role,
  Screen,
  StudentMatch,
  VerificationMethod,
} from "@/core/types";
import { Page } from "@/core/ui/primitives";
import WebPortalLayout, { isWebPortalRole, type WebAlertNotification } from "@/features/shell/WebPortalLayout";
import {
  AdminAccessSettings,
  AdminBulkStudentImport,
  AdminDbClearance,
  AdminLocationsDirectory,
  AuditLogsTable,
  DEFAULT_CSO_EDIT_PERMISSIONS,
  DEFAULT_LOG_FIELD_VISIBILITY,
  DEFAULT_MANAGER_EDIT_PERMISSIONS,
  DEFAULT_ROLE_FIELD_VISIBILITY,
  ManagerStudentDirectory,
  ManualAddStudent,
  type AuditLogItem,
  type CsoEditPermissions,
  type LogFieldVisibility,
  type ManagerEditPermissions,
  type RoleFieldVisibilityMap,
  type VisibilityRoleKey,
} from "@/features/admin/managerAdminComponents";
import { fetchReports, isClosedReportStatus, isMisbehaveReport, type SecurityReport } from "@/features/reports/reports";
import { AccessDenied, ForgotPassword, Login, Profile } from "@/features/auth/AuthScreens";
import {
  IdentityResult,
  LevelOneScan,
  Success,
  UnauthorizedForm,
  UnauthorizedNotifiedScreen,
  UnrecognizedResult,
} from "@/features/scanning/ScanningViews";
import {
  AccessNotifications,
  AccessSupervisorHome,
  BulkVisitorPass,
  VisitorPassAction,
  VisitorPassDetails,
  VisitorPassRecords,
  blankEventDetails,
  blankVisitorPass,
  initialVisitorPasses,
  nextVisitorPassNumber,
  type EventDetails,
  type VisitorPass,
  type VisitorPassDraft,
  type VisitorPassFilters,
} from "@/features/visitor-passes/VisitorPassViews";
import { Alerts, Audit, buildUnifiedIncidentRows, CampusEntries, CsoEntries, Logs } from "@/features/access-logs/AccessLogViews";
import {
  formatUnauthorizedDateTime,
  getDedupedAlertRows,
  getDedupedPortalReports,
  hasCsoFinalDecision,
  hasSupervisorReviewDecision,
  isCsoFinalReviewAction,
  isRowUnauthorized,
  normalizeCsoEntryStatus,
  getUnauthorizedAction,
  getUnauthorizedDateTime,
  getUnauthorizedLocation,
  getUnauthorizedName,
  logRows,
  mapBackendAccessLogToRecord,
  recordKey,
  reviewFor,
  reviewTone,
} from "@/features/access-logs/logHelpers";
import { Assignments, CreateGuard } from "@/features/guards/GuardViews";
import { InstitutionUserDirectory, UserAdministration } from "@/features/users/UserAdminViews";
import { Worklog } from "@/features/users/Worklog";
import { AccommodationDetails, WelfareBlockLogs, WelfareHome } from "@/features/students/WelfareViews";
import { AdminHome, LevelOneHome, OversightHome, StudentAffairsHome, SupervisorHome } from "@/features/dashboard/DashboardViews";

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
  const [lastScanLogId, setLastScanLogId] = useState<string | null>(null);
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
    if (role === "cso" || !session?.token) return;
    let active = true;
    const token = session.token || localStorage.getItem("campus_token") || "";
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
          dateOfBirth: item.date_of_birth || "01 Jan 2004",
          department: item.department,
          year: item.year_roman || "I Year",
          batch: item.batch,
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
  }, [role, session?.token]);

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

  // Admin-controlled Institute Manager edit permissions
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
      if (saved) return { ...DEFAULT_CSO_EDIT_PERMISSIONS, ...JSON.parse(saved) };
    } catch (e) {}
    return DEFAULT_CSO_EDIT_PERMISSIONS;
  });

  useEffect(() => {
    let active = true;
    const loadPermissions = async () => {
      try {
        const storedSession = await getStoredSession().catch(() => null);
        const tok = storedSession?.token || session?.token || localStorage.getItem("campus_token") || "";
        if (!tok) return;
        const headers: Record<string, string> = tok ? { Authorization: `Bearer ${tok}` } : {};
        const res = await fetch(`${API_BASE_URL}/api/v1/admin-settings/permissions`, { headers });
        if (!active || !res.ok) return;
        const data = await res.json();
        if (data?.log_field_visibility && typeof data.log_field_visibility === "object") {
          const nextVis: LogFieldVisibility = { ...DEFAULT_LOG_FIELD_VISIBILITY, ...data.log_field_visibility };
          setAdminLogFieldVisibility(nextVis);
          try { localStorage.setItem("campus_secure_log_field_visibility", JSON.stringify(nextVis)); } catch {}
        }
        if (data?.manager_edit_permissions && typeof data.manager_edit_permissions === "object") {
          const nextPerm: ManagerEditPermissions = { ...DEFAULT_MANAGER_EDIT_PERMISSIONS, ...data.manager_edit_permissions };
          setManagerEditPermissions(nextPerm);
          try { localStorage.setItem("campus_secure_manager_edit_permissions", JSON.stringify(nextPerm)); } catch {}
        }
        if (data?.role_field_visibility && typeof data.role_field_visibility === "object") {
          const nextRoles: RoleFieldVisibilityMap = { ...DEFAULT_ROLE_FIELD_VISIBILITY };
          (Object.keys(DEFAULT_ROLE_FIELD_VISIBILITY) as VisibilityRoleKey[]).forEach(rk => {
            nextRoles[rk] = { ...DEFAULT_LOG_FIELD_VISIBILITY, ...(data.role_field_visibility[rk] || {}) };
          });
          setRoleFieldVisibility(nextRoles);
          try { localStorage.setItem("campus_secure_role_field_visibility", JSON.stringify(nextRoles)); } catch {}
        }
        if (data?.cso_edit_permissions && typeof data.cso_edit_permissions === "object") {
          const nextCso: CsoEditPermissions = { ...DEFAULT_CSO_EDIT_PERMISSIONS, ...data.cso_edit_permissions };
          setCsoEditPermissions(nextCso);
          try { localStorage.setItem("campus_secure_cso_edit_permissions", JSON.stringify(nextCso)); } catch {}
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
    } catch {}
    const { timestamp, dateTime } = nowLocalAuditTimestamps();
    addAuditLog({
      id: `AUD-VIS-ROLES-${Date.now()}`,
      timestamp,
      dateTime,
      editedBy: roleMeta.admin.name || "A. Balaji",
      editorRole: "Super admin",
      action: "Settings Modified",
      institution: DEFAULT_INSTITUTION,
      block: "Campus Wide",
      actionDetails: "Updated role-based student log & scan field visibility settings",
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
    try { localStorage.setItem("campus_secure_cso_edit_permissions", JSON.stringify(syncedPerms)); } catch {}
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
        ? `Updated CSO permissions (${changes.length} field${changes.length > 1 ? "s" : ""})`
        : "Saved edit access permissions for CSO role",
      comments: (comment && comment.trim()) || "Updated field editing permissions for CSO portal.",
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
      guardNumber: role === "warden" ? (roleMeta.warden.supervisorNumber || "WRD-B-0011") : role === "cso" ? (roleMeta.cso.supervisorNumber || "CSO-0001") : role === "supervisor" ? (roleMeta.supervisor.supervisorNumber || "SUP-B-0004") : "GRD-B-0017",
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
      location_block: role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate",
      guard_name: role === "warden" ? roleMeta.warden.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? roleMeta.supervisor.name : "G. Selvam",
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
    if (!session?.token) return;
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
      guardNumber: role === "warden" ? (roleMeta.warden.supervisorNumber || "WRD-B-0011") : role === "cso" ? (roleMeta.cso.supervisorNumber || "CSO-0001") : role === "supervisor" ? (roleMeta.supervisor.supervisorNumber || "SUP-B-0004") : "GRD-B-0017",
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
    setLastScanLogId(backendLogId ?? null);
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
            location_block: role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : role === "warden" ? "Bharathi Hostel" : "Gate 1 Main Entrance",
            guard_name: role === "warden" ? roleMeta.warden.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? roleMeta.supervisor.name : "G. Selvam",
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
              dateOfBirth: "10 June 2004",
              department: mp.department,
              year: mp.year_roman || "II Year",
              batch: mp.batch || "2023–2028",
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
          if (data.log_id) setLastScanLogId(String(data.log_id));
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
  else if (screen === "alerts" && role === "security") content = <AccessDenied role={role} go={go} />;
  else if (screen === "alerts") content = <Alerts role={role} go={go} back={back} reviews={reviews} updateReview={updateReview} logs={logs} deleteLog={deleteLog} onAddAuditLog={addAuditLog} institutionName={role === "cso" ? getSessionInstitution(session) : undefined} />;
  else if (role === "security" || role === "warden" || role === "staff") {
    if (screen === "home") content = <LevelOneHome role={role} go={go} />;
    else if (screen === "scan") content = <LevelOneScan role={role} go={go} completeScan={completeScan} logs={logs} />;
    else if (screen === "logs") content = <Logs role={role} reviews={reviews} logs={logs} />;
    else if (screen === "unrecognized") content = <UnrecognizedResult role={role} go={go} verifyRegister={verifyRegister} capturedPhoto={capturedPhoto} biometricScores={biometricScores} lowMatchCandidate={lowMatchCandidate} lastScanLogId={lastScanLogId} onRecordEvent={recordUnauthorizedEvent} onSessionExpired={() => { void forceReauthenticate(); }} />;
    else if (screen === "identity") content = <IdentityResult role={role} go={go} identityCase={identityCase} verificationMethod={verificationMethod} student={matchedStudent} capturedPhoto={capturedPhoto} fieldVisibility={adminLogFieldVisibility} onSessionExpired={() => { void forceReauthenticate(); }} />;
    else if (screen === "unauthorised") {
      if (role === "security" || role === "warden") {
        content = <UnauthorizedNotifiedScreen go={go} />;
      } else {
        content = <UnauthorizedForm role={role} go={go} capturedPhoto={capturedPhoto} onRecordEvent={recordUnauthorizedEvent} />;
      }
    }
    else if (screen === "success") content = <Success role={role} go={go} />;
    else content = <LevelOneHome role={role} go={go} />;
  } else if (role === "access-supervisor") {
    if (screen === "visitor-pass") content = <VisitorPassAction go={go} createPass={createVisitorPass} continueToBulk={details => { setBulkEventDetails(details); go("bulk-pass"); }} />;
    else if (screen === "pass-records") content = <VisitorPassRecords passes={visitorPasses} openPass={pass => openVisitorPass(pass, "pass-records")} filters={visitorPassFilters} setFilters={setVisitorPassFilters} />;
    else if (screen === "bulk-pass") content = <BulkVisitorPass go={go} initialEvent={bulkEventDetails} issuePasses={issueBulkVisitorPasses} />;
    else if (screen === "pass-detail") content = <VisitorPassDetails pass={selectedVisitorPass} back={returnFromPassDetail} cancelPass={cancelVisitorPass} />;
    else if (screen === "access-notifications") content = <AccessNotifications passes={visitorPasses} unread={unreadPassNotifications} setUnread={setUnreadPassNotifications} openPass={pass => openVisitorPass(pass, "access-notifications")} back={back} />;
    else content = <AccessSupervisorHome go={go} todayCount={todayPassCount} />;
  } else if (role === "supervisor") {
    if (screen === "scan") content = <LevelOneScan role="supervisor" go={go} completeScan={completeScan} logs={logs} />;
    else if (screen === "unrecognized") content = <UnrecognizedResult role="supervisor" go={go} verifyRegister={verifyRegister} capturedPhoto={capturedPhoto} biometricScores={biometricScores} lowMatchCandidate={lowMatchCandidate} lastScanLogId={lastScanLogId} onRecordEvent={recordUnauthorizedEvent} onAddAuditLog={addAuditLog} />;
    else if (screen === "identity") content = <IdentityResult role="supervisor" go={go} identityCase={identityCase} verificationMethod={verificationMethod} student={matchedStudent} capturedPhoto={capturedPhoto} fieldVisibility={adminLogFieldVisibility} onAddAuditLog={addAuditLog} />;
    else if (screen === "unauthorised") content = <UnauthorizedForm role="supervisor" go={go} capturedPhoto={capturedPhoto} onRecordEvent={recordUnauthorizedEvent} />;
    else if (screen === "success") content = <Success role="supervisor" go={go} />;
    else if (screen === "assignments") content = <Assignments go={go} onAddAuditLog={addAuditLog} editorName={roleMeta.supervisor.name} editorRole="Campus Supervisor" />;
    else if (screen === "audit" || screen === "logs") content = <Audit go={go} reviews={reviews} logs={logs} />;
    else content = <SupervisorHome go={go} reviews={reviews} logs={logs} />;
  } else if (role === "cso") {
    const csoInst = getSessionInstitution(session);
    const csoActorName = session?.fullName || roleMeta.cso.name;
    if (screen === "scan") content = <LevelOneScan role="cso" go={go} completeScan={completeScan} logs={logs} institutionName={csoInst} />;
    else if (screen === "unrecognized") content = <UnrecognizedResult role="cso" go={go} verifyRegister={verifyRegister} capturedPhoto={capturedPhoto} biometricScores={biometricScores} lowMatchCandidate={lowMatchCandidate} lastScanLogId={lastScanLogId} onRecordEvent={recordUnauthorizedEvent} onAddAuditLog={addAuditLog} />;
    else if (screen === "identity") content = <IdentityResult role="cso" go={go} identityCase={identityCase} verificationMethod={verificationMethod} student={matchedStudent} capturedPhoto={capturedPhoto} fieldVisibility={adminLogFieldVisibility} onAddAuditLog={addAuditLog} />;
    else if (screen === "unauthorised") content = <UnauthorizedForm role="cso" go={go} capturedPhoto={capturedPhoto} onRecordEvent={recordUnauthorizedEvent} />;
    else if (screen === "success") content = <Success role="cso" go={go} />;
    else if (screen === "assignments") content = <Assignments go={go} onAddAuditLog={addAuditLog} editorName={csoActorName} editorRole="CSO" institutionName={csoInst} />;
    else if (screen === "create-guard") content = <CreateGuard accountType="security" backScreen="home" go={go} onAddAuditLog={addAuditLog} editorName={csoActorName} editorRole="CSO" institutionName={csoInst} liveLocations={liveLocations} />;
    else if (screen === "create-supervisor") content = <CreateGuard accountType="supervisor" backScreen="home" go={go} onAddAuditLog={addAuditLog} editorName={csoActorName} editorRole="CSO" institutionName={csoInst} liveLocations={liveLocations} />;
    else if (screen === "campus-entries") content = (
      <CsoEntries
        reviews={reviews}
        logs={logs}
        institutionName={csoInst}
        liveLocations={liveLocations}
        onReportUpdated={updated =>
          setWebReports(prev => prev.map(item => (item.report_id === updated.report_id ? updated : item)))
        }
      />
    );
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
            editedBy: roleMeta["welfare"]?.name || "System",
            editorRole: "System",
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
    else if (screen === "campus-entries") content = <CampusEntries go={go} reviews={reviews} scope="institution" fieldVisibility={adminLogFieldVisibility} logs={logs} />;
    else if (screen === "institution-users") content = <InstitutionUserDirectory go={go} />;
    else if (screen === "admin-audit-logs") content = <AuditLogsTable go={go} auditLogs={auditLogs} scope="institution" />;
    else content = <OversightHome role={role} go={go} logs={logs} reviews={reviews} />;
  } else if (role === "admin") {
    if (screen === "users") content = <UserAdministration go={go} onAddAuditLog={addAuditLog} />;
    else if (screen === "admin-locations") content = <AdminLocationsDirectory go={(s: string) => go(s as Screen)} onLocationsChanged={setLiveLocations} onAddAuditLog={addAuditLog} />;
    else if (screen === "campus-entries") content = <CampusEntries go={go} reviews={reviews} fieldVisibility={adminLogFieldVisibility} logs={logs} liveLocations={liveLocations} />;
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
        } catch {}
        return;
      }
      if (scope === "audit_logs") {
        setAuditLogs([]);
        try { localStorage.removeItem("campus_secure_audit_logs"); } catch {}
        return;
      }
      if (scope === "entry_records") {
        setLogs([]);
        setReviews({});
        try {
          localStorage.removeItem("campus_secure_custom_logs");
          localStorage.removeItem("campus_secure_reviews");
        } catch {}
      }
    }} />;
    else content = <AdminHome go={go} logs={logs} reviews={reviews} liveLocations={liveLocations} />;
  } else {
    if (screen === "logs") content = <Logs role="students" reviews={reviews} logs={logs} />;
    else if (screen === "workload") content = <Worklog go={go} scope="student-affairs" session={session} logs={logs} />;
    else content = <StudentAffairsHome go={go} logs={logs} />;
  }

  const isWebPortal = screen !== "login" && screen !== "forgot" && isWebPortalRole(role);
  const hasPortalReports =
    screen !== "login" &&
    screen !== "forgot" &&
    ["supervisor", "cso", "manager", "admin"].includes(role);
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
      apiFetch(`${API_BASE_URL}/api/v1/manager-requests/`)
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
    if (role === "security") return [];
    const linkedAccessLogIds = new Set(
      webReports
        .map(r => String(r.authorisation_details?.access_log_id || "").trim())
        .filter(Boolean),
    );
    const reportItems: WebAlertNotification[] = webReports
      .filter(r => !isClosedReportStatus(r.status))
      .map(r => {
        const misbehave = isMisbehaveReport(r);
        return {
          id: `rpt-${r.report_id}`,
          kind: misbehave ? "misbehave" : "unauthorised",
          title: r.person_name || "Incident Alert",
          subtitle: misbehave
            ? r.supervisor_comments || r.security_comments || "Misbehaviour report awaiting CSO review"
            : r.supervisor_comments || r.security_comments || "Unauthorised entry reported for review",
          location: r.location_block || "Main Gate",
          time: formatUnauthorizedDateTime(backendTimestampToLocal(r.created_at).dateTime),
          status: r.status,
          tone: misbehave ? "amber" : "red",
        };
      });
    const accessItems: WebAlertNotification[] = logs
      .filter(row => row.accessCategory === "Unauthorized" && (!row.logId || !linkedAccessLogIds.has(String(row.logId))))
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
  }, [webReports, logs, reviews, role]);

  const portalAlertsCount = useMemo(() => {
    if (role === "security") return 0;
    const linkedAccessLogIds = new Set(
      webReports
        .map(r => String(r.authorisation_details?.access_log_id || "").trim())
        .filter(Boolean),
    );
    const reportCount = getDedupedPortalReports(webReports, role).length;
    const alertRowCount = getDedupedAlertRows(logs, role).filter(
      row => !row.logId || !linkedAccessLogIds.has(String(row.logId)),
    ).length;
    const requestCount = role === "admin" ? webAdminRequests.length : 0;
    return reportCount + alertRowCount + requestCount;
  }, [webReports, logs, role, webAdminRequests]);
  const csoPendingEntriesCount = useMemo(() => {
    if (role !== "cso") return 0;
    const csoInstitution = normalizeInstitutionName(getSessionInstitution(session));
    const scopedReports = webReports.filter(r => {
      const inst =
        r.institution_name ||
        (typeof r.institution_id === "number" ? institutionNameFromId(r.institution_id) : undefined);
      return !inst || normalizeInstitutionName(inst) === csoInstitution;
    });
    const unauthLogs = logs.filter(
      row =>
        normalizeInstitutionName(row.institution || DEFAULT_INSTITUTION) === csoInstitution &&
        (row.accessCategory === "Unauthorized" || isRowUnauthorized(row, reviewFor(reviews, row))),
    );
    return buildUnifiedIncidentRows(scopedReports, unauthLogs, reviews).filter(
      item => normalizeCsoEntryStatus(item.statusLabel) === "Pending",
    ).length;
  }, [role, session, webReports, logs, reviews]);

  const navScreens: Screen[] = ["home", "scan", "logs", "workload", "assignments", "audit", "users", "institution-users", "campus-entries", "login-logs", "visitor-pass", "pass-records", "welfare-logs", "manager-students", "admin-locations", "admin-audit-logs", "admin-access-settings", "admin-bulk-students", "admin-securities", "accommodation-details"];
  const showNav = !isWebPortal && screen !== "login" && (navScreens.includes(screen) || (role === "manager" && screen === "profile"));
  return (
    <LanguageProvider activeRole={screen === "login" || screen === "forgot" ? "" : role}>
      <div className={isWebPortal ? "app-shell web-portal-shell" : "app-shell"}>
        <Page
          role={role}
          active={screen}
          go={go}
          nav={showNav}
          webLayout={isWebPortal}
          session={session}
          onLogout={() => { void handleLogout(); }}
          alertCount={portalAlertsCount}
          pendingEntriesCount={csoPendingEntriesCount}
          notifications={webNotifications}
        >
          {content}
        </Page>
      </div>
    </LanguageProvider>
  );
}
