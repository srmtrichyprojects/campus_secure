export type Role =
  | "security"
  | "warden"
  | "staff"
  | "supervisor"
  | "access-supervisor"
  | "students"
  | "welfare"
  | "admin"
  | "cso"
  | "manager";

export type ReviewStatus = "Pending Verification" | "Verified" | "Authorised" | "Unauthorised" | "Revoked";

export type ReviewAction = {
  type: "Verified" | "Authorised" | "Unauthorised" | "Revoked";
  actor: string;
  actorNumber: string;
  timestamp: string;
  reason?: string;
  event_id?: string;
  verification_status?: string;
  decision_made_by?: string;
  supervisor_id?: string;
  supervisor_name?: string;
  action_taken?: string;
  decision_timestamp?: string;
  previous_status?: string;
  updated_status?: string;
  full_name?: string;
  address?: string;
  contact_number?: string;
  vehicle_number?: string;
  purpose?: string;
  location?: string;
  incident_date?: string;
  incident_time?: string;
  incident_datetime?: string;
  actor_role?: string;
  is_final_decision?: boolean;
};

export type IncidentData = {
  fullName: string;
  address: string;
  contactNumber: string;
  vehicleNumber?: string;
  purpose?: string;
  location: string;
  dateTime: string;
  actionTaken: string;
  proofPhoto?: string;
  voiceNote?: string;
};

export type ReviewRecord = {
  status: ReviewStatus;
  actions: ReviewAction[];
};

export type Screen =
  | "login"
  | "home"
  | "scan"
  | "unrecognized"
  | "identity"
  | "unauthorised"
  | "success"
  | "logs"
  | "workload"
  | "assignments"
  | "create-guard"
  | "create-supervisor"
  | "audit"
  | "alerts"
  | "users"
  | "institution-users"
  | "campus-entries"
  | "login-logs"
  | "assign-supervisor"
  | "forgot"
  | "denied"
  | "profile"
  | "visitor-pass"
  | "pass-records"
  | "bulk-pass"
  | "pass-detail"
  | "access-notifications"
  | "welfare-logs"
  | "manager-students"
  | "add-student"
  | "admin-bulk-students"
  | "admin-locations"
  | "admin-audit-logs"
  | "admin-access-settings"
  | "admin-db-clearance"
  | "admin-securities"
  | "accommodation-details";

export type AuthorizedFaceProfile = {
  id: string;
  name: string;
  registerNumber: string;
  role: "Student" | "Staff";
  department: string;
  photoUrl?: string;
  descriptor?: number[];
};

export type IdentityCase = "student" | "staff";
export type VerificationMethod = "face" | "register";

export type StudentMatch = {
  initials: string;
  name: string;
  registerNumber: string;
  dateOfBirth?: string;
  department: string;
  year: string;
  batch: string;
  section?: string;
  classCode?: string;
  institute: string;
  similarity: number;
  accommodationType: "Hosteller" | "Day Scholar" | "PG";
  hostelName?: string;
  hostelBlock?: string;
  roomNumber?: string;
  hostelAddress?: string;
  pgName?: string;
  pgAddress?: string;
  pgContact?: string;
  distanceFromCampus?: string;
  residentialAddress?: string;
  localAddress?: string;
  permanentAddress?: string;
  contactNumber?: string;
  phoneNumber?: string;
  transportationType?: "Transport" | "College Bus" | "Own Vehicle" | "Other";
  transport?: "Transport" | "College Bus" | "Own Vehicle";
  boardingPoint?: string;
  routeNumber?: string;
  vehicleType?: string;
  vehicleNumber?: string;
  transportDescription?: string;
  residentialLocation?: string;
  location?: string;
  areaOfResidence?: string;
  accommodationNotes?: string;
  residenceUpdatedAt?: string;
  residenceUpdatedBy?: string;
  photo?: string;
};

export type LowMatchScanCandidate = {
  name: string;
  registerNumber?: string;
  similarity: number;
  verificationRequired: boolean;
  photo?: string;
  department?: string;
  institute?: string;
};

export type LogRecord = {
  initials: string;
  name: string;
  institution: string;
  department: string;
  block: string;
  time: string;
  dateTime: string;
  event: "Entry" | "Exit" | "Visitor" | "Internal visit" | "Denied";
  tone: "green" | "blue" | "amber" | "gray" | "red";
  personType: "Student" | "Staff" | "External" | "Unauthorised";
  id: string;
  rollNumber?: string;
  category: string;
  accessCategory: "Authorized" | "Unauthorized" | "Visitors" | "Misbehaviour";
  year?: string;
  batch?: string;
  designation?: string;
  residence?: "Hosteller" | "Day scholar";
  hostel?: string;
  room?: string;
  transport?: "College Bus" | "Own Vehicle";
  pickup?: string;
  routeNumber?: string;
  logId?: string;
  phoneNumber?: string;
  address?: string;
  location?: string;
  hostName?: string;
  visitPurpose?: string;
  exitTime?: string;
  vehicleNumber?: string;
  guard: string;
  guardNumber: string;
  guardNotes?: string;
  entries?: number;
  decision: "Authorised" | "Denied" | "Pending review";
  photo?: string;
  proofPhoto?: string;
  voiceNote?: string;
  actionTaken?: string;
  reviewActions?: ReviewAction[];
  reviewStatus?: ReviewStatus;
  reviewedBy?: string;
  reviewedByNumber?: string;
  reviewedByRole?: string;
  reviewedAt?: string;
};

export interface StoredSession {
  role: Role;
  userId?: number;
  username: string;
  email?: string;
  phoneNumber?: string;
  fullName: string;
  institutionId?: number | null;
  institutionName?: string;
  workLocation?: string;
  token?: string;
  refreshToken?: string;
  deviceId?: string;
  timestamp: number;
}
