/**
 * Neutralizes spreadsheet formula injection (CWE-1236) before writing CSV cells.
 * Any cell beginning with =, +, -, @, tab, or CR is prefixed with a single quote.
 */
export function sanitizeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? "" : String(raw);
  const needsEscape = /^[=+\-@\t\r]/.test(str);
  const safe = needsEscape ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}
