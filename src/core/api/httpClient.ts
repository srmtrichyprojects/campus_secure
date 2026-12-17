import { API_BASE_URL } from "./apiConfig";
import { getStoredSession } from "../auth/authSession";

export async function getAuthToken(): Promise<string> {
  try {
    const stored = await getStoredSession();
    if (stored?.token) return stored.token;
  } catch {
    // fallback to localStorage
  }
  try {
    return localStorage.getItem("campus_token") || "";
  } catch {
    return "";
  }
}

export function getSyncAuthToken(): string {
  try {
    const direct = localStorage.getItem("campus_token");
    if (direct) return direct;
    const raw = localStorage.getItem("campus_secure_auth_session");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) return String(parsed.token);
    }
  } catch {
    // ignore storage errors
  }
  return "";
}

export async function getAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await getAuthToken();
  const headers: Record<string, string> = { ...(extra || {}) };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function apiFetch(pathOrUrl: string, options: RequestInit = {}): Promise<Response> {
  const url = pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")
    ? pathOrUrl
    : `${API_BASE_URL}${pathOrUrl}`;
  const token = await getAuthToken();
  const headers = new Headers(options.headers || undefined);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(url, { ...options, headers });
}
