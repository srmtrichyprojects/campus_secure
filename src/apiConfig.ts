import { Capacitor } from "@capacitor/core";

const DEFAULT_PRODUCTION_API_URL = "https://campus-secure.vercel.app";

const envBase = ((import.meta as any).env?.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/i, "");

const isCapacitorNative =
  typeof window !== "undefined" &&
  (Capacitor.isNativePlatform() ||
    window.location.protocol === "capacitor:" ||
    window.location.protocol === "ionic:");

const isLocalHost =
  typeof window !== "undefined" &&
  !isCapacitorNative &&
  window.location.protocol === "http:" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

export const API_BASE_URL = (
  envBase ||
  (isCapacitorNative ? DEFAULT_PRODUCTION_API_URL : isLocalHost ? "http://127.0.0.1:8000" : "")
).replace(/\/+$/, "");
