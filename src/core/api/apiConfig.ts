import { Capacitor } from "@capacitor/core";

const DEFAULT_PRODUCTION_API_URL = "https://campus-secure.vercel.app";

const envBase = ((import.meta as any).env?.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/i, "");

const isNativeCapacitor =
  typeof window !== "undefined" &&
  (Capacitor.isNativePlatform() ||
    window.location.protocol === "capacitor:" ||
    window.location.protocol === "ionic:");

const isBrowserLocalHost =
  typeof window !== "undefined" &&
  !isNativeCapacitor &&
  window.location.protocol === "http:" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

export const API_BASE_URL = (
  envBase ||
  (isNativeCapacitor
    ? DEFAULT_PRODUCTION_API_URL
    : isBrowserLocalHost
      ? "http://127.0.0.1:8000"
      : "")
).replace(/\/+$/, "");
