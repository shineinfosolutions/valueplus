"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Camera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hasCashierDuties } from "@/lib/cashier-duty";

/** Staff who scan barcodes and take product / delivery photos. */
const CAMERA_ROLES = ["salesman", "sales", "cashier", "manager", "warehouse", "driver"];

/**
 * Asks for the camera permission when it is not given yet (owner, 2026-11-17), for the staff who scan and take photos:
 * "Allow camera" asks the browser at once; when it was blocked, it says how to switch it on in the browser. Shown
 * once per session after "Later". Browsers that cannot tell (no Permissions API for the camera) are not asked here;
 * they ask when the camera is first opened.
 */
export function CameraPermissionPrompt() {
  const { data: session } = useSession();
  const role = String((session?.user as any)?.role || "").toLowerCase();
  const wanted = CAMERA_ROLES.includes(role) || hasCashierDuties(role, (session?.user as any)?.designation);
  const [state, setState] = useState<"granted" | "prompt" | "denied" | "unknown">("unknown");
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!wanted) return;
    try {
      if (sessionStorage.getItem("camera-prompt-later") === "1") setHidden(true);
    } catch {
      /* private mode: just show it */
    }
    let status: PermissionStatus | null = null;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || !navigator.permissions?.query) return;
        status = await navigator.permissions.query({ name: "camera" as PermissionName });
        setState(status.state as any);
        status.onchange = () => setState((status?.state as any) || "unknown");
      } catch {
        /* this browser cannot report the camera permission */
      }
    })();
    return () => {
      if (status) status.onchange = null;
    };
  }, [wanted]);

  if (!wanted || hidden || (state !== "prompt" && state !== "denied")) return null;

  const allow = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      stream.getTracks().forEach((t) => t.stop());
      setState("granted");
    } catch {
      setState("denied");
    }
  };
  const later = () => {
    setHidden(true);
    try {
      sessionStorage.setItem("camera-prompt-later", "1");
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="fixed inset-x-3 top-16 z-[95] mx-auto max-w-md rounded-xl border border-amber-300 bg-amber-50 p-3 shadow-lg sm:top-4">
      <div className="flex items-start gap-2.5">
        <Camera className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1 text-xs text-amber-900">
          <p className="font-black">Allow the camera</p>
          {state === "prompt" ? (
            <p>The camera is needed to scan barcodes and take product photos.</p>
          ) : (
            <p>The camera is blocked for this site. Open the browser&apos;s site settings (the lock icon next to the address), set Camera to Allow, then reload.</p>
          )}
          <div className="mt-2 flex gap-2">
            {state === "prompt" && (
              <Button size="sm" className="h-7 bg-amber-600 text-xs font-bold text-white hover:bg-amber-700" onClick={allow}>
                Allow camera
              </Button>
            )}
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={later}>
              Later
            </Button>
          </div>
        </div>
        <button type="button" aria-label="Close" onClick={later} className="shrink-0 rounded-full p-1 text-amber-700 hover:bg-amber-100">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
