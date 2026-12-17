import type { StudentMatch } from "../types";
import { DEFAULT_INSTITUTION, normalizeInstitutionName } from "../config/institutions";

export const FACE_MATCH_MIN_VERIFY_THRESHOLD = 75;
export const FACE_MATCH_AUTH_THRESHOLD = 85;

export const EMPTY_STUDENT_MATCH: StudentMatch = {
  initials: "ST",
  name: "",
  registerNumber: "",
  dateOfBirth: "",
  department: "",
  year: "I Year",
  batch: "",
  institute: DEFAULT_INSTITUTION,
  similarity: 0,
  accommodationType: "Day Scholar",
};

export const studentMatches: StudentMatch[] = [];

export function normalizeAccommodationType(
  raw?: string | null,
  fallback: StudentMatch["accommodationType"] = "Day Scholar",
): StudentMatch["accommodationType"] {
  const clean = (raw || "").trim().toLowerCase();
  if (clean === "pg") return "PG";
  if (clean === "hosteller" || clean === "hosteler" || clean === "hostel" || clean.includes("hostel")) {
    return "Hosteller";
  }
  if (clean === "day scholar" || clean === "dayscholar") return "Day Scholar";
  return fallback;
}

export function buildAuthoritativeStudentMatch(
  base: StudentMatch,
  mp: any,
  opts?: { similarity?: number; photoOverride?: string | null },
): StudentMatch {
  const nextAccomm = normalizeAccommodationType(mp.residence_type, base.accommodationType);
  const nextTransport: StudentMatch["transportationType"] =
    nextAccomm !== "Day Scholar"
      ? undefined
      : (mp.transportation_type as StudentMatch["transportationType"]) ||
        (mp.vehicle_number
          ? "Own Vehicle"
          : mp.bus_route || mp.bus_boarding_point
            ? "College Bus"
            : base.accommodationType === "Day Scholar"
              ? base.transportationType
              : undefined);
  return {
    ...base,
    name: mp.name || base.name,
    registerNumber: mp.identifier || mp.register_number || base.registerNumber,
    department: mp.department || base.department,
    year: mp.year_roman || base.year,
    batch: mp.batch || base.batch,
    institute: mp.institution_name
      ? normalizeInstitutionName(mp.institution_name)
      : normalizeInstitutionName(base.institute),
    similarity: opts?.similarity ?? base.similarity,
    photo: opts?.photoOverride || mp.photo_url || base.photo,
    accommodationType: nextAccomm,
    hostelName: nextAccomm === "Hosteller" ? (mp.hostel_name || undefined) : undefined,
    roomNumber: nextAccomm === "Hosteller" ? (mp.room_number || undefined) : undefined,
    transportationType: nextTransport,
    transport:
      nextTransport === "College Bus" || nextTransport === "Own Vehicle" ? nextTransport : undefined,
    routeNumber: nextAccomm === "Day Scholar" ? (mp.bus_route || undefined) : undefined,
    boardingPoint: nextAccomm === "Day Scholar" ? (mp.bus_boarding_point || undefined) : undefined,
    vehicleNumber: nextAccomm === "Day Scholar" ? (mp.vehicle_number || undefined) : undefined,
    residentialAddress: nextAccomm === "Day Scholar" ? (mp.residential_address || undefined) : undefined,
    residentialLocation:
      nextAccomm === "Day Scholar"
        ? (mp.residential_address || mp.local_address || base.residentialLocation)
        : undefined,
    localAddress: mp.local_address ?? base.localAddress,
    permanentAddress: mp.permanent_address ?? base.permanentAddress,
    phoneNumber: mp.phone_number || mp.contact_number || base.phoneNumber,
    contactNumber: mp.contact_number || mp.phone_number || base.contactNumber,
  };
}
