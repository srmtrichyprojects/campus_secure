const envBase = ((import.meta as any).env?.VITE_API_BASE_URL || "").trim();
const isCapacitorNative =
  typeof window !== "undefined" &&
  Boolean((window as any).Capacitor?.isNativePlatform?.());
const isLocalHost =
  typeof window !== "undefined" &&
  !isCapacitorNative &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

export const API_BASE_URL = (
  envBase ||
  (isCapacitorNative ? "https://campus-secure.vercel.app" : isLocalHost ? "http://127.0.0.1:8000" : "")
).replace(/\/+$/, "");
