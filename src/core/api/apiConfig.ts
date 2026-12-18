const envBase = ((import.meta as any).env?.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/i, "");
const isLocalHost =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

export const API_BASE_URL = (
  envBase || (isLocalHost ? "http://127.0.0.1:8000" : "")
).replace(/\/+$/, "");
