import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleUserRound,
  Clock3,
  DoorOpen,
  Download,
  Eye,
  FileClock,
  FileSpreadsheet,
  FileText,
  Filter,
  Flashlight,
  FlashlightOff,
  HeartHandshake,
  History,
  Home,
  IdCard,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Mic,
  MoreVertical,
  Pencil,
  PieChart,
  Plus,
  QrCode,
  RefreshCw,
  ScanFace,
  ScanLine,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  SwitchCamera,
  TicketCheck,
  Trash2,
  TrendingUp,
  Upload,
  UploadCloud,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { API_BASE_URL } from "@/core/api/apiConfig";
import { apiFetch } from "@/core/api/httpClient";
import { roleMeta } from "@/core/auth/roleMeta";
import { DEFAULT_INSTITUTION, getSessionInstitution, INSTITUTION_BLOCKS, institutionNameFromId, normalizeInstitutionName, type CampusLocationItem } from "@/core/config/institutions";
import { getPhotoDeviationClass, getPhotoDeviationLabel, resolvePhotoDeviationCategory } from "@/core/config/photoTheme";
import { useLanguage, translateStatusText } from "@/core/i18n/i18n";
import { evaluateBiometrics } from "@/core/platform/biometrics";
import {
  ensureCameraPermission,
  markCameraPermissionGranted,
  openFrontCameraStream,
  openRearCameraStream,
  releaseMediaStream,
  setStreamTorchEnabled,
} from "@/core/platform/cameraPermissions";
import { backendTimestampToLocal, nowLocalAuditTimestamps } from "@/core/utils/timeUtils";
import { buildAuthoritativeStudentMatch, FACE_MATCH_AUTH_THRESHOLD, FACE_MATCH_MIN_VERIFY_THRESHOLD, normalizeAccommodationType, studentMatches } from "@/core/utils/formatters";
import type { IdentityCase, LogRecord, LowMatchScanCandidate, Role, Screen, StudentMatch, VerificationMethod } from "@/core/types";
import { Button, Field, Status, TopBar, isValidPhoneNumber } from "@/core/ui/primitives";
import { DEFAULT_LOG_FIELD_VISIBILITY, type AuditLogItem, type LogFieldVisibility } from "@/features/admin/managerAdminComponents";
import { ActionReportModal, fetchReports, generateClientSubmissionId, submitSecurityReport, type SecurityReport } from "@/features/reports/reports";
import { CAMPUS_LOCATION_OPTIONS, ProofPhotoPicker, VoiceCommentField, VoiceNoteRecorder } from "@/features/voice/voiceToText";

const defaultCampusLocations = CAMPUS_LOCATION_OPTIONS;
import { formatRomanYearWithSuffix, formatScanDateTime, formatYearBatch, getStudentClass } from "@/features/access-logs/logHelpers";

export function extractCandidateScores(rawScores?: Record<string, unknown> | null): Record<string, number> | null {
  if (!rawScores) return null;
  const parsed: Record<string, number> = {};
  for (const [key, val] of Object.entries(rawScores)) {
    const num = Number(val);
    if (!Number.isNaN(num)) {
      parsed[key] = Math.round(num * 10) / 10;
    }
  }
  return Object.keys(parsed).length > 0 ? parsed : null;
}

export function isUnusableFaceCapture(data: any): boolean {
  return Boolean(
    data &&
      data.success === false &&
      data.is_live === false &&
      !data.liveness_details &&
      !data.matched_person,
  );
}

export function resolveVerifyFacePayload(
  data: any,
  fallbackPhoto: string | null,
): {
  match: StudentMatch | null;
  scores: Record<string, number> | null;
  lowMatch: LowMatchScanCandidate | null;
  logId?: string;
  snapshotUrl?: string;
} {
  const scores = extractCandidateScores(data?.candidate_scores);
  const simPct = Math.round(Math.max(0, Number(data?.similarity_score || 0)) * 100);
  const isAuth =
    Boolean(data?.is_recognized) &&
    Boolean(data?.matched_person) &&
    data?.verification_status === "Authorized" &&
    simPct >= FACE_MATCH_AUTH_THRESHOLD;

  if (isAuth) {
    const mp = data.matched_person;
    const reg = (mp.identifier || "").toUpperCase();
    const pname = (mp.name || "").toLowerCase();
    let student = studentMatches.find(
      s =>
        s.registerNumber.toUpperCase() === reg ||
        s.name.toLowerCase() === pname ||
        pname.startsWith(s.name.toLowerCase()) ||
        s.name.toLowerCase().startsWith(pname),
    );
    if (!student) {
      student = {
        initials:
          mp.initials ||
          (mp.name
            ? mp.name
                .split(" ")
                .map((w: string) => w[0])
                .join("")
                .slice(0, 2)
                .toUpperCase()
            : "ST"),
        name: mp.name,
        registerNumber: mp.identifier,
        dateOfBirth: "01 Jan 2004",
        department: mp.department,
        year: mp.year_roman || "II Year",
        batch: mp.batch || "2023–2028",
        institute: normalizeInstitutionName(mp.institution_name || institutionNameFromId(mp.institution_id)),
        similarity: simPct,
        accommodationType: (mp.residence_type === "PG"
          ? "PG"
          : mp.residence_type?.toLowerCase().includes("hostel")
          ? "Hosteller"
          : "Day Scholar") as any,
        hostelName: mp.hostel_name,
        roomNumber: mp.room_number,
        photo: mp.photo_url || fallbackPhoto || "",
      };
    }
    const match = buildAuthoritativeStudentMatch(student, mp, {
      similarity: simPct,
      photoOverride: fallbackPhoto || data.snapshot_url,
    });
    return {
      match,
      scores,
      lowMatch: null,
      logId: data.log_id || undefined,
      snapshotUrl: data.snapshot_url || undefined,
    };
  }

  const mp = data?.matched_person;
  const verificationRequired =
    Boolean(mp?.identifier) &&
    (data?.verification_status === "Flagged" ||
      (simPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
        simPct < FACE_MATCH_AUTH_THRESHOLD &&
        data?.verification_status !== "Unauthorized"));
  const lowMatch: LowMatchScanCandidate = {
    name: mp?.name || "",
    registerNumber: mp?.identifier || undefined,
    similarity: simPct,
    verificationRequired,
    photo: mp?.photo_url || undefined,
    department: mp?.department || undefined,
    institute: mp?.institution_name ? normalizeInstitutionName(mp.institution_name) : undefined,
  };
  return {
    match: null,
    scores,
    lowMatch,
    logId: data?.log_id || undefined,
    snapshotUrl: data?.snapshot_url || undefined,
  };
}

export function LevelOneScan({ go, completeScan, role, logs, institutionName }: { go: (screen: Screen) => void; completeScan: (capturedImage: string | null, matchResult?: StudentMatch | null, scores?: Record<string, number> | null, lowMatch?: LowMatchScanCandidate | null, backendLogId?: string, snapshotUrl?: string) => void; role: "security" | "warden" | "staff" | "supervisor" | "cso"; logs?: LogRecord[]; institutionName?: string }) {
  const { tr } = useLanguage();
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [torchOn, setTorchOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraSessionIdRef = useRef(0);
  const isInitializingCameraRef = useRef(false);
  const autoTorchOnStartRef = useRef(true);
  const useRearFlashCamera = role === "security" || role === "supervisor";
  const mirrorPreview = !useRearFlashCamera || cameraFacing === "user";

  const stopCameraSession = (updateState = true) => {
    cameraSessionIdRef.current += 1;
    isInitializingCameraRef.current = false;
    const activeStream = streamRef.current;
    streamRef.current = null;
    if (updateState) {
      setCameraActive(false);
      setTorchOn(false);
    }
    if (useRearFlashCamera) {
      void releaseMediaStream(activeStream, videoRef.current);
    } else {
      if (activeStream) {
        activeStream.getTracks().forEach((track) => track.stop());
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }
  };

  const handleToggleTorch = async () => {
    if (!useRearFlashCamera || cameraFacing !== "environment" || !cameraActive || !streamRef.current || scanning) {
      return;
    }
    const nextTorch = !torchOn;
    const applied = await setStreamTorchEnabled(streamRef.current, nextTorch);
    if (applied) {
      setTorchOn(nextTorch);
    } else {
      setTorchOn(false);
    }
  };

  const handleSwitchCamera = () => {
    if (!useRearFlashCamera || scanning) return;
    autoTorchOnStartRef.current = false;
    setCameraActive(false);
    setTorchOn(false);
    setCameraError(null);
    setCameraFacing((prev) => (prev === "environment" ? "user" : "environment"));
  };

  const [selectedHistoryRecord, setSelectedHistoryRecord] = useState<LogRecord | null>(null);
  const [unrecognizedHistory, setUnrecognizedHistory] = useState<LogRecord[]>(() => {
    const baseLogs = logs ?? [];
    return baseLogs.filter(r =>
      r.accessCategory === "Unauthorized" &&
      r.personType === "Unauthorised"
    );
  });

  useEffect(() => {
    let active = true;
    async function loadBackendHistory() {
      try {
        const resp = await fetch(`${API_BASE_URL}/api/v1/access-logs/unrecognized?limit=30`);
        if (resp.ok) {
          const data = await resp.json();
          if (active && Array.isArray(data) && data.length > 0) {
            const mapped: LogRecord[] = data.map((item: any) => {
              const { dateTime: dt, time: timePart } = backendTimestampToLocal(item.timestamp);
              return {
                initials: "EV",
                name: item.name && !/unrecogni[sz]ed|unknown/i.test(item.name) ? item.name : "External Visitor",
                id: item.identifier_value || "Not available",
                institution: normalizeInstitutionName(item.institution_name || item.institution || DEFAULT_INSTITUTION),
                department: item.department || "Not available",
                block: item.location_block || (role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate"),
                time: timePart,
                dateTime: dt,
                event: "Denied",
                tone: "red",
                personType: "Unauthorised",
                category: "Unauthorised visitor",
                accessCategory: "Unauthorized",
                logId: item.record_identifier,
                phoneNumber: item.phone_number,
                guard: item.guard_name || (role === "cso" ? roleMeta.cso.name : role === "supervisor" ? roleMeta.supervisor.name : "G. Selvam"),
                guardNumber: role === "cso" ? (roleMeta.cso.supervisorNumber || "CSO-0001") : role === "supervisor" ? (roleMeta.supervisor.supervisorNumber || "SUP-B-0004") : "GRD-B-0017",
                guardNotes: item.flag_reason || "Face scan unrecognized at security gate.",
                entries: 1,
                decision: "Denied",
                photo: item.snapshot_url || undefined,
              };
            });

            setUnrecognizedHistory(current => {
              const existingIds = new Set(mapped.map(m => m.logId));
              const extras = current.filter(c => c.logId && !existingIds.has(c.logId));
              return [...mapped, ...extras];
            });
          }
        }
      } catch (err) {
        console.warn("Could not load unrecognized history from backend:", err);
      }
    }
    loadBackendHistory();
    return () => { active = false; };
  }, [role]);

  const location = role === "warden"
    ? tr("Bharathi Hostel · SRM Institute of Science and Technology", "பாரதி விடுதி · SRM அறிவியல் மற்றும் தொழில்நுட்ப நிறுவனம்")
    : role === "staff"
    ? "Block A · SRM Institute of Science and Technology"
    : role === "cso"
    ? tr(
        `${normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION)} · Central Security Office`,
        `${normalizeInstitutionName(institutionName || DEFAULT_INSTITUTION)} · தலைமை பாதுகாப்பு அலுவலகம்`,
      )
    : role === "supervisor"
    ? tr("Main Campus · SRM Institute of Science and Technology", "முதன்மை வளாகம் · SRM அறிவியல் மற்றும் தொழில்நுட்ப நிறுவனம்")
    : tr("Main Gate · SRM Institute of Science and Technology", "முதன்மை வாயில் · SRM அறிவியல் மற்றும் தொழில்நுட்ப நிறுவனம்");

  useEffect(() => {
    let mounted = true;

    async function initCamera() {
      if (isInitializingCameraRef.current || streamRef.current) {
        return;
      }
      const sessionId = ++cameraSessionIdRef.current;
      isInitializingCameraRef.current = true;
      if (mounted) {
        setCameraError(null);
      }

      try {
        if (useRearFlashCamera) {
          const stream =
            cameraFacing === "environment"
              ? await openRearCameraStream(640, 800)
              : await openFrontCameraStream(640, 800);
          if (!mounted || sessionId !== cameraSessionIdRef.current) {
            void releaseMediaStream(stream);
            return;
          }

          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play().catch(() => {});
          }
          if (!mounted || sessionId !== cameraSessionIdRef.current) {
            streamRef.current = null;
            void releaseMediaStream(stream, videoRef.current);
            return;
          }

          setCameraActive(true);
          if (cameraFacing === "environment" && autoTorchOnStartRef.current) {
            autoTorchOnStartRef.current = false;
            void setStreamTorchEnabled(stream, true).then((torchEnabled) => {
              if (!mounted || sessionId !== cameraSessionIdRef.current) {
                if (torchEnabled) void setStreamTorchEnabled(stream, false);
                return;
              }
              setTorchOn(torchEnabled);
            });
          } else {
            setTorchOn(false);
          }
          return;
        }

        const granted = await ensureCameraPermission();
        if (!granted) {
          throw new Error("Camera access permission was denied or device is unavailable.");
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error("Camera access is not supported on this phone.");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 800 },
          },
          audio: false,
        });
        markCameraPermissionGranted();

        if (!mounted || sessionId !== cameraSessionIdRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().then(() => {
            if (mounted && sessionId === cameraSessionIdRef.current) setCameraActive(true);
          }).catch(() => {
            if (mounted && sessionId === cameraSessionIdRef.current) setCameraActive(true);
          });
        }
      } catch (err: any) {
        console.warn("Camera init error:", err);
        if (mounted && sessionId === cameraSessionIdRef.current) {
          setCameraActive(false);
          setTorchOn(false);
          setCameraError(err?.message || "Camera access permission was denied or device is unavailable.");
        }
      } finally {
        if (sessionId === cameraSessionIdRef.current) {
          isInitializingCameraRef.current = false;
        }
      }
    }

    void initCamera();

    const handleVisibilityChange = () => {
      if (!useRearFlashCamera) return;
      if (document.visibilityState === "hidden") {
        stopCameraSession(true);
      } else if (document.visibilityState === "visible" && mounted && !streamRef.current && !isInitializingCameraRef.current) {
        void initCamera();
      }
    };

    const handlePageHide = () => {
      if (useRearFlashCamera) {
        stopCameraSession(false);
      }
    };

    if (useRearFlashCamera) {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      window.addEventListener("pagehide", handlePageHide);
    }

    return () => {
      mounted = false;
      if (useRearFlashCamera) {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window.removeEventListener("pagehide", handlePageHide);
      }
      stopCameraSession(false);
    };
  }, [useRearFlashCamera, cameraFacing]);

  const triggerScan = async () => {
    if (scanning) return;
    setScanError(null);
    setScanning(true);

    let capturedDataUrl: string | null = null;
    let evalMatch: StudentMatch | null = null;
    let evalScores: Record<string, number> | null = null;
    let evalLowMatch: LowMatchScanCandidate | null = null;
    let evalLogId: string | undefined;
    let evalSnapshotUrl: string | undefined;

    if (videoRef.current && videoRef.current.videoWidth > 0) {
      try {
        const canvas = canvasRef.current || document.createElement("canvas");
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          if (mirrorPreview) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          capturedDataUrl = canvas.toDataURL("image/jpeg", 0.90);

          if (role === "security" || role === "warden" || role === "supervisor" || role === "cso") {
            try {
              const resp = await fetch(`${API_BASE_URL}/api/v1/ai/verify-face`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  image_base64: capturedDataUrl,
                  location_block: role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : role === "warden" ? "Bharathi Hostel" : "Gate 1 Main Entrance",
                  guard_name: role === "warden" ? roleMeta.warden.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? (roleMeta.supervisor.name || "Meera Nair") : "G. Selvam",
                }),
              });
              if (resp.ok) {
                const data = await resp.json();
                if (isUnusableFaceCapture(data)) {
                  setScanning(false);
                  setScanError(
                    data?.message ||
                      tr(
                        "Unable to capture a usable face. Ensure only one clear face is visible and try again.",
                        "பயனுள்ள முகப் படத்தைப் பிடிக்க முடியவில்லை. தெளிவான ஒரு முகம் மட்டும் தெரியும்படி மீண்டும் முயற்சிக்கவும்.",
                      ),
                  );
                  return;
                }
                const parsed = resolveVerifyFacePayload(data, capturedDataUrl);
                evalMatch = parsed.match;
                evalScores = parsed.scores;
                evalLowMatch = parsed.lowMatch;
                evalLogId = parsed.logId;
                evalSnapshotUrl = parsed.snapshotUrl;
              }
            } catch (err) {
              console.warn("Backend face verification unavailable, using client biometric model fallback", err);
            }
          }

          if (!evalScores && !evalLowMatch) {
            // Evaluate probe with the precise biometric model
            const evaluation = evaluateBiometrics(canvas);
            evalScores = evaluation.allScores;
            const confPct = Math.round(evaluation.confidence || 0);
            const matchedStudent =
              evaluation.isRecognized && evaluation.matchedName
                ? studentMatches.find(s => s.name === evaluation.matchedName)
                : undefined;
            if (matchedStudent && confPct >= FACE_MATCH_AUTH_THRESHOLD) {
              evalMatch = { ...matchedStudent, similarity: confPct };
            } else {
              evalLowMatch = {
                name: matchedStudent?.name || evaluation.matchedName || "",
                registerNumber: matchedStudent?.registerNumber || undefined,
                similarity: confPct,
                verificationRequired:
                  Boolean(matchedStudent?.registerNumber) &&
                  confPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
                  confPct < FACE_MATCH_AUTH_THRESHOLD,
              };
            }
          }
        }
      } catch (e) {
        console.error("Frame capture error:", e);
      }
    }

    if (!capturedDataUrl) {
      setScanning(false);
      setScanError(
        tr(
          "Live camera frame could not be captured. Enable camera access or upload a face photo below to scan.",
          "நேரலை கேமரா படம் பிடிக்க முடியவில்லை. கேமரா அனுமதியை இயக்கவும் அல்லது கீழே புகைப்படத்தைப் பதிவேற்றி ஸ்கேன் செய்யவும்.",
        ),
      );
      return;
    }

    window.setTimeout(() => {
      stopCameraSession(false);
      completeScan(capturedDataUrl, evalMatch, evalScores, evalLowMatch, evalLogId, evalSnapshotUrl);
    }, 1200);
  };

  const handleTestProfile = (profile: StudentMatch) => {
    if (scanning) return;
    setScanning(true);

    window.setTimeout(() => {
      stopCameraSession(false);
      completeScan(profile.photo ?? null, { ...profile, similarity: 98 }, {
        Sur: profile.name === "Sur" ? 98 : 22,
        Mon: profile.name === "Mon" ? 98 : 20,
        Mith: profile.name === "Mith" ? 98 : 24,
        Thiru: profile.name === "Thiru" ? 98 : 21,
      });
    }, 900);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanError(null);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const dataUrl = evt.target?.result as string;
      const img = new Image();
      img.onload = async () => {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        const ctx = c.getContext("2d");
        let match: StudentMatch | null = null;
        let scores: Record<string, number> | null = null;
        let lowMatch: LowMatchScanCandidate | null = null;
        let logId: string | undefined;
        let snapshotUrl: string | undefined;

        if (role === "security" || role === "warden" || role === "supervisor" || role === "cso") {
          try {
            const resp = await fetch(`${API_BASE_URL}/api/v1/ai/verify-face`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                image_base64: dataUrl,
                location_block: role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : role === "warden" ? "Bharathi Hostel" : "Gate 1 Main Entrance",
                guard_name: role === "warden" ? roleMeta.warden.name : role === "cso" ? roleMeta.cso.name : role === "supervisor" ? (roleMeta.supervisor.name || "Meera Nair") : "G. Selvam",
              }),
            });
            if (resp.ok) {
              const data = await resp.json();
              if (isUnusableFaceCapture(data)) {
                setScanning(false);
                setScanError(
                  data?.message ||
                    tr(
                      "Unable to capture a usable face. Ensure only one clear face is visible and try again.",
                      "பயனுள்ள முகப் படத்தைப் பிடிக்க முடியவில்லை. தெளிவான ஒரு முகம் மட்டும் தெரியும்படி மீண்டும் முயற்சிக்கவும்.",
                    ),
                );
                return;
              }
              const parsed = resolveVerifyFacePayload(data, dataUrl);
              match = parsed.match;
              scores = parsed.scores;
              lowMatch = parsed.lowMatch;
              logId = parsed.logId;
              snapshotUrl = parsed.snapshotUrl;
            }
          } catch (err) {
            console.warn("Backend face verification unavailable for upload, using fallback", err);
          }
        }

        if (!scores && !lowMatch && ctx) {
          ctx.drawImage(img, 0, 0);
          const evaluation = evaluateBiometrics(c);
          scores = evaluation.allScores;
          const confPct = Math.round(evaluation.confidence || 0);
          const found =
            evaluation.isRecognized && evaluation.matchedName
              ? studentMatches.find(s => s.name === evaluation.matchedName)
              : undefined;
          if (found && confPct >= FACE_MATCH_AUTH_THRESHOLD) {
            match = { ...found, similarity: confPct };
          } else {
            lowMatch = {
              name: found?.name || evaluation.matchedName || "",
              registerNumber: found?.registerNumber || undefined,
              similarity: confPct,
              verificationRequired:
                Boolean(found?.registerNumber) &&
                confPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
                confPct < FACE_MATCH_AUTH_THRESHOLD,
            };
          }
        }

        setScanning(true);

        window.setTimeout(() => {
          stopCameraSession(false);
          completeScan(dataUrl, match ?? null, scores, lowMatch, logId, snapshotUrl);
        }, 900);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  if (selectedHistoryRecord) {
    const knownInstitution = !["Not identified", "Not available"].includes(selectedHistoryRecord.institution);
    return <>
      <TopBar title={tr("Alert details", "எச்சரிக்கை விவரங்கள்")} back={() => setSelectedHistoryRecord(null)} />
      <div className="page-content">
        <section className="alert-record-head">
          <div className="alert-symbol"><ShieldAlert size={20} /></div>
          <div><h1>{selectedHistoryRecord.name}</h1></div>
          <Status tone="red">{tr("Unrecognized", "அடையாளம் தெரியாதது")}</Status>
        </section>
        {selectedHistoryRecord.photo && (
          <section className="info-card alert-intruder-card">
            <div className="card-kicker"><Camera size={15} />{tr("CAPTURED INTRUDER PHOTOGRAPH", "பதிவு செய்யப்பட்ட நபரின் புகைப்படம்")}</div>
            <div className="alert-intruder-detail-preview">
              <img src={selectedHistoryRecord.photo} alt="Captured Intruder" className="alert-detail-photo photo-ring-unauthorised" />
              <div className="alert-detail-photo-meta">
                <Status tone="red">{tr("LIVE CAMERA CAPTURE", "நேரலை கேமரா பதிவு")}</Status>
                <p>{tr(`Captured during facial scan at ${selectedHistoryRecord.block}`, `${selectedHistoryRecord.block} பகுதியில் முக ஸ்கேன் போது எடுக்கப்பட்டது`)}</p>
              </div>
            </div>
          </section>
        )}
      </div>
    </>;
  }

  return <>
    <TopBar title={tr("Face verification", "முகச் சரிபார்ப்பு")} subtitle={location} back={() => {
      stopCameraSession(false);
      go("home");
    }} />
    <div className="camera-view">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="camera-video"
        style={mirrorPreview ? undefined : { transform: "none" }}
      />
      <canvas ref={canvasRef} style={{ display: "none" }} />
      <div className="camera-noise" />
      <div className={`face-guide ${scanning ? "scanning" : ""}`}>
        <i /><i /><i /><i />
        {scanning ? <div className="scanner-laser" /> : <ScanFace size={64} />}
      </div>
      {cameraError && (
        <div className="camera-error-message">
          <AlertTriangle size={20} className="mx-auto mb-1" />
          <strong>{tr("Camera Unavailable", "கேமரா கிடைக்கவில்லை")}</strong>
          <p className="mt-1">{cameraError}</p>
        </div>
      )}
      <div className="scan-message">
        <strong>{scanning ? tr("Extracting biometric facial features…", "முக பயோமெட்ரிக் விவரங்கள் பெறப்படுகின்றன…") : cameraActive ? tr("Position face inside the frame", "முகத்தை சட்டத்திற்குள் வைக்கவும்") : tr("Initializing camera…", "கேமரா தொடங்கப்படுகிறது…")}</strong>
        {scanning ? <span>{tr("Evaluating against enrolled facial profiles…", "பதிவுசெய்யப்பட்ட முகப் பதிவுகளுடன் ஒப்பிடப்படுகிறது…")}</span> : <span>{tr("Keep face centered · Hold steady", "முகத்தை நடுவில் அசையாமல் வைக்கவும்")}</span>}
      </div>
      <Status tone={scanning ? "blue" : cameraActive ? "green" : "amber"}>
        {scanning ? tr("Scanning", "ஸ்கேன் ஆகிறது") : cameraActive ? tr("Live Camera", "நேரலை கேமரா") : tr("Starting camera", "கேமரா தொடக்கம்")}
      </Status>
      {useRearFlashCamera && (
        <div className="camera-floating-controls">
          <button
            type="button"
            className={`camera-control-btn ${torchOn && cameraFacing === "environment" ? "torch-on" : ""}`}
            onClick={() => {
              void handleToggleTorch();
            }}
            disabled={scanning || cameraFacing !== "environment" || !cameraActive}
            aria-label={
              torchOn && cameraFacing === "environment"
                ? tr("Turn off flashlight", "ஃப்ளாஷ்லைட்டை அணைக்கவும்")
                : tr("Turn on flashlight", "ஃப்ளாஷ்லைட்டை இயக்கவும்")
            }
            title={
              cameraFacing !== "environment"
                ? tr("Flashlight is only available with rear camera", "பின்பக்க கேமராவில் மட்டுமே ஃப்ளாஷ்லைட் கிடைக்கும்")
                : torchOn
                ? tr("Flashlight ON", "ஃப்ளாஷ்லைட் இயக்கப்பட்டது")
                : tr("Flashlight OFF", "ஃப்ளாஷ்லைட் அணைக்கப்பட்டது")
            }
          >
            {torchOn && cameraFacing === "environment" ? <Flashlight size={18} /> : <FlashlightOff size={18} />}
          </button>
          <button
            type="button"
            className="camera-control-btn"
            onClick={handleSwitchCamera}
            disabled={scanning}
            aria-label={
              cameraFacing === "environment"
                ? tr("Switch to front camera", "முன்பக்க கேமராவிற்கு மாற்றவும்")
                : tr("Switch to back camera", "பின்பக்க கேமராவிற்கு மாற்றவும்")
            }
            title={
              cameraFacing === "environment"
                ? tr("Switch to front camera", "முன்பக்க கேமராவிற்கு மாற்றவும்")
                : tr("Switch to back camera", "பின்பக்க கேமராவிற்கு மாற்றவும்")
            }
          >
            <SwitchCamera size={18} />
          </button>
        </div>
      )}
    </div>
    <div className="scan-panel">
      <span className="overline">{tr("BIOMETRIC FACE SCAN", "பயோமெட்ரிக் முக ஸ்கேன்")}</span>
      <Button onClick={triggerScan} disabled={scanning} icon={<ScanFace size={18} />}>
        {scanning ? tr("Analyzing face biometrics…", "முக பயோமெட்ரிக் ஆய்வு செய்யப்படுகிறது…") : tr("Scan face with live camera", "நேரலை கேமராவில் முகத்தை ஸ்கேன் செய்")}
      </Button>
      {scanError && (
        <div className="report-error-banner" role="alert" style={{ marginTop: 10 }}>
          <AlertTriangle size={15} />
          <span>{scanError}</span>
        </div>
      )}

      <section className="scan-history-section">
        <div className="scan-history-head">
          <h3>{tr("Recent Scan History", "சமீபத்திய ஸ்கேன் வரலாறு")}</h3>
          <p className="scan-history-subtitle">{tr("Showing only unrecognized faces", "அடையாளம் காணப்படாத முகங்கள் மட்டும்")}</p>
        </div>
        <div className="scan-history-list">
          {unrecognizedHistory.length === 0 ? (
            <div className="empty-state scan-history-empty">
              <ShieldAlert size={26} />
              <strong>{tr("No unrecognized face scans", "அடையாளம் காணப்படாத முக ஸ்கேன்கள் இல்லை")}</strong>
              <span>{tr("Scanned unrecognized faces will appear here.", "அடையாளம் காணப்படாத முகங்கள் இங்கே தோன்றும்.")}</span>
            </div>
          ) : (
            unrecognizedHistory.map((item) => (
              <article
                key={item.logId || `${item.dateTime}-${item.time}`}
                className="scan-history-card"
                onClick={() => setSelectedHistoryRecord(item)}
              >
                <div className="scan-history-photo-col">
                  {item.photo ? (
                    <img
                      src={item.photo}
                      alt="Unrecognized person"
                      className="scan-history-photo photo-ring-unauthorised"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                        const parent = e.currentTarget.parentElement;
                        if (parent) parent.classList.add("fallback-mode");
                      }}
                    />
                  ) : (
                    <div className="scan-history-photo-fallback">
                      <ScanFace size={24} />
                    </div>
                  )}
                </div>
                <div className="scan-history-card-body">
                  <h4>{item.name}</h4>
                  <div className="scan-history-location">
                    <MapPin size={12} />
                    <span>{item.block} — {normalizeInstitutionName(item.institution || DEFAULT_INSTITUTION)}</span>
                  </div>
                  <div className="scan-history-time">
                    <span>{formatScanDateTime(item.dateTime)}</span>
                  </div>
                  <div className="scan-history-status-row">
                    <Status tone="red">{tr("Unrecognized", "அடையாளம் தெரியாதது")}</Status>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  </>;
}

export function buildActionReportAuditLog(report: SecurityReport, role: "cso" | "supervisor"): AuditLogItem {
  const { timestamp, dateTime } = nowLocalAuditTimestamps();
  const actionText = report.cso_comments || report.supervisor_comments || "Action recorded";
  const editorName = role === "cso" ? (report.cso_name || roleMeta.cso.name) : (report.supervisor_name || roleMeta.supervisor.name);
  return {
    id: `AUD-ACT-${Date.now()}`,
    timestamp,
    dateTime,
    editedBy: editorName,
    editorRole: role === "cso" ? "CSO" : "Campus Supervisor",
    action: "Action Report Submitted",
    institution: DEFAULT_INSTITUTION,
    block: report.location_block || "Main Campus",
    actionDetails: `${report.report_id} · ${report.person_name}${report.register_number ? ` (${report.register_number})` : ""}`,
    comments: actionText,
    changes: [
      { field: "Status", oldVal: "Pending", newVal: report.status },
      { field: "Action Taken", oldVal: "—", newVal: actionText },
    ],
  };
}

export function SecurityActionConfirmDialog({
  open,
  title,
  message,
  summaryTitle,
  summaryDetail,
  confirmLabel,
  busy = false,
  errorText = "",
  onReauthenticate,
  locationOptions,
  locationValue = "",
  onChangeLocation,
  showVoiceComment = false,
  commentValue = "",
  onChangeComment,
  commentPlaceholder,
  showVoiceNote = false,
  voiceNote = null,
  onChangeVoiceNote,
  showProofPhoto = false,
  proofPhoto = null,
  onChangeProofPhoto,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  summaryTitle: string;
  summaryDetail?: string;
  confirmLabel: string;
  busy?: boolean;
  errorText?: string;
  onReauthenticate?: () => void;
  locationOptions?: string[];
  locationValue?: string;
  onChangeLocation?: (next: string) => void;
  showVoiceComment?: boolean;
  commentValue?: string;
  onChangeComment?: (next: string) => void;
  commentPlaceholder?: string;
  showVoiceNote?: boolean;
  voiceNote?: string | null;
  onChangeVoiceNote?: (next: string | null) => void;
  showProofPhoto?: boolean;
  proofPhoto?: string | null;
  onChangeProofPhoto?: (next: string | null) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { tr } = useLanguage();
  if (!open) return null;
  const resolvedLocations = locationOptions && locationOptions.length > 0
    ? Array.from(new Set([locationValue, ...locationOptions].filter(Boolean)))
    : [];
  return (
    <div className="dialog-backdrop" role="presentation" onClick={() => { if (!busy) onCancel(); }}>
      <section
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-confirm-dialog-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="dialog-icon danger"><ShieldAlert size={22} /></div>
        <h2 id="security-confirm-dialog-title">{title}</h2>
        <p>{message}</p>
        {summaryTitle && (
          <div className="dialog-summary">
            <strong>{summaryTitle}</strong>
            {summaryDetail && <span>{summaryDetail}</span>}
          </div>
        )}
        {resolvedLocations.length > 0 && onChangeLocation && (
          <label className="field" style={{ textAlign: "left", marginTop: 10 }}>
            <span>{tr("Location", "இடம்")}</span>
            <select
              value={locationValue}
              onChange={(e) => onChangeLocation(e.target.value)}
              disabled={busy}
            >
              {resolvedLocations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </label>
        )}
        {showVoiceComment && onChangeComment && (
          <label className="field" style={{ textAlign: "left", marginTop: 10 }}>
            <span>{tr("Voice / Text Comment", "குரல் / உரை கருத்து")}</span>
            <VoiceCommentField
              fieldId="security-confirm-voice-comment"
              value={commentValue}
              onChangeValue={onChangeComment}
              rows={3}
              placeholder={commentPlaceholder || tr("Speak or type security observation (English or தமிழ்)...", "பாதுகாப்புக் கருத்தைப் பேசவும் அல்லது தட்டச்சு செய்யவும்...")}
            />
          </label>
        )}
        {showVoiceNote && onChangeVoiceNote && (
          <VoiceNoteRecorder
            value={voiceNote}
            onChangeValue={onChangeVoiceNote}
            disabled={busy}
          />
        )}
        {showProofPhoto && onChangeProofPhoto && (
          <ProofPhotoPicker photo={proofPhoto} onChangePhoto={onChangeProofPhoto} />
        )}
        {errorText && (
          <div className="report-error-banner" role="alert" style={{ marginTop: 12, textAlign: "left" }}>
            <AlertTriangle size={15} />
            <div style={{ flex: 1 }}>
              <span>{errorText}</span>
              {onReauthenticate && (
                <div style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="voice-note-mini-btn danger"
                    onClick={onReauthenticate}
                  >
                    {tr("Sign in again", "மீண்டும் உள்நுழையவும்")}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        <div className="dialog-actions">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {tr("Cancel", "ரத்து செய்")}
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={busy}>
            {busy ? tr("Submitting...", "சமர்ப்பிக்கிறது...") : confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  );
}

export function MisbehaveForwardedView({
  report,
  go,
  role = "security",
}: {
  report: SecurityReport;
  go: (screen: Screen) => void;
  role?: "security" | "warden" | "staff" | "supervisor" | "cso";
}) {
  const { tr } = useLanguage();
  const isCso = role === "cso";
  const isSupervisor = role === "supervisor";
  const actionSummary = report.cso_comments || report.supervisor_comments || report.security_comments;
  return (
    <div className="success-page">
      <div className="progress-line" style={{ width: "100%", maxWidth: 260, margin: "0 auto 22px" }}>
        <span className="done"><Check size={12} /></span>
        <i className="done" />
        <span className="done"><Check size={12} /></span>
        <i className="done" />
        <span className="active">3</span>
      </div>
      <div className="success-symbol warning-symbol">
        <ShieldAlert size={38} />
      </div>
      <Status tone={isCso ? "green" : "amber"}>
        {isCso
          ? tr("ACTION RECORDED", "நடவடிக்கை பதிவு செய்யப்பட்டது")
          : isSupervisor
          ? tr("CSO & MANAGER NOTIFIED", "CSO & மேலாளருக்குத் தெரிவிக்கப்பட்டது")
          : tr("CSO, MANAGER & SUPERVISOR NOTIFIED", "CSO, மேலாளர் & மேற்பார்வையாளருக்குத் தெரிவிக்கப்பட்டது")}
      </Status>
      <h1>
        {isCso
          ? tr("Misbehaviour action recorded", "தவறான நடத்தை நடவடிக்கை பதிவு செய்யப்பட்டது")
          : tr("Misbehaviour report forwarded", "தவறான நடத்தை புகார் அனுப்பப்பட்டது")}
      </h1>
      <p>
        {isCso
          ? tr(
              "The misbehaviour action has been recorded and saved to the system records.",
              "தவறான நடத்தை நடவடிக்கை கணினி பதிவுகளில் சேமிக்கப்பட்டது.",
            )
          : isSupervisor
          ? tr(
              "The misbehaviour report has been recorded and forwarded to the CSO and Manager.",
              "தவறான நடத்தை புகார் CSO மற்றும் மேலாளருக்கு அனுப்பப்பட்டது.",
            )
          : tr(
              "The misbehaviour report has been forwarded to the CSO, Manager, and Campus Supervisor.",
              "தவறான நடத்தை புகார் CSO, மேலாளர் மற்றும் வளாக மேற்பார்வையாளர் ஆகியோருக்கு அனுப்பப்பட்டது.",
            )}
      </p>
      <section className="success-receipt">
        <div><span>{tr("Report ID", "புகார் எண்")}</span><strong>{report.report_id}</strong></div>
        <div><span>{tr("Person", "நபர்")}</span><strong>{report.person_name}</strong></div>
        {report.register_number ? (
          <div><span>{tr("Register Number", "பதிவு எண்")}</span><strong>{report.register_number}</strong></div>
        ) : report.mobile_number ? (
          <div><span>{tr("Mobile Number", "கைபேசி எண்")}</span><strong>{report.mobile_number}</strong></div>
        ) : null}
        {actionSummary && (
          <div>
            <span>{isCso ? tr("Action Taken", "எடுக்கப்பட்ட நடவடிக்கை") : tr("Remarks", "குறிப்பு")}</span>
            <strong>{actionSummary}</strong>
          </div>
        )}
        <div>
          <span>{isCso ? tr("Status", "நிலை") : tr("Forwarded to", "அனுப்பப்பட்டவர்கள்")}</span>
          <strong>
            {isCso
              ? report.status || "ACTION TAKEN"
              : isSupervisor
              ? tr("CSO & Manager", "CSO & மேலாளர்")
              : tr("CSO, Manager & Supervisor", "CSO, மேலாளர் & மேற்பார்வையாளர்")}
          </strong>
        </div>
      </section>
      {report.voice_note && (
        <div className="misbehave-receipt-audio">
          <span>{tr("Shared Voice Note", "பகிரப்பட்ட குரல் குறிப்பு")}</span>
          <audio controls preload="metadata" src={report.voice_note} className="voice-note-audio-player" />
        </div>
      )}
      <Button onClick={() => go("scan")} icon={<ScanFace size={17} />}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button>
      <Button variant="secondary" onClick={() => go("home")}>{tr("Return to dashboard", "முகப்புக்குத் திரும்பு")}</Button>
    </div>
  );
}


export function IdentityResult({ go, identityCase, verificationMethod, student, role, capturedPhoto, fieldVisibility = DEFAULT_LOG_FIELD_VISIBILITY, onAddAuditLog, onSessionExpired }: { go: (screen: Screen) => void; identityCase: IdentityCase; verificationMethod: VerificationMethod; student: StudentMatch; role: "security" | "warden" | "staff" | "supervisor" | "cso"; capturedPhoto?: string | null; fieldVisibility?: LogFieldVisibility; onAddAuditLog?: (log: AuditLogItem) => void; onSessionExpired?: () => void }) {
  const { tr } = useLanguage();
  const staff = identityCase === "staff";
  const registerVerified = verificationMethod === "register";

  const [dbStudent, setDbStudent] = useState<Partial<StudentMatch> | null>(null);
  const [isRestricting, setIsRestricting] = useState(false);
  const [restrictResult, setRestrictResult] = useState<SecurityReport | null>(null);
  const [restrictError, setRestrictError] = useState("");
  const [restrictAuthExpired, setRestrictAuthExpired] = useState(false);
  const [restrictSubmissionId] = useState(generateClientSubmissionId);
  const [confirmMisbehaveOpen, setConfirmMisbehaveOpen] = useState(false);
  const [misbehaveLocation, setMisbehaveLocation] = useState(role === "warden" ? "Bharathi Hostel" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate");
  const [misbehaveComment, setMisbehaveComment] = useState("");
  const [misbehaveVoiceNote, setMisbehaveVoiceNote] = useState<string | null>(null);
  const [misbehaveProofPhoto, setMisbehaveProofPhoto] = useState<string | null>(null);
  const [actionReportOpen, setActionReportOpen] = useState(false);

  useEffect(() => {
    if (student?.registerNumber) {
      let isMounted = true;
      apiFetch(`/api/v1/students/by-register/${encodeURIComponent(student.registerNumber)}`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data && isMounted) {
            const nextAccomm = normalizeAccommodationType(data.residence_type, student.accommodationType);
            const nextTransport =
              nextAccomm !== "Day Scholar"
                ? undefined
                : (data.transportation_type as StudentMatch["transportationType"]) ||
                  (data.vehicle_number ? "Own Vehicle" : data.bus_route || data.bus_boarding_point ? "College Bus" : undefined);
            setDbStudent({
              name: data.name,
              department: data.department,
              year: data.year_roman,
              batch: data.batch,
              accommodationType: nextAccomm,
              hostelName: nextAccomm === "Hosteller" ? (data.hostel_name || undefined) : undefined,
              roomNumber: nextAccomm === "Hosteller" ? (data.room_number || undefined) : undefined,
              boardingPoint: nextAccomm === "Day Scholar" ? (data.bus_boarding_point || undefined) : undefined,
              routeNumber: nextAccomm === "Day Scholar" ? (data.bus_route || undefined) : undefined,
              dateOfBirth: data.date_of_birth ?? undefined,
              transportationType: nextTransport,
              transport: nextTransport === "College Bus" || nextTransport === "Own Vehicle" ? nextTransport : undefined,
              vehicleNumber: nextAccomm === "Day Scholar" ? (data.vehicle_number || undefined) : undefined,
              phoneNumber: data.phone_number ?? undefined,
              contactNumber: data.contact_number ?? undefined,
              residentialAddress: nextAccomm === "Day Scholar" ? (data.residential_address || undefined) : undefined,
              residentialLocation: nextAccomm === "Day Scholar" ? (data.residential_address || data.local_address || undefined) : undefined,
              localAddress: data.local_address ?? undefined,
              permanentAddress: data.permanent_address ?? undefined,
              section: (data as any).section,
              classCode: (data as any).class_code,
            });
          }
        })
        .catch(() => {});
      return () => { isMounted = false; };
    }
  }, [student?.registerNumber]);

  const activeStudent = {
    ...student,
    ...(dbStudent || {}),
  };

  const staffMember = {
    name: activeStudent.name || "Staff Member",
    employeeId: activeStudent.registerNumber || "—",
    designation: "Staff",
    department: activeStudent.department || "—",
    institute: activeStudent.institute || DEFAULT_INSTITUTION,
  };
  const personName = staff ? staffMember.name : activeStudent.name;
  const institute = staff ? staffMember.institute : activeStudent.institute;
  const isTrichySRM = institute.toLowerCase().includes("trichy");
  const location = role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : "Main Gate";

  const { displayYear, displayBatch } = formatYearBatch(activeStudent.year, activeStudent.batch);
  const profileYear = formatRomanYearWithSuffix(activeStudent.year);
  const studentClass = getStudentClass(activeStudent);
  const modeOfTransport = activeStudent.transportationType || activeStudent.transport;
  const isOwnVehicle = modeOfTransport === "Own Vehicle";
  const studentLocation = activeStudent.residentialAddress || activeStudent.residentialLocation || activeStudent.location || activeStudent.areaOfResidence || (isTrichySRM ? "Thillai Nagar, Trichy" : "Ramapuram, Chennai");
  const photoCategory = staff
    ? "neutral"
    : resolvePhotoDeviationCategory({
        accommodationType: activeStudent.accommodationType,
        transportationType: modeOfTransport,
        routeNumber: activeStudent.routeNumber,
      });
  const photoRingClass = staff
    ? "staff-photo"
    : getPhotoDeviationClass({
        accommodationType: activeStudent.accommodationType,
        transportationType: modeOfTransport,
        routeNumber: activeStudent.routeNumber,
      });
  const photoCategoryLabel = getPhotoDeviationLabel(photoCategory);

  if (restrictResult) {
    return <MisbehaveForwardedView report={restrictResult} go={go} role={role} />;
  }

  return <>
    <TopBar
      title={tr("Identity verified", "அடையாளம் சரிபார்க்கப்பட்டது")}
      subtitle={(role === "security" || role === "cso") ? tr("Authorised - Access Granted", "அனுமதிக்கப்பட்டது - நுழைவு அனுமதி") : role === "warden" ? tr("Entry permitted", "நுழைவு அனுமதிக்கப்பட்டது") : tr("Review before confirming", "உறுதிப்படுத்தும் முன் சரிபார்க்கவும்")}
      back={() => go(registerVerified ? "unrecognized" : "scan")}
    />
    <div className="page-content">
      <div className="progress-line"><span className="done"><Check size={12} /></span><i className="done" /><span className="active">2</span><i /><span>3</span></div>
      <section className="identity-hero">
        <div className={`captured-photo ${photoRingClass}`}>
          {(capturedPhoto && (verificationMethod === "register" || role === "security" || role === "warden" || role === "supervisor" || role === "cso")) || activeStudent.photo ? (
            <img src={(capturedPhoto && (verificationMethod === "register" || role === "security" || role === "warden" || role === "supervisor" || role === "cso")) ? capturedPhoto : activeStudent.photo} alt={personName} className="captured-real-photo" />
          ) : (
            <CircleUserRound size={48} />
          )}
          <span>{tr("Captured at", "எடுக்கப்பட்ட நேரம்")} {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
        {photoCategoryLabel && (
          <div className={`photo-deviation-pill ${photoCategory}`}>
            {tr(photoCategoryLabel, photoCategoryLabel)}
          </div>
        )}
        <div className="verified-badge match-authorised-green">
          <ShieldCheck size={14} />
          {registerVerified
            ? tr("Authorised (Verified via Register No)", "அங்கீகரிக்கப்பட்டது (பதிவு எண் மூலம் சரிபார்க்கப்பட்டது)")
            : `${tr("Face Matched", "முகப் பொருத்தம்")} ${activeStudent.similarity}% · ${tr("Authorised", "அங்கீகரிக்கப்பட்டது")}`}
        </div>
        <h1>{personName}</h1>
        {staff ? (
          <p>{tr("Staff", "பணியாளர்")} · <span className={`inst-pill ${isTrichySRM ? "pill-trichy" : "pill-easwari"}`}>{institute}</span></p>
        ) : (
          <>
            <p>{tr("Student", "மாணவர்")} · {displayYear} · {tr("Batch", "தொகுதி")} {displayBatch}</p>
            <p><span className={`inst-pill ${isTrichySRM ? "pill-trichy" : "pill-easwari"}`}>{institute}</span></p>
          </>
        )}
      </section>
      <section className="info-card">
        <div className="card-kicker">
          <img src="/srm-logo.png" alt="" className="kicker-emblem" />
          <IdCard size={15} />
          {institute.toUpperCase()} · {tr("VERIFIED PROFILE", "சரிபார்க்கப்பட்ட சுயவிவரம்")}
        </div>
        {staff ? (
          <dl>
            <div><dt>{tr("Name", "பெயர்")}</dt><dd>{staffMember.name}</dd></div>
            <div><dt>{tr("Employee ID", "பணியாளர் எண்")}</dt><dd>{staffMember.employeeId}</dd></div>
            <div><dt>{tr("Designation", "பதவி")}</dt><dd>{staffMember.designation}</dd></div>
            <div><dt>{tr("Department", "துறை")}</dt><dd>{staffMember.department}</dd></div>
            <div><dt>{tr("Institute", "நிறுவனம்")}</dt><dd>{staffMember.institute}</dd></div>
          </dl>
        ) : (
          <dl>
            {fieldVisibility.name && <div><dt>{tr("Name", "பெயர்")}</dt><dd>{activeStudent.name}</dd></div>}
            {fieldVisibility.registerNumber && <div><dt>{tr("Register Number", "பதிவு எண்")}</dt><dd>{activeStudent.registerNumber}</dd></div>}
            {fieldVisibility.class && <div><dt>{tr("Class", "வகுப்பு")}</dt><dd>{studentClass}</dd></div>}
            {fieldVisibility.department && (
              role === "security" || role === "supervisor" || role === "cso" ? (
                <div><dt>{tr("Year & Department", "ஆண்டு & துறை")}</dt><dd>{profileYear} · {activeStudent.department}</dd></div>
              ) : (
                <>
                  <div><dt>{tr("Department", "துறை")}</dt><dd>{activeStudent.department}</dd></div>
                  {fieldVisibility.year && <div><dt>{tr("Year", "ஆண்டு")}</dt><dd>{displayYear}</dd></div>}
                </>
              )
            )}
            {fieldVisibility.batch && <div><dt>{tr("Batch", "தொகுதி")}</dt><dd>{displayBatch}</dd></div>}
            {fieldVisibility.institute && <div><dt>{tr("Institute", "நிறுவனம்")}</dt><dd>{activeStudent.institute}</dd></div>}
            {fieldVisibility.accommodationType && <div><dt>{tr("Accommodation Type", "தங்குமிட வகை")}</dt><dd>{activeStudent.accommodationType}</dd></div>}
            {activeStudent.accommodationType === "Hosteller" && (
              <>
                {fieldVisibility.hostelName && <div><dt>{tr("Hostel Name", "விடுதி பெயர்")}</dt><dd>{activeStudent.hostelName}</dd></div>}
                {fieldVisibility.roomNumber && <div><dt>{tr("Room Number", "அறை எண்")}</dt><dd>{activeStudent.roomNumber}</dd></div>}
                {fieldVisibility.location && activeStudent.residentialAddress && <div><dt>{tr("Residential Address", "குடியிருப்பு முகவரி")}</dt><dd>{activeStudent.residentialAddress}</dd></div>}
              </>
            )}
            {(activeStudent.accommodationType === "Day Scholar" || isOwnVehicle) && (
              <>
                {fieldVisibility.transportationType && <div><dt>{tr("Mode of Transport", "போக்குவரத்து வகை")}</dt><dd>{modeOfTransport || (isOwnVehicle ? "Own Vehicle" : "Transport")}</dd></div>}
                {isOwnVehicle ? (
                  <>
                    {fieldVisibility.location && <div><dt>{tr("Residential Address", "குடியிருப்பு முகவரி")}</dt><dd>{studentLocation}</dd></div>}
                  </>
                ) : (
                  <>
                    {fieldVisibility.location && activeStudent.residentialAddress && <div><dt>{tr("Residential Address", "குடியிருப்பு முகவரி")}</dt><dd>{studentLocation}</dd></div>}
                    {fieldVisibility.boardingPoint && <div><dt>{tr("Boarding Point", "ஏறும் இடம்")}</dt><dd>{activeStudent.boardingPoint ?? "N/A"}</dd></div>}
                    {fieldVisibility.routeNumber && <div><dt>{tr("Route Number", "வழி எண்")}</dt><dd>{activeStudent.routeNumber ?? "N/A"}</dd></div>}
                  </>
                )}
              </>
            )}
          </dl>
        )}
      </section>
      {role !== "security" && role !== "cso" && (
        isTrichySRM ? (
          <section className="access-card allowed">
            <div><ShieldCheck size={21} /></div>
            <div>
              <span>{role === "warden" ? tr("RESIDENT IDENTITY", "தங்கும் மாணவர் அடையாளம்") : tr("CAMPUS IDENTITY", "வளாக அடையாளம்")}</span>
              <strong>{tr("Internal person recognized", "நிறுவன நபர் அடையாளம் காணப்பட்டார்")}</strong>
              <p>{tr(`Official student of ${institute}. Entry permitted at ${location}.`, `${institute} மாணவர். ${location} வழியாக நுழைவு அனுமதிக்கப்பட்டது.`)}</p>
            </div>
          </section>
        ) : (
          <section className="access-card allowed external-campus-card">
            <div><Building2 size={21} /></div>
            <div>
              <span>{tr("EXTERNAL SRM CAMPUS PERSON", "வெளி எஸ்.ஆர்.எம் வளாக நபர்")}</span>
              <strong>{institute}</strong>
              <p>{tr(`Enrolled student from sister institution. Inter-campus visitor access recorded for ${location}.`, `சகோதர நிறுவன மாணவர். ${location} இல் வளாகங்களுக்கு இடையிலான பார்வையாளர் அனுமதி பதிவு செய்யப்பட்டது.`)}</p>
            </div>
          </section>
        )
      )}
      {role === "security" ? (
        <>
          <div className="security-authorised-actions">
            <button
              type="button"
              className="btn btn-report-red"
              disabled={isRestricting || Boolean(restrictResult)}
              onClick={() => {
                if (isRestricting || restrictResult) return;
                setRestrictError("");
                setRestrictAuthExpired(false);
                setMisbehaveLocation(location);
                setConfirmMisbehaveOpen(true);
              }}
            >
              <ShieldAlert size={17} />
              {isRestricting
                ? tr("Submitting...", "பதியப்படுகிறது...")
                : restrictResult
                ? tr("Reported", "பதியப்பட்டது")
                : tr("Misbehave", "தவறான நடத்தை")}
            </button>
            <Button
              variant="secondary"
              onClick={() => go("scan")}
              icon={<ScanFace size={17} />}
            >
              {tr("Back to Scan", "மீண்டும் ஸ்கேன் செய்ய")}
            </Button>
          </div>
          <SecurityActionConfirmDialog
            open={confirmMisbehaveOpen}
            title={tr("Confirm Misbehave Report", "தவறான நடத்தை புகாரை உறுதி செய்")}
            message={tr(
              "Report this authorised person for Misbehaviour and notify CSO, Manager, and Campus Supervisor.",
              "இந்த நபரின் தவறான நடத்தையைப் பதிவு செய்து CSO, மேலாளர் மற்றும் வளாக மேற்பார்வையாளருக்குத் தெரிவிக்கவும்.",
            )}
            summaryTitle=""
            summaryDetail=""
            confirmLabel={tr("Confirm", "உறுதி செய்")}
            busy={isRestricting}
            errorText={restrictError}
            onReauthenticate={restrictAuthExpired ? onSessionExpired : undefined}
            locationOptions={defaultCampusLocations}
            locationValue={misbehaveLocation}
            onChangeLocation={setMisbehaveLocation}
            showVoiceComment
            commentValue={misbehaveComment}
            onChangeComment={setMisbehaveComment}
            showVoiceNote
            voiceNote={misbehaveVoiceNote}
            onChangeVoiceNote={setMisbehaveVoiceNote}
            showProofPhoto
            proofPhoto={misbehaveProofPhoto}
            onChangeProofPhoto={setMisbehaveProofPhoto}
            onCancel={() => {
              setRestrictError("");
              setRestrictAuthExpired(false);
              setConfirmMisbehaveOpen(false);
            }}
            onConfirm={async () => {
              if (isRestricting || restrictResult) return;
              setIsRestricting(true);
              setRestrictError("");
              setRestrictAuthExpired(false);
              try {
                const created = await submitSecurityReport({
                  classification: "AUTHORISED",
                  register_number: staff ? staffMember.employeeId : activeStudent.registerNumber,
                  location_block: misbehaveLocation || location,
                  comments: misbehaveComment.trim(),
                  proof_photo: misbehaveProofPhoto || undefined,
                  scan_photo: capturedPhoto || student.photo || undefined,
                  voice_note: misbehaveVoiceNote || undefined,
                  notify_cso: true,
                  client_submission_id: restrictSubmissionId,
                });
                setConfirmMisbehaveOpen(false);
                setRestrictResult(created);
              } catch (err: any) {
                const isAuthErr = err?.status === 401;
                setRestrictAuthExpired(isAuthErr);
                setRestrictError(
                  isAuthErr
                    ? tr(
                        "Your session expired or was signed out on this device. Please sign in again to submit this report.",
                        "உங்கள் அமர்வு காலாவதியானது அல்லது வெளியேற்றப்பட்டது. புகாரைச் சமர்ப்பிக்க மீண்டும் உள்நுழையவும்.",
                      )
                    : err?.message || tr("Failed to submit misbehave report.", "தவறான நடத்தை பதிவு தோல்வியடைந்தது."),
                );
              } finally {
                setIsRestricting(false);
              }
            }}
          />
          {restrictError && (
            <div className="report-error-banner" style={{ marginTop: 10 }}>
              <AlertTriangle size={15} />
              <span>{restrictError}</span>
            </div>
          )}
        </>
      ) : (role === "cso" || role === "supervisor") ? (
        <>
          <div className="security-authorised-actions">
            <button
              type="button"
              className="btn btn-report-red"
              onClick={() => setActionReportOpen(true)}
            >
              <ShieldAlert size={17} />
              {tr("Misbehave", "தவறான நடத்தை")}
            </button>
            <Button
              variant="secondary"
              onClick={() => go("scan")}
              icon={<ScanFace size={17} />}
            >
              {tr("Back to Scan", "மீண்டும் ஸ்கேன் செய்ய")}
            </Button>
          </div>
          <ActionReportModal
            isOpen={actionReportOpen}
            onClose={() => setActionReportOpen(false)}
            role={role}
            initialClassification="AUTHORISED"
            initialPersonName={personName}
            initialRegisterNumber={staff ? staffMember.employeeId : activeStudent.registerNumber}
            initialMobileNumber={staff ? "" : (activeStudent.phoneNumber || activeStudent.contactNumber || "")}
            defaultLocation={location}
            capturedPhoto={capturedPhoto}
            onSubmitted={(created) => {
              onAddAuditLog?.(buildActionReportAuditLog(created, role));
              setActionReportOpen(false);
              setRestrictResult(created);
            }}
          />
        </>
      ) : (
        <Button onClick={() => go("success")} icon={<Check size={17} />}>{tr("Confirm", "உறுதி செய்")}</Button>
      )}
    </div>
  </>;
}

export function UnrecognizedResult({
  go,
  verifyRegister,
  role,
  capturedPhoto,
  biometricScores,
  lowMatchCandidate,
  onRecordEvent,
  onAddAuditLog,
  onSessionExpired,
}: {
  go: (screen: Screen) => void;
  verifyRegister: (registerNumber: string) => boolean | Promise<boolean>;
  role: "security" | "warden" | "staff" | "supervisor" | "cso";
  capturedPhoto: string | null;
  biometricScores: Record<string, number> | null;
  lowMatchCandidate?: LowMatchScanCandidate | null;
  onRecordEvent?: (
    photo: string | null,
    notes?: string,
    phoneNumber?: string,
    fullName?: string,
    purpose?: string,
    voiceNote?: string | null,
    proofPhoto?: string | null,
  ) => void;
  onAddAuditLog?: (log: AuditLogItem) => void;
  onSessionExpired?: () => void;
}) {
  const { tr } = useLanguage();
  const [registerNumber, setRegisterNumber] = useState("");
  const [registerInputError, setRegisterInputError] = useState("");
  const [verifyingRegister, setVerifyingRegister] = useState(false);
  const [notVerified, setNotVerified] = useState(false);
  const [failedRegisterNo, setFailedRegisterNo] = useState("");
  const [recordedSuccess, setRecordedSuccess] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [restrictName, setRestrictName] = useState("");
  const [restrictMobile, setRestrictMobile] = useState("");
  const [unauthComment, setUnauthComment] = useState("");
  const [unauthVoiceNote, setUnauthVoiceNote] = useState<string | null>(null);
  const [unauthProofPhoto, setUnauthProofPhoto] = useState<string | null>(null);
  const [restrictError, setRestrictError] = useState("");
  const [pendingConfirmUnauthorized, setPendingConfirmUnauthorized] = useState(false);
  const [confirmMisbehaveOpen, setConfirmMisbehaveOpen] = useState(false);
  const [misbehaveLocation, setMisbehaveLocation] = useState(role === "cso" ? "Central Security Office" : role === "supervisor" ? "Main Campus" : role === "warden" ? "Bharathi Hostel" : "Main Gate");
  const [misbehaveComment, setMisbehaveComment] = useState("");
  const [misbehaveVoiceNote, setMisbehaveVoiceNote] = useState<string | null>(null);
  const [misbehaveProofPhoto, setMisbehaveProofPhoto] = useState<string | null>(null);
  const [isSubmittingMisbehave, setIsSubmittingMisbehave] = useState(false);
  const [misbehaveError, setMisbehaveError] = useState("");
  const [misbehaveAuthExpired, setMisbehaveAuthExpired] = useState(false);
  const [misbehaveResult, setMisbehaveResult] = useState<SecurityReport | null>(null);
  const [misbehaveSubmissionId] = useState(generateClientSubmissionId);
  const [actionReportOpen, setActionReportOpen] = useState(false);

  const maxSimilarityScore = biometricScores
    ? Object.values(biometricScores).reduce((max, val) => {
        const num = Number(val);
        return !Number.isNaN(num) && num > max ? num : max;
      }, 0)
    : 0;
  const bestSimilarityPct = lowMatchCandidate
    ? Math.max(0, Math.round(lowMatchCandidate.similarity))
    : Math.max(0, Math.round(maxSimilarityScore));
  const showRegisterVerification =
    Boolean(lowMatchCandidate?.verificationRequired) &&
    bestSimilarityPct >= FACE_MATCH_MIN_VERIFY_THRESHOLD &&
    bestSimilarityPct < FACE_MATCH_AUTH_THRESHOLD;

  const verify = async () => {
    const trimmed = registerNumber.trim();
    if (!trimmed) {
      setRegisterInputError(tr("Please enter Register No for verification.", "சரிபார்ப்புக்காக பதிவு எண்ணை உள்ளிடவும்."));
      return;
    }
    setRegisterInputError("");
    setVerifyingRegister(true);
    try {
      const success = await verifyRegister(trimmed);
      if (success) {
        return;
      }
      setFailedRegisterNo(trimmed.toUpperCase());
      setNotVerified(true);
    } finally {
      setVerifyingRegister(false);
    }
  };

  const handleMarkUnauthorized = () => {
    if (role === "security" || role === "warden") {
      setIsRecording(true);
      const loc = role === "warden" ? "Bharathi Hostel" : "Main Gate";
      const user = role === "warden" ? "Warden" : "Security Officer";
      const defaultNotes =
        unauthComment.trim() ||
        (failedRegisterNo
          ? `Face match ${bestSimilarityPct}% (< 75%). Entered Register No "${failedRegisterNo}" did not match database. Marked Unauthorized by ${user} at ${loc}.`
          : `Face match ${bestSimilarityPct}% (< 75%). Identity could not be verified by ${user} at ${loc}.`);

      if (onRecordEvent) {
        onRecordEvent(
          capturedPhoto,
          defaultNotes,
          restrictMobile.trim() || undefined,
          restrictName.trim() || "External Visitor",
          undefined,
          unauthVoiceNote || undefined,
          unauthProofPhoto || undefined,
        );
      }
      setIsRecording(false);
      setRecordedSuccess(true);
    } else {
      go("unauthorised");
    }
  };

  if (misbehaveResult) {
    return <MisbehaveForwardedView report={misbehaveResult} go={go} role={role} />;
  }

  if (recordedSuccess) {
    return (
      <div className="success-page">
        <div className="success-symbol warning-symbol">
          <ShieldAlert size={38} />
        </div>
        <Status tone="amber">{tr("CSO & SUPERVISOR NOTIFIED", "CSO & மேற்பார்வையாளருக்குத் தெரிவிக்கப்பட்டது")}</Status>
        <h1>{tr("Unauthorized Event Recorded", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது")}</h1>
        <p>{tr("Chief Security Officer (CSO) and Campus Supervisor have been notified.", "தலைமைப் பாதுகாப்பு அதிகாரி (CSO) மற்றும் வளாக மேற்பார்வையாளருக்கு தகவல் அனுப்பப்பட்டது.")}</p>
        {unauthVoiceNote && (
          <div className="misbehave-receipt-audio">
            <span>{tr("Shared Voice Note", "பகிரப்பட்ட குரல் குறிப்பு")}</span>
            <audio controls preload="metadata" src={unauthVoiceNote} className="voice-note-audio-player" />
          </div>
        )}
        <Button onClick={() => { setRecordedSuccess(false); go("scan"); }}>
          {tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}
        </Button>
        <Button variant="secondary" onClick={() => { setRecordedSuccess(false); go("home"); }}>
          {tr("Return home", "முகப்புக்குத் திரும்பு")}
        </Button>
      </div>
    );
  }

  return <>
    <TopBar
      title={showRegisterVerification ? tr("Verification Required", "சரிபார்ப்பு தேவை") : tr("Unauthorised / Face Not Matched", "அனுமதியற்றவர் / முகம் பொருந்தவில்லை")}
      back={() => go("scan")}
    />
    <div className="page-content">
      <div className="unrecognized-hero">
        <div className="captured-photo unknown-capture photo-ring-unauthorised">
          {capturedPhoto ? (
            <img src={capturedPhoto} alt="Captured Person" className="captured-real-photo" />
          ) : (
            <CircleUserRound size={46} />
          )}
          <span>{tr("Captured at", "எடுக்கப்பட்ட இடம்")} {role === "warden" ? "Bharathi Hostel" : role === "supervisor" ? "Main Campus" : "Main Gate"}</span>
        </div>
        {!showRegisterVerification && (
          <Status tone="red">{tr("UNAUTHORISED · ENTRY DENIED", "அனுமதியற்றவர் · நுழைவு மறுக்கப்பட்டது")}</Status>
        )}
        <h1>
          {showRegisterVerification && !notVerified
            ? tr("Verification Required", "சரிபார்ப்பு தேவை")
            : tr("Unauthorised / Face Not Matched", "அனுமதியற்றவர் / முகம் பொருந்தவில்லை")}
        </h1>
      </div>

      {showRegisterVerification && (
        <form className="register-verify-card" onSubmit={(event) => { event.preventDefault(); void verify(); }}>
          <label className="field">
            <span>{tr("Enter Register No for Verification", "சரிபார்ப்புக்காக பதிவு எண்ணை உள்ளிடவும்")}</span>
            <input
              id="register-verification-input"
              type="text"
              autoCapitalize="characters"
              value={registerNumber}
              onChange={(e) => {
                setRegisterNumber(e.target.value);
                if (registerInputError) setRegisterInputError("");
                if (notVerified) setNotVerified(false);
              }}
              placeholder={tr("Enter Register No for Verification", "சரிபார்ப்புக்காக பதிவு எண்ணை உள்ளிடவும்")}
            />
            {registerInputError && <small className="field-error">{registerInputError}</small>}
          </label>
          <Button type="submit" disabled={verifyingRegister} icon={<IdCard size={17} />}>
            {verifyingRegister ? tr("Verifying Register No...", "பதிவு எண் சரிபார்க்கப்படுகிறது...") : tr("Verify Register No", "பதிவு எண்ணைச் சரிபார்")}
          </Button>
        </form>
      )}

      {!showRegisterVerification && (
        <div style={{ marginBottom: 14 }}>
          <Button variant="secondary" onClick={() => go("scan")} icon={<ScanFace size={17} />}>
            {tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}
          </Button>
        </div>
      )}

      {notVerified && (
        <section className="unverified-card" role="alert">
          <div><ShieldAlert size={21} /></div>
          <div style={{ flex: 1 }}>
            <span>{tr("UNAUTHORISED · DO NOT ALLOW ENTRY", "அனுமதியற்றவர் · நுழைவை அனுமதிக்க வேண்டாம்")}</span>
            <strong>{tr("Register No does not match — Marked as Unauthorised", "பதிவு எண் பொருந்தவில்லை — அனுமதியற்றவராகக் குறிக்கப்பட்டது")}</strong>
            <p>
              {tr(
                `Register No "${failedRegisterNo}" did not match any active record in the database. Entry is not allowed.`,
                `"${failedRegisterNo}" என்ற பதிவு எண் தரவுத்தளத்தில் உள்ள எந்தச் செயலில் உள்ள பதிவுடனும் பொருந்தவில்லை. நுழைவு அனுமதிக்கப்படாது.`,
              )}
            </p>
            <div className="unverified-actions-row">
              {(role === "security" || role === "cso" || role === "supervisor") && (
                <button
                  type="button"
                  className="btn btn-report-red"
                  onClick={() => {
                    if (role === "cso" || role === "supervisor") {
                      setActionReportOpen(true);
                    } else {
                      setMisbehaveError("");
                      setMisbehaveAuthExpired(false);
                      setConfirmMisbehaveOpen(true);
                    }
                  }}
                >
                  <ShieldAlert size={16} />
                  {tr("Report Misbehave", "தவறான நடத்தை புகார்")}
                </button>
              )}
              <Button variant="secondary" onClick={() => go("scan")} icon={<ScanFace size={16} />}>
                {tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}
              </Button>
            </div>
          </div>
        </section>
      )}

      <div className="unauthorized-action">
        <p>{tr("Unable to verify identity? Mark as Unauthorised or Misbehave (do not allow entry).", "அடையாளத்தைச் சரிபார்க்க முடியவில்லையா? அனுமதியற்றவர் அல்லது தவறான நடத்தை எனக் குறிக்கவும்.")}</p>
        {role === "security" ? (
          <>
            <div className="report-fields-stack" style={{ textAlign: "left", marginBottom: 4 }}>
              <label className="field">
                <span>{tr("Person Name", "நபரின் பெயர்")}</span>
                <VoiceCommentField
                  fieldId="unrecognized-person-name"
                  as="input"
                  value={restrictName}
                  onChangeValue={val => {
                    setRestrictName(val);
                    if (restrictError) setRestrictError("");
                  }}
                  placeholder={tr("Enter person name", "நபரின் பெயரை உள்ளிடவும்")}
                />
              </label>
              <label className="field">
                <span>{tr("Mobile Number", "கைபேசி எண்")}</span>
                <VoiceCommentField
                  fieldId="unrecognized-restrict-mobile"
                  as="input"
                  inputType="tel"
                  value={restrictMobile}
                  onChangeValue={val => {
                    setRestrictMobile(val);
                    if (restrictError) setRestrictError("");
                  }}
                  placeholder={tr("e.g. +91 98765 43210", "எ.கா. +91 98765 43210")}
                />
              </label>
              <label className="field">
                <span>{tr("Voice / Text Comment", "குரல் / உரை கருத்து")}</span>
                <VoiceCommentField
                  fieldId="unrecognized-voice-comment"
                  value={unauthComment}
                  onChangeValue={setUnauthComment}
                  rows={2}
                  placeholder={tr("Speak or type security observation (English or தமிழ்)...", "பாதுகாப்புக் கருத்தைப் பேசவும் அல்லது தட்டச்சு செய்யவும்...")}
                />
              </label>
              <VoiceNoteRecorder
                value={unauthVoiceNote}
                onChangeValue={setUnauthVoiceNote}
                disabled={isRecording}
              />
              <ProofPhotoPicker photo={unauthProofPhoto} onChangePhoto={setUnauthProofPhoto} />
            </div>
            {restrictError && (
              <div className="report-error-banner" style={{ textAlign: "left" }}>
                <AlertTriangle size={15} />
                <span>{restrictError}</span>
              </div>
            )}
            <div className="security-decision-actions">
              <Button
                variant="danger"
                onClick={() => setPendingConfirmUnauthorized(true)}
                disabled={isRecording}
                icon={<ShieldAlert size={17} />}
              >
                {isRecording ? tr("Recording...", "பதிவு செய்யப்படுகிறது...") : tr("Unauthorized", "அனுமதியற்றவர்")}
              </Button>
              <button
                type="button"
                className="btn btn-report-red"
                onClick={() => {
                  setMisbehaveError("");
                  setMisbehaveAuthExpired(false);
                  if (unauthComment.trim() && !misbehaveComment) setMisbehaveComment(unauthComment);
                  if (unauthVoiceNote && !misbehaveVoiceNote) setMisbehaveVoiceNote(unauthVoiceNote);
                  if (unauthProofPhoto && !misbehaveProofPhoto) setMisbehaveProofPhoto(unauthProofPhoto);
                  setConfirmMisbehaveOpen(true);
                }}
                disabled={isRecording || isSubmittingMisbehave}
              >
                <ShieldAlert size={17} />
                {tr("Misbehave", "தவறான நடத்தை")}
              </button>
            </div>
            <SecurityActionConfirmDialog
              open={pendingConfirmUnauthorized}
              title={tr("Confirm Unauthorized", "அனுமதியற்றவர் என்பதை உறுதி செய்")}
              message={tr(
                "Are you sure you want to mark this person as Unauthorized and notify the CSO?",
                "இந்த நபரை அனுமதியற்றவர் எனப் பதிவு செய்து CSO-க்குத் தெரிவிக்க விரும்புகிறீர்களா?",
              )}
              summaryTitle={restrictName.trim() || tr("External Visitor", "வெளி பார்வையாளர்")}
              summaryDetail={`${restrictMobile.trim() || tr("No phone provided", "கைபேசி எண் இல்லை")} · Main Gate`}
              confirmLabel={tr("Confirm", "உறுதி செய்")}
              busy={isRecording}
              onCancel={() => setPendingConfirmUnauthorized(false)}
              onConfirm={() => {
                setPendingConfirmUnauthorized(false);
                handleMarkUnauthorized();
              }}
            />
            <SecurityActionConfirmDialog
              open={confirmMisbehaveOpen}
              title={tr("Confirm Misbehave Report", "தவறான நடத்தை புகாரை உறுதி செய்")}
              message={tr(
                "Report this unverified person as Unauthorised / Misbehave and notify CSO, Manager, and Campus Supervisor.",
                "சரிபார்க்கப்படாத இந்த நபரை தவறான நடத்தை எனப் பதிவு செய்து CSO, மேலாளர் மற்றும் வளாக மேற்பார்வையாளருக்குத் தெரிவிக்கவும்.",
              )}
              summaryTitle={restrictName.trim() || tr("External Visitor", "வெளி பார்வையாளர்")}
              summaryDetail={failedRegisterNo ? `${tr("Entered Register No", "உள்ளிடப்பட்ட பதிவு எண்")}: ${failedRegisterNo}` : tr("Verification Required", "சரிபார்ப்பு தேவை")}
              confirmLabel={tr("Confirm", "உறுதி செய்")}
              busy={isSubmittingMisbehave}
              errorText={misbehaveError}
              onReauthenticate={misbehaveAuthExpired ? onSessionExpired : undefined}
              locationOptions={defaultCampusLocations}
              locationValue={misbehaveLocation}
              onChangeLocation={setMisbehaveLocation}
              showVoiceComment
              commentValue={misbehaveComment}
              onChangeComment={setMisbehaveComment}
              showVoiceNote
              voiceNote={misbehaveVoiceNote}
              onChangeVoiceNote={setMisbehaveVoiceNote}
              showProofPhoto
              proofPhoto={misbehaveProofPhoto}
              onChangeProofPhoto={setMisbehaveProofPhoto}
              onCancel={() => {
                setMisbehaveError("");
                setMisbehaveAuthExpired(false);
                setConfirmMisbehaveOpen(false);
              }}
              onConfirm={async () => {
                if (isSubmittingMisbehave) return;
                setIsSubmittingMisbehave(true);
                setMisbehaveError("");
                setMisbehaveAuthExpired(false);
                try {
                  const defaultObs = failedRegisterNo
                    ? `Face match ${bestSimilarityPct}% (< 75%). Register No "${failedRegisterNo}" did not match database.`
                    : `Face match ${bestSimilarityPct}% (< 75%). Verification failed.`;
                  const created = await submitSecurityReport({
                    classification: "UNAUTHORISED",
                    person_name: restrictName.trim() || "External Visitor",
                    mobile_number: restrictMobile.trim() || undefined,
                    register_number: failedRegisterNo || undefined,
                    location_block: misbehaveLocation || "Main Gate",
                    comments: misbehaveComment.trim() || defaultObs,
                    proof_photo: misbehaveProofPhoto || undefined,
                    scan_photo: capturedPhoto || undefined,
                    voice_note: misbehaveVoiceNote || undefined,
                    notify_cso: true,
                    client_submission_id: misbehaveSubmissionId,
                  });
                  setConfirmMisbehaveOpen(false);
                  setMisbehaveResult(created);
                } catch (err: any) {
                  const isAuthErr = err?.status === 401;
                  setMisbehaveAuthExpired(isAuthErr);
                  setMisbehaveError(
                    isAuthErr
                      ? tr(
                          "Your session expired or was signed out on this device. Please sign in again to submit this report.",
                          "உங்கள் அமர்வு காலாவதியானது. புகாரைச் சமர்ப்பிக்க மீண்டும் உள்நுழையவும்.",
                        )
                      : err?.message || tr("Failed to submit misbehave report.", "தவறான நடத்தை பதிவு தோல்வியடைந்தது."),
                  );
                } finally {
                  setIsSubmittingMisbehave(false);
                }
              }}
            />
          </>
        ) : (role === "cso" || role === "supervisor") ? (
          <>
            <div className="security-decision-actions">
              <Button
                variant="danger"
                onClick={handleMarkUnauthorized}
                disabled={isRecording}
                icon={<ShieldAlert size={17} />}
              >
                {isRecording
                  ? tr("Recording...", "பதிவு செய்யப்படுகிறது...")
                  : role === "supervisor"
                  ? tr("Unauthorized", "அனுமதியற்றவர்")
                  : tr("Unauthorise", "அனுமதியற்றவர் எனக் குறி")}
              </Button>
              <button
                type="button"
                className="btn btn-report-red"
                onClick={() => setActionReportOpen(true)}
              >
                <ShieldAlert size={17} />
                {tr("Misbehave", "தவறான நடத்தை")}
              </button>
            </div>
            <ActionReportModal
              isOpen={actionReportOpen}
              onClose={() => setActionReportOpen(false)}
              role={role}
              initialClassification="UNAUTHORISED"
              initialPersonName={restrictName.trim() || "External Visitor"}
              initialRegisterNumber={failedRegisterNo || ""}
              initialMobileNumber={restrictMobile.trim()}
              defaultLocation={misbehaveLocation}
              capturedPhoto={capturedPhoto}
              onSubmitted={(created) => {
                onAddAuditLog?.(buildActionReportAuditLog(created, role));
                setActionReportOpen(false);
                setMisbehaveResult(created);
              }}
            />
          </>
        ) : (
          <Button
            variant="danger"
            onClick={handleMarkUnauthorized}
            disabled={isRecording}
            icon={<ShieldAlert size={17} />}
          >
            {isRecording ? tr("Recording...", "பதிவு செய்யப்படுகிறது...") : tr("Unauthorise", "அனுமதியற்றவர் எனக் குறி")}
          </Button>
        )}
      </div>
    </div>
  </>;
}


export function UnauthorizedForm({
  go,
  role,
  capturedPhoto,
  onRecordEvent,
}: {
  go: (screen: Screen) => void;
  role: "security" | "warden" | "staff" | "supervisor" | "cso";
  capturedPhoto: string | null;
  onRecordEvent?: (
    photo: string | null,
    notes?: string,
    phoneNumber?: string,
    fullName?: string,
    purpose?: string,
    voiceNote?: string | null,
    proofPhoto?: string | null,
  ) => void;
}) {
  const { tr } = useLanguage();
  const [submitted, setSubmitted] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [purposeOfVisit, setPurposeOfVisit] = useState("");
  const [notes, setNotes] = useState("");
  const [unauthVoiceNote, setUnauthVoiceNote] = useState<string | null>(null);

  const handleSubmit = () => {
    const trimmedPhone = phoneNumber.trim();
    if (trimmedPhone && !isValidPhoneNumber(trimmedPhone)) {
      setPhoneError(
        tr(
          "Please enter a valid phone number (e.g. +91 9876543210 or 9876543210).",
          "சரியான தொலைபேசி எண்ணை உள்ளிடவும் (எ.கா. +91 9876543210 அல்லது 9876543210)."
        )
      );
      return;
    }
    setPhoneError("");
    if (onRecordEvent) {
      onRecordEvent(
        capturedPhoto,
        notes.trim() || undefined,
        trimmedPhone || undefined,
        fullName.trim() || undefined,
        purposeOfVisit.trim() || undefined,
        unauthVoiceNote || undefined,
      );
    }
    setSubmitted(true);
  };

  if (submitted) return (
    <div className="success-page">
      <div className="success-symbol warning-symbol"><ShieldAlert size={38} /></div>
      <Status tone="amber">{(role === "supervisor" || role === "cso") ? tr("UNAUTHORIZED EVENT LOGGED", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது") : tr("CSO NOTIFIED", "CSO-க்குத் தெரிவிக்கப்பட்டது")}</Status>
      <h1>{tr("Unauthorized event recorded", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது")}</h1>
      <p>{(role === "supervisor" || role === "cso") ? tr("The captured image, location, time, contact number, and officer notes were saved directly to the campus audit log.", "பதிவு செய்யப்பட்ட படம், இடம், நேரம், தொடர்பு எண் மற்றும் அதிகாரி குறிப்புகள் வளாக தணிக்கைப் பதிவில் நேரடியாகச் சேமிக்கப்பட்டன.") : tr("The captured image, location, time, contact number, and officer notes were sent to the CSO.", "பதிவு செய்யப்பட்ட படம், இடம், நேரம், தொடர்பு எண் மற்றும் குறிப்புகள் CSO-க்கு அனுப்பப்பட்டன.")}</p>
      {unauthVoiceNote && (
        <div className="misbehave-receipt-audio">
          <span>{tr("Shared Voice Note", "பகிரப்பட்ட குரல் குறிப்பு")}</span>
          <audio controls preload="metadata" src={unauthVoiceNote} className="voice-note-audio-player" />
        </div>
      )}
      <Button onClick={() => go("scan")}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button>
      <Button variant="secondary" onClick={() => go("home")}>{tr("Return home", "முகப்புக்குத் திரும்பு")}</Button>
    </div>
  );
  return <>
    <TopBar title={tr("Unauthorized person", "அனுமதியற்ற நபர்")} subtitle={tr("Record security event", "பாதுகாப்பு நிகழ்வைப் பதிவு செய்க")} back={() => go("unrecognized")} />
    <div className="page-content form-page">
      {capturedPhoto && (
        <div className="unauthorized-capture-preview">
          <img src={capturedPhoto} alt="Captured Unauthorized Person" className="unauthorized-captured-img photo-ring-unauthorised" />
          <div className="unauthorized-meta">
            <Status tone="red">{tr("Unauthorised Attempt", "அனுமதியற்ற முயற்சி")}</Status>
            <span>{tr("Live Camera Snapshot", "நேரலை கேமரா படம்")}</span>
          </div>
        </div>
      )}
      <Status tone="amber">{(role === "supervisor" || role === "cso") ? tr("RECORDING IN AUDIT LOG", "தணிக்கைப் பதிவில் சேமிக்கப்படுகிறது") : tr("CSO WILL BE NOTIFIED", "CSO-க்குத் தெரிவிக்கப்படும்")}</Status>
      <div className="form-intro"><h1>{tr("Record event details", "நிகழ்வு விவரங்களைப் பதிவு செய்க")}</h1><p>{(role === "supervisor" || role === "cso") ? tr("Review the captured event before recording in the campus audit log.", "வளாக தணிக்கைப் பதிவில் சேமிக்கும் முன் நிகழ்வைச் சரிபார்க்கவும்.") : tr("Review the captured event before notifying the CSO.", "CSO-க்குத் தெரிவிக்கும் முன் நிகழ்வைச் சரிபார்க்கவும்.")}</p></div>
      <div className="form-stack">
        <label className="field">
          <span>{tr("Full Name", "முழுப் பெயர்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-fullname-${role}`}
            as="input"
            value={fullName}
            onChangeValue={setFullName}
            placeholder={tr("Enter name if available", "பெயர் தெரிந்தால் உள்ளிடவும்")}
          />
        </label>
        <label className="field">
          <span>{tr("Phone Number", "தொலைபேசி எண்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-phone-${role}`}
            as="input"
            inputType="tel"
            value={phoneNumber}
            onChangeValue={(val) => {
              setPhoneNumber(val);
              if (phoneError) setPhoneError("");
            }}
            placeholder={tr("Enter phone number", "தொலைபேசி எண்ணை உள்ளிடவும்")}
          />
          {phoneError && <small className="field-error" style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block" }}>{phoneError}</small>}
        </label>
        <label className="field">
          <span>{tr("Purpose of Visit", "வருகைக்கான நோக்கம்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-purpose-${role}`}
            as="input"
            value={purposeOfVisit}
            onChangeValue={setPurposeOfVisit}
            placeholder={tr("Enter purpose of visit", "வருகைக்கான நோக்கத்தை உள்ளிடவும்")}
          />
        </label>
        <label className="field">
          <span>{role === "cso" ? "CSO notes" : role === "warden" ? tr("Warden notes", "காப்பாளர் குறிப்புகள்") : role === "staff" ? "Staff notes" : role === "supervisor" ? tr("Supervisor notes", "மேற்பார்வையாளர் குறிப்புகள்") : tr("Security notes", "பாதுகாப்பு குறிப்புகள்")}</span>
          <VoiceCommentField
            fieldId={`unauthorized-notes-${role}`}
            as="input"
            value={notes}
            onChangeValue={setNotes}
            placeholder={tr("Optional operational notes", "விருப்ப செயல்பாட்டு குறிப்புகள்")}
          />
        </label>
        {(role === "security" || role === "supervisor") && (
          <VoiceNoteRecorder
            value={unauthVoiceNote}
            onChangeValue={setUnauthVoiceNote}
          />
        )}
      </div>
      <Button onClick={handleSubmit} icon={<ShieldAlert size={17} />}>{tr("Submit", "சமர்ப்பி")}</Button>
    </div>
  </>;
}

export function Success({ go, role }: { go: (screen: Screen) => void; role: "security" | "warden" | "staff" | "supervisor" | "cso" }) {
  const { tr } = useLanguage();
  const location = role === "warden" ? "Bharathi Hostel" : role === "staff" ? "Block A" : role === "supervisor" ? "Main Campus" : "Main Gate";
  return <div className="success-page">
    <div className="success-symbol"><Check size={39} /></div><Status tone="green">{tr("ENTRY RECORDED", "நுழைவு பதிவு செய்யப்பட்டது")}</Status>
    <h1>{tr(`Person entered ${location}`, `${location} வழியாக நபர் நுழைந்தார்`)}</h1><p>{tr("The identity, access decision, officer confirmation, and time have been added to the audit log.", "அடையாளம், அனுமதி முடிவு, அதிகாரி உறுதிப்படுத்தல் மற்றும் நேரம் தணிக்கைப் பதிவில் சேர்க்கப்பட்டன.")}</p>
    <section className="success-receipt"><div><span>{tr("Recorded at", "பதிவு நேரம்")}</span><strong>{tr("10:42 AM · Today", "10:42 AM · இன்று")}</strong></div><div><span>{tr("Location", "இடம்")}</span><strong>{location}</strong></div><div><span>{tr("Confirmed by", "உறுதி செய்தவர்")}</span><strong>{roleMeta[role].name}</strong></div><div><span>{tr("Log reference", "பதிவு எண்")}</span><strong>ENT-•••-4082</strong></div></section>
    <Button onClick={() => go("scan")} icon={<ScanFace size={17} />}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button><Button variant="secondary" onClick={() => go("home")}>{tr("Return to dashboard", "முகப்புக்குத் திரும்பு")}</Button>
  </div>;
}


export function UnauthorizedNotifiedScreen({ go }: { go: (screen: Screen) => void }) {
  const { tr } = useLanguage();
  return (
    <div className="success-page">
      <div className="success-symbol warning-symbol">
        <ShieldAlert size={38} />
      </div>
      <Status tone="amber">{tr("CSO NOTIFIED", "CSO-க்குத் தெரிவிக்கப்பட்டது")}</Status>
      <h1>{tr("Unauthorized Event Recorded", "அனுமதியற்ற நிகழ்வு பதிவு செய்யப்பட்டது")}</h1>
      <p>{tr("Chief Security Officer (CSO) has been notified.", "தலைமைப் பாதுகாப்பு அதிகாரிக்கு (CSO) தகவல் அனுப்பப்பட்டது.")}</p>
      <Button onClick={() => go("scan")}>{tr("Scan next person", "அடுத்த நபரை ஸ்கேன் செய்")}</Button>
      <Button variant="secondary" onClick={() => go("home")}>{tr("Return home", "முகப்புக்குத் திரும்பு")}</Button>
    </div>
  );
}
