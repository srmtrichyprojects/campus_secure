const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Parse a backend timestamp (which may be naive UTC without 'Z') into a JS Date
 * interpreted in UTC so local formatting reflects the exact wall-clock time.
 */
export function parseBackendUtcDate(iso?: string | null): Date | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  const parsed = new Date(hasTz ? normalized : `${normalized}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatLocalDateTimeParts(date: Date): {
  date: string;
  time: string;
  dateTime: string;
  timestamp: string;
} {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  const dateStr = `${yyyy}-${mm}-${dd}`;
  const timeStr = `${hh}:${min}`;
  return {
    date: dateStr,
    time: timeStr,
    dateTime: `${dateStr}T${timeStr}:${ss}`,
    timestamp: `${dateStr} ${timeStr}:${ss}`,
  };
}

export function backendTimestampToLocal(iso?: string | null): {
  dateTime: string;
  time: string;
} {
  const parsed = parseBackendUtcDate(iso) || new Date();
  const parts = formatLocalDateTimeParts(parsed);
  return {
    dateTime: parts.dateTime,
    time: parts.time,
  };
}

export function getLocalIsoDate(date: Date = new Date()): string {
  return formatLocalDateTimeParts(date).date;
}

export function nowLocalAuditTimestamps(): { timestamp: string; dateTime: string } {
  const now = new Date();
  return {
    timestamp: formatLocalDateTimeParts(now).timestamp,
    dateTime: now.toISOString(),
  };
}
