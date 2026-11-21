"use client";

/**
 * How to switch the camera on for this site when it is blocked, for the phone / browser in use (owner, 2026-11-21).
 * No app can switch a blocked camera on by itself; these are the steps for the person to do it.
 */
export type CameraDevice = "iphone" | "android-app" | "android" | "computer";

export function cameraDevice(): CameraDevice {
  if (typeof navigator === "undefined") return "computer";
  const ua = navigator.userAgent || "";
  const standalone = typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone);
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator as any).maxTouchPoints > 1)) return "iphone";
  if (/Android/i.test(ua)) return standalone ? "android-app" : "android";
  return "computer";
}

const STEPS: Record<CameraDevice, string[]> = {
  android: [
    "Tap the lock icon (or ⋮ > ⓘ) next to the website address at the top.",
    "Tap Permissions (or Site settings) > Camera.",
    "Choose Allow.",
    "Come back here and tap Check again.",
  ],
  "android-app": [
    "Open the phone's Settings > Apps > Chrome > Permissions > Camera, and choose Allow.",
    "Then open Chrome, go to this website, tap the lock icon > Permissions > Camera > Allow.",
    "Come back to the app and tap Check again.",
  ],
  iphone: [
    "Tap “aA” (or the ⋯ menu) next to the website address.",
    "Tap Website Settings > Camera > Allow.",
    "Or: iPhone Settings > Safari (or Chrome) > Camera > Allow.",
    "Come back here and tap Check again.",
  ],
  computer: [
    "Click the lock icon next to the website address.",
    "Set Camera to Allow.",
    "Click Check again (or reload the page).",
  ],
};

export function CameraBlockedSteps({ className = "" }: { className?: string }) {
  const steps = STEPS[cameraDevice()];
  return (
    <ol className={`list-decimal space-y-0.5 pl-4 ${className}`}>
      {steps.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  );
}

/**
 * Whether the camera is allowed, without opening it: the Permissions API where the browser has it; otherwise a camera
 * listed with its name (browsers name cameras only once the camera is allowed).
 */
export async function cameraState(): Promise<"granted" | "prompt" | "denied"> {
  // A device with no camera at all (e.g. an office computer): nothing to ask.
  try {
    const devices = await navigator.mediaDevices?.enumerateDevices?.();
    if (Array.isArray(devices) && devices.length > 0 && !devices.some((d) => d.kind === "videoinput")) return "granted";
  } catch {
    /* ignore */
  }
  try {
    if (navigator.permissions?.query) {
      const st = await navigator.permissions.query({ name: "camera" as PermissionName });
      if (st.state === "granted" || st.state === "denied" || st.state === "prompt") return st.state;
    }
  } catch {
    /* this browser cannot report the camera permission */
  }
  try {
    const devices = await navigator.mediaDevices?.enumerateDevices?.();
    if ((devices || []).some((d) => d.kind === "videoinput" && d.label)) return "granted";
  } catch {
    /* ignore */
  }
  return "prompt";
}

/** Opens the camera for a moment so the browser asks; "denied" when it was refused or is blocked. */
export async function askCamera(): Promise<"granted" | "denied"> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    stream.getTracks().forEach((t) => t.stop());
    return "granted";
  } catch (e: any) {
    // No camera on this device: nothing to ask.
    if (e?.name === "NotFoundError" || e?.name === "OverconstrainedError") return "granted";
    return "denied";
  }
}

/** The camera could not open: a blocked camera shows the steps to allow it and "Check again"; other errors their text. */
export function CameraError({ error, onRetry }: { error: string; onRetry: () => void }) {
  const blocked = /permission is blocked/i.test(error);
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
      {blocked ? (
        <>
          <p className="text-sm font-black">🚫 Camera permission is blocked</p>
          <p className="font-bold">The camera is blocked for this website, so the phone will not ask again. To switch it on:</p>
          <CameraBlockedSteps className="mt-1" />
        </>
      ) : (
        <p>{error}</p>
      )}
      <button type="button" onClick={onRetry} className="mt-2 rounded-md bg-rose-600 px-3 py-1.5 font-bold text-white">
        Check again
      </button>
    </div>
  );
}
