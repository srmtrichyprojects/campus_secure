import { useEffect, useMemo, useState, type FormEvent } from "react";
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
import { sanitizeCsvCell } from "@/core/security/csvSanitize";
import { sanitizeMediaSrc } from "@/core/security/mediaSanitize";
import { getStoredSession } from "@/core/auth/authSession";
import { institutions, roleMeta } from "@/core/auth/roleMeta";
import { CANONICAL_INSTITUTIONS, DEFAULT_INSTITUTION, INSTITUTION_BLOCKS, institutionNameFromId, isManagerInstitution, normalizeInstitutionName, type CampusLocationItem } from "@/core/config/institutions";
import { studentMatches } from "@/core/utils/formatters";
import { getPhotoDeviationClass } from "@/core/config/photoTheme";
import { translatePersonCategory, translateRoleLabel, translateStatusText, useLanguage } from "@/core/i18n/i18n";
import { saveOrShareBlob } from "@/core/platform/mobileDownloads";
import { backendTimestampToLocal, getLocalIsoDate, nowLocalAuditTimestamps } from "@/core/utils/timeUtils";
import type { IncidentData, LogRecord, ReviewRecord, Role, Screen } from "@/core/types";
import { Button, CalendarDateButton, Field, Status, TopBar } from "@/core/ui/primitives";
import { DEFAULT_LOG_FIELD_VISIBILITY, type AuditLogItem, type LogFieldVisibility } from "@/features/admin/managerAdminComponents";
import {
  ActionReportModal,
  ReportAlertCard,
  ReportDetailModal,
  fetchReports,
  isClosedReportStatus,
  isInvestigationCompletedStatus,
  isMisbehaveReport,
  resolveReportMediaSrc,
  type SecurityReport,
} from "@/features/reports/reports";
import { ProofPhotoPicker, VoiceCommentField, VoiceNoteRecorder } from "@/features/voice/voiceToText";
import {
  accommodationOf,
  assignedGuardNumbers,
  exportRecordsToCsv,
  formatUnauthorizedDateTime,
  getActionTaken,
  getDecisionDetails,
  getDecisionLevel,
  getDedupedAlertRows,
  getDedupedPortalReports,
  hasCsoFinalDecision,
  hasSupervisorReviewDecision,
  normalizeCsoEntryStatus,
  getUnauthorizedAction,
  getUnauthorizedAddress,
  getUnauthorizedContact,
  getUnauthorizedDateTime,
  getUnauthorizedLocation,
  getUnauthorizedName,
  getUnauthorizedPurpose,
  getUnauthorizedVehicle,
  isRowUnauthorized,
  latestRevocation,
  logRows,
  logValue,
  mapBackendAccessLogToRecord,
  missingValues,
  recordCategory,
  recordKey,
  reviewFor,
  reviewTone,
} from "./logHelpers";
import {
  OfficerDetailView,
  SecurityWorklogTable,
  UnauthorisedEntriesTable,
  formatDuration,
  mergeWorklogWithDevices,
  useActiveDeviceCounts,
  worklogEntries,
} from "@/features/users/Worklog";

export function Logs({ role, reviews, logs }: { role: Role; reviews: Record<string, ReviewRecord>; logs?: LogRecord[] }) {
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


export function AuditTable({
  rows,
  reviews,
  title = "AUDIT LOG",
  hideCommonInfo = false,
  plainNames = false,
  fieldVisibility = DEFAULT_LOG_FIELD_VISIBILITY,
  isUnauthorizedOnly = false,
  hideInstituteColumn = false,
  onSelectRow,
}: {
  rows: LogRecord[];
  reviews: Record<string, ReviewRecord>;
  title?: string;
  hideCommonInfo?: boolean;
  plainNames?: boolean;
  fieldVisibility?: LogFieldVisibility;
  isUnauthorizedOnly?: boolean;
  hideInstituteColumn?: boolean;
  onSelectRow?: (row: LogRecord) => void;
}) {
  const { isTamil, tr } = useLanguage();
  const [selected, setSelected] = useState<LogRecord | null>(null);
  const personCategory = selected?.personType === "Student" ? "Student" : selected?.personType === "Staff" ? "Staff" : selected?.personType === "Unauthorised" ? "Unauthorized person" : "Visitor";
  const authorizationStatus = selected?.decision === "Authorised" ? "Authorized" : selected?.decision;
  const knownInstitution = selected && !["Not identified", "Not available"].includes(selected.institution);
  const recordedBy = selected ? `${selected.guard} · ${selected.guardNumber}` : "";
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
                <tr
                  key={`${row.logId || row.name}-${row.dateTime}-${index}`}
                  onClick={() => (onSelectRow ? onSelectRow(row) : setSelected(row))}
                  className="clickable-row"
                >
                  <td>{index + 1}</td>
                  <td>
                    <strong className="incident-name-text unauthorised">{name}</strong>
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
                <tr
                  key={`${row.logId || row.name}-${row.dateTime || row.time}-${index}`}
                  onClick={() => (onSelectRow ? onSelectRow(row) : setSelected(row))}
                  className="clickable-row"
                >
                  <td>{index + 1}</td>
                  <td>
                    <strong className={`incident-name-text ${nameVariant}`}>{isUnauthRow ? unauthName : logValue(row.name)}</strong>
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
    {selected && (
      <section className="audit-profile log-details-panel">
        <div className="audit-profile-head">
          <div className={`captured-photo small-capture ${getPhotoDeviationClass({
            isUnauthorized: Boolean(isSelectedUnauthorized),
            residence: selected.residence,
            transport: selected.transport,
            routeNumber: selected.routeNumber,
          })}`}>
            {selected.photo ? (
              <img src={selected.photo} alt={selected.name} className="captured-real-photo" />
            ) : (
              <CircleUserRound size={38} />
            )}
            <span>{isRevoked ? tr("Entry capture", "நுழைவுப் பதிவு") : `${tr("Entry capture", "நுழைவுப் பதிவு")} · ${selected.time}`}</span>
          </div>
          <div>
            <span>{isSelectedUnauthorized ? tr("UNAUTHORIZED RECORD DETAILS", "அனுமதியற்ற பதிவு விவரங்கள்") : `${translatePersonCategory(isTamil, personCategory).toUpperCase()} ${tr("LOG DETAILS", "பதிவு விவரங்கள்")}`}</span>
            <h2>{isSelectedUnauthorized ? getUnauthorizedName(selected, reviews) : selected.name}</h2>
            {!isRevoked && !isSelectedUnauthorized && <p>{logValue(selected.id)} · {logValue(selected.institution)}</p>}
            {isSelectedUnauthorized && <p><span className="status status-red">{tr("Unauthorized", "அனுமதியற்றது")}</span> · {getUnauthorizedLocation(selected, reviews)}</p>}
          </div>
          <button onClick={() => setSelected(null)} aria-label={tr("Close log details", "பதிவு விவரங்களை மூடு")}>
            <X size={18} />
          </button>
        </div>

        {!isRevoked && (
          <div className="audit-detail-section supervisor-review-highlight">
            <div className="audit-detail-title">{tr("SUPERVISOR / CSO DECISION & REPORT", "மேற்பார்வையாளர் / CSO முடிவு & அறிக்கை")}</div>
            <dl>
              <div><dt>{tr("Current Verification Status", "தற்போதைய சரிபார்ப்பு நிலை")}</dt><dd><Status tone={reviewTone(review?.status || (isSelectedUnauthorized ? "Unauthorised" : "Pending Verification"))}>{translateStatusText(isTamil, review?.status || (isSelectedUnauthorized ? "Denied" : "Pending Verification"))}</Status></dd></div>
              <div><dt>{tr("Report", "அறிக்கை")}</dt><dd className="action-taken-detail"><strong>{isSelectedUnauthorized ? getUnauthorizedAction(reviews, selected) : getActionTaken(reviews, selected)}</strong></dd></div>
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
                return <div><dt>{tr("Decision Status", "முடிவு நிலை")}</dt><dd>{isSelectedUnauthorized ? tr("Logged / Pending Review", "பதிவு செய்யப்பட்டது / மதிப்பாய்வு நிலுவையில்") : tr("Pending Review", "மதிப்பாய்வு நிலுவையில்")}</dd></div>;
              })()}
            </dl>
          </div>
        )}

        {isRevoked && (
          <>
            <div className="audit-detail-section">
              <div className="audit-detail-title">{tr("VISIT DETAILS", "வருகை விவரங்கள்")}</div>
              <dl>
                <div><dt>{tr("Reason to visit", "வருகையின் காரணம்")}</dt><dd>{selected.visitPurpose ?? selected.guardNotes ?? tr("Not recorded", "பதிவு செய்யப்படவில்லை")}</dd></div>
                {selected.hostName && <div><dt>{tr("Person to meet", "சந்திக்க வேண்டிய நபர்")}</dt><dd>{selected.hostName}</dd></div>}
              </dl>
            </div>
            <div className="audit-detail-section revocation-details revoked-priority">
              <div className="audit-detail-title">{tr("REVOCATION DETAILS", "ரத்து விவரங்கள்")}</div>
              <dl>
                <div><dt>{tr("Reason for revocation by supervisor", "மேற்பார்வையாளர் ரத்து செய்த காரணம்")}</dt><dd>{revocation?.reason ?? tr("Not recorded", "பதிவு செய்யப்படவில்லை")}</dd></div>
              </dl>
            </div>
          </>
        )}

        {isSelectedUnauthorized ? (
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
        ) : !isRevoked ? (
          <div className="audit-detail-section">
            <div className="audit-detail-title">{translatePersonCategory(isTamil, personCategory).toUpperCase()} {tr("DETAILS", "விவரங்கள்")}</div>
            <dl>
              <div><dt>{tr("S.No", "வ.எண்")}</dt><dd>{rows.indexOf(selected) + 1}</dd></div>
              {!isRevoked && (fieldVisibility.name !== false) && <div><dt>{tr("Name", "பெயர்")}</dt><dd>{logValue(selected.name)}</dd></div>}
              {selected.id && logValue(selected.id) !== "-" && (fieldVisibility.registerNumber !== false) && <div><dt>{selected.personType === "Student" ? tr("Register number", "பதிவு எண்") : tr("ID number", "அடையாள எண்")}</dt><dd>{selected.id}</dd></div>}
              {selected.rollNumber && <div><dt>{tr("Roll number", "வரிசை எண்")}</dt><dd>{selected.rollNumber}</dd></div>}
              {selected.department && logValue(selected.department) !== "-" && (fieldVisibility.department !== false) && <div><dt>{tr("Department", "துறை")}</dt><dd>{selected.department}</dd></div>}
              {knownInstitution && (fieldVisibility.institute !== false) && <div><dt>{tr("Institute", "நிறுவனம்")}</dt><dd>{selected.institution}</dd></div>}
              {selected.year && (fieldVisibility.year !== false) && <div><dt>{tr("Year", "ஆண்டு")}</dt><dd>{selected.year.replace("Year ", "")}</dd></div>}
              {selected.batch && (fieldVisibility.batch !== false) && <div><dt>{tr("Batch", "தொகுதி")}</dt><dd>{selected.batch}</dd></div>}
              <div><dt>{tr("Category", "வகை")}</dt><dd>{translateStatusText(isTamil, recordCategory(reviews, selected))}</dd></div>
              {accommodationOf(selected) && (fieldVisibility.accommodationType !== false) && <div><dt>{tr("Accommodation", "தங்குமிடம்")}</dt><dd>{accommodationOf(selected)}</dd></div>}
              {selected.hostName && <div><dt>{tr("Person to meet", "சந்திக்க வேண்டிய நபர்")}</dt><dd>{selected.hostName}</dd></div>}
              {!isRevoked && selected.visitPurpose && <div><dt>{tr("Purpose of visit", "வருகையின் நோக்கம்")}</dt><dd>{selected.visitPurpose}</dd></div>}
              {selected.phoneNumber && <div><dt>{tr("Phone number", "தொலைபேசி எண்")}</dt><dd>{selected.phoneNumber}</dd></div>}
              {selected.hostel && (fieldVisibility.hostelName !== false) && <div><dt>{tr("Hostel", "விடுதி")}</dt><dd>{selected.hostel}</dd></div>}
              {selected.room && (fieldVisibility.roomNumber !== false) && <div><dt>{tr("Room", "அறை")}</dt><dd>{selected.room}</dd></div>}
              {selected.transport && (fieldVisibility.transportationType !== false) && <div><dt>{tr("Transport", "போக்குவரத்து")}</dt><dd>{selected.transport}</dd></div>}
              {selected.pickup && (fieldVisibility.boardingPoint !== false) && <div><dt>{tr("Pickup point", "ஏறும் இடம்")}</dt><dd>{selected.pickup}</dd></div>}
              {selected.routeNumber && (fieldVisibility.routeNumber !== false) && <div><dt>{tr("Route number", "வழி எண்")}</dt><dd>{selected.routeNumber}</dd></div>}
              {!isRevoked && selected.guardNotes && <div><dt>{tr("Reason", "காரணம்")}</dt><dd>{selected.guardNotes}</dd></div>}
              {isRevoked && revocation && <><div><dt>{tr("Revoked by", "ரத்து செய்தவர்")}</dt><dd>{revocation.actor} · {revocation.actorNumber}</dd></div><div><dt>{tr("Revoked at", "ரத்து செய்யப்பட்ட நேரம்")}</dt><dd>{revocation.timestamp}</dd></div></>}
            </dl>
          </div>
        ) : null}

        {!isRevoked && revocation && (
          <div className="audit-detail-section revocation-details">
            <div className="audit-detail-title">{tr("REVOCATION DETAILS", "ரத்து விவரங்கள்")}</div>
            <dl>
              <div><dt>{tr("Reason", "காரணம்")} <b>*</b></dt><dd>{revocation.reason}</dd></div>
              <div><dt>{tr("Supervisor comments", "மேற்பார்வையாளர் கருத்துகள்")}</dt><dd>{revocation.reason}</dd></div>
              <div><dt>{tr("Revoked by", "ரத்து செய்தவர்")}</dt><dd>{revocation.actor} · {revocation.actorNumber}</dd></div>
              <div><dt>{tr("Revoked at", "ரத்து செய்யப்பட்ட நேரம்")}</dt><dd>{revocation.timestamp}</dd></div>
            </dl>
          </div>
        )}

        {!isRevoked && !isSelectedUnauthorized && !hideCommonInfo && (
          <div className="audit-detail-section">
            <div className="audit-detail-title">{tr("ORIGINAL SECURITY EVENT", "அசல் பாதுகாப்பு நிகழ்வு")}</div>
            <dl>
              <div><dt>{tr("Person Category", "நபர் வகை")}</dt><dd>{translatePersonCategory(isTamil, personCategory)}</dd></div>
              <div><dt>{tr("Original Event Category", "அசல் நிகழ்வு வகை")}</dt><dd>{translateStatusText(isTamil, selected.accessCategory)}</dd></div>
              <div><dt>{tr("Security Decision", "பாதுகாப்பு முடிவு")}</dt><dd>{translateStatusText(isTamil, authorizationStatus || "")}</dd></div>
              <div><dt>{tr("Entry or Exit Event", "நுழைவு அல்லது வெளியேற்ற நிகழ்வு")}</dt><dd>{translateStatusText(isTamil, selected.event)}</dd></div>
              <div><dt>{tr("Date", "தேதி")}</dt><dd>{selected.dateTime.slice(0, 10)}</dd></div>
              <div><dt>{tr("Timestamp", "நேர முத்திரை")}</dt><dd>{selected.dateTime.replace("T", " ")}</dd></div>
              {knownInstitution && <div><dt>{tr("Institution", "நிறுவனம்")}</dt><dd>{selected.institution}</dd></div>}
              <div><dt>{tr("Assigned Gate / Location", "ஒதுக்கப்பட்ட வாயில் / இடம்")}</dt><dd>{selected.block} · {knownInstitution ? normalizeInstitutionName(selected.institution) : DEFAULT_INSTITUTION}</dd></div>
              <div><dt>{tr("Security Name / Number", "காவலர் பெயர் / எண்")}</dt><dd>{recordedBy}</dd></div>
              {selected.guardNotes && <div><dt>{tr("Security Guard Notes", "பாதுகாப்பு காவலர் குறிப்புகள்")}</dt><dd>{selected.guardNotes}</dd></div>}
            </dl>
          </div>
        )}

        {!isRevoked && review && (review.status !== "Pending Verification" || selected.accessCategory === "Unauthorized") && (
          <div className="audit-detail-section">
            <div className="audit-detail-title">{tr("SUPERVISOR REVIEW & AUDIT HISTORY", "மேற்பார்வையாளர் மதிப்பாய்வு & தணிக்கை வரலாறு")}</div>
            <div className="review-current">
              <span>{tr("Current verification status", "தற்போதைய சரிபார்ப்பு நிலை")}</span>
              <Status tone={reviewTone(review.status)}>{translateStatusText(isTamil, review.status)}</Status>
            </div>
            <div className="history-list">
              <div>
                <i><Shield size={13} /></i>
                <p>
                  <strong>{tr("Original event created", "அசல் நிகழ்வு உருவாக்கப்பட்டது")}</strong>
                  <span>{selected.guard} · {selected.guardNumber}</span>
                  <small>{selected.dateTime.replace("T", " ")} · {selected.block}</small>
                </p>
              </div>
              {review.actions.map((action, index) => (
                <div key={`${action.type}${action.timestamp}${index}`}>
                  <i className={action.type === "Unauthorised" ? "danger-history" : ""}>
                    {action.type === "Verified" || action.type === "Revoked" ? <Check size={13} /> : <ShieldAlert size={13} />}
                  </i>
                  <p>
                    <strong>{tr(`Record ${action.type.toLowerCase()}`, `பதிவு ${translateStatusText(isTamil, action.type)}`)}</strong>
                    <span>{action.actor} · {action.actorNumber}</span>
                    <small>
                      {action.timestamp}
                      {action.action_taken ? ` · ${tr("Report", "அறிக்கை")}: ${action.action_taken}` : action.reason ? ` · ${tr("Reason", "காரணம்")}: ${action.reason}` : ""}
                    </small>
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
        {!isRevoked && (selected.proofPhoto && selected.proofPhoto !== selected.photo) && (
          <div className="audit-detail-section">
            <div className="audit-detail-title">{tr("PROOF PHOTOGRAPH", "ஆதாரப் புகைப்படம்")}</div>
            <div className="report-media-grid">
              <div className="report-media-item">
                <img src={selected.proofPhoto} alt="Proof Photograph" className="report-media-img" />
              </div>
            </div>
          </div>
        )}
        {!isRevoked && selected.voiceNote && (
          <div className="audit-detail-section report-voice-note-box">
            <div className="audit-detail-title">{tr("SECURITY VOICE NOTE", "பாதுகாப்பு குரல் குறிப்பு")}</div>
            <audio controls preload="metadata" src={selected.voiceNote} className="report-voice-audio" />
          </div>
        )}
        {!isRevoked && <div className="capture-note"><Camera size={14} />{tr("Photograph captured with this log record.", "இந்தப் பதிவுடன் புகைப்படம் எடுக்கப்பட்டது.")}</div>}
      </section>
    )}
  </>;
}


export type UnifiedIncidentRow =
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

export function buildUnifiedIncidentRows(
  reports: SecurityReport[],
  unauthorizedEntries: LogRecord[],
  reviews: Record<string, ReviewRecord>,
): UnifiedIncidentRow[] {
  const linkedAccessLogIds = new Set(
    reports
      .map(r => String(r.authorisation_details?.access_log_id || "").trim())
      .filter(Boolean),
  );
  const reportItems: UnifiedIncidentRow[] = reports.map(report => {
    const { dateTime } = backendTimestampToLocal(report.created_at);
    const isMisbehave = isMisbehaveReport(report);
    const isUnauth = !isMisbehave;
    const detailsText =
      report.cso_comments?.trim() ||
      report.supervisor_comments?.trim() ||
      report.security_comments?.trim() ||
      report.maintenance_comments?.trim() ||
      (isUnauth ? "Unauthorised incident reported" : "Misbehave alert sent to Supervisor");
    const upperStatus = String(report.status || "").toUpperCase();
    const tone: "green" | "amber" | "red" | "blue" =
      upperStatus === "ACTION TAKEN" || upperStatus === "CLOSED"
        ? "green"
        : upperStatus === "REVOKED"
        ? "red"
        : isInvestigationCompletedStatus(upperStatus) || upperStatus === "UNDER INVESTIGATION"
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
      report,
    };
  });

  const accessItems: UnifiedIncidentRow[] = unauthorizedEntries
    .filter(row => !row.logId || !linkedAccessLogIds.has(String(row.logId)))
    .map(row => {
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

export function UnifiedIncidentTable({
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
      </div>
      <div className="audit-table-wrap supervisor-audit-table-wrap">
        <table className={tableClassName}>
          <thead>
            <tr>
              <th>{tr("S.No", "வ.எண்")}</th>
              <th>{tr("Name", "பெயர்")}</th>
              <th>{tr("Contact", "தொலைபேசி")}</th>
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
                className="clickable-row"
                onClick={() => {
                  if (item.kind === "report") onOpenReport(item.report);
                  else onOpenAccessRow(item.accessRow);
                }}
              >
                <td>{idx + 1}</td>
                <td>
                  <strong
                    className={`incident-name-text ${item.recordType === "misbehave" ? "misbehave" : item.recordType === "authorised" ? "authorised" : "unauthorised"}`}
                    title={item.recordType === "misbehave" ? tr("Misbehave", "தவறான நடத்தை") : item.recordType === "authorised" ? tr("Authorised", "அனுமதிக்கப்பட்டது") : tr("Unauthorised", "அனுமதியற்றது")}
                  >
                    {item.name}
                  </strong>
                </td>
                <td>{item.contact}</td>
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

export function UnauthorizedEntryDetailModal({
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

  const resolveMediaSrc = (raw?: string | null) => resolveReportMediaSrc(raw);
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


export function Audit({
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
        subtitle={scope === "cso" ? `${DEFAULT_INSTITUTION} · CSO scope` : tr("SRM Institute of Science and Technology · Campus Supervisor scope", "SRM அறிவியல் மற்றும் தொழில்நுட்ப நிறுவனம் · வளாக மேற்பார்வையாளர் வரம்பு")}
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


export function Alerts({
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
      apiFetch(url)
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
        const resp = await apiFetch(
          `${API_BASE_URL}/api/v1/manager-requests/${req.request_id}/view`,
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
      const resp = await apiFetch(`${API_BASE_URL}/api/v1/manager-requests/${selectedRequest.request_id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reply_message: trimmed,
          admin_name: "Avery Williams",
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
                  <strong style={{ fontSize: "13px", color: "#166534" }}>{selectedRequest.admin_name || "Avery Williams"} (Super admin)</strong>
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
                      placeholder="Type your official reply to Manager Priya Raman (maximum 500 characters)..."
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
                  <strong style={{ fontSize: "13px", color: "#166534" }}>{selectedRequest.admin_name || "Avery Williams"} (Super admin)</strong>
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
                      Replied by {req.admin_name || "Avery Williams"} (Super admin)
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

          const linkedAccessLogIds = new Set(
            reportsList
              .map(r => String(r.authorisation_details?.access_log_id || "").trim())
              .filter(Boolean),
          );

          if (isReportPortal) {
            reportsList.forEach(report => {
              const isMisbehave = isMisbehaveReport(report);
              if (reportFilter === "alerts" && isMisbehave) return;
              if (reportFilter === "reports" && !isMisbehave) return;
              const isClosed = isClosedReportStatus(report.status);
              const isInvDone = isInvestigationCompletedStatus(report.status);
              const statusRank =
                report.status === "REPORTED" || report.status === "PENDING REVIEW" || report.status === "UNDER INVESTIGATION"
                  ? 0
                  : isInvDone
                  ? 1
                  : 2;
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
              .filter(row => !row.logId || !linkedAccessLogIds.has(String(row.logId)))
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


export function CsoEntries({
  reviews,
  logs,
  institutionName,
  liveLocations = [],
  onReportUpdated,
}: {
  reviews: Record<string, ReviewRecord>;
  logs?: LogRecord[];
  institutionName?: string;
  liveLocations?: CampusLocationItem[];
  onReportUpdated?: (updated: SecurityReport) => void;
}) {
  const csoInstitution = normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION);
  const [reports, setReports] = useState<SecurityReport[]>([]);
  const [dbUnauthorizedLogs, setDbUnauthorizedLogs] = useState<LogRecord[]>([]);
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

  const statusOptions = ["Pending", "Action Taken"] as const;

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return locationFilteredRows.filter(item => {
      const displayStatus = normalizeCsoEntryStatus(item.statusLabel);
      if (statusFilter !== "all" && displayStatus !== statusFilter) return false;
      if (
        q &&
        !`${item.name} ${item.subId} ${item.contact} ${item.location} ${item.reportedBy} ${item.details} ${displayStatus}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [locationFilteredRows, statusFilter, query]);

  const tableRows = useMemo(
    () =>
      filteredRows.map(item => {
        const normalizedStatus = normalizeCsoEntryStatus(item.statusLabel);
        return {
          ...item,
          statusLabel: normalizedStatus,
          statusTone: normalizedStatus === "Action Taken" ? ("green" as const) : ("amber" as const),
        };
      }),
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
      "Name",
      "Contact",
      "Location",
      "Reported By",
      "Status",
      "Date & Time",
    ];
    const esc = (val: string) => sanitizeCsvCell(val);
    const csvLines = [headers.join(",")];
    filteredRows.forEach((item, idx) => {
      csvLines.push(
        [
          String(idx + 1),
          esc(item.recordType === "unauthorised" ? "Unauthorised" : "Misbehave"),
          esc(item.name),
          esc(item.contact),
          esc(item.location),
          esc(item.reportedBy),
          esc(normalizeCsoEntryStatus(item.statusLabel)),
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
                  {status}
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
            onReportUpdated?.(updated);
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


export function CampusEntries({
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
  const [campusReports, setCampusReports] = useState<SecurityReport[]>([]);
  const [selectedReport, setSelectedReport] = useState<SecurityReport | null>(null);
  const [selectedAccessRow, setSelectedAccessRow] = useState<LogRecord | null>(null);

  const misbehaviourRows = useMemo<LogRecord[]>(
    () =>
      campusReports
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
        }),
    [campusReports],
  );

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
        setCampusReports(reports);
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
            <span>Click any record row to inspect details</span>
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
              onSelectRow={
                !isManagerScope && !isCsoScope
                  ? row => {
                      const rowId = String(row.logId || "").trim();
                      const isUnauthRow = isRowUnauthorized(row, reviewFor(reviews, row));
                      const matchedReport = rowId
                        ? campusReports.find(
                            r =>
                              r.report_id === rowId ||
                              (isUnauthRow && String(r.authorisation_details?.access_log_id || "").trim() === rowId),
                          )
                        : undefined;
                      if (matchedReport) {
                        setSelectedReport(matchedReport);
                      } else {
                        setSelectedAccessRow(row);
                      }
                    }
                  : undefined
              }
            />
          ) : (
            <div className="empty-state">
              <DoorOpen size={25} />
              <strong>No matching campus records</strong>
              <span>Reset or change the filters.</span>
            </div>
          )}
        </div>

        {selectedReport && (
          <ReportDetailModal
            report={selectedReport}
            role="admin"
            onClose={() => setSelectedReport(null)}
            onReportUpdated={updated => {
              setCampusReports(prev =>
                prev.map(item => (item.report_id === updated.report_id ? updated : item)),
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

