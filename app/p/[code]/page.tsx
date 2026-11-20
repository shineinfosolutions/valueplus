"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

/**
 * Delivery photos from the WhatsApp group link (no sign-in; the code expires after 30 days). Small previews; a tap
 * opens the photo full screen, with next / previous.
 */
export default function DeliveryPhotosPage() {
  const params = useParams();
  const code = String(params?.code || "");
  const [data, setData] = useState<{ invoiceNumber: string; customerName: string; products: string[]; count: number } | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  // Swipe left / right on the full photo for the next / previous one.
  const [touchX, setTouchX] = useState<number | null>(null);

  useEffect(() => {
    if (!code) return;
    fetch(`/api/track/photos?c=${encodeURIComponent(code)}`)
      .then((r) => r.json())
      .then((j) => (j.success ? setData(j.data) : setError(j.error || "This photo link is not valid.")))
      .catch(() => setError("Could not load the photos. Check the connection."));
  }, [code]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (open === null || !data) return;
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight") setOpen((n) => (n === null ? n : (n + 1) % data.count));
      if (e.key === "ArrowLeft") setOpen((n) => (n === null ? n : (n - 1 + data.count) % data.count));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, data]);

  const src = (n: number) => `/api/track/photos?c=${encodeURIComponent(code)}&n=${n}`;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-5">
      <div className="mx-auto max-w-2xl">
        <p className="text-xs font-black uppercase tracking-wider text-[#30539C]">Value Plus · Delivery photos</p>
        {error && <p className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700">{error}</p>}
        {!error && !data && <p className="mt-6 text-sm text-slate-500">Loading...</p>}
        {data && (
          <>
            <h1 className="mt-1 text-lg font-black text-slate-900">Bill {data.invoiceNumber}</h1>
            <p className="text-sm text-slate-600">{data.customerName}</p>
            <p className="mt-1 text-xs text-slate-500">{data.products.join(", ")}</p>
            {data.count === 0 && <p className="mt-6 text-sm text-slate-500">No photos on this bill yet.</p>}
            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {Array.from({ length: data.count }, (_, n) => (
                <button key={n} type="button" onClick={() => setOpen(n)} className="aspect-square overflow-hidden rounded-lg border bg-white">
                  <img src={src(n)} alt={`Photo ${n + 1}`} loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-slate-400">Tap a photo to see it full size.</p>
          </>
        )}
      </div>

      {data && open !== null && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/95" onClick={() => setOpen(null)}>
          <div className="flex items-center justify-between p-3 text-sm text-white">
            <span>
              {open + 1} / {data.count}
            </span>
            <button type="button" className="rounded-md px-3 py-1 font-bold" onClick={() => setOpen(null)}>
              ✕ Close
            </button>
          </div>
          <div
            className="flex flex-1 items-center justify-center p-2"
            onTouchStart={(e) => setTouchX(e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (touchX === null) return;
              const dx = e.changedTouches[0].clientX - touchX;
              setTouchX(null);
              if (Math.abs(dx) < 40 || data.count < 2) return;
              setOpen(dx < 0 ? (open + 1) % data.count : (open - 1 + data.count) % data.count);
            }}
          >
            <img src={src(open)} alt={`Photo ${open + 1}`} className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
          </div>
          {data.count > 1 && (
            <div className="flex justify-between p-4" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="rounded-lg bg-white/15 px-5 py-2 font-bold text-white" onClick={() => setOpen((open - 1 + data.count) % data.count)}>
                ‹ Previous
              </button>
              <button type="button" className="rounded-lg bg-white/15 px-5 py-2 font-bold text-white" onClick={() => setOpen((open + 1) % data.count)}>
                Next ›
              </button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
