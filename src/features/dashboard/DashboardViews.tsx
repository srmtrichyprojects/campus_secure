import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import { getStoredSession } from "@/core/auth/authSession";
import { roleMeta } from "@/core/auth/roleMeta";
import { CANONICAL_INSTITUTIONS, DEFAULT_INSTITUTION, INSTITUTION_BLOCKS, institutionNameFromId, isManagerInstitution, normalizeInstitutionName, type CampusLocationItem } from "@/core/config/institutions";
import { studentMatches } from "@/core/utils/formatters";
import { getPhotoDeviationClass } from "@/core/config/photoTheme";
import { translatePersonCategory, translateRoleLabel, translateStatusText, useLanguage } from "@/core/i18n/i18n";
import { getLocalIsoDate } from "@/core/utils/timeUtils";
import type { LogRecord, ReviewRecord, Role, Screen } from "@/core/types";
import { Button, CalendarDateButton, ProfileHead, Status, TopBar } from "@/core/ui/primitives";
import { ReportDetailModal, fetchReports, type SecurityReport } from "@/features/reports/reports";
import {
  AuditTable,
  buildUnifiedIncidentRows,
  UnauthorizedEntryDetailModal,
  UnifiedIncidentTable,
  type UnifiedIncidentRow,
} from "@/features/access-logs/AccessLogViews";
import {
  assignedGuardNumbers,
  formatUnauthorizedDateTime,
  getDedupedAlertRows,
  getDedupedPortalReports,
  getUnauthorizedLocation,
  getUnauthorizedName,
  isRowUnauthorized,
  logRows,
  mapBackendAccessLogToRecord,
  recordKey,
  reviewFor,
  reviewTone,
} from "@/features/access-logs/logHelpers";
import { SecurityWorklogTable, UnauthorisedEntriesTable, useActiveDeviceCounts } from "@/features/users/Worklog";

export function LevelOneHome({ role, go }: { role: "security" | "warden" | "staff"; go: (screen: Screen) => void }) {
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
    <div className="page-content"><ProfileHead role={role} go={go} />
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


export function SupervisorHome({
  go,
  reviews = {},
  logs,
}: {
  go: (screen: Screen) => void;
  reviews?: Record<string, ReviewRecord>;
  logs?: LogRecord[];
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
    <div className="page-content"><ProfileHead role="supervisor" go={go} />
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


export function OverviewAnalyticsBoard({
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
              {selectedSector ? (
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

export function CsoOverviewDashboard({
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
        alwaysShowDrilldown={!isAdminOrCso}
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
                  {(fromDate || toDate || selectedDayIso) && (
                    <button
                      type="button"
                      className="cso-clear-pill-btn admin-dashboard-filter-reset"
                      onClick={() => {
                        setFromDate("");
                        setToDate("");
                        setSelectedDayIso(null);
                        setDistributionMode("cumulative");
                      }}
                    >
                      Clear filter
                    </button>
                  )}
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
          const hasSelection = Boolean(selectedSector || selectedDayIso);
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
          const selectedRows =
            drilldownLocationFilter === "all"
              ? dateFilteredSelectedRows
              : dateFilteredSelectedRows.filter(
                  r => r.location.trim().toLowerCase() === drilldownLocationFilter.trim().toLowerCase(),
                );
          const tableTitle =
            selectedSector === "primary"
              ? "Unauthorised Records"
              : selectedSector === "secondary"
              ? "Misbehave Records"
              : selectedSector === "tertiary" && authorizedLogs
              ? "Authorised Records"
              : "Unauthorised & Incident Records";
          const statusTone =
            selectedSector === "secondary"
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
                  {(selectedSector || selectedDayIso || fromDate || toDate || drilldownLocationFilter !== "all") && (
                    <button
                      type="button"
                      className="cso-bulk-toggle-btn"
                      onClick={() => {
                        setFromDate("");
                        setToDate("");
                        setDrilldownLocationFilter("all");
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

export function ManagerOverviewDashboard({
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
                <span>Reported incidents for SRM Institute of Science and Technology will appear here.</span>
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

export function OversightHome({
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


export function StudentAffairsHome({ go, logs = [] }: { go: (screen: Screen) => void; logs?: LogRecord[] }) {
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
      <section className="department-hero"><div><span>ACTIVE STUDENTS</span><strong>{studentCount}</strong><p>SRM Institute of Science and Technology records</p></div><div className="round-icon"><Users size={27} /></div></section>
      <div className="dashboard-stats three"><div><strong>{monthCount}</strong><small>Added this month</small></div><div><strong>{entriesToday}</strong><small>Entries today</small></div><div><strong>0</strong><small>Records updated</small></div></div>
      <div className="section-heading compact"><div><h2>Quick actions</h2></div></div>
      <div className="admin-list">
        <button onClick={() => go("logs")}><span><History size={21} /></span><div><strong>Campus records</strong></div><ChevronRight size={18} /></button>
        <button onClick={() => go("workload")}><span><FileClock size={21} /></span><div><strong>Officer workload</strong></div><ChevronRight size={18} /></button>
      </div>
    </div>
  </>;
}

export function AdminHome({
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
              <small>Authorised + Unauthorised + Misbehave</small>
            </div>
            <div className="cso-kpi-card">
              <span className="cso-kpi-label">Active Securities</span>
              <strong>{activeSecuritiesCount}</strong>
              <small>Active personnel in scope</small>
            </div>
            <div className="cso-kpi-card amber">
              <span className="cso-kpi-label">Total Incidents</span>
              <strong>{totalIncidentCount}</strong>
              <small>{unauthCount} Unauthorised · {misbehaveCount} Misbehave</small>
            </div>
            <div className="cso-kpi-card green">
              <span className="cso-kpi-label">Authorised</span>
              <strong>{datedAuthorizedCount}</strong>
              <small>Verified campus entries</small>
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

