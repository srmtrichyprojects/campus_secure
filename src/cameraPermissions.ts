import { Capacitor } from "@capacitor/core";
import { Camera } from "@capacitor/camera";

let grantedCameraPermission = false;
let pendingPermissionRequest: Promise<boolean> | null = null;
let pendingStreamRelease: Promise<void> | null = null;

/**
 * Ensures camera permission is granted without repeatedly prompting once granted.
 * Returns true when granted (or when browser prompt will handle it), false if explicitly denied.
 */
export async function ensureCameraPermission(): Promise<boolean> {
  if (grantedCameraPermission) {
    return true;
  }
  if (pendingPermissionRequest) {
    return pendingPermissionRequest;
  }

  pendingPermissionRequest = (async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        const status = await Camera.checkPermissions();
        if (status.camera === "granted") {
          grantedCameraPermission = true;
          return true;
        }
        const requested = await Camera.requestPermissions({ permissions: ["camera"] });
        if (requested.camera === "granted") {
          grantedCameraPermission = true;
          return true;
        }
        return requested.camera !== "denied";
      }

      if (typeof navigator !== "undefined" && navigator.permissions?.query) {
        try {
          const perm = await navigator.permissions.query({ name: "camera" as PermissionName });
          if (perm.state === "granted") {
            grantedCameraPermission = true;
            return true;
          }
          if (perm.state === "denied") {
            return false;
          }
        } catch {
          // Permissions API for "camera" is unsupported in some WebViews; let getUserMedia prompt once.
        }
      }
      return true;
    } catch (err) {
      console.warn("Camera permission request error:", err);
      return true;
    } finally {
      pendingPermissionRequest = null;
    }
  })();

  return pendingPermissionRequest;
}

export function markCameraPermissionGranted(): void {
  grantedCameraPermission = true;
}

function isPermissionDeniedError(err: unknown): boolean {
  const name = String((err as { name?: string })?.name || "");
  const message = String((err as { message?: string })?.message || "");
  return (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError" ||
    /permission|denied/i.test(message)
  );
}

function isTrackFrontFacing(track: MediaStreamTrack | undefined): boolean {
  if (!track) return false;
  const settings = track.getSettings?.() as { facingMode?: string } | undefined;
  if (settings?.facingMode === "user") return true;
  const label = (track.label || "").toLowerCase();
  if (
    /\b(front|user|selfie|facetime)\b/i.test(label) &&
    !/\b(back|rear|environment|world)\b/i.test(label)
  ) {
    return true;
  }
  return false;
}

/**
 * Stops all tracks on a MediaStream, turning off torch/flashlight first when active.
 * Tracks the pending release so a subsequent camera open never races with teardown.
 */
export function releaseMediaStream(
  stream: MediaStream | null | undefined,
  videoEl?: HTMLVideoElement | null,
): Promise<void> {
  if (videoEl && videoEl.srcObject) {
    videoEl.srcObject = null;
  }
  if (!stream) {
    return pendingStreamRelease ?? Promise.resolve();
  }

  const tracks = stream.getTracks();
  const stopAll = async () => {
    await Promise.all(
      tracks.map(async (track) => {
        try {
          if (track.kind === "video" && track.readyState === "live") {
            const caps = track.getCapabilities?.() as { torch?: boolean } | undefined;
            if (caps?.torch) {
              await Promise.race([
                track.applyConstraints({
                  advanced: [{ torch: false }],
                } as unknown as MediaTrackConstraints),
                new Promise((resolve) => setTimeout(resolve, 150)),
              ]).catch(() => {});
            }
          }
        } catch {
          // Ignore devices/drivers without torch capability on teardown.
        } finally {
          try {
            track.stop();
          } catch {
            // Ignore already-stopped tracks.
          }
        }
      }),
    );
  };

  const releasePromise = stopAll().finally(() => {
    if (pendingStreamRelease === releasePromise) {
      pendingStreamRelease = null;
    }
  });
  pendingStreamRelease = releasePromise;
  return releasePromise;
}

/**
 * Returns true if the live video track advertises torch (flashlight) hardware support.
 */
export function isStreamTorchSupported(stream: MediaStream | null | undefined): boolean {
  if (!stream) return false;
  const videoTrack = stream.getVideoTracks().find((t) => t.readyState === "live");
  if (!videoTrack) return false;
  const caps = videoTrack.getCapabilities?.() as { torch?: boolean } | undefined;
  return Boolean(caps?.torch);
}

/**
 * Enables or disables the camera torch (flashlight) on a live video stream.
 * Fails gracefully on devices without flashlight hardware.
 */
export async function setStreamTorchEnabled(
  stream: MediaStream | null | undefined,
  enabled: boolean,
): Promise<boolean> {
  if (!stream) return false;
  const videoTrack = stream.getVideoTracks().find((t) => t.readyState === "live");
  if (!videoTrack) return false;

  const caps = videoTrack.getCapabilities?.() as { torch?: boolean } | undefined;
  if (!caps?.torch) {
    return false;
  }

  const applyTorch = async () => {
    await videoTrack.applyConstraints({
      advanced: [{ torch: enabled }],
    } as unknown as MediaTrackConstraints);
  };

  try {
    await applyTorch();
    return true;
  } catch (err) {
    if (enabled && videoTrack.readyState === "live") {
      // Some Android Camera2 WebViews need a short warm-up window right after play().
      await new Promise((resolve) => setTimeout(resolve, 180));
      if (videoTrack.readyState !== "live") return false;
      try {
        await applyTorch();
        return true;
      } catch (retryErr) {
        console.warn("Flashlight/torch unavailable on this device:", retryErr);
        return false;
      }
    }
    console.warn("Could not toggle flashlight/torch:", err);
    return false;
  }
}

export function isStreamFrontFacing(stream: MediaStream | null | undefined): boolean {
  if (!stream) return false;
  const videoTrack = stream.getVideoTracks()[0];
  return isTrackFrontFacing(videoTrack);
}

/**
 * Opens a rear-facing ("environment") camera stream first (auto-detecting physical rear lenses).
 * When strictRear is false, falls back to any available camera only if the device has no rear camera (e.g., laptops).
 */
export async function openRearCameraStream(
  idealWidth = 640,
  idealHeight = 800,
  strictRear = true,
): Promise<MediaStream> {
  if (pendingStreamRelease) {
    await pendingStreamRelease;
  }

  const permissionGranted = await ensureCameraPermission();
  if (!permissionGranted) {
    throw new Error("Camera access permission was denied. Please enable camera permission in settings.");
  }

  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera access is not supported on this device.");
  }

  const verifyRearStream = (stream: MediaStream): MediaStream => {
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack || isTrackFrontFacing(videoTrack)) {
      void releaseMediaStream(stream);
      throw new Error("Back camera is unavailable on this device.");
    }
    markCameraPermissionGranted();
    return stream;
  };

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { exact: "environment" },
        width: { ideal: idealWidth },
        height: { ideal: idealHeight },
      },
      audio: false,
    });
    return verifyRearStream(stream);
  } catch (primaryErr) {
    if (isPermissionDeniedError(primaryErr)) {
      throw new Error("Camera access permission was denied. Please allow camera access and try again.");
    }

    // Retry strict facingMode without optional resolution hints before enumerating explicit rear devices.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: "environment" } },
        audio: false,
      });
      return verifyRearStream(stream);
    } catch (strictErr) {
      if (isPermissionDeniedError(strictErr)) {
        throw new Error("Camera access permission was denied. Please allow camera access and try again.");
      }

      try {
        const devices = await navigator.mediaDevices.enumerateDevices?.();
        const rearDevice = (devices || []).find(
          (d) =>
            d.kind === "videoinput" &&
            /\b(back|rear|environment|world)\b/i.test(d.label || "") &&
            !/\b(front|user|selfie|facetime)\b/i.test(d.label || ""),
        );
        if (rearDevice?.deviceId) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: rearDevice.deviceId } },
            audio: false,
          });
          return verifyRearStream(stream);
        }
      } catch (enumErr) {
        if (isPermissionDeniedError(enumErr)) {
          throw new Error("Camera access permission was denied. Please allow camera access and try again.");
        }
      }

      if (!strictRear) {
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: "environment",
              width: { ideal: idealWidth },
              height: { ideal: idealHeight },
            },
            audio: false,
          });
          markCameraPermissionGranted();
          return fallbackStream;
        } catch (idealErr) {
          if (isPermissionDeniedError(idealErr)) {
            throw new Error("Camera access permission was denied. Please allow camera access and try again.");
          }
          try {
            const anyStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            markCameraPermissionGranted();
            return anyStream;
          } catch (anyErr) {
            if (isPermissionDeniedError(anyErr)) {
              throw new Error("Camera access permission was denied. Please allow camera access and try again.");
            }
          }
        }
      }

      throw new Error(
        "Back camera is unavailable on this device. Rear camera is required for face scanning.",
      );
    }
  }
}

/**
 * Opens the front-facing ("user") camera stream after any active rear stream has released.
 */
export async function openFrontCameraStream(
  idealWidth = 640,
  idealHeight = 800,
): Promise<MediaStream> {
  if (pendingStreamRelease) {
    await pendingStreamRelease;
  }

  const permissionGranted = await ensureCameraPermission();
  if (!permissionGranted) {
    throw new Error("Camera access permission was denied. Please enable camera permission in settings.");
  }

  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera access is not supported on this device.");
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: idealWidth },
        height: { ideal: idealHeight },
      },
      audio: false,
    });
    markCameraPermissionGranted();
    return stream;
  } catch (primaryErr) {
    if (isPermissionDeniedError(primaryErr)) {
      throw new Error("Camera access permission was denied. Please allow camera access and try again.");
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      markCameraPermissionGranted();
      return stream;
    } catch (fallbackErr) {
      if (isPermissionDeniedError(fallbackErr)) {
        throw new Error("Camera access permission was denied. Please allow camera access and try again.");
      }
      throw new Error("Front camera is unavailable on this device.");
    }
  }
}
