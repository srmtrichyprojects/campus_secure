import { Preferences } from "@capacitor/preferences";
import type { Role } from "./App";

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

const SESSION_KEY = "campus_secure_auth_session";
const DEVICE_ID_KEY = "campus_secure_device_id";

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `dev-${crypto.randomUUID()}`
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return `dev-${Date.now()}`;
  }
}

const VALID_SESSION_ROLES = new Set<Role>([
  "security",
  "staff",
  "supervisor",
  "access-supervisor",
  "admin",
  "cso",
  "manager",
]);

export function getInitialLocalSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && VALID_SESSION_ROLES.has(parsed.role)) return parsed;
    }
  } catch {}
  return null;
}

export async function getStoredSession(): Promise<StoredSession | null> {
  try {
    const { value } = await Preferences.get({ key: SESSION_KEY });
    if (value) {
      const parsed = JSON.parse(value);
      if (parsed && VALID_SESSION_ROLES.has(parsed.role)) return parsed;
    }
  } catch {}
  return getInitialLocalSession();
}

export async function saveSession(session: StoredSession): Promise<void> {
  const serialized = JSON.stringify(session);
  try {
    await Preferences.set({ key: SESSION_KEY, value: serialized });
  } catch {}
  try {
    localStorage.setItem(SESSION_KEY, serialized);
    if (session.token) {
      localStorage.setItem("campus_token", session.token);
    }
  } catch {}
}

export async function clearSession(): Promise<void> {
  try {
    await Preferences.remove({ key: SESSION_KEY });
  } catch {}
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem("campus_token");
  } catch {}
}
