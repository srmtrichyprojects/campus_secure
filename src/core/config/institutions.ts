import { API_BASE_URL } from "../api/apiConfig";

export const CANONICAL_INSTITUTIONS = [
  "Faculty of Engineering and Technology",
  "FLABS",
  "Faculty of Management",
  "College of Physiotherapy",
  "College of Occupational Therapy",
  "Allied Health Sciences",
  "Institute of Hotel Management",
  "TSRMMCHRC",
  "TSRMMCHRC - Allied Health Sciences",
  "SRM TRP Engineering College",
  "SRM Trichy Arts and Science College",
  "SRM Trichy College of Nursing",
] as const;

export type CanonicalInstitution = (typeof CANONICAL_INSTITUTIONS)[number];

export const DEFAULT_INSTITUTION: CanonicalInstitution = "Faculty of Engineering and Technology";

export const INSTITUTION_BLOCKS: Record<CanonicalInstitution, string[]> = {
  "Faculty of Engineering and Technology": ["Main Gate", "Gate 1 Main Entrance", "Block A", "Block B", "Library Block", "Bharathi Hostel"],
  FLABS: ["Main Gate", "Academic Block", "Library Block"],
  "Faculty of Management": ["Main Gate", "Management Block", "Library Block"],
  "College of Physiotherapy": ["Main Gate", "Physiotherapy Block", "Hospital"],
  "College of Occupational Therapy": ["Main Gate", "Occupational Therapy Block", "Hospital"],
  "Allied Health Sciences": ["Main Gate", "Allied Health Block", "Hospital"],
  "Institute of Hotel Management": ["Main Gate", "Hotel Management Block"],
  TSRMMCHRC: ["Gate 2 Hospital Entrance", "Medical College", "Hospital", "Library Block", "Bharathi Hostel"],
  "TSRMMCHRC - Allied Health Sciences": ["Gate 2 Hospital Entrance", "Medical College", "Hospital"],
  "SRM TRP Engineering College": ["TRP Main Gate", "Academic Block", "Mechanical Block", "Engineering Block", "Cauvery Hostel"],
  "SRM Trichy Arts and Science College": ["Main Gate", "Arts & Science Block", "Library Block"],
  "SRM Trichy College of Nursing": ["Main Gate", "Nursing College Block", "Hospital"],
};

export const INSTITUTION_DEPARTMENTS: Record<CanonicalInstitution, string[]> = {
  "Faculty of Engineering and Technology": [
    "Computer Science and Engineering",
    "CSE (Artificial Intelligence & Machine Learning)",
    "CSE (Cyber Security)",
    "CSE (Data Science)",
    "CSE (Big Data Analytics)",
    "CSE (Internet of Things)",
    "Information Technology",
    "Artificial Intelligence",
    "Electronics and Communication Engineering",
    "Electrical and Electronics Engineering",
    "Biomedical Engineering",
    "Mechanical Engineering",
    "Biotechnology",
    "Biotechnology (Food Technology)",
    "Computer Applications (MCA)",
  ],
  FLABS: [
    "Computer Science",
    "Computer Applications (BCA)",
    "Commerce",
    "B.Com (Computer Applications)",
    "Business Administration",
    "Mathematics",
    "Physics",
    "Chemistry",
    "English",
    "Tamil",
  ],
  "Faculty of Management": [
    "BBA",
    "MBA - Finance",
    "MBA - Marketing",
    "MBA - Human Resources",
    "MBA - Business Analytics",
    "MBA - Systems & Operations",
  ],
  "College of Physiotherapy": [
    "Bachelor of Physiotherapy (BPT)",
    "MPT - Musculoskeletal Science",
    "MPT - Neuroscience",
    "MPT - Cardio-Pulmonary Science",
    "MPT - Sports Science",
    "MPT - Pediatrics & Neonatal Sciences",
    "MPT - Obstetrics & Gynecology",
    "MPT - Oncology",
  ],
  "College of Occupational Therapy": [
    "Bachelor of Occupational Therapy (BOT)",
    "Master of Occupational Therapy (MOT)",
    "Occupational Therapy (Neurosciences)",
    "Occupational Therapy (Paediatrics)",
  ],
  "Allied Health Sciences": [
    "B.Sc. Medical Laboratory Technology",
    "B.Sc. Operation Theatre & Anaesthesia Technology",
    "B.Sc. Radiology & Imaging Technology",
    "B.Sc. Cardiac Care Technology",
    "B.Sc. Renal Dialysis Technology",
    "B.Sc. Respiratory Therapy",
    "B.Sc. Optometry",
    "B.Sc. Clinical Research & Healthcare Management",
  ],
  "Institute of Hotel Management": [
    "B.Sc. Hospitality and Hotel Administration",
    "Culinary Arts",
    "Food & Beverage Service",
    "Front Office & Housekeeping",
    "Tourism & Hospitality Management",
  ],
  TSRMMCHRC: [
    "MBBS",
    "General Medicine",
    "General Surgery",
    "Obstetrics & Gynaecology",
    "Paediatrics",
    "Orthopaedics",
    "Anaesthesiology",
    "Pathology",
    "Microbiology",
    "Pharmacology",
    "Community Medicine",
    "Radiodiagnosis",
  ],
  "TSRMMCHRC - Allied Health Sciences": [
    "B.Sc. Medical Laboratory Technology",
    "B.Sc. Operation Theatre & Anaesthesia Technology",
    "B.Sc. Radiology & Imaging Technology",
    "B.Sc. Cardiac Care Technology",
    "B.Sc. Dialysis Technology",
    "B.Sc. Optometry",
  ],
  "SRM TRP Engineering College": [
    "Civil Engineering",
    "Computer Science and Engineering",
    "CSE (Artificial Intelligence & Machine Learning)",
    "Electronics and Communication Engineering",
    "Electrical and Electronics Engineering",
    "Mechanical Engineering",
    "Information Technology",
    "Artificial Intelligence and Data Science",
    "Master of Business Administration (MBA)",
  ],
  "SRM Trichy Arts and Science College": [
    "B.Com",
    "B.Com (Computer Applications)",
    "Bachelor of Computer Applications (BCA)",
    "B.Sc. Computer Science",
    "B.Sc. Computer Science (AI & ML)",
    "Bachelor of Business Administration (BBA)",
  ],
  "SRM Trichy College of Nursing": [
    "B.Sc. Nursing",
    "M.Sc. Nursing",
    "GNM (General Nursing & Midwifery)",
    "Fundamentals of Nursing",
    "Medical Surgical Nursing",
    "Community Health Nursing",
    "Paediatric Nursing",
    "Psychiatric Nursing",
    "Obstetrical & Gynaecological Nursing",
  ],
};

const LOWER_TO_CANONICAL = new Map<string, CanonicalInstitution>(
  CANONICAL_INSTITUTIONS.map(name => [name.toLowerCase(), name]),
);

export function normalizeInstitutionName(
  raw?: string | null,
  fallback: CanonicalInstitution = DEFAULT_INSTITUTION,
): CanonicalInstitution {
  const clean = (raw || "").trim();
  if (!clean) return fallback;
  const low = clean.toLowerCase().replace(/\s+/g, " ");
  const exact = LOWER_TO_CANONICAL.get(low);
  if (exact) return exact;

  if (low.includes("tsrmmchrc") || low.includes("mchrc") || low.includes("medical college")) {
    return low.includes("allied") || low.includes("ahs")
      ? "TSRMMCHRC - Allied Health Sciences"
      : "TSRMMCHRC";
  }
  if (low.includes("trp") || low.includes("easwari") || low === "institution c") {
    return "SRM TRP Engineering College";
  }
  if (low.includes("arts and science") || low === "srmtasc") {
    return "SRM Trichy Arts and Science College";
  }
  if (low.includes("nursing") || low === "srmcon") {
    return "SRM Trichy College of Nursing";
  }
  if (low.includes("occupational") || low === "cot") {
    return "College of Occupational Therapy";
  }
  if (low.includes("physiotherapy") || low === "cpt") {
    return "College of Physiotherapy";
  }
  if (low.includes("hotel management") || low === "ihm") {
    return "Institute of Hotel Management";
  }
  if (low.includes("allied health") || low === "ahs") {
    return "Allied Health Sciences";
  }
  if (low.includes("management") || low === "fom") {
    return "Faculty of Management";
  }
  if (low.includes("flabs") || low.includes("liberal arts")) {
    return "FLABS";
  }
  if (
    low.includes("engineering and technology") ||
    low === "fet" ||
    low === "srmist" ||
    low === "institution a" ||
    low === "institution b" ||
    low.includes("science and technology") ||
    low.includes("science & technology") ||
    low.includes("group of institutions trichy") ||
    low.includes("engineering")
  ) {
    return "Faculty of Engineering and Technology";
  }
  return fallback;
}

export function institutionIdFromName(raw?: string | null): number {
  const canonical = normalizeInstitutionName(raw);
  const idx = CANONICAL_INSTITUTIONS.indexOf(canonical);
  return idx >= 0 ? idx + 1 : 1;
}

export function institutionNameFromId(id?: number | null): CanonicalInstitution {
  if (typeof id === "number" && id >= 1 && id <= CANONICAL_INSTITUTIONS.length) {
    return CANONICAL_INSTITUTIONS[id - 1];
  }
  return DEFAULT_INSTITUTION;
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
    const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("campus_token") : null);
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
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
