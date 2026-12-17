/**
 * Validates image/audio/media URLs to prevent javascript:/data:text/html/SVG XSS vectors.
 */
export function sanitizeMediaSrc(raw?: string | null, allowAudio = false): string {
  if (!raw || typeof raw !== "string") return "";
  const val = raw.trim();
  if (!val) return "";
  const low = val.toLowerCase();
  if (low.startsWith("data:image/")) {
    if (low.startsWith("data:image/svg+xml")) return "";
    return val.includes(",") ? val : "";
  }
  if (allowAudio && low.startsWith("data:audio/")) {
    return val.includes(",") ? val : "";
  }
  if (low.startsWith("/") || low.startsWith("https://") || low.startsWith("http://") || low.startsWith("blob:")) {
    return val;
  }
  return "";
}
