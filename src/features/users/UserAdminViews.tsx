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
  EyeOff,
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
import { adminPortalDesignations, institutions, roleMeta, usesMailIdForDesignation } from "@/core/auth/roleMeta";
import { DEFAULT_INSTITUTION, getSessionInstitution, institutionIdFromName, institutionNameFromId, isManagerInstitution, normalizeInstitutionName } from "@/core/config/institutions";
import { getLocalIsoDate, nowLocalAuditTimestamps } from "@/core/utils/timeUtils";
import type { Role, Screen } from "@/core/types";
import { Button, Field, Status, TopBar } from "@/core/ui/primitives";
import type { AuditLogItem } from "@/features/admin/managerAdminComponents";
import { useActiveDeviceCounts } from "@/features/users/Worklog";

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

export function InstitutionUserDirectory({ go: _go }: { go: (screen: Screen) => void }) {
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


export function UserAdministration({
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
  const [editPassword, setEditPassword] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editPasswordError, setEditPasswordError] = useState("");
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

  const closeEditModal = () => {
    setEditingEmail(null);
    setEditComment("");
    setEditCommentError("");
    setEditPassword("");
    setShowEditPassword(false);
    setEditPasswordError("");
  };

  const editUser = (user: PortalUserRow) => {
    const key = getUserKey(user);
    setEditingEmail(key);
    setDraft({ ...user });
    setEditComment("");
    setEditCommentError("");
    setEditPassword("");
    setShowEditPassword(false);
    setEditPasswordError("");
  };
  const saveUser = async () => {
    if (!editingEmail) return;
    let hasValidationError = false;
    if (editPassword && !editPassword.trim()) {
      setEditPasswordError("Password cannot be only spaces.");
      hasValidationError = true;
    }
    if (!editComment.trim()) {
      setEditCommentError("Please enter a comment or reason for editing this user.");
      hasValidationError = true;
    }
    if (hasValidationError) return;
    const hasNewPassword = Boolean(editPassword);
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
        const updatePayload: Record<string, unknown> = {
          full_name: updatedUser.name,
          email: updatedUser.email || null,
          phone: updatedUser.phone || null,
          department: updatedUser.department || null,
          notes: updatedUser.notes || null,
          role: roleMapToBackend[updatedUser.role] || "staff",
          institution_id: (roleMapToBackend[updatedUser.role] || "staff") === "admin" ? null : institutionIdFromName(updatedUser.institution),
          is_active: updatedUser.active,
        };
        if (hasNewPassword) {
          updatePayload.password = editPassword;
        }
        const res = await fetch(`${API_BASE_URL}/api/v1/users/${existing.id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(updatePayload),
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
      if (hasNewPassword) {
        changes.push({
          field: "Password",
          oldVal: "••••••••",
          newVal: "Updated",
        });
      }
      const statusOnlyChanged = existing.active !== updatedUser.active && changes.length === 1;
      const { timestamp, dateTime } = nowLocalAuditTimestamps();
      const changeSummary = changes.length > 0
        ? `Updated ${changes.slice(0, 2).map(c => c.field).join(", ")}${changes.length > 2 ? ` +${changes.length - 2} more` : ""} for ${updatedUser.name}`
        : `Updated user account details for ${updatedUser.name}`;
      onAddAuditLog({
        id: `AUD-USR-${Date.now()}`,
        timestamp,
        dateTime,
        editedBy: "Avery Williams",
        editorRole: "Super admin",
        action: statusOnlyChanged ? "User Status Changed" : "User Details Updated",
        institution: updatedUser.institution,
        actionDetails: changeSummary,
        comments: editComment.trim(),
        changes,
      });
    }

    closeEditModal();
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
        editedBy: "Avery Williams",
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
        <div className="audit-modal-overlay" onClick={closeEditModal}>
          <div className="audit-modal-content manager-edit-student-modal" onClick={e => e.stopPropagation()}>
            <div className="audit-modal-head">
              <div>
                <span style={{ fontSize: "11px", color: "#2563eb", fontWeight: "800", letterSpacing: "0.45px" }}>
                  PORTAL USER ACCOUNT
                </span>
                <h2 style={{ fontSize: "17px", margin: "2px 0 0" }}>EDIT USER DETAILS</h2>
              </div>
              <button type="button" onClick={closeEditModal} className="icon-btn" aria-label="Close edit user modal">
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
              <label className="field">
                <span>Change Password</span>
                <div className="password-input">
                  <input
                    type={showEditPassword ? "text" : "password"}
                    value={editPassword}
                    onChange={event => {
                      setEditPassword(event.target.value);
                      if (editPasswordError) setEditPasswordError("");
                    }}
                    placeholder="Leave blank to keep current"
                    autoComplete="new-password"
                    style={{ paddingRight: "42px" }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword(prev => !prev)}
                    aria-label={showEditPassword ? "Hide password" : "Show password"}
                    title={showEditPassword ? "Hide password" : "Show password"}
                  >
                    {showEditPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {editPasswordError && <small className="field-error">{editPasswordError}</small>}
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
              <Button variant="secondary" onClick={closeEditModal}>Cancel</Button>
              <Button onClick={saveUser}>Save changes</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// (worklogEntries & formatDuration hoisted above Audit for reuse)

