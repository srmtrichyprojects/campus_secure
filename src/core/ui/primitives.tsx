import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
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
import type { Role, Screen, StoredSession } from "@/core/types";
import { roleMeta } from "@/core/auth/roleMeta";
import { translateNavLabel, useLanguage } from "@/core/i18n/i18n";
import WebPortalLayout, { isWebPortalRole, type WebAlertNotification } from "@/features/shell/WebPortalLayout";

export function Button({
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

export function Status({ tone, children }: { tone: "green" | "blue" | "amber" | "red" | "gray" | "purple"; children: ReactNode }) {
  return <span className={`status status-${tone}`}><i />{children}</span>;
}

export function LanguageSwitcher() {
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

export function TopBar({ title, subtitle, back, action, collegeBrand = true }: { title: string; subtitle?: string; back?: () => void; action?: ReactNode; collegeBrand?: boolean }) {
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

export function ProfileHead({ role, go }: { role: Role; go: (screen: Screen) => void }) {
  const { tr } = useLanguage();
  const meta = roleMeta[role];
  const scopeText = role === "security"
    ? tr(meta.scope, "முதன்மை வாயில் · நிறுவனம் B")
    : role === "warden"
    ? tr(meta.scope, "பாரதி விடுதி · நிறுவனம் B")
    : role === "supervisor"
    ? tr(meta.scope, "நிறுவனம் B வளாகம்")
    : meta.scope;
  return <section className="profile-head">
    <button className="profile-avatar" onClick={() => go("profile")}>{meta.initials}</button>
    <div><h1>{meta.name}</h1><p><MapPin size={12} />{scopeText}</p></div>
    {role !== "welfare" && role !== "security" && <button className="notification-btn" onClick={() => go("alerts")} aria-label={tr("Alerts", "எச்சரிக்கைகள்")}><Bell size={19} /><i /></button>}
  </section>;
}

export function BottomNav({ role, active, go, alertCount = 0 }: { role: Role; active: Screen; go: (screen: Screen) => void; alertCount?: number }) {
  const { isTamil } = useLanguage();
  const menus: Record<Role, { screen: Screen; label: string; icon: ReactNode }[]> = {
    security: [
      { screen: "home", label: "Overview", icon: <Shield size={20} /> },
      { screen: "scan", label: "Scan", icon: <ScanFace size={20} /> },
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

export function Page({
  children,
  nav,
  role,
  active,
  go,
  webLayout = false,
  session,
  onLogout,
  alertCount = 0,
  pendingEntriesCount = 0,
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
  pendingEntriesCount?: number;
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
        pendingEntriesCount={pendingEntriesCount}
        notifications={notifications}
      >
        {children}
      </WebPortalLayout>
    );
  }
  return <main className={`phone-page ${nav ? "with-nav" : ""}`}>{children}{nav && <BottomNav role={role} active={active} go={go} alertCount={alertCount} />}</main>;
}


export function Field({ label, placeholder, value, type = "text", children }: { label: string; placeholder?: string; value?: string; type?: string; children?: ReactNode }) {
  return <label className="field"><span>{label}</span>{children || <input type={type} placeholder={placeholder} defaultValue={value} />}</label>;
}

export function isValidPhoneNumber(phone: string): boolean {
  const trimmed = phone.trim();
  if (!trimmed) return false;
  const cleaned = trimmed.replace(/[\s\-()]/g, "");
  const indianRegex = /^(\+91|91|0)?[6-9]\d{9}$/;
  const intlRegex = /^\+[1-9]\d{6,14}$/;
  const genericRegex = /^\d{10,15}$/;
  return indianRegex.test(cleaned) || intlRegex.test(cleaned) || genericRegex.test(cleaned);
}


export function CalendarDateButton({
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

