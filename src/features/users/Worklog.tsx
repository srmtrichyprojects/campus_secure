import { useEffect, useState } from "react";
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
import { adminPortalDesignations, institutions, roleMeta, usesMailIdForDesignation } from "@/core/auth/roleMeta";
import { getStoredSession, type StoredSession } from "@/core/auth/authSession";
import { DEFAULT_INSTITUTION, getSessionInstitution, institutionNameFromId, isManagerInstitution, normalizeInstitutionName } from "@/core/config/institutions";
import { translateDesignation, translateStatusText, useLanguage } from "@/core/i18n/i18n";
import type { LogRecord, ReviewRecord, Role, Screen } from "@/core/types";
import { Button, CalendarDateButton, Field, Status, TopBar } from "@/core/ui/primitives";
import { getLocalIsoDate, parseBackendUtcDate } from "@/core/utils/timeUtils";
import {
  getDecisionDetails,
  getUnauthorizedAction,
  getUnauthorizedAddress,
  getUnauthorizedContact,
  getUnauthorizedDateTime,
  getUnauthorizedLocation,
  getUnauthorizedName,
  getUnauthorizedPurpose,
  recordKey,
  reviewFor,
} from "@/features/access-logs/logHelpers";

export type WorklogDesignation = typeof adminPortalDesignations[number] | "Student Affair" | "Staff" | "Super Admin";

export type WorklogEntry = {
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

export type ActiveDeviceCount = {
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

export const ROLE_TO_DESIGNATION: Record<Role, WorklogDesignation> = {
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

export const worklogEntries: WorklogEntry[] = [];

export function useActiveDeviceCounts() {
  const [counts, setCounts] = useState<ActiveDeviceCount[]>([]);

  useEffect(() => {
    let active = true;
    const fetchCounts = async () => {
      try {
        const res = await apiFetch(`${API_BASE_URL}/api/v1/auth/device-counts`);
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

export function formatDuration(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function formatLoginClockTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function buildLiveSessionWorklogEntry(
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

export function mergeWorklogWithDevices(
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
    const parsedLogin = parseBackendUtcDate(dc.first_login_at || dc.last_login_at || undefined);
    const parsedLastLogin = parseBackendUtcDate(dc.last_login_at || dc.first_login_at || undefined);
    const entryDateIso = parsedLastLogin ? getLocalIsoDate(parsedLastLogin) : todayIso;
    const key = `${dc.full_name.trim().toLowerCase()}|${entryDateIso}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const loginTs = parsedLogin ? parsedLogin.getTime() : nowMs;
    const parsedLogout = dc.is_active === false ? parseBackendUtcDate(dc.logged_out_at || undefined) : null;
    const endTs = parsedLogout ? Math.max(loginTs, parsedLogout.getTime()) : nowMs;
    const durationMinutes = Math.max(1, Math.floor((endTs - loginTs) / 60000));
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
    const scanTs = Date.parse((logItem.dateTime || "").replace(" ", "T"));
    result.push({
      name: guardName,
      officerId: logItem.guardNumber || "SEC-LOG",
      email: `${guardName.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@srmtrichy.edu.in`,
      designation: "Security",
      institution: normalizeInstitutionName(logItem.institution || DEFAULT_INSTITUTION),
      entry: Number.isNaN(scanTs) ? "08:00" : formatLoginClockTime(scanTs),
      exit: "—",
      durationMinutes: 1,
      day: logDate === todayIso ? "Today" : logDate,
      date: logDate,
      devices: 0,
    });
  }

  return result;
}

export function OfficerDetailView({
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

export function SecurityWorklogTable({
  rows,
  scans,
  onSelectOfficer,
  showMisbehaviors = false,
  hideAuthorized = false,
  scanSummaryByName,
}: {
  rows: WorklogEntry[];
  scans: LogRecord[];
  onSelectOfficer?: (name: string) => void;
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
            return (
              <tr key={`${item.name}${item.day}${index}`}>
                <td>{index + 1}</td>
                <td>
                  {onSelectOfficer ? (
                    <button className="worklog-name-button" onClick={() => onSelectOfficer(item.name)}>
                      {item.name}
                    </button>
                  ) : (
                    <strong>{item.name}</strong>
                  )}
                </td>
                <td>
                  <span className={`designation-badge designation-${item.designation.toLowerCase().replace(" ", "-")}`}>
                    {translateDesignation(isTamil, item.designation)}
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

export function UnauthorisedEntriesTable({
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


export function Worklog({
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
      ? ["CSO", "Campus Supervisor", "Security"].includes(item.designation) &&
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

  const selectedOfficer = !csoScope ? rows.find(item => item.name === selectedOfficerName) : undefined;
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
          subtitle={studentAffairsScope ? "Campus Supervisors & security" : securityOversightScope ? "SRM Institute of Science and Technology · Security personnel" : "Entries & timing"}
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
                    <option>CSO</option>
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
              {!csoScope && <span>Click any officer name to view detailed sessions &amp; scans</span>}
            </div>
            {rows.length > 0 ? (
              <SecurityWorklogTable
                rows={rows}
                scans={scopedScans}
                onSelectOfficer={csoScope ? undefined : name => setSelectedOfficerName(name)}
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

