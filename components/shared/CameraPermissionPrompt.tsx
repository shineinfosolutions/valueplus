"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Camera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CameraBlockedSteps, askCamera, cameraState } from "@/components/shared/CameraHelp";

/** Everyone signed in is asked, except suppliers (they never scan or take photos). */
const NO_CAMERA_ROLES = ["supplier"];
/** "Later" hides the box for this long only; it comes back again and again until the camera is allowed. */
const LATER_MS = 5 * 60 * 1000;
const LATER_KEY = "camera-prompt-later-until";

/**
 * Asks for the camera permission whenever it is not given (owner, 2026-11-17; again and again, every browser and the
 * installed app, 2026-11-21). "Allow camera" asks the phone at once; when the camera is blocked, it shows the steps for
 * that phone with "Check again". Checked when the app opens, when it comes back to the screen and every minute.
 * Browsers that cannot report the permission (iPhone Safari, Firefox) are checked by whether the camera has a name,
 * which browsers give only once it is allowed.
 */
export function CameraPermissionPrompt() {
  const { data: session, status: authStatus } = useSession();
  const role = String((session?.user as any)?.role || "").toLowerCase();
  const wanted = authStatus === "authenticated" && !!role && !NO_CAMERA_ROLES.includes(role);
  const [state, setState] = useState<"granted" | "prompt" | "denied" | "unknown">("unknown");
  const [laterUntil, setLaterUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [checking, setChecking] = useState(false);

  const recheck = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    setState(await cameraState());
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (!wanted) return;
    try {
      setLaterUntil(Number(localStorage.getItem(LATER_KEY)) || 0);
    } catch {
      /* private mode */
    }
    void recheck();
    let status: PermissionStatus | null = null;
    navigator.permissions
      ?.query({ name: "camera" as PermissionName })
      .then((st) => {
        status = st;
        st.onchange = () => void recheck();
      })
      .catch(() => {});
    const onVisible = () => document.visibilityState === "visible" && void recheck();
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => void recheck(), 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
      if (status) status.onchange = null;
    };
  }, [wanted, recheck]);

  if (!wanted || state === "granted" || state === "unknown" || now < laterUntil) return null;

  const allow = async () => {
    setChecking(true);
    const r = await askCamera();
    setState(r === "granted" ? "granted" : await cameraState().then((s) => (s === "granted" ? "granted" : "denied")));
    setChecking(false);
  };
  const later = () => {
    const until = Date.now() + LATER_MS;
    setLaterUntil(until);
    try {
      localStorage.setItem(LATER_KEY, String(until));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="fixed inset-x-3 top-16 z-[95] mx-auto max-w-md rounded-xl border border-amber-300 bg-amber-50 p-3 shadow-lg sm:top-4">
      <div className="flex items-start gap-2.5">
        <Camera className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1 text-xs text-amber-900">
          {state === "prompt" ? (
            <>
              <p className="font-black">Allow the camera</p>
              <p>The camera is needed to scan barcodes and take product photos. Tap Allow camera, then Allow on the phone&apos;s question.</p>
            </>
          ) : (
            <>
              <p className="text-sm font-black text-rose-700">🚫 Camera permission is blocked</p>
              <p className="font-semibold">The camera is blocked for this website, so the phone will not ask again. To switch it on:</p>
              <CameraBlockedSteps className="mt-1" />
            </>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" className="h-7 bg-amber-600 text-xs font-bold text-white hover:bg-amber-700" disabled={checking} onClick={allow}>
              {checking ? "Checking..." : state === "prompt" ? "Allow camera" : "Check again"}
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={later}>
              Later (5 min)
            </Button>
          </div>
        </div>
        <button type="button" aria-label="Close for 5 minutes" onClick={later} className="shrink-0 rounded-full p-1 text-amber-700 hover:bg-amber-100">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
