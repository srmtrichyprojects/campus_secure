import * as XLSX from "xlsx";

export const MAX_EXCEL_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeRecordKeys(row: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(row)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    clean[k] = v;
  }
  return clean;
}

/**
 * Reads an Excel workbook safely with file-size limits and prototype-pollution key filtering.
 */
export async function readExcelWorkbookRows(file: File): Promise<{
  workbook: XLSX.WorkBook;
  firstSheetName: string;
  rows: Record<string, unknown>[];
}> {
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error("Excel file exceeds the 15 MB maximum upload size.");
  }
  const lower = (file.name || "").toLowerCase();
  if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls") && !lower.endsWith(".csv")) {
    throw new Error("Unsupported file format. Please upload an .xlsx, .xls, or .csv file.");
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellFormula: false, cellHTML: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { workbook, firstSheetName: "", rows: [] };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  const rows = rawRows.map(sanitizeRecordKeys);
  return { workbook, firstSheetName, rows };
}
