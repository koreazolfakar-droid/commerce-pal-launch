import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Camera,
  CheckCircle2,
  ImageOff,
  Loader2,
  Plus,
  ScanLine,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
  XCircle,
} from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { useLocation } from "wouter";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import {
  createDraftFromScans,
  loadScanExceptions,
  loadScanState,
  resetScans,
  sendScan,
  undoScan,
  type ScanException,
  type ScanLine as Line,
  type ScanState,
} from "@/dashboard/data/receivingScan";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";
import {
  createScanQueue,
  normalizeScanCode,
  scanErrorMessage,
  type QueueSnapshot,
  type ScanCondition,
  type ScanRequest,
  type ScanResult,
} from "@/dashboard/lib/receivingScan";
import { expectedFree, paidAmount, stockLevelWarning } from "@/dashboard/lib/receivingTerms";
import { CameraScanner } from "./CameraScanner";
import { ExceptionList } from "./ExceptionList";
import {
  DismissExceptionDialog,
  LinkBarcodeDialog,
  RejectUnitsDialog,
  type RejectedUnits,
} from "./ScanDialogs";
import { playScanFeedback, readScanMuted, saveScanMuted } from "./scanFeedback";
import { OUTCOME_TEXT } from "./scanText";

type Saved = {
  pending: ScanRequest[];
  invoice: string;
  receiver: string;
  notes: string;
  rejections: RejectedUnits[];
};
type Notice =
  | { kind: "result"; result: ScanResult; request: ScanRequest }
  | { kind: "error"; message: string; code: string | null };

const panel = "rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-5";
const field =
  "mt-1.5 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

const storageKey = (poId: string) => `space-call:receiving-scan:${poId}`;

function readSaved(poId: string): Saved {
  const empty: Saved = { pending: [], invoice: "", receiver: "", notes: "", rejections: [] };
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey(poId)) ?? "null");
    return saved && Array.isArray(saved.pending) ? { ...empty, ...saved } : empty;
  } catch {
    return empty;
  }
}

/** Keeps "7 / 10" in reading order inside Arabic text. */
function Ratio({ value, total }: { value: number; total: number }) {
  return (
    <span dir="ltr" className="tabular-nums">
      {value} / {total}
    </span>
  );
}

function ProductImage({ url, className }: { url: string | null | undefined; className: string }) {
  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-muted ${className}`}
    >
      {url ? (
        <img src={url} alt="" className="size-full object-contain" />
      ) : (
        <ImageOff className="size-6 text-muted-foreground" aria-hidden="true" />
      )}
    </span>
  );
}

export function ScanSession({ poId }: { poId: string }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [, navigate] = useLocation();
  const { role } = useDashboardIdentity();
  const isAdmin = role === "admin";

  const saved = useMemo(() => readSaved(poId), [poId]);
  const [state, setState] = useState<ScanState | null>(null);
  useDashboardRecordLabel(state?.poNumber);
  const [exceptions, setExceptions] = useState<ScanException[]>([]);
  const [loadError, setLoadError] = useState("");
  const [queue, setQueue] = useState<QueueSnapshot>({ pending: saved.pending, stalled: false });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [text, setText] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [condition, setCondition] = useState<ScanCondition>("usable");
  const [camera, setCamera] = useState(false);
  const [muted, setMuted] = useState(readScanMuted);
  const [invoice, setInvoice] = useState(saved.invoice);
  const [receiver, setReceiver] = useState(saved.receiver);
  const [notes, setNotes] = useState(saved.notes);
  const [rejections, setRejections] = useState(saved.rejections);
  const [rejecting, setRejecting] = useState(false);
  const [finishError, setFinishError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [closing, setClosing] = useState<ScanException | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const scanPanelRef = useRef<HTMLElement>(null);
  const queueRef = useRef<ReturnType<typeof createScanQueue> | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const arRef = useRef(ar);
  arRef.current = ar;
  // Bumped by every answer, so a slower refresh never overwrites a newer count.
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const started = ++revision.current;
    try {
      const [next, open] = await Promise.all([loadScanState(poId), loadScanExceptions(poId)]);
      if (started !== revision.current) return;
      setState(next);
      setExceptions(open);
      setLoadError("");
    } catch (error) {
      if (started === revision.current) setLoadError(scanErrorMessage(error, arRef.current));
    }
  }, [poId]);

  useEffect(() => {
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  useEffect(() => {
    let timer = 0;
    const refreshSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), 350);
    };
    const instance = createScanQueue({
      initial: readSaved(poId).pending,
      send: (request) => sendScan(poId, request),
      onChange: setQueue,
      onRefused: (error, request) => {
        playScanFeedback(false, mutedRef.current);
        setNotice({
          kind: "error",
          message: scanErrorMessage(error, arRef.current),
          code: request.code,
        });
        refreshSoon();
      },
      onResult: (result, request) => {
        revision.current++;
        playScanFeedback(result.result === "accepted", mutedRef.current);
        setNotice({ kind: "result", result, request });
        if (result.result === "accepted" && !result.replayed) {
          setState(
            (current) =>
              current && {
                ...current,
                lines: current.lines.map((line) =>
                  line.poItemId === result.poItemId
                    ? {
                        ...line,
                        counted: result.counted ?? line.counted + result.units,
                        [result.condition]: line[result.condition] + result.units,
                      }
                    : line,
                ),
              },
          );
        }
        refreshSoon();
      },
    });
    queueRef.current = instance;
    instance.retry();
    const resume = () => instance.retry();
    const poll = window.setInterval(resume, 8000);
    window.addEventListener("online", resume);
    return () => {
      instance.close();
      window.clearInterval(poll);
      window.clearTimeout(timer);
      window.removeEventListener("online", resume);
    };
  }, [poId, refresh]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        storageKey(poId),
        JSON.stringify({
          pending: queue.pending,
          invoice,
          receiver,
          notes,
          rejections,
        } satisfies Saved),
      );
    } catch {
      // Storage is optional; counted scans are already in the database.
    }
  }, [poId, queue.pending, invoice, receiver, notes, rejections]);

  const scan = useCallback(
    (raw: string | null, options: { item?: string; from?: ScanRequest } = {}) => {
      let code: string | null = null;
      if (raw !== null) {
        const normalized = normalizeScanCode(raw);
        if (!normalized.code) return;
        code = normalized.code;
        if (normalized.wrongLayout) {
          playScanFeedback(false, mutedRef.current);
          setNotice({
            kind: "error",
            code,
            message: arRef.current
              ? "لغة الكيبورد عربية. بدّلها إلى الإنكليزية ثم امسح من جديد."
              : "The keyboard is set to Arabic. Switch it to English and scan again.",
          });
          return;
        }
      }
      const count = options.from?.quantity ?? Number(quantity);
      if (!Number.isInteger(count) || count < 1 || count > 10000) {
        playScanFeedback(false, mutedRef.current);
        setNotice({
          kind: "error",
          code,
          message: scanErrorMessage("scan_quantity_invalid", arRef.current),
        });
        return;
      }
      queueRef.current?.add({
        requestId: crypto.randomUUID(),
        code,
        poItemId: options.item ?? null,
        quantity: count,
        condition: options.from?.condition ?? condition,
      });
      setQuantity("1");
    },
    [condition, quantity],
  );

  // On a phone, keep both the camera picture and the result in view.
  useEffect(() => {
    if (camera) scanPanelRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [camera]);

  const open = state?.blockedReason === null;
  const dialogOpen = confirmReset || linkCode !== null || closing !== null;

  // A scanner types wherever the focus is. Send its keys to the scan field
  // unless the person is writing in another field or a dialog is open.
  useEffect(() => {
    if (!open || dialogOpen) return;
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.length !== 1 || event.key === " ") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, dialogOpen]);

  function submitScan() {
    // Read the field itself: a scanner can press Enter before React re-renders.
    scan(inputRef.current?.value ?? text);
    setText("");
  }

  async function act(work: () => Promise<ScanState>) {
    setBusy(true);
    try {
      const next = await work();
      revision.current++;
      setState(next);
      setNotice(null);
    } catch (error) {
      toast.error(scanErrorMessage(error, ar));
      void refresh();
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    if (!invoice.trim()) {
      setFinishError(scanErrorMessage("invoice number is required", ar));
      return;
    }
    setBusy(true);
    setFinishError("");
    try {
      const id = await createDraftFromScans({
        poId,
        invoiceNumber: invoice.trim(),
        employeeLabel: receiver.trim(),
        notes: notes.trim(),
        rejections,
      });
      setInvoice("");
      setNotes("");
      setRejections([]);
      toast.success(
        L("Draft ready. Check costs, then approve.", "المسودة جاهزة. راجع التكلفة ثم اعتمدها."),
      );
      navigate(`/dashboard/receivings/${id}`);
    } catch (error) {
      setFinishError(scanErrorMessage(error, ar));
      void refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!state) {
    return loadError ? (
      <DashboardLoadError message={loadError} onRetry={() => void refresh()} />
    ) : (
      <div className="grid gap-4" aria-busy="true" aria-label={L("Loading", "جارٍ التحميل")}>
        <div className="h-16 animate-pulse rounded-2xl bg-muted" />
        <div className="h-40 animate-pulse rounded-2xl bg-muted" />
        <div className="h-64 animate-pulse rounded-2xl bg-muted" />
      </div>
    );
  }

  const counted = state.lines.reduce((sum, line) => sum + line.counted, 0);
  const remaining = state.lines.reduce((sum, line) => sum + line.remaining, 0);
  const amount = state.lines.reduce((sum, line) => sum + owed(line), 0);
  const lastAccepted = state.recent.find((entry) => entry.result === "accepted" && !entry.undone);
  // What was just scanned goes first; finished lines go last.
  const activeLine = notice?.kind === "result" ? notice.result.poItemId : null;
  const lines = [...state.lines].sort(
    (a, b) =>
      Number(b.poItemId === activeLine) - Number(a.poItemId === activeLine) ||
      Number(a.counted >= a.remaining) - Number(b.counted >= b.remaining),
  );

  return (
    <div className="pb-4">
      <PageHeader
        eyebrow="Commerce / Receiving"
        title={state.supplierName}
        description={L(
          `Order ${state.poNumber}. Stock changes only after the draft is approved.`,
          `الطلب ${state.poNumber}. لا يتغيّر المخزون إلا بعد اعتماد المسودة.`,
        )}
      >
        <button
          type="button"
          className="dashboard-button"
          aria-pressed={muted}
          onClick={() => {
            saveScanMuted(!muted);
            setMuted(!muted);
          }}
        >
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          {muted ? L("Sound off", "الصوت مطفأ") : L("Sound on", "الصوت شغّال")}
        </button>
        <button
          type="button"
          className="dashboard-button"
          onClick={() => navigate(`/dashboard/purchase-orders/${poId}`)}
        >
          {L("View order", "عرض الطلب")}
        </button>
      </PageHeader>

      {loadError ? (
        <div className="mb-4">
          <DashboardLoadError message={loadError} onRetry={() => void refresh()} />
        </div>
      ) : null}

      {state.blockedReason ? (
        <section className={`${panel} mb-4 flex flex-wrap items-center gap-3`} role="status">
          <p className="min-w-0 flex-1 basis-60 text-sm font-medium">
            {scanErrorMessage(
              state.blockedReason === "draft_exists"
                ? "receiving_draft_exists"
                : "purchase_order_not_open",
              ar,
            )}
          </p>
          {state.draftId ? (
            <button
              type="button"
              className="dashboard-button dashboard-button-primary"
              onClick={() => navigate(`/dashboard/receivings/${state.draftId}`)}
            >
              {L("Open draft", "فتح المسودة")}
            </button>
          ) : null}
        </section>
      ) : null}

      {/* A scan saved offline can be refused after the order closed: never hide it. */}
      {!open && notice?.kind === "error" ? (
        <div className="mb-4" role="alert">
          <NoticeCard
            notice={notice}
            lines={state.lines}
            ar={ar}
            onPick={() => undefined}
            onLink={setLinkCode}
          />
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="grid min-w-0 gap-4">
          {open ? (
            <section
              ref={scanPanelRef}
              className={`${panel} scroll-mt-20`}
              aria-label={L("Scan", "المسح")}
            >
              <div className="grid gap-3">
                <div className="flex gap-2">
                  <div className="relative min-w-0 flex-1">
                    <ScanLine
                      aria-hidden="true"
                      className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                    />
                    <input
                      ref={inputRef}
                      value={text}
                      onChange={(event) => setText(event.target.value)}
                      onKeyDown={(event) => {
                        // Scanners end with Enter, some with Tab.
                        const typed = event.currentTarget.value.trim() !== "";
                        const tab = event.key === "Tab" && !event.shiftKey && typed;
                        if (event.key !== "Enter" && !tab) return;
                        event.preventDefault();
                        submitScan();
                      }}
                      autoComplete="off"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="done"
                      data-testid="receiving-scan-input"
                      aria-label={L("Barcode or SKU", "الباركود أو SKU")}
                      placeholder={L("Scan a barcode or type SKU", "امسح الباركود أو اكتب SKU")}
                      className="h-14 w-full rounded-xl border border-border bg-background pe-3 ps-11 text-base text-foreground outline-none focus:border-primary focus:ring-4 focus:ring-primary/15"
                    />
                  </div>
                  <button
                    type="button"
                    aria-pressed={camera}
                    aria-label={L("Scan with camera", "المسح بالكاميرا")}
                    className="dashboard-button !min-h-14 !w-14 !p-0"
                    onClick={() => setCamera(!camera)}
                  >
                    <Camera className="size-5" aria-hidden="true" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <div
                    role="group"
                    aria-label={L("Condition", "الحالة")}
                    className="flex rounded-xl border border-border p-1"
                  >
                    {(["usable", "damaged"] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={condition === value}
                        onClick={() => setCondition(value)}
                        className={`min-h-10 rounded-lg px-4 font-medium ${
                          condition !== value
                            ? "text-muted-foreground"
                            : value === "damaged"
                              ? "bg-destructive text-destructive-foreground"
                              : "bg-foreground text-background"
                        }`}
                      >
                        {value === "usable" ? L("Good", "سليم") : L("Damaged", "تالف")}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2">
                    {L("Quantity for next scan", "كمية المسحة التالية")}
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      step={1}
                      inputMode="numeric"
                      value={quantity}
                      onChange={(event) => setQuantity(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        inputRef.current?.focus();
                      }}
                      className="h-11 w-20 rounded-lg border border-border bg-background px-2 text-center tabular-nums"
                    />
                  </label>
                </div>
              </div>

              {camera ? (
                <div className="mt-3">
                  <CameraScanner onCode={scan} onClose={() => setCamera(false)} />
                </div>
              ) : null}

              {queue.pending.length ? (
                <div
                  role="status"
                  className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
                >
                  {queue.stalled ? (
                    <WifiOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  )}
                  <span className="flex-1">
                    {queue.stalled
                      ? L(
                          `${queue.pending.length} scans saved on this device, waiting for the connection.`,
                          `${queue.pending.length} مسحات محفوظة على هذا الجهاز بانتظار الاتصال.`,
                        )
                      : L(
                          `Checking ${queue.pending.length}…`,
                          `جارٍ التحقق من ${queue.pending.length}…`,
                        )}
                  </span>
                  {queue.stalled ? (
                    <button
                      type="button"
                      className="dashboard-button"
                      onClick={() => queueRef.current?.retry()}
                    >
                      {L("Try again", "حاول من جديد")}
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div aria-live="assertive" className="mt-3">
                {notice ? (
                  <NoticeCard
                    notice={notice}
                    lines={state.lines}
                    ar={ar}
                    onPick={(item) =>
                      notice.kind === "result" &&
                      scan(notice.request.code, { item, from: notice.request })
                    }
                    onLink={setLinkCode}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {L(
                      "Ready. The product and its picture appear here after each scan.",
                      "جاهز. يظهر المنتج وصورته هنا بعد كل مسحة.",
                    )}
                  </p>
                )}
              </div>
            </section>
          ) : null}

          <section className={panel} aria-label={L("Items on this order", "أصناف الطلب")}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base font-semibold">{L("Items on this order", "أصناف الطلب")}</h2>
              <p className="text-sm text-muted-foreground">
                <Ratio value={counted} total={remaining} />
              </p>
            </div>
            <ul className="mt-2 divide-y divide-border">
              {lines.map((line) => (
                <LineRow
                  key={line.poItemId}
                  line={line}
                  currency={state.currency}
                  ar={ar}
                  active={line.poItemId === activeLine}
                  onAdd={
                    open && line.counted < line.remaining
                      ? () => scan(null, { item: line.poItemId })
                      : null
                  }
                />
              ))}
            </ul>
          </section>

          {exceptions.length ? (
            <section className={panel}>
              <h2 className="text-base font-semibold">{L("Refused items", "عناصر مرفوضة")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {L("None of these were counted.", "لم يُحتسب أي منها.")}
              </p>
              <ExceptionList
                items={exceptions}
                onLink={(item) => setLinkCode(item.code)}
                onDismiss={setClosing}
              />
            </section>
          ) : null}
        </div>

        {open ? (
          <aside className="grid gap-4 lg:sticky lg:top-20">
            <section className={panel} aria-label={L("Finish", "الإنهاء")}>
              <p className="text-sm text-muted-foreground">{L("Counted now", "المعدود الآن")}</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight">
                <Ratio value={counted} total={remaining} />
              </p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{
                    width: `${remaining ? Math.min(100, (counted / remaining) * 100) : 0}%`,
                  }}
                />
              </div>
              <p className="mt-3 flex justify-between gap-2 text-sm">
                <span className="text-muted-foreground">
                  {L("Value at order cost", "القيمة بسعر الطلب")}
                </span>
                <bdi className="font-semibold tabular-nums">
                  {formatMoney(amount, state.currency)}
                </bdi>
              </p>

              <div className="mt-4 grid gap-3 border-t border-border pt-4 text-sm">
                <label className="font-medium">
                  {L("Supplier invoice number", "رقم فاتورة المورّد")}
                  <input
                    value={invoice}
                    maxLength={120}
                    onChange={(event) => setInvoice(event.target.value)}
                    className={`${field} h-11`}
                  />
                </label>
                <label className="font-medium">
                  {L("Received by (optional)", "المستلم (اختياري)")}
                  <input
                    value={receiver}
                    maxLength={120}
                    onChange={(event) => setReceiver(event.target.value)}
                    className={`${field} h-11`}
                  />
                </label>
                <label className="font-medium">
                  {L("Notes (optional)", "ملاحظات (اختياري)")}
                  <textarea
                    value={notes}
                    maxLength={2000}
                    rows={2}
                    onChange={(event) => setNotes(event.target.value)}
                    className={`${field} py-2.5`}
                  />
                </label>
                {rejections.length ? (
                  <ul className="grid gap-2">
                    {rejections.map((item) => (
                      <li
                        key={item.poItemId}
                        data-testid="scan-rejection"
                        className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-medium">
                            {state.lines.find((line) => line.poItemId === item.poItemId)?.title}
                          </span>
                          <span className="block break-words text-xs text-muted-foreground">
                            {L("Rejected", "مرفوض")} {item.quantity} · {item.reason}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="dashboard-button !w-11 !p-0"
                          aria-label={L("Remove rejection", "حذف الرفض")}
                          onClick={() =>
                            setRejections((current) =>
                              current.filter((entry) => entry.poItemId !== item.poItemId),
                            )
                          }
                        >
                          <XCircle className="size-4" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <button
                  type="button"
                  className="dashboard-button"
                  onClick={() => setRejecting(true)}
                >
                  {L("Record rejected units", "تسجيل قطع مرفوضة")}
                </button>
                {finishError ? (
                  <p role="alert" className="font-medium text-destructive">
                    {finishError}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="dashboard-button dashboard-button-primary"
                  disabled={
                    busy || (counted === 0 && !rejections.length) || queue.pending.length > 0
                  }
                  onClick={() => void finish()}
                >
                  {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                  {L("Create receiving draft", "إنشاء مسودة الاستلام")}
                </button>
                <p className="text-xs text-muted-foreground">
                  {counted === 0 && !rejections.length
                    ? L("Scan at least one item first.", "امسح عنصراً واحداً على الأقل.")
                    : L(
                        "Next you can edit costs, add gifts, photos and IMEI, then approve.",
                        "بعدها تعدّل التكلفة وتضيف الهدايا والصور وIMEI ثم تعتمد.",
                      )}
                </p>
              </div>
            </section>

            {state.recent.length ? (
              <section className={panel}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">{L("Last scans", "آخر المسحات")}</h2>
                  <button
                    type="button"
                    className="dashboard-button"
                    disabled={busy || !lastAccepted || queue.pending.length > 0}
                    onClick={() => lastAccepted && void act(() => undoScan(lastAccepted.scanId))}
                  >
                    <Undo2 className="size-4" aria-hidden="true" />
                    {L("Undo last", "تراجع عن الأخيرة")}
                  </button>
                </div>
                <ul className="mt-2 max-h-80 divide-y divide-border overflow-y-auto text-sm">
                  {state.recent.map((entry) => (
                    <li
                      key={entry.scanId}
                      className={`flex items-center gap-2 py-2 ${entry.undone ? "opacity-50" : ""}`}
                    >
                      {entry.result === "accepted" ? (
                        <CheckCircle2
                          className="size-4 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate ${entry.undone ? "line-through" : ""}`}>
                          {entry.title ?? <bdi>{entry.code}</bdi>}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {entry.undone
                            ? L("Undone", "تم التراجع")
                            : entry.result === "accepted"
                              ? [
                                  entry.condition === "damaged" ? L("Damaged", "تالف") : "",
                                  entry.method === "manual" ? L("Counted by hand", "عدّ يدوي") : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || L("Counted", "تم العدّ")
                              : entry.result === "ambiguous"
                                ? L("Shared code, not counted", "كود مشترك، لم يُحتسب")
                                : OUTCOME_TEXT[entry.result][ar ? 1 : 0]}
                        </span>
                      </span>
                      {entry.result === "accepted" ? (
                        <span dir="ltr" className="font-semibold tabular-nums">
                          +{entry.units}
                        </span>
                      ) : null}
                      {entry.result === "accepted" && !entry.undone ? (
                        <button
                          type="button"
                          disabled={busy || queue.pending.length > 0}
                          aria-label={L(`Undo ${entry.title}`, `تراجع عن ${entry.title}`)}
                          className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-50"
                          onClick={() => void act(() => undoScan(entry.scanId))}
                        >
                          <Undo2 className="size-4" aria-hidden="true" />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {counted ? (
                  <button
                    type="button"
                    className="mt-3 min-h-10 text-sm font-medium text-destructive underline-offset-4 hover:underline"
                    disabled={busy || queue.pending.length > 0}
                    onClick={() => setConfirmReset(true)}
                  >
                    {L("Start the count again", "بدء العدّ من جديد")}
                  </button>
                ) : null}
              </section>
            ) : null}
          </aside>
        ) : null}
      </div>

      <DashboardConfirmDialog
        open={confirmReset}
        title={L("Start the count again?", "بدء العدّ من جديد؟")}
        description={L(
          `This clears the ${counted} pieces counted so far, including scans from other devices.`,
          `سيُلغى عدّ ${counted} قطعة، بما فيها مسحات الأجهزة الأخرى.`,
        )}
        confirmLabel={L("Clear count", "إلغاء العدّ")}
        destructive
        pending={busy}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => void act(() => resetScans(poId)).then(() => setConfirmReset(false))}
      />
      {linkCode !== null ? (
        <LinkBarcodeDialog
          code={linkCode}
          supplierId={state.supplierId}
          supplierName={state.supplierName}
          lines={state.lines}
          isAdmin={isAdmin}
          onClose={() => setLinkCode(null)}
          onSaved={() => {
            setLinkCode(null);
            setNotice(null);
            void refresh();
          }}
        />
      ) : null}
      {closing ? (
        <DismissExceptionDialog
          exception={closing}
          onClose={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            void refresh();
          }}
        />
      ) : null}
      {rejecting ? (
        <RejectUnitsDialog
          lines={state.lines}
          onClose={() => setRejecting(false)}
          onAdd={(units) => {
            // One entry per product: a second one replaces the first.
            setRejections((current) => [
              ...current.filter((entry) => entry.poItemId !== units.poItemId),
              units,
            ]);
            setRejecting(false);
          }}
        />
      ) : null}
    </div>
  );
}

function NoticeCard({
  notice,
  lines,
  ar,
  onPick,
  onLink,
}: {
  notice: Notice;
  lines: Line[];
  ar: boolean;
  onPick: (poItemId: string) => void;
  onLink: (code: string) => void;
}) {
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  if (notice.kind === "error") {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <XCircle className="size-6 shrink-0 text-destructive" aria-hidden="true" />
        <div>
          <p className="font-semibold">{notice.message}</p>
          {notice.code ? <bdi className="text-xs text-muted-foreground">{notice.code}</bdi> : null}
        </div>
      </div>
    );
  }

  const { result } = notice;
  const line = lines.find((entry) => entry.poItemId === result.poItemId);
  const ok = result.result === "accepted";
  if (result.result === "ambiguous") {
    return (
      <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4">
        <p className="font-semibold">{OUTCOME_TEXT.ambiguous[ar ? 1 : 0]}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {L("These items share one barcode.", "هذه الأصناف لها نفس الباركود.")}
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {lines
            .filter((entry) => result.candidates.includes(entry.poItemId))
            .map((entry) => (
              <button
                key={entry.poItemId}
                type="button"
                onClick={() => onPick(entry.poItemId)}
                className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-card p-2 text-start text-sm font-medium hover:border-primary"
              >
                <ProductImage url={entry.imageUrl} className="size-14" />
                <span className="min-w-0 flex-1 break-words">{entry.title}</span>
              </button>
            ))}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="receiving-scan-result"
      data-result={result.result}
      className={`flex items-center gap-4 rounded-xl border p-3 sm:p-4 ${
        ok ? "border-emerald-500/50 bg-emerald-500/10" : "border-destructive/40 bg-destructive/10"
      }`}
    >
      <ProductImage
        url={result.product?.imageUrl ?? line?.imageUrl}
        className="size-24 !bg-white sm:size-32"
      />
      <div className="min-w-0 flex-1">
        <p className="flex items-start gap-2 text-sm font-semibold">
          {ok ? (
            <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : (
            <XCircle className="size-5 shrink-0 text-destructive" aria-hidden="true" />
          )}
          <span>
            {OUTCOME_TEXT[result.result][ar ? 1 : 0]}
            {ok && result.condition === "damaged" ? ` · ${L("Damaged", "تالف")}` : ""}
            {ok && result.units > 1 ? <bdi dir="ltr">{` +${result.units}`}</bdi> : null}
          </span>
        </p>
        <p className="mt-1 break-words text-base font-semibold sm:text-lg">
          {line?.title ?? result.product?.title ?? <bdi>{result.code}</bdi>}
        </p>
        {result.counted !== null && result.remaining !== null ? (
          <p className="mt-1 text-2xl font-bold">
            <Ratio value={result.counted} total={result.remaining} />
          </p>
        ) : null}
        {result.result === "unknown_code" && result.code ? (
          <button
            type="button"
            className="dashboard-button mt-2"
            onClick={() => onLink(result.code!)}
          >
            {L("Link to a product", "ربط بمنتج")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Free units are not paid for, so they are left out of the amount. */
function owed(line: Line) {
  return paidAmount(line.usable, freeUnits(line), line.unitCost);
}

function freeUnits(line: Line) {
  return expectedFree(
    { expectedQuantity: line.ordered, freeQuantity: line.freeOrdered },
    line.remaining,
    line.usable,
  );
}

function LineRow({
  line,
  currency,
  ar,
  active,
  onAdd,
}: {
  line: Line;
  currency: string;
  ar: boolean;
  active: boolean;
  onAdd: (() => void) | null;
}) {
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const done = line.counted >= line.remaining;
  const level = stockLevelWarning({
    stock: line.currentStock,
    incoming: line.usable,
    min: line.minStock,
    max: line.maxStock,
  });
  const facts: [string, ReactNode][] = [
    [L("Ordered", "المطلوب"), line.ordered],
    [L("Received before", "مستلم سابقاً"), line.previouslyReceived],
    ...(line.freeOrdered > 0
      ? ([
          [
            L("Free", "مجاني"),
            <Ratio key="free" value={freeUnits(line)} total={line.freeOrdered} />,
          ],
        ] as [string, ReactNode][])
      : []),
    [L("Damaged", "تالف"), line.damaged],
    [
      L("Stock", "المخزون"),
      <bdi key="stock" dir="ltr">
        {line.currentStock} → {line.currentStock + line.usable}
      </bdi>,
    ],
    [L("Unit cost", "تكلفة القطعة"), <bdi key="cost">{formatMoney(line.unitCost, currency)}</bdi>],
    [L("Amount", "القيمة"), <bdi key="amount">{formatMoney(owed(line), currency)}</bdi>],
  ];
  return (
    <li
      data-testid="receiving-scan-line"
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-3 ${active ? "-mx-2 rounded-xl bg-muted/70 px-2" : ""}`}
    >
      <ProductImage url={line.imageUrl} className="size-14" />
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold">{line.title}</p>
        <p className="truncate text-xs text-muted-foreground">
          <bdi>
            {[line.sku, line.barcode].filter(Boolean).join(" · ") || L("No code", "بدون كود")}
          </bdi>
        </p>
        {level === "above_max" ? (
          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
            {L(
              `Stock will go above the maximum of ${line.maxStock}`,
              `المخزون سيتجاوز الحد الأعلى ${line.maxStock}`,
            )}
          </p>
        ) : null}
        {line.serialTracking ? (
          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
            {L("IMEI is added on the draft", "يُضاف IMEI في المسودة")}
          </p>
        ) : null}
      </div>
      <p className={`text-lg font-bold ${done ? "text-emerald-600" : ""}`}>
        <Ratio value={line.counted} total={line.remaining} />
      </p>
      {onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          aria-label={L(`Count ${line.title} by hand`, `عدّ ${line.title} يدوياً`)}
          title={L("Count by hand", "عدّ يدوي")}
          className="dashboard-button !w-11 !p-0"
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
      ) : done ? (
        <CheckCircle2 className="size-5 text-emerald-600" aria-label={L("Complete", "مكتمل")} />
      ) : null}
      <dl
        className={`grid w-full grid-cols-3 gap-x-3 gap-y-1.5 text-xs ${line.freeOrdered > 0 ? "sm:grid-cols-7" : "sm:grid-cols-6"}`}
      >
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
