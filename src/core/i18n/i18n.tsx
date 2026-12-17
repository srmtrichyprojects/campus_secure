import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type AppLanguage = "en" | "ta";

export const BILINGUAL_PORTAL_ROLES = new Set<string>(["security", "warden", "supervisor"]);
const STORAGE_KEY = "campus_secure_portal_language";

type LanguageContextValue = {
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  activeRole: string;
  isBilingualPortal: boolean;
  isTamil: boolean;
  tr: (en: string, ta: string) => string;
};

const LanguageContext = createContext<LanguageContextValue>({
  language: "en",
  setLanguage: () => {},
  activeRole: "",
  isBilingualPortal: false,
  isTamil: false,
  tr: (en: string) => en,
});

function readStoredLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "ta" ? "ta" : "en";
  } catch {
    return "en";
  }
}

export function LanguageProvider({
  activeRole,
  children,
}: {
  activeRole: string;
  children: ReactNode;
}) {
  const [language, setLanguageState] = useState<AppLanguage>(() => readStoredLanguage());

  const setLanguage = (lang: AppLanguage) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  };

  useEffect(() => {
    if (typeof document !== "undefined") {
      const bilingual = BILINGUAL_PORTAL_ROLES.has(activeRole);
      document.documentElement.lang = bilingual && language === "ta" ? "ta" : "en";
    }
  }, [activeRole, language]);

  const value = useMemo<LanguageContextValue>(() => {
    const isBilingualPortal = BILINGUAL_PORTAL_ROLES.has(activeRole);
    const isTamil = isBilingualPortal && language === "ta";
    return {
      language,
      setLanguage,
      activeRole,
      isBilingualPortal,
      isTamil,
      tr: (en: string, ta: string) => (isTamil ? ta : en),
    };
  }, [activeRole, language]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function translateNavLabel(isTamil: boolean, role: string, screen: string, fallback: string): string {
  if (!isTamil) return fallback;
  if (role === "security" || role === "warden") {
    switch (screen) {
      case "home":
        return "முகப்பு";
      case "scan":
        return "ஸ்கேன்";
      case "alerts":
        return "எச்சரிக்கை";
    }
  }
  if (role === "supervisor") {
    switch (screen) {
      case "home":
        return "முகப்பு";
      case "assignments":
        return "பாதுகாப்பு";
      case "scan":
        return "ஸ்கேன்";
      case "audit":
        return "பதிவுகள்";
      case "alerts":
        return "எச்சரிக்கை";
    }
  }
  return fallback;
}

export function translateRoleLabel(isTamil: boolean, role: string, fallback: string): string {
  if (!isTamil) return fallback;
  switch (role) {
    case "security":
      return "பாதுகாப்புப் பணியாளர்";
    case "warden":
      return "விடுதி காப்பாளர்";
    case "supervisor":
      return "வளாக மேற்பார்வையாளர்";
    default:
      return fallback;
  }
}

export function translateStatusText(isTamil: boolean, status: string): string {
  if (!isTamil) return status;
  switch (status) {
    case "Verified":
      return "சரிபார்க்கப்பட்டது";
    case "Authorised":
    case "Authorized":
      return "அங்கீகரிக்கப்பட்டது";
    case "Unauthorised":
    case "Unauthorized":
      return "அனுமதியற்றது";
    case "Pending Verification":
      return "சரிபார்ப்பு நிலுவையில்";
    case "Pending":
      return "நிலுவையில்";
    case "Pending Review":
    case "PENDING REVIEW":
      return "மதிப்பாய்வு நிலுவையில்";
    case "REPORTED":
      return "புகார் பதிவு செய்யப்பட்டது";
    case "UNDER INVESTIGATION":
      return "விசாரணையில் உள்ளது";
    case "INVESTIGATION COMPLETED":
    case "ESCALATED TO CSO":
      return "விசாரணை முடிந்தது";
    case "ACTION TAKEN":
      return "நடவடிக்கை எடுக்கப்பட்டது";
    case "CLOSED":
      return "மூடப்பட்டது";
    case "Revoked":
    case "REVOKED":
      return "ரத்து செய்யப்பட்டது";
    case "Allowed":
      return "அனுமதிக்கப்பட்டது";
    case "Denied":
      return "மறுக்கப்பட்டது";
    case "Flagged":
      return "குறியிடப்பட்டது";
    case "Active":
      return "செயலில்";
    case "Break":
      return "இடைவேளை";
    case "On duty":
      return "பணியில்";
    case "Live":
      return "நேரலை";
    case "Entry":
      return "நுழைவு";
    case "Exit":
      return "வெளியேற்றம்";
    case "Visitor":
      return "பார்வையாளர்";
    case "Visitors":
      return "பார்வையாளர்கள்";
    case "Unrecognized":
      return "அடையாளம் தெரியாதது";
    case "Permission unavailable":
      return "அனுமதி இல்லை";
    default:
      return status;
  }
}

export function translatePersonCategory(isTamil: boolean, category: string): string {
  if (!isTamil) return category;
  switch (category) {
    case "Student":
      return "மாணவர்";
    case "Staff":
      return "பணியாளர்";
    case "Visitor":
      return "பார்வையாளர்";
    case "Unauthorized person":
      return "அனுமதியற்ற நபர்";
    default:
      return category;
  }
}

export function translateEmploymentType(isTamil: boolean, val: string): string {
  if (!isTamil) return val;
  switch (val) {
    case "Full-time":
      return "முழு நேரம்";
    case "Contract":
      return "ஒப்பந்தம்";
    case "Relief security":
      return "மாற்று பாதுகாப்பு";
    default:
      return val;
  }
}

export function translateDesignation(isTamil: boolean, designation: string): string {
  if (!isTamil) return designation;
  switch (designation) {
    case "Security":
      return "பாதுகாப்பு";
    case "Campus Supervisor":
      return "வளாக மேற்பார்வையாளர்";
    case "Hostel Warden":
      return "விடுதி காப்பாளர்";
    default:
      return designation;
  }
}
