import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BarChart3,
  Bell,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  DoorOpen,
  FileClock,
  GraduationCap,
  History,
  MapPin,
  Menu,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  UploadCloud,
  UserCog,
  Users,
} from "lucide-react";
import type { StoredSession } from "@/core/auth/authSession";
import { DEFAULT_INSTITUTION, getSessionInstitution } from "@/core/config/institutions";
import type { Role, Screen } from "@/core/types";

export type WebAlertNotification = {
  id: string;
  kind: "unauthorised" | "misbehave";
  title: string;
  subtitle: string;
  location: string;
  time: string;
  status: string;
  tone: "red" | "amber" | "blue" | "green";
};

export type WebPortalRole = "cso" | "manager" | "admin";

export const WEB_PORTAL_ROLES = new Set<Role>(["cso", "manager", "admin"]);

export function isWebPortalRole(role: Role): role is WebPortalRole {
  return role === "cso" || role === "manager" || role === "admin";
}

type WebNavItem = {
  screen: Screen;
  label: string;
  icon: ReactNode;
  badge?: number;
};

const WEB_ROLE_META: Record<WebPortalRole, { label: string; name: string; initials: string; scope: string }> = {
  cso: {
    label: "Chief Security Officer",
    name: "Rohan Mehta",
    initials: "RM",
    scope: DEFAULT_INSTITUTION,
  },
  manager: {
    label: "Institute Manager",
    name: "Priya Raman",
    initials: "PR",
    scope: DEFAULT_INSTITUTION,
  },
  admin: {
    label: "Super admin",
    name: "Avery Williams",
    initials: "AW",
    scope: "All campus institutions",
  },
};

function getWebNavItems(role: WebPortalRole, alertCount: number, pendingEntriesCount = 0): WebNavItem[] {
  if (role === "cso") {
    return [
      { screen: "home", label: "Dashboard", icon: <BarChart3 size={18} /> },
      { screen: "scan", label: "Scan", icon: <Camera size={18} /> },
      { screen: "login-logs", label: "Worklog", icon: <FileClock size={18} /> },
      { screen: "create-guard", label: "Securities & Supervisors", icon: <Users size={18} /> },
      { screen: "assignments", label: "Assignments", icon: <UserCog size={18} /> },
      { screen: "campus-entries", label: "Entries", icon: <DoorOpen size={18} />, badge: pendingEntriesCount > 0 ? pendingEntriesCount : undefined },
      { screen: "alerts", label: "Alerts", icon: <Bell size={18} />, badge: alertCount > 0 ? alertCount : undefined },
    ];
  }
  if (role === "manager") {
    return [
      { screen: "home", label: "Dashboard", icon: <BarChart3 size={18} /> },
      { screen: "manager-students", label: "Student Directory", icon: <Users size={18} /> },
      { screen: "institution-users", label: "Institution Users", icon: <UserCog size={18} /> },
      { screen: "campus-entries", label: "Entry Logs", icon: <DoorOpen size={18} /> },
      { screen: "alerts", label: "Alerts", icon: <Bell size={18} />, badge: alertCount > 0 ? alertCount : undefined },
      { screen: "admin-audit-logs", label: "Audit Logs", icon: <History size={18} /> },
    ];
  }
  return [
    { screen: "home", label: "Dashboard", icon: <BarChart3 size={18} /> },
    { screen: "users", label: "Portal Users", icon: <Users size={18} /> },
    { screen: "manager-students", label: "Student Directory", icon: <GraduationCap size={18} /> },
    { screen: "admin-locations", label: "Blocks/Locations", icon: <MapPin size={18} /> },
    { screen: "campus-entries", label: "Campus Records", icon: <DoorOpen size={18} /> },
    { screen: "admin-bulk-students", label: "Bulk Student Import", icon: <UploadCloud size={18} /> },
    { screen: "admin-audit-logs", label: "Audit Logs History", icon: <History size={18} /> },
    { screen: "admin-access-settings", label: "Access & Field Settings", icon: <SlidersHorizontal size={18} /> },
    { screen: "admin-db-clearance", label: "DB Clearance", icon: <Database size={18} /> },
    { screen: "login-logs", label: "User Worklog", icon: <FileClock size={18} /> },
  ];
}

function getWebScreenHeading(
  role: WebPortalRole,
  active: Screen,
  session?: StoredSession | null,
): { title: string; scope: string } {
  const scope =
    role === "manager" || role === "cso"
      ? getSessionInstitution(session)
      : "All Institutions";
  const titles: Partial<Record<Screen, string>> = {
    home: role === "cso" ? "CSO Dashboard" : "Dashboard",
    scan: "Scan & Verify Access",
    identity: "Identity Verification",
    unrecognized: "Unrecognized Face",
    unauthorised: "Unauthorized Event",
    success: "Entry Confirmed",
    alerts: role === "admin" ? "Alerts" : "Security Alerts",
    "campus-entries": role === "manager" ? "Entry Logs" : role === "cso" ? "Entries & Incident Records" : "Campus Records",
    "login-logs": role === "cso" ? "Worklog" : "User Worklog",
    "create-guard": "Securities & Supervisors",
    "create-supervisor": "Create Campus Supervisor",
    assignments: "Assignments",
    "manager-students": "Student Directory",
    "add-student": "Add Student",
    "institution-users": "Institution Users",
    "admin-audit-logs": role === "manager" ? "Audit Logs" : "Audit Logs History",
    users: "Portal Users",
    "admin-locations": "Blocks/Locations",
    "admin-bulk-students": "Bulk Student Import",
    "admin-access-settings": "Access & Field Settings",
    "admin-db-clearance": "DB Clearance",
    profile: "Account Profile",
  };
  return { title: titles[active] || WEB_ROLE_META[role].label, scope };
}

export default function WebPortalLayout({
  children,
  role,
  active,
  go,
  session,
  alertCount = 0,
  pendingEntriesCount = 0,
  notifications = [],
}: {
  children: ReactNode;
  role: WebPortalRole;
  active: Screen;
  go: (screen: Screen) => void;
  session?: StoredSession | null;
  onLogout?: () => void;
  alertCount?: number;
  pendingEntriesCount?: number;
  notifications?: WebAlertNotification[];
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const meta = WEB_ROLE_META[role];
  const displayName = session?.fullName || meta.name;
  const initials =
    displayName
      .split(" ")
      .filter(Boolean)
      .map(w => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || meta.initials;
  const navItems = getWebNavItems(role, alertCount, pendingEntriesCount);
  const heading = getWebScreenHeading(role, active, session);

  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [notifOpen]);

  const isNavItemActive = (itemScreen: Screen) => {
    if (active === itemScreen) return true;
    if (itemScreen === "scan" && ["identity", "unrecognized", "unauthorised", "success"].includes(active)) return true;
    if (itemScreen === "create-guard" && active === "create-supervisor") return true;
    if (itemScreen === "manager-students" && active === "add-student") return true;
    return false;
  };

  const navigateFromSidebar = (nextScreen: Screen) => {
    setDrawerOpen(false);
    setNotifOpen(false);
    go(nextScreen);
  };

  return (
    <div className={`web-shell-layout ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      {drawerOpen && (
        <div
          className="web-sidebar-backdrop"
          role="presentation"
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <aside className={`web-sidebar ${drawerOpen ? "open" : ""}`} aria-label={`${meta.label} navigation`}>
        <div className="web-sidebar-brand">
          <div className="web-brand-logo">
            <img src="/srm-logo.png" alt="SRM Institute of Science and Technology" />
          </div>
          <div className="web-brand-copy">
            <strong>SRM INSTITUTIONS</strong>
            <span>{role === "cso" ? "CSO PORTAL" : `${meta.label.toUpperCase()} PORTAL`}</span>
          </div>
          <button
            type="button"
            className="web-sidebar-collapse-btn"
            onClick={() => {
              if (window.innerWidth >= 1024) {
                setSidebarCollapsed(true);
              } else {
                setDrawerOpen(false);
              }
            }}
            aria-label="Close sidebar"
            title="Close sidebar"
          >
            <ChevronLeft size={15} />
          </button>
        </div>

        <nav className="web-sidebar-nav">
          <div className="web-nav-section-label">Workspace</div>
          {navItems.map(item => (
            <button
              key={item.screen}
              type="button"
              className={`web-nav-item ${isNavItemActive(item.screen) ? "active" : ""}`}
              onClick={() => navigateFromSidebar(item.screen)}
            >
              <span className="web-nav-icon">{item.icon}</span>
              <span className="web-nav-label">{item.label}</span>
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="web-nav-badge">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="web-sidebar-footer">
          <button
            type="button"
            className="web-user-card"
            onClick={() => navigateFromSidebar("profile")}
            title="Open account profile"
          >
            <span className="web-user-avatar">{initials}</span>
            <span className="web-user-info">
              <strong>{displayName}</strong>
              <small>{heading.scope}</small>
            </span>
            <ChevronRight size={14} style={{ opacity: 0.7, flexShrink: 0 }} />
          </button>
        </div>
      </aside>

      <div className="web-main">
        <header className="web-topbar">
          <div className="web-topbar-left">
            <button
              type="button"
              className="web-menu-toggle"
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setSidebarCollapsed(false);
                } else {
                  setDrawerOpen(true);
                }
              }}
              aria-label="Open navigation menu"
            >
              <Menu size={20} />
            </button>
            <div className="web-topbar-heading">
              <h1>{heading.title}</h1>
              <span>{heading.scope}</span>
            </div>
          </div>
          <div className="web-topbar-actions">
            <div className="web-notif-wrap" ref={notifRef}>
              <button
                type="button"
                className={`web-icon-action ${notifOpen || active === "alerts" ? "active" : ""}`}
                onClick={() => setNotifOpen(prev => !prev)}
                aria-label="Alerts and Notifications"
                aria-expanded={notifOpen}
                title="Alerts and Notifications"
              >
                <Bell size={18} />
                {alertCount > 0 && <b>{alertCount > 99 ? "99+" : alertCount}</b>}
              </button>
              {notifOpen && (
                <section className="web-notif-popover" role="dialog" aria-label="Security Alerts Notifications">
                  <div className="web-notif-head">
                    <div>
                      <strong>Security Alerts</strong>
                      <span>{alertCount} {alertCount === 1 ? "alert" : "alerts"}</span>
                    </div>
                    <button
                      type="button"
                      className="web-notif-all-btn"
                      onClick={() => {
                        setNotifOpen(false);
                        go("alerts");
                      }}
                    >
                      Open Alerts
                      <ChevronRight size={14} />
                    </button>
                  </div>
                  <div className="web-notif-list">
                    {notifications.length === 0 ? (
                      <div className="web-notif-empty">
                        <CheckCircle2 size={22} />
                        <strong>All caught up</strong>
                        <span>No active alerts at this moment.</span>
                      </div>
                    ) : (
                      notifications.slice(0, 8).map(item => (
                        <button
                          key={item.id}
                          type="button"
                          className="web-notif-item"
                          onClick={() => {
                            setNotifOpen(false);
                            go("alerts");
                          }}
                        >
                          <span className={`web-notif-icon ${item.kind}`}>
                            {item.kind === "unauthorised" ? <ShieldAlert size={15} /> : <Shield size={15} />}
                          </span>
                          <div className="web-notif-body">
                            <div className="web-notif-row-top">
                              <strong>{item.title}</strong>
                              <span className={`web-notif-pill ${item.tone}`}>{item.status}</span>
                            </div>
                            <p>{item.subtitle}</p>
                            <small>
                              <span className="web-notif-meta-item">
                                <MapPin size={11} />
                                {item.location}
                              </span>
                              <span>·</span>
                              <span className="web-notif-meta-item">
                                <Clock3 size={11} />
                                {item.time}
                              </span>
                            </small>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </section>
              )}
            </div>
          </div>
        </header>

        <main className="web-content">
          <div className="web-content-inner">{children}</div>
        </main>
      </div>
    </div>
  );
}
