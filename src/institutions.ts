import { API_BASE_URL } from "./apiConfig";

export const CANONICAL_INSTITUTIONS = [
  "SRM Institute of Science and Technology",
  "SRM TRP Engineering College",
  "TSRMMCHRC",
] as const;

export type CanonicalInstitution = (typeof CANONICAL_INSTITUTIONS)[number];

export const DEFAULT_INSTITUTION: CanonicalInstitution = "SRM Institute of Science and Technology";

export const INSTITUTION_BLOCKS: Record<CanonicalInstitution, string[]> = {
  "SRM Institute of Science and Technology": [
    "Main Gate",
    "Gate 1 Main Entrance",
    "Block A",
    "Block B",
    "Library Block",
    "Bharathi Hostel",
  ],
  "SRM TRP Engineering College": [
    "TRP Main Gate",
    "Academic Block",
    "Mechanical Block",
    "Engineering Block",
    "Cauvery Hostel",
  ],
  TSRMMCHRC: [
    "Gate 2 Hospital Entrance",
    "Medical College",
    "Hospital",
    "Library Block",
    "Bharathi Hostel",
  ],
};

export function normalizeInstitutionName(
  raw?: string | null,
  fallback: CanonicalInstitution = DEFAULT_INSTITUTION,
): CanonicalInstitution {
  const clean = (raw || "").trim();
  if (!clean) return fallback;
  const low = clean.toLowerCase();
  if (
    low === "srm institute of science and technology" ||
    low.includes("science and technology") ||
    low === "srmist" ||
    low === "institution b" ||
    low === "institution a" ||
    low.includes("group of institutions trichy")
  ) {
    return "SRM Institute of Science and Technology";
  }
  if (
    low === "srm trp engineering college" ||
    low.includes("trp") ||
    low.includes("easwari") ||
    low === "institution c"
  ) {
    return "SRM TRP Engineering College";
  }
  if (
    low === "tsrmmchrc" ||
    low.includes("tsrmmchrc") ||
    low.includes("mchrc") ||
    low === "institution d" ||
    low.includes("medical college")
  ) {
    return "TSRMMCHRC";
  }
  return fallback;
}

export function institutionIdFromName(raw?: string | null): number {
  const canonical = normalizeInstitutionName(raw);
  if (canonical === "SRM TRP Engineering College") return 2;
  if (canonical === "TSRMMCHRC") return 3;
  return 1;
}

export function institutionNameFromId(id?: number | null): CanonicalInstitution {
  if (id === 2) return "SRM TRP Engineering College";
  if (id === 3) return "TSRMMCHRC";
  return "SRM Institute of Science and Technology";
}

export function isManagerInstitution(raw?: string | null): boolean {
  return normalizeInstitutionName(raw) === DEFAULT_INSTITUTION;
}

export function getSessionInstitution(
  session?: { institutionId?: number | null; institutionName?: string | null } | null,
): CanonicalInstitution {
  if (session?.institutionName && session.institutionName.trim()) {
    return normalizeInstitutionName(session.institutionName);
  }
  if (typeof session?.institutionId === "number") {
    return institutionNameFromId(session.institutionId);
  }
  return DEFAULT_INSTITUTION;
}

export type CampusLocationItem = {
  id: number;
  name: string;
  category: string;
  institution_id: number;
  institution_name: string;
  is_active: boolean;
  created_at?: string | null;
};

export async function fetchScopedLocations(
  token?: string | null,
  activeOnly = true,
): Promise<CampusLocationItem[]> {
  try {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(
      `${API_BASE_URL}/api/v1/locations/?active_only=${activeOnly ? "true" : "false"}`,
      { headers },
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
