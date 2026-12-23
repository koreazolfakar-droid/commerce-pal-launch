import { useEffect, useRef, useState } from "react";
import { Flashlight, X } from "lucide-react";
import type { IScannerControls } from "@zxing/browser";
import { useLanguage } from "@/dashboard/i18n";

/** A code must leave the picture for this long before it counts again. */
const SAME_CODE_GAP_MS = 1200;

export function CameraScanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const { lang } = useLanguage();
  const L = (en: string, ar: string) => (lang === "ar" ? ar : en);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const [status, setStatus] = useState<"starting" | "ready" | "blocked" | "missing">("starting");
  const [torch, setTorch] = useState<boolean | null>(null);

  useEffect(() => {
    let stopped = false;
    const lastSeen = new Map<string, number>();
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera API");
        // Never reached on the server; this keeps the library out of the Worker.
        if (import.meta.env.SSR) return;
        const { BrowserMultiFormatOneDReader } = await import("@zxing/browser");
        if (stopped || !videoRef.current) return;
        // Retail and carton labels only. The library's all-format reader also
        // writes a console warning for every frame without a code.
        const reader = new BrowserMultiFormatOneDReader(undefined, {
          delayBetweenScanAttempts: 120,
        });
        const controls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } },
          videoRef.current,
          (result) => {
            if (!result || stopped) return;
            const code = result.getText();
            const now = Date.now();
            const seenAt = lastSeen.get(code) ?? 0;
            lastSeen.set(code, now);
            if (now - seenAt > SAME_CODE_GAP_MS) onCodeRef.current(code);
          },
        );
        if (stopped) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setTorch(controls.switchTorch ? false : null);
        setStatus("ready");
      } catch (error) {
        if (!stopped)
          setStatus(
            (error as { name?: string })?.name === "NotAllowedError" ? "blocked" : "missing",
          );
      }
    })();
    return () => {
      stopped = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, []);

  const failed = status === "blocked" || status === "missing";
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-slate-950 text-white">
      {failed ? (
        <div role="alert" className="grid gap-3 p-4 text-sm">
          <p>
            {status === "blocked"
              ? L(
                  "The camera is blocked. Allow it in the browser settings, then reload this page.",
                  "الكاميرا محجوبة. اسمح باستخدامها من إعدادات المتصفح ثم أعد تحميل الصفحة.",
                )
              : L(
                  "No camera was found. You can keep using the scanner or type the code.",
                  "لم نجد كاميرا. يمكنك متابعة المسح بالقارئ أو كتابة الكود.",
                )}
          </p>
          <div className="flex gap-2">
            {status === "blocked" ? (
              // A full reload also picks up the dashboard camera permission when
              // this page was reached from the storefront without one.
              <button
                type="button"
                className="dashboard-button"
                onClick={() => window.location.reload()}
              >
                {L("Reload page", "إعادة تحميل الصفحة")}
              </button>
            ) : null}
            <button type="button" className="dashboard-button" onClick={onClose}>
              {L("Close camera", "إغلاق الكاميرا")}
            </button>
          </div>
        </div>
      ) : (
        <div className="relative">
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label={L("Camera view", "صورة الكاميرا")}
            className="h-40 w-full object-cover sm:h-64"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-[12%] inset-y-[28%] rounded-lg border-2 border-white/80"
          />
          <p className="absolute inset-x-0 bottom-0 bg-slate-950/70 px-3 py-2 text-center text-xs">
            {status === "starting"
              ? L("Starting the camera…", "جارٍ تشغيل الكاميرا…")
              : L(
                  "To count the same item again, move it away and back.",
                  "لعدّ نفس الصنف مرة ثانية، أبعده ثم قرّبه من جديد.",
                )}
          </p>
          <div className="absolute end-2 top-2 flex gap-2">
            {torch !== null ? (
              <button
                type="button"
                aria-pressed={torch}
                aria-label={L("Flashlight", "الضوء")}
                className="grid size-11 place-items-center rounded-lg bg-slate-950/70"
                onClick={() => {
                  const next = !torch;
                  void controlsRef.current?.switchTorch?.(next).then(
                    () => setTorch(next),
                    () => setTorch(null),
                  );
                }}
              >
                <Flashlight className="size-5" />
              </button>
            ) : null}
            <button
              type="button"
              aria-label={L("Close camera", "إغلاق الكاميرا")}
              className="grid size-11 place-items-center rounded-lg bg-slate-950/70"
              onClick={onClose}
            >
              <X className="size-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
