import { useEffect, useId, useRef, useState, type ChangeEvent, type MouseEvent } from "react";
import { Camera, Flashlight, FlashlightOff, ImagePlus, Loader2, Mic, RotateCcw, Square, SwitchCamera, Trash2, X } from "lucide-react";
import { API_BASE_URL } from "./apiConfig";
import { getStoredSession } from "./authSession";
import {
  isStreamFrontFacing,
  openFrontCameraStream,
  openRearCameraStream,
  releaseMediaStream,
  setStreamTorchEnabled,
} from "./cameraPermissions";
import { useLanguage } from "./i18n";

export const CAMPUS_LOCATION_OPTIONS = [
  "Main Gate",
  "Main Block",
  "Medical College",
  "Hospital",
  "Administrative Block",
  "Library",
  "Hostel",
  "Parking Area",
  "Gate 1 Main Entrance",
  "Gate 2 Hospital Entrance",
  "Block A",
  "Block B",
  "Library Block",
  "Bharathi Hostel",
  "Auditorium",
];

export type SpeechLocale = "ta-IN" | "en-IN";

export type VoiceErrorCode =
  | "unsupported"
  | "insecure-context"
  | "permission-denied"
  | "no-speech"
  | "network"
  | "service-unavailable"
  | "audio-capture"
  | "tamil-failed"
  | "english-failed"
  | "failed";

export function mergeDictatedText(baseText: string, recognizedWords: string): string {
  const incoming = recognizedWords.trim();
  if (!incoming) return baseText;
  if (!baseText.trim()) return incoming;
  if (baseText.endsWith(" ") || baseText.endsWith("\n")) {
    return `${baseText}${incoming}`;
  }
  return `${baseText} ${incoming}`;
}

export function mapSpeechError(errorCode: string | undefined, locale?: SpeechLocale): VoiceErrorCode {
  const code = (errorCode || "").toLowerCase();
  if (code === "not-allowed" || code === "service-not-allowed" || code.includes("permission")) {
    return "permission-denied";
  }
  if (code === "no-speech" || code === "no_match") {
    return "no-speech";
  }
  if (code === "network") {
    return "network";
  }
  if (code === "audio-capture" || code === "notfounderror") {
    return "audio-capture";
  }
  if (locale === "ta-IN") return "tamil-failed";
  if (locale === "en-IN") return "english-failed";
  return "failed";
}

function getSpeechRecognitionConstructor(): (new () => any) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => any;
    webkitSpeechRecognition?: new () => any;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function canRecordAudioInBrowser(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window !== "undefined" &&
    Boolean(
      window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    )
  );
}

/**
 * Downsamples Float32 PCM chunks to 16 kHz mono 16-bit WAV bytes and normalizes
 * quiet microphone captures so Tamil (ta-IN) and English (en-IN) STT recognize accurately.
 */
export function encodeWav16kHz(chunks: Float32Array[], inputSampleRate: number): Blob {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const targetRate = 16000;
  let samples: Float32Array;
  if (inputSampleRate === targetRate || merged.length === 0) {
    samples = merged;
  } else {
    const ratio = inputSampleRate / targetRate;
    const outLen = Math.max(1, Math.round(merged.length / ratio));
    samples = new Float32Array(outLen);
    for (let i = 0; i < outLen; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j += 1) {
        sum += merged[j];
        count += 1;
      }
      samples[i] = count > 0 ? sum / count : merged[Math.min(start, merged.length - 1)];
    }
  }

  let maxPeak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > maxPeak) maxPeak = abs;
  }
  const gain = maxPeak > 0.0001 && maxPeak < 0.45 ? Math.min(30, 0.75 / maxPeak) : 1;

  const pcmByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + pcmByteLength);
  const view = new DataView(buffer);

  const writeString = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + pcmByteLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, pcmByteLength, true);

  let writePos = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] * gain));
    view.setInt16(writePos, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    writePos += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

async function getOptionalAuthHeader(): Promise<Record<string, string>> {
  try {
    const stored = await getStoredSession();
    if (stored?.token) {
      return { Authorization: `Bearer ${stored.token}` };
    }
  } catch {
    // ignore
  }
  try {
    const tok = localStorage.getItem("campus_token");
    if (tok) return { Authorization: `Bearer ${tok}` };
  } catch {
    // ignore
  }
  return {};
}

// Single-active-field coordinator so voice input in one field can never populate another.
let activeCoordinator: { fieldId: string; stop: () => void } | null = null;

export function VoiceCommentField({
  fieldId,
  value,
  onChangeValue,
  placeholder,
  rows = 3,
  as = "textarea",
  inputType = "text",
  required = false,
  autoCapitalize,
  disabled = false,
  className = "",
}: {
  fieldId?: string;
  value: string;
  onChangeValue: (nextValue: string) => void;
  placeholder?: string;
  rows?: number;
  as?: "textarea" | "input";
  inputType?: "text" | "tel" | "search" | "email";
  required?: boolean;
  autoCapitalize?: string;
  disabled?: boolean;
  className?: string;
}) {
  const autoId = useId();
  const effectiveFieldId = fieldId || `voice-field-${autoId}`;
  const { activeRole, isTamil, tr } = useLanguage();
  const voiceEnabled = activeRole === "security" || activeRole === "supervisor";

  const speechLocale: SpeechLocale = isTamil ? "ta-IN" : "en-IN";
  const [isListening, setIsListening] = useState(false);
  const [heardVoice, setHeardVoice] = useState(false);
  const [pendingUploads, setPendingUploads] = useState(0);
  const [errorCode, setErrorCode] = useState<VoiceErrorCode | null>(null);

  const recognitionRef = useRef<any>(null);
  const recorderCleanupRef = useRef<(() => void) | null>(null);
  const recorderStopFlushRef = useRef<(() => Promise<void>) | null>(null);
  const audioPipelineRef = useRef<{
    audioCtx: AudioContext;
    source: MediaStreamAudioSourceNode;
    processor: ScriptProcessorNode;
    muteGain: GainNode;
  } | null>(null);
  const uploadQueueRef = useRef<Promise<void>>(Promise.resolve());
  const baseTextRef = useRef<string>(value);
  const latestValueRef = useRef<string>(value);
  const onChangeRef = useRef(onChangeValue);
  const userStoppedRef = useRef<boolean>(false);
  const sessionTokenRef = useRef<number>(0);

  latestValueRef.current = value;
  onChangeRef.current = onChangeValue;
  const isTranscribing = pendingUploads > 0;

  const teardownWebSpeech = () => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          // Ignore teardown errors
        }
      }
    }
  };

  const stopSession = () => {
    userStoppedRef.current = true;
    sessionTokenRef.current += 1;
    teardownWebSpeech();

    if (recorderStopFlushRef.current) {
      const flushFn = recorderStopFlushRef.current;
      recorderStopFlushRef.current = null;
      void flushFn();
    } else if (recorderCleanupRef.current) {
      recorderCleanupRef.current();
      recorderCleanupRef.current = null;
    }

    if (activeCoordinator?.fieldId === effectiveFieldId) {
      activeCoordinator = null;
    }
    setIsListening(false);
    setHeardVoice(false);
  };

  useEffect(() => {
    return () => {
      userStoppedRef.current = true;
      sessionTokenRef.current += 1;
      teardownWebSpeech();
      if (recorderCleanupRef.current) {
        recorderCleanupRef.current();
        recorderCleanupRef.current = null;
      }
      recorderStopFlushRef.current = null;
      if (activeCoordinator?.fieldId === effectiveFieldId) {
        activeCoordinator = null;
      }
    };
  }, [effectiveFieldId]);

  const enqueueChunkTranscription = (
    chunksToSend: Float32Array[],
    sampleRate: number,
    locale: SpeechLocale,
    isFinalStopFlush: boolean
  ) => {
    if (chunksToSend.length === 0) return;

    const wavBlob = encodeWav16kHz(chunksToSend, sampleRate);
    setPendingUploads((n) => n + 1);

    uploadQueueRef.current = uploadQueueRef.current
      .then(async () => {
        const form = new FormData();
        form.append("file", wavBlob, "voice.wav");
        form.append("language", locale);
        form.append("allow_fallback", "false");

        const authHeader = await getOptionalAuthHeader();
        const resp = await fetch(`${API_BASE_URL}/api/v1/speech/transcribe`, {
          method: "POST",
          headers: authHeader,
          body: form,
        });
        if (!resp.ok) {
          if (resp.status === 503) {
            setErrorCode("service-unavailable");
          } else {
            setErrorCode(locale === "ta-IN" ? "tamil-failed" : "english-failed");
          }
          return;
        }
        const data = (await resp.json()) as { text?: string; no_speech?: boolean };
        const text = (data.text || "").trim();
        if (text) {
          setErrorCode(null);
          const merged = mergeDictatedText(latestValueRef.current, text);
          latestValueRef.current = merged;
          onChangeRef.current(merged);
        } else if (isFinalStopFlush && !latestValueRef.current.trim()) {
          setErrorCode(locale === "ta-IN" ? "tamil-failed" : "english-failed");
        }
      })
      .catch(() => {
        setErrorCode(
          typeof navigator !== "undefined" && !navigator.onLine ? "network" : "service-unavailable"
        );
      })
      .finally(() => {
        setPendingUploads((n) => Math.max(0, n - 1));
      });
  };

  const startLiveWavRecorder = async (
    locale: SpeechLocale,
    token: number,
    audioCtx: AudioContext
  ) => {
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
      } catch (constraintErr: any) {
        const name = String(constraintErr?.name || "").toLowerCase();
        if (name.includes("notallowed") || name.includes("permission")) {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      if (sessionTokenRef.current !== token) {
        stream.getTracks().forEach((t) => t.stop());
        if (audioCtx.state !== "closed") {
          void audioCtx.close().catch(() => {});
        }
        return;
      }

      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;
      audioPipelineRef.current = { audioCtx, source, processor, muteGain };

      const sampleRate = audioCtx.sampleRate || 16000;
      const PRE_ROLL_MAX_SAMPLES = Math.round(sampleRate * 0.35);
      const PAUSE_FLUSH_SAMPLES = Math.round(sampleRate * 0.65);
      const MAX_SEGMENT_SAMPLES = Math.round(sampleRate * 3.5);
      const MIN_AUTO_FLUSH_SAMPLES = Math.round(sampleRate * 0.45);

      let preRollChunks: Float32Array[] = [];
      let preRollSamples = 0;
      let activeChunks: Float32Array[] = [];
      let totalSamplesInSegment = 0;
      let segmentPeak = 0;
      let sessionPeak = 0;
      let speechDetectedInSegment = false;
      let silenceSamples = 0;
      let noiseFloor = 0.004;
      let framesObserved = 0;
      let anyPhraseSent = false;

      const flushSegment = (isFinalStopFlush: boolean) => {
        const usePreRollFallback = isFinalStopFlush && !anyPhraseSent;
        const toSend =
          activeChunks.length > 0 ? activeChunks : usePreRollFallback ? preRollChunks : [];
        const segPeak = segmentPeak > 0 ? segmentPeak : sessionPeak;
        const segSamples = activeChunks.length > 0 ? totalSamplesInSegment : preRollSamples;

        activeChunks = [];
        totalSamplesInSegment = 0;
        segmentPeak = 0;
        speechDetectedInSegment = false;
        silenceSamples = 0;

        if (toSend.length === 0 || segPeak === 0) {
          if (isFinalStopFlush && !anyPhraseSent) {
            setErrorCode("no-speech");
          }
          return;
        }
        if (!isFinalStopFlush && segSamples < MIN_AUTO_FLUSH_SAMPLES) {
          return;
        }
        anyPhraseSent = true;
        enqueueChunkTranscription(toSend, sampleRate, locale, isFinalStopFlush);
      };

      processor.onaudioprocess = (ev) => {
        if (sessionTokenRef.current !== token) return;
        const channel = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(channel.length);
        let sumMean = 0;
        for (let i = 0; i < channel.length; i += 1) {
          sumMean += channel[i];
        }
        const dcOffset = sumMean / (channel.length || 1);

        let sumSq = 0;
        let framePeak = 0;
        for (let i = 0; i < channel.length; i += 1) {
          const sample = channel[i] - dcOffset;
          copy[i] = sample;
          sumSq += sample * sample;
          const abs = Math.abs(sample);
          if (abs > framePeak) framePeak = abs;
        }
        const rms = Math.sqrt(sumSq / (channel.length || 1));
        framesObserved += 1;

        if (framePeak > sessionPeak) sessionPeak = framePeak;
        if (framePeak > segmentPeak) segmentPeak = framePeak;

        // Calibrate adaptive noise floor during quiet frames so pauses flush reliably even with room/fan noise
        if (!speechDetectedInSegment) {
          if (framesObserved <= 4) {
            noiseFloor = Math.min(0.025, Math.max(0.002, rms));
          } else {
            noiseFloor = Math.min(
              0.03,
              noiseFloor * 0.92 + Math.min(rms, noiseFloor * 1.5) * 0.08
            );
          }
        }

        const speechThreshold = Math.max(0.0055, noiseFloor * 2.2);
        const silenceThreshold = Math.max(0.0038, noiseFloor * 1.5);

        if (rms >= speechThreshold) {
          if (!speechDetectedInSegment) {
            speechDetectedInSegment = true;
            setHeardVoice(true);
            if (preRollChunks.length > 0) {
              activeChunks = [...preRollChunks];
              totalSamplesInSegment = preRollSamples;
              preRollChunks = [];
              preRollSamples = 0;
            }
          }
          silenceSamples = 0;
          activeChunks.push(copy);
          totalSamplesInSegment += copy.length;
        } else if (speechDetectedInSegment) {
          activeChunks.push(copy);
          totalSamplesInSegment += copy.length;
          if (rms < silenceThreshold) {
            silenceSamples += copy.length;
            if (silenceSamples >= PAUSE_FLUSH_SAMPLES) {
              flushSegment(false);
            }
          } else {
            silenceSamples += Math.round(copy.length * 0.5);
            if (silenceSamples >= PAUSE_FLUSH_SAMPLES) {
              flushSegment(false);
            }
          }
        } else {
          // Maintain ~350ms pre-roll buffer so opening consonants are never clipped
          preRollChunks.push(copy);
          preRollSamples += copy.length;
          while (preRollSamples > PRE_ROLL_MAX_SAMPLES && preRollChunks.length > 1) {
            const dropped = preRollChunks.shift();
            if (dropped) preRollSamples -= dropped.length;
          }
        }

        if (speechDetectedInSegment && totalSamplesInSegment >= MAX_SEGMENT_SAMPLES) {
          flushSegment(false);
        }
      };

      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);

      const cleanupAudio = () => {
        audioPipelineRef.current = null;
        try {
          processor.disconnect();
          source.disconnect();
          muteGain.disconnect();
        } catch {
          // ignore disconnect issues
        }
        stream.getTracks().forEach((t) => t.stop());
        if (audioCtx.state !== "closed") {
          void audioCtx.close().catch(() => {});
        }
      };

      recorderCleanupRef.current = cleanupAudio;
      recorderStopFlushRef.current = async () => {
        cleanupAudio();
        recorderCleanupRef.current = null;
        if (sessionPeak === 0) {
          setErrorCode("audio-capture");
          return;
        }
        flushSegment(true);
      };

      activeCoordinator = { fieldId: effectiveFieldId, stop: stopSession };
      setIsListening(true);
    } catch (err: any) {
      if (audioCtx.state !== "closed") {
        void audioCtx.close().catch(() => {});
      }
      if (sessionTokenRef.current !== token) return;
      if (activeCoordinator?.fieldId === effectiveFieldId) {
        activeCoordinator = null;
      }
      setIsListening(false);
      setHeardVoice(false);
      const errName = String(err?.name || "").toLowerCase();
      if (errName.includes("notallowed") || errName.includes("permission")) {
        setErrorCode("permission-denied");
      } else if (errName.includes("notfound") || errName.includes("devicenotfound")) {
        setErrorCode("audio-capture");
      } else {
        setErrorCode("failed");
      }
    }
  };

  const startWebSpeechFallback = (locale: SpeechLocale, token: number) => {
    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      setErrorCode("unsupported");
      return;
    }

    let recognition: any;
    try {
      recognition = new SpeechRecognitionCtor();
    } catch {
      setErrorCode("unsupported");
      return;
    }

    recognition.lang = locale;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: any) => {
      if (sessionTokenRef.current !== token) return;
      setHeardVoice(true);
      let finals = "";
      let interim = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = res?.[0]?.transcript || "";
        if (!transcript) continue;
        if (res.isFinal) {
          finals = mergeDictatedText(finals, transcript);
        } else {
          interim = mergeDictatedText(interim, transcript);
        }
      }
      const combinedSpeech = mergeDictatedText(finals, interim);
      onChangeRef.current(mergeDictatedText(baseTextRef.current, combinedSpeech));
    };

    recognition.onerror = (event: any) => {
      if (sessionTokenRef.current !== token) return;
      const errCode = String(event?.error || "").toLowerCase();
      if (errCode === "aborted" && userStoppedRef.current) return;
      setErrorCode(mapSpeechError(errCode, locale));
      teardownWebSpeech();
      if (activeCoordinator?.fieldId === effectiveFieldId) {
        activeCoordinator = null;
      }
      setIsListening(false);
      setHeardVoice(false);
    };

    recognition.onend = () => {
      if (sessionTokenRef.current !== token) return;
      if (activeCoordinator?.fieldId === effectiveFieldId) {
        activeCoordinator = null;
      }
      recognitionRef.current = null;
      setIsListening(false);
      setHeardVoice(false);
    };

    try {
      recognitionRef.current = recognition;
      activeCoordinator = { fieldId: effectiveFieldId, stop: stopSession };
      setIsListening(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      if (activeCoordinator?.fieldId === effectiveFieldId) {
        activeCoordinator = null;
      }
      setIsListening(false);
      setErrorCode("failed");
    }
  };

  const startSession = (locale: SpeechLocale) => {
    if (disabled) return;
    setErrorCode(null);
    setHeardVoice(false);

    if (activeCoordinator && activeCoordinator.fieldId !== effectiveFieldId) {
      activeCoordinator.stop();
    }

    const token = sessionTokenRef.current + 1;
    sessionTokenRef.current = token;
    userStoppedRef.current = false;
    baseTextRef.current = latestValueRef.current;

    if (canRecordAudioInBrowser()) {
      // Instantiate AudioContext synchronously inside user click to preserve user-activation state
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      activeCoordinator = { fieldId: effectiveFieldId, stop: stopSession };
      setIsListening(true);
      void startLiveWavRecorder(locale, token, audioCtx);
      return;
    }

    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setErrorCode("insecure-context");
      return;
    }

    startWebSpeechFallback(locale, token);
  };

  const handleToggleMic = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isListening) {
      stopSession();
    } else {
      startSession(speechLocale);
    }
  };

  const errorText = (() => {
    switch (errorCode) {
      case "permission-denied":
        return tr(
          "Microphone permission denied. Please allow microphone access in browser settings.",
          "மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. உலாவி அமைப்புகளில் மைக்ரோஃபோன் அணுகலை அனுமதிக்கவும்."
        );
      case "insecure-context":
        return tr(
          "External browser blocked microphone access on plain HTTP LAN IP. Open http://localhost:8443/ or use HTTPS.",
          "HTTPS இல்லாத IP முகவரியில் வெளி உலாவி மைக்ரோஃபோனைத் தடுக்கிறது. http://localhost:8443/ அல்லது HTTPS-ஐப் பயன்படுத்தவும்."
        );
      case "unsupported":
        return tr(
          "Voice input is not supported in this browser.",
          "இந்த உலாவியில் குரல் உள்ளீடு ஆதரிக்கப்படவில்லை."
        );
      case "no-speech":
        return tr(
          "No speech detected. Speak clearly close to the microphone and try again.",
          "குரல் எதுவும் கண்டறியப்படவில்லை. மைக்ரோஃபோனுக்கு அருகில் தெளிவாகப் பேசி மீண்டும் முயற்சிக்கவும்."
        );
      case "network":
        return tr(
          "Network connection unavailable for speech recognition.",
          "குரல் அறிதலுக்கு இணைய இணைப்பு கிடைக்கவில்லை."
        );
      case "service-unavailable":
        return tr(
          "Speech recognition service is currently unavailable. Please try again.",
          "குரல் அறிதல் சேவை தற்போது கிடைக்கவில்லை. மீண்டும் முயற்சிக்கவும்."
        );
      case "audio-capture":
        return tr(
          "Microphone unavailable or muted. Check your microphone input device.",
          "மைக்ரோஃபோன் கிடைக்கவில்லை அல்லது ஒலி நிறுத்தப்பட்டுள்ளது. சாதனத்தைச் சரிபார்க்கவும்."
        );
      case "tamil-failed":
        return tr(
          "Could not recognize Tamil speech clearly. Speak clearly in Tamil (ta-IN) and try again.",
          "தமிழ் குரலைத் தெளிவாக அடையாளம் காண முடியவில்லை. தமிழில் தெளிவாகப் பேசி மீண்டும் முயற்சிக்கவும்."
        );
      case "english-failed":
        return tr(
          "Could not recognize English speech clearly. Speak clearly in English (en-IN) and try again.",
          "ஆங்கிலக் குரலைத் தெளிவாக அடையாளம் காண முடியவில்லை. ஆங்கிலத்தில் தெளிவாகப் பேசி மீண்டும் முயற்சிக்கவும்."
        );
      case "failed":
        return tr(
          "Speech recognition failed. Please try again.",
          "குரல் அறிதல் தோல்வியடைந்தது. மீண்டும் முயற்சிக்கவும்."
        );
      default:
        return "";
    }
  })();

  if (!voiceEnabled) {
    return as === "textarea" ? (
      <textarea
        rows={rows}
        value={value}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        className={className.trim() || undefined}
        onChange={(e) => {
          if (errorCode) setErrorCode(null);
          onChangeValue(e.target.value);
        }}
      />
    ) : (
      <input
        type={inputType}
        value={value}
        required={required}
        autoCapitalize={autoCapitalize}
        disabled={disabled}
        placeholder={placeholder}
        className={className.trim() || undefined}
        onChange={(e) => {
          if (errorCode) setErrorCode(null);
          onChangeValue(e.target.value);
        }}
      />
    );
  }

  return (
    <div className="voice-field-wrapper">
      <div className={`voice-input-container ${isListening ? "is-listening" : ""}`}>
        {as === "textarea" ? (
          <textarea
            rows={rows}
            value={value}
            required={required}
            disabled={disabled}
            placeholder={placeholder}
            className={`voice-has-controls ${className}`.trim()}
            onChange={(e) => {
              if (errorCode) setErrorCode(null);
              onChangeValue(e.target.value);
            }}
          />
        ) : (
          <input
            type={inputType}
            value={value}
            required={required}
            autoCapitalize={autoCapitalize}
            disabled={disabled}
            placeholder={placeholder}
            className={`voice-has-controls ${className}`.trim()}
            onChange={(e) => {
              if (errorCode) setErrorCode(null);
              onChangeValue(e.target.value);
            }}
          />
        )}

        <div className="voice-controls-inline">
          <button
            type="button"
            className={`voice-mic-btn ${isListening ? "recording" : ""}`}
            disabled={disabled}
            onClick={handleToggleMic}
            title={
              isListening
                ? tr("Stop voice recording", "குரல் பதிவை நிறுத்து")
                : isTamil
                ? tr("Speak in Tamil", "தமிழில் பேசவும்")
                : tr("Speak in English", "ஆங்கிலத்தில் பேசவும்")
            }
            aria-label={
              isListening
                ? tr("Stop voice recording", "குரல் பதிவை நிறுத்து")
                : tr("Start voice input", "குரல் உள்ளீட்டைத் தொடங்கு")
            }
          >
            {isTranscribing && !isListening ? (
              <Loader2 size={13} className="voice-spin" />
            ) : isListening ? (
              <Square size={12} fill="currentColor" />
            ) : (
              <Mic size={14} />
            )}
          </button>
        </div>
      </div>

      {isListening && (
        <div className="voice-listening-indicator" role="status" aria-live="polite">
          <span className="voice-pulse-dot" />
          <span>
            {heardVoice
              ? speechLocale === "ta-IN"
                ? tr(
                    "Hearing Tamil (ta-IN)... Converting automatically on pause.",
                    "தமிழ் குரல் கேட்கிறது (ta-IN)... இடைவெளியில் உரையாகும்."
                  )
                : tr(
                    "Hearing English (en-IN)... Converting automatically on pause.",
                    "ஆங்கிலம் கேட்கிறது (en-IN)... இடைவெளியில் உரையாகும்."
                  )
              : speechLocale === "ta-IN"
              ? tr(
                  "Listening in Tamil (ta-IN)... Speak clearly.",
                  "தமிழில் கேட்கிறது (ta-IN)... தெளிவாகப் பேசவும்."
                )
              : tr(
                  "Listening in English (en-IN)... Speak clearly.",
                  "ஆங்கிலத்தில் கேட்கிறது (en-IN)... தெளிவாகப் பேசவும்."
                )}
          </span>
        </div>
      )}

      {isTranscribing && (
        <div className="voice-listening-indicator" role="status" aria-live="polite">
          <Loader2 size={12} className="voice-spin" />
          <span>{tr("Converting speech to text...", "குரல் உரையாக மாற்றப்படுகிறது...")}</span>
        </div>
      )}

      {errorText && (
        <small className="voice-error-text" role="alert">
          {errorText}
        </small>
      )}
    </div>
  );
}

export function VoiceNoteRecorder({
  value,
  onChangeValue,
  disabled = false,
}: {
  value: string | null;
  onChangeValue: (next: string | null) => void;
  disabled?: boolean;
}) {
  const { tr } = useLanguage();
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorText, setErrorText] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);

  const stopResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      stopResources();
    };
  }, []);

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopResources();
        setRecording(false);
      }
    } else {
      stopResources();
      setRecording(false);
    }
  };

  const startRecording = async () => {
    if (disabled || recording) return;
    setErrorText("");
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setErrorText(tr("Microphone recording requires HTTPS or localhost.", "மைக்ரோஃபோன் பதிவுக்கு HTTPS அல்லது localhost தேவை."));
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErrorText(tr("Audio recording is not supported in this browser.", "இந்த உலாவியில் குரல் பதிவு ஆதரிக்கப்படவில்லை."));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = candidates.find(type => {
        try {
          return MediaRecorder.isTypeSupported(type);
        } catch {
          return false;
        }
      });
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const outType = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: outType });
        chunksRef.current = [];
        stopResources();
        if (!mountedRef.current) return;
        setRecording(false);
        if (blob.size === 0) {
          setErrorText(tr("No audio was captured. Please try again.", "ஒலி எதுவும் பதிவாகவில்லை. மீண்டும் முயற்சிக்கவும்."));
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          if (mountedRef.current && typeof reader.result === "string") {
            onChangeValue(reader.result);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      setRecording(true);
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSec(prev => {
          if (prev + 1 >= 60) {
            stopRecording();
            return 60;
          }
          return prev + 1;
        });
      }, 1000);
    } catch (err: any) {
      stopResources();
      setRecording(false);
      const name = String(err?.name || "").toLowerCase();
      if (name.includes("notallowed") || name.includes("permission")) {
        setErrorText(tr("Microphone permission denied. Allow mic access to record a voice note.", "மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. குரல் குறிப்பைப் பதிவு செய்ய அனுமதி அளிக்கவும்."));
      } else {
        setErrorText(tr("Unable to access microphone. Check your audio device.", "மைக்ரோஃபோனை அணுக முடியவில்லை. ஒலி சாதனத்தைச் சரிபார்க்கவும்."));
      }
    }
  };

  const formattedTime = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  return (
    <div className="voice-note-recorder">
      <div className="voice-note-label-row">
        <span>{tr("Voice Note (Shared with Supervisor & CSO)", "குரல் குறிப்பு (மேற்பார்வையாளர் & CSO உடன் பகிரப்படும்)")}</span>
      </div>

      {recording ? (
        <div className="voice-note-recording-bar">
          <div className="voice-note-status">
            <span className="voice-pulse-dot" />
            <strong>{tr("Recording", "பதிவு செய்யப்படுகிறது")} {formattedTime}</strong>
          </div>
          <button
            type="button"
            className="voice-note-stop-btn"
            onClick={stopRecording}
            disabled={disabled}
          >
            <Square size={12} fill="currentColor" />
            <span>{tr("Stop", "நிறுத்து")}</span>
          </button>
        </div>
      ) : value ? (
        <div className="voice-note-preview-card">
          <audio controls preload="metadata" src={value} className="voice-note-audio-player" />
          <div className="voice-note-preview-actions">
            <button
              type="button"
              className="voice-note-mini-btn"
              onClick={() => void startRecording()}
              disabled={disabled}
            >
              <RotateCcw size={13} />
              <span>{tr("Re-record", "மீண்டும் பதிவு செய்")}</span>
            </button>
            <button
              type="button"
              className="voice-note-mini-btn danger"
              onClick={() => onChangeValue(null)}
              disabled={disabled}
            >
              <Trash2 size={13} />
              <span>{tr("Remove", "நீக்கு")}</span>
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="voice-note-start-btn"
          onClick={() => void startRecording()}
          disabled={disabled}
        >
          <Mic size={15} />
          <span>{tr("Record Voice Note", "குரல் குறிப்பைப் பதிவு செய்")}</span>
        </button>
      )}

      {errorText && (
        <small className="voice-error-text" role="alert">
          {errorText}
        </small>
      )}
    </div>
  );
}

export function LiveCameraCapture({
  onCapture,
  onCancel,
  captureLabel,
  idealWidth = 720,
  idealHeight = 900,
  maxHeight = 240,
}: {
  onCapture: (dataUrl: string) => void;
  onCancel?: () => void;
  captureLabel?: string;
  idealWidth?: number;
  idealHeight?: number;
  maxHeight?: number;
}) {
  const { tr } = useLanguage();
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [torchOn, setTorchOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef(0);
  const autoTorchPendingRef = useRef(true);

  const stopStream = (updateState = true) => {
    sessionIdRef.current += 1;
    const activeStream = streamRef.current;
    streamRef.current = null;
    if (updateState) {
      setCameraActive(false);
      setTorchOn(false);
    }
    void releaseMediaStream(activeStream, videoRef.current);
  };

  useEffect(() => {
    let mounted = true;
    const sessionId = ++sessionIdRef.current;
    setCameraError("");
    setCameraActive(false);
    setTorchOn(false);

    async function start() {
      try {
        const stream =
          cameraFacing === "environment"
            ? await openRearCameraStream(idealWidth, idealHeight, false)
            : await openFrontCameraStream(idealWidth, idealHeight);

        if (!mounted || sessionId !== sessionIdRef.current) {
          void releaseMediaStream(stream);
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        if (!mounted || sessionId !== sessionIdRef.current) {
          streamRef.current = null;
          void releaseMediaStream(stream, videoRef.current);
          return;
        }

        setCameraActive(true);
        const frontStream = isStreamFrontFacing(stream);
        if (cameraFacing === "environment" && !frontStream && autoTorchPendingRef.current) {
          autoTorchPendingRef.current = false;
          void setStreamTorchEnabled(stream, true).then(enabled => {
            if (!mounted || sessionId !== sessionIdRef.current) {
              if (enabled) void setStreamTorchEnabled(stream, false);
              return;
            }
            setTorchOn(enabled);
          });
        } else {
          setTorchOn(false);
        }
      } catch (err: any) {
        if (mounted && sessionId === sessionIdRef.current) {
          setCameraActive(false);
          setTorchOn(false);
          setCameraError(
            err?.message ||
              tr(
                "Unable to open camera. You can upload a photo instead.",
                "கேமராவைத் திறக்க முடியவில்லை. அதற்குப் பதிலாக படத்தைப் பதிவேற்றவும்.",
              ),
          );
        }
      }
    }

    void start();

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopStream(true);
      }
    };
    const handlePageHide = () => stopStream(false);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      stopStream(false);
    };
  }, [cameraFacing, idealWidth, idealHeight]);

  const handleToggleTorch = async () => {
    if (!cameraActive || !streamRef.current || cameraFacing !== "environment") return;
    const next = !torchOn;
    const applied = await setStreamTorchEnabled(streamRef.current, next);
    setTorchOn(applied ? next : false);
  };

  const handleSwitchCamera = () => {
    autoTorchPendingRef.current = false;
    stopStream(true);
    setCameraError("");
    setCameraFacing(prev => (prev === "environment" ? "user" : "environment"));
  };

  const snapPhoto = () => {
    if (!videoRef.current || !cameraActive) return;
    const vw = videoRef.current.videoWidth || idealWidth;
    const vh = videoRef.current.videoHeight || idealHeight;
    const canvas = document.createElement("canvas");
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const mirror = cameraFacing === "user" || isStreamFrontFacing(streamRef.current);
    if (mirror) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    stopStream(false);
    onCapture(dataUrl);
  };

  const mirrorPreview = cameraFacing === "user" || isStreamFrontFacing(streamRef.current);

  return (
    <div className="live-capture-card">
      <div className="live-capture-stage">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="live-capture-video"
          style={{ maxHeight, transform: mirrorPreview ? "scaleX(-1)" : "none" }}
        />
        <div className="live-capture-overlay-top">
          <span className="live-capture-badge">
            {cameraFacing === "environment"
              ? tr("Back Camera", "பின்பக்க கேமரா")
              : tr("Front Camera", "முன்பக்க கேமரா")}
          </span>
          <div className="live-capture-controls">
            <button
              type="button"
              className={`camera-control-btn compact ${torchOn && cameraFacing === "environment" ? "torch-on" : ""}`}
              onClick={() => void handleToggleTorch()}
              disabled={!cameraActive || cameraFacing !== "environment"}
              title={
                cameraFacing !== "environment"
                  ? tr("Flashlight is only available on back camera", "பின்பக்க கேமராவில் மட்டுமே ஃப்ளாஷ் கிடைக்கும்")
                  : torchOn
                  ? tr("Turn off flashlight", "ஃப்ளாஷ்லைட்டை அணைக்கவும்")
                  : tr("Turn on flashlight", "ஃப்ளாஷ்லைட்டை இயக்கவும்")
              }
              aria-label={torchOn ? tr("Turn off flashlight", "ஃப்ளாஷ்லைட்டை அணைக்கவும்") : tr("Turn on flashlight", "ஃப்ளாஷ்லைட்டை இயக்கவும்")}
            >
              {torchOn && cameraFacing === "environment" ? <Flashlight size={16} /> : <FlashlightOff size={16} />}
            </button>
            <button
              type="button"
              className="camera-control-btn compact"
              onClick={handleSwitchCamera}
              title={
                cameraFacing === "environment"
                  ? tr("Switch to front camera", "முன்பக்க கேமராவிற்கு மாற்றவும்")
                  : tr("Switch to back camera", "பின்பக்க கேமராவிற்கு மாற்றவும்")
              }
              aria-label={
                cameraFacing === "environment"
                  ? tr("Switch to front camera", "முன்பக்க கேமராவிற்கு மாற்றவும்")
                  : tr("Switch to back camera", "பின்பக்க கேமராவிற்கு மாற்றவும்")
              }
            >
              <SwitchCamera size={16} />
            </button>
            {onCancel && (
              <button
                type="button"
                className="camera-control-btn compact"
                onClick={() => {
                  stopStream(false);
                  onCancel();
                }}
                title={tr("Close camera", "கேமரா மூடு")}
                aria-label={tr("Close camera", "கேமரா மூடு")}
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
        {!cameraActive && !cameraError && (
          <div className="live-capture-status">{tr("Starting back camera…", "பின்பக்க கேமரா தொடங்கப்படுகிறது…")}</div>
        )}
      </div>

      {cameraError && (
        <small style={{ display: "block", color: "#dc2626", fontSize: 11, padding: "8px 10px", background: "#fef2f2" }}>
          {cameraError}
        </small>
      )}

      <div className="live-capture-toolbar">
        <button
          type="button"
          className="live-capture-chip-btn"
          onClick={() => void handleToggleTorch()}
          disabled={!cameraActive || cameraFacing !== "environment"}
        >
          {torchOn && cameraFacing === "environment" ? <Flashlight size={14} /> : <FlashlightOff size={14} />}
          <span>{torchOn && cameraFacing === "environment" ? tr("Flash ON", "ஃப்ளாஷ் ON") : tr("Flash OFF", "ஃப்ளாஷ் OFF")}</span>
        </button>
        <button
          type="button"
          className="live-capture-chip-btn"
          onClick={handleSwitchCamera}
        >
          <SwitchCamera size={14} />
          <span>{cameraFacing === "environment" ? tr("Use Front Camera", "முன்பக்க கேமரா") : tr("Use Back Camera", "பின்பக்க கேமரா")}</span>
        </button>
      </div>

      <button
        type="button"
        className="btn btn-primary"
        style={{ width: "100%", borderRadius: 0 }}
        disabled={!cameraActive}
        onClick={snapPhoto}
      >
        <Camera size={15} />
        {captureLabel || tr("Capture Photo", "புகைப்படம் எடு")}
      </button>
    </div>
  );
}

export function ProofPhotoPicker({
  photo,
  onChangePhoto,
  label,
}: {
  photo: string | null;
  onChangePhoto: (next: string | null) => void;
  label?: string;
}) {
  const { tr } = useLanguage();
  const [cameraOpen, setCameraOpen] = useState(false);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = evt => {
      if (typeof evt.target?.result === "string") {
        onChangePhoto(evt.target.result);
        setCameraOpen(false);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="proof-photo-picker" style={{ textAlign: "left", marginTop: 8 }}>
      <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#334155", marginBottom: 6 }}>
        {label || tr("Photo Attachment (Upload or Take Photo)", "புகைப்பட இணைப்பு (பதிவேற்று அல்லது புகைப்படம் எடு)")}
      </span>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label className="btn btn-secondary" style={{ cursor: "pointer", flex: "1 1 130px", justifyContent: "center", fontSize: 12 }}>
          <ImagePlus size={15} />
          {tr("Upload Photo", "படம் பதிவேற்று")}
          <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: "none" }} />
        </label>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ flex: "1 1 130px", justifyContent: "center", fontSize: 12 }}
          onClick={() => setCameraOpen(prev => !prev)}
        >
          <Camera size={15} />
          {cameraOpen ? tr("Close Camera", "கேமரா மூடு") : tr("Take Photo", "புகைப்படம் எடு")}
        </button>
      </div>
      {cameraOpen && (
        <LiveCameraCapture
          captureLabel={tr("Capture Proof Photo", "ஆதாரப் படத்தை எடு")}
          onCancel={() => setCameraOpen(false)}
          onCapture={(dataUrl) => {
            onChangePhoto(dataUrl);
            setCameraOpen(false);
          }}
        />
      )}
      {photo && (
        <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 10, padding: 8, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
          <img src={photo} alt="Proof preview" style={{ width: 52, height: 52, objectFit: "cover", borderRadius: 8, border: "2px solid #cbd5e1" }} />
          <div style={{ flex: 1, fontSize: 12, color: "#334155" }}>
            <strong>{tr("Photo attached", "புகைப்படம் இணைக்கப்பட்டது")}</strong>
          </div>
          <button type="button" className="text-action" onClick={() => onChangePhoto(null)}>
            {tr("Remove", "நீக்கு")}
          </button>
        </div>
      )}
    </div>
  );
}
