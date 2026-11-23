"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CameraError } from "@/components/shared/CameraHelp";

/**
 * Scan the barcode on a product's serial-number sticker with the device camera. The camera stays open until a code
 * is read; then a still photo of that moment (the sticker with the barcode) is handed back with the code, so the
 * scan itself is the serial-number photo.
 *
 * Uses the browser's own BarcodeDetector where it exists (fast, Chrome on Android), else ZXing (works in every
 * browser). The ZXing library is loaded only when it is needed.
 */
/** Formats asked of the browser's own reader (named as BarcodeDetector names them). */
const NATIVE_FORMATS = ["code_128", "code_39", "code_93", "ean_13", "ean_8", "upc_a", "upc_e", "itf", "codabar", "qr_code", "data_matrix"];
/** How often a camera frame is checked: native reader / ZXing. */
const NATIVE_INTERVAL_MS = 40;
/** The camera zoom asked for at the start where the camera can zoom: a far / small barcode is read at once. */
const START_ZOOM = 2;
const ZXING_DELAY_MS = 40;
/** No barcode read for this long → "barcode is not clear" message. */
const UNCLEAR_AFTER_MS = 4000;

export function BarcodeScanner({
  open,
  onClose,
  onScan,
  title = "Scan the serial number barcode",
  accept,
  onTypeInstead,
}: {
  open: boolean;
  onClose: () => void;
  /** `code` is the text of the barcode; `photo` is a JPEG of the camera view when it was read. */
  onScan: (code: string, photo: File) => void;
  title?: string;
  /**
   * Optional check of each code read: `true` takes it; a message string skips it, shows the message and keeps
   * scanning (e.g. the box's company barcode when the serial number is wanted). When several barcodes are in view,
   * the first one accepted is taken.
   */
  accept?: (code: string) => true | string;
  /** When the camera cannot read the code: a "Type it instead" button (owner, 2026-11-23: the Mobile audit's IMEI). */
  onTypeInstead?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  // "Check again" after the camera was allowed in the settings: opens the camera once more.
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [unclear, setUnclear] = useState(false);
  const [skipped, setSkipped] = useState("");
  // The latest callbacks, so the camera is not restarted when the parent re-renders.
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  onScanRef.current = onScan;
  onCloseRef.current = onClose;
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  // The camera's zoom and torch, where the phone allows them (owner, 2026-11-21: read the barcode at once, even held
  // in the hand at a distance).
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [torchOk, setTorchOk] = useState(false);
  const [torch, setTorch] = useState(false);
  const applyZoom = (z: number) => {
    const t: any = trackRef.current;
    if (!t || !zoomRange) return;
    const v = Math.min(zoomRange.max, Math.max(zoomRange.min, z));
    t.applyConstraints({ advanced: [{ zoom: v }] }).then(() => setZoom(v)).catch(() => {});
  };
  const toggleTorch = () => {
    const t: any = trackRef.current;
    if (!t) return;
    t.applyConstraints({ advanced: [{ torch: !torch }] }).then(() => setTorch(!torch)).catch(() => {});
  };

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let controls: { stop: () => void } | null = null;
    let unclearTimer: ReturnType<typeof setTimeout> | null = null;
    setError("");
    setReady(false);
    setUnclear(false);
    setSkipped("");
    setZoomRange(null);
    setTorchOk(false);
    setTorch(false);
    trackRef.current = null;

    // Zoom in a little at the start (a barcode held away is read at once) and offer the torch, where the camera can.
    const setUpTrack = (stream: MediaStream | null) => {
      const t: any = stream?.getVideoTracks?.()[0];
      if (!t) return;
      trackRef.current = t;
      const caps: any = t.getCapabilities?.() || {};
      if (caps.zoom && Number(caps.zoom.max) > Number(caps.zoom.min || 1)) {
        const range = { min: Number(caps.zoom.min) || 1, max: Number(caps.zoom.max) };
        setZoomRange(range);
        const z = Math.min(range.max, START_ZOOM);
        t.applyConstraints({ advanced: [{ zoom: z }] }).then(() => setZoom(z)).catch(() => {});
      }
      if (caps.torch) setTorchOk(true);
    };

    // Called once with the first code read: takes the still photo, stops the camera and hands both back.
    const finish = (rawCode: string) => {
      const v = videoRef.current;
      if (stopped || !v || !v.videoWidth) return;
      const code = String(rawCode || "").trim();
      if (!code) return;
      const verdict = acceptRef.current ? acceptRef.current(code) : true;
      if (verdict !== true) {
        setSkipped(verdict);
        return;
      }
      stopped = true;
      if (unclearTimer) clearTimeout(unclearTimer);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1280 / v.videoWidth);
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          controls?.stop();
          if (!blob) {
            onCloseRef.current();
            return;
          }
          // Named like the in-app camera's photos, which is what the server accepts from delivery staff.
          onScanRef.current(code, new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
          onCloseRef.current();
        },
        "image/jpeg",
        0.85
      );
    };

    // Nothing read after a few seconds: tell the user the barcode is not clear, so they move closer / steady it
    // instead of waiting.
    const startUnclearTimer = () => {
      unclearTimer = setTimeout(() => {
        if (!stopped) setUnclear(true);
      }, UNCLEAR_AFTER_MS);
    };

    const constraints: MediaStreamConstraints = {
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        // Continuous autofocus where the camera supports it; ignored elsewhere.
        advanced: [{ focusMode: "continuous" } as any],
      },
      audio: false,
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot open the camera.");

        // 1. The browser's own barcode reader (Chrome on Android) — much faster than decoding in JavaScript.
        const Native: any = (window as any).BarcodeDetector;
        if (Native) {
          try {
            const supported: string[] = await Native.getSupportedFormats();
            const formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
            if (formats.length > 0) {
              const detector = new Native({ formats });
              const stream = await navigator.mediaDevices.getUserMedia(constraints);
              const v = videoRef.current;
              if (stopped || !v) {
                stream.getTracks().forEach((t) => t.stop());
                return;
              }
              v.srcObject = stream;
              await v.play();
              setUpTrack(stream);
              controls = {
                stop: () => {
                  stream.getTracks().forEach((t) => t.stop());
                  if (videoRef.current) videoRef.current.srcObject = null;
                },
              };
              if (stopped) {
                controls.stop();
                return;
              }
              setReady(true);
              startUnclearTimer();
              // Every other frame the middle band of the picture (where the red line is) is read on its own, enlarged:
              // a small barcode among other things is found much sooner.
              const crop = document.createElement("canvas");
              let frame = 0;
              const tick = async () => {
                if (stopped) return;
                try {
                  if (v.readyState >= 2) {
                    let source: any = v;
                    if (frame++ % 2 === 1 && v.videoWidth) {
                      const w = Math.round(v.videoWidth * 0.8);
                      const h = Math.round(v.videoHeight * 0.4);
                      const sx = Math.round((v.videoWidth - w) / 2);
                      const sy = Math.round((v.videoHeight - h) / 2);
                      const scale = Math.min(2, 1600 / w);
                      crop.width = Math.round(w * scale);
                      crop.height = Math.round(h * scale);
                      const ctx = crop.getContext("2d");
                      if (ctx) {
                        ctx.imageSmoothingEnabled = false;
                        ctx.drawImage(v, sx, sy, w, h, 0, 0, crop.width, crop.height);
                        source = crop;
                      }
                    }
                    const found: any[] = (await detector.detect(source)) || [];
                    // Several barcodes on the sticker: take the first one accepted, else report the first skipped.
                    for (const f of found) {
                      if (f?.rawValue) finish(f.rawValue);
                      if (stopped) return;
                    }
                  }
                } catch {
                  /* a frame that could not be read — try the next one */
                }
                setTimeout(tick, NATIVE_INTERVAL_MS);
              };
              tick();
              return;
            }
          } catch {
            /* fall through to ZXing */
            controls?.stop();
            controls = null;
            if (stopped) return;
          }
        }

        // 2. ZXing (every other browser).
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        if (stopped || !videoRef.current) return;
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.ITF,
          BarcodeFormat.CODABAR,
          BarcodeFormat.QR_CODE,
          BarcodeFormat.DATA_MATRIX,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: ZXING_DELAY_MS });
        controls = await reader.decodeFromConstraints(constraints, videoRef.current, (result) => {
          if (result) finish(result.getText());
        });
        if (stopped) controls.stop();
        else {
          setUpTrack((videoRef.current?.srcObject as MediaStream) || null);
          setReady(true);
          startUnclearTimer();
        }
      } catch (e: any) {
        setError(e?.name === "NotAllowedError" ? "Camera permission is blocked. Allow the camera for this site and try again." : e?.message || "Could not open the camera.");
      }
    })();

    return () => {
      stopped = true;
      if (unclearTimer) clearTimeout(unclearTimer);
      controls?.stop();
    };
  }, [open, attempt]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Point the camera at the barcode (it can be in your hand). It is read by itself; use 2x / 3x for a small or far barcode.</DialogDescription>
        </DialogHeader>
        {error ? (
          <CameraError error={error} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <div className="relative">
            <video ref={videoRef} playsInline muted className="w-full rounded-xl bg-black" />
            <div className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-rose-500/80" />
            {!ready && <p className="absolute inset-0 flex items-center justify-center text-xs font-semibold text-white">Opening the camera...</p>}
          </div>
        )}
        {!error && ready && (zoomRange || torchOk) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {zoomRange &&
              [1, 2, 3, 4]
                .filter((z) => z >= zoomRange.min && z <= zoomRange.max)
                .map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => applyZoom(z)}
                    className={`rounded-full border px-3 py-1 text-xs font-bold ${Math.abs(zoom - z) < 0.05 ? "border-[#3F63AD] bg-[#3F63AD] text-white" : "border-slate-300 text-slate-600"}`}
                  >
                    {z}x
                  </button>
                ))}
            {torchOk && (
              <button type="button" onClick={toggleTorch} className={`ml-auto rounded-full border px-3 py-1 text-xs font-bold ${torch ? "border-amber-400 bg-amber-100 text-amber-900" : "border-slate-300 text-slate-600"}`}>
                🔦 {torch ? "Light on" : "Light"}
              </button>
            )}
          </div>
        )}
        {!error && skipped && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs font-semibold text-rose-800">{skipped}</p>
        )}
        {!error && unclear && !skipped && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900">
            Barcode is not clear. Hold the phone steady, bring it a little closer, and make sure there is light and no glare on the sticker.
          </p>
        )}
        <DialogFooter>
          {onTypeInstead && (
            <Button variant={unclear ? "default" : "outline"} onClick={onTypeInstead}>
              ⌨️ {unclear ? "Not reading? Type it" : "Type it instead"}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
