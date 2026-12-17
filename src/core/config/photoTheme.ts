export type PhotoDeviationCategory = "unauthorised" | "transport" | "hosteller" | "dayscholar" | "neutral";

export function resolvePhotoDeviationCategory(opts: {
  isUnauthorized?: boolean;
  accommodationType?: string | null;
  residence?: string | null;
  transportationType?: string | null;
  transport?: string | null;
  routeNumber?: string | null;
}): PhotoDeviationCategory {
  if (opts.isUnauthorized) return "unauthorised";

  const transportVal = (opts.transportationType || opts.transport || "").trim().toLowerCase();
  const hasBusRoute = Boolean(opts.routeNumber && opts.routeNumber.trim());
  if (transportVal === "college bus" || transportVal === "transport" || transportVal === "transporter" || hasBusRoute) {
    return "transport";
  }

  const acc = (opts.accommodationType || opts.residence || "").trim().toLowerCase();
  if (acc === "hosteller" || acc === "hosteler" || acc === "hostel") {
    return "hosteller";
  }
  if (acc === "day scholar" || acc === "dayscholar" || acc === "pg") {
    return "dayscholar";
  }

  return "neutral";
}

export function getPhotoDeviationClass(opts: {
  isUnauthorized?: boolean;
  accommodationType?: string | null;
  residence?: string | null;
  transportationType?: string | null;
  transport?: string | null;
  routeNumber?: string | null;
}): string {
  const cat = resolvePhotoDeviationCategory(opts);
  if (cat === "neutral") return "";
  return `photo-ring-${cat}`;
}

export function getPhotoDeviationLabel(cat: PhotoDeviationCategory): string {
  switch (cat) {
    case "unauthorised":
      return "Unauthorised";
    case "transport":
      return "Transport";
    case "hosteller":
      return "Hosteller";
    case "dayscholar":
      return "Day Scholar";
    default:
      return "";
  }
}
