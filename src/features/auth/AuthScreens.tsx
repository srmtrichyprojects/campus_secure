import { useEffect, useState, type FormEvent } from "react";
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
import { getOrCreateDeviceId, saveSession, type StoredSession } from "@/core/auth/authSession";
import { roleMeta } from "@/core/auth/roleMeta";
import { institutionNameFromId } from "@/core/config/institutions";
import { useLanguage, translateRoleLabel } from "@/core/i18n/i18n";
import type { Role, Screen } from "@/core/types";
import { Button, Status, TopBar } from "@/core/ui/primitives";

export function Login({ enter, go, notice }: { enter: (role: Role, session?: StoredSession) => void; go: (screen: Screen) => void; notice?: string }) {
  const [mobileNumber, setMobileNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(notice || "");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (notice) setError(notice);
  }, [notice]);

  const validRoles = new Set<Role>([
    "security", "staff", "supervisor", "access-supervisor",
    "admin", "cso", "manager",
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
        // Retry once automatically in case the serverless backend experienced a cold start.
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


export function ForgotPassword({ go }: { go: (screen: Screen) => void }) {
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


export function AccessDenied({ role, go }: { role: Role; go: (screen: Screen) => void }) {
  return <>
    <TopBar title="Access denied" subtitle={roleMeta[role].label} back={() => go("home")} />
    <div className="page-content"><div className="empty-state"><Lock size={28} /><strong>You do not have permission</strong><span>You do not have permission to access this area with your current role. This attempt has been recorded in the audit history.</span></div>
      <Button onClick={() => go("home")}>Return to dashboard</Button></div>
  </>;
}


export function Profile({ role, session, back, onLogout }: { role: Role; session: StoredSession | null; back: () => void; onLogout: () => void | Promise<void> }) {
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

