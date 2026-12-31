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
  CircleSlash,
  FileText,
  Loader2,
  Plus,
  ScanLine,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { useLocation } from "wouter";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import RecordPage, { RecordCard, RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import { PurchaseInput, PurchaseTextarea } from "@/dashboard/components/purchasing/PurchaseField";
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
import Thumb from "@/dashboard/components/page/Thumb";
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
    <bdi dir="ltr">
      {value} / {total}
    </bdi>
  );
}

export function ScanSession({ poId }: { poId: string }) {
  const { t, lang } = useLanguage();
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
  const invoiceRef = useRef<HTMLInputElement>(null);
  const scanPanelRef = useRef<HTMLDivElement>(null);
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
      invoiceRef.current?.focus();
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

  const back = () => navigate("/dashboard/receiving-scan");
  const backLabel = L("Back to open orders", "العودة للطلبات المفتوحة");
  const retry = (
    <button type="button" className="sc-link" onClick={() => void refresh()}>
      {t("Retry")}
    </button>
  );
  if (!state)
    return (
      <RecordPage
        title={L("Scan & Receive", "امسح واستلم")}
        onBack={back}
        backLabel={backLabel}
        busy={!loadError}
      >
        {loadError ? (
          <div className="sc-notice" data-tone="bad" role="alert">
            <span className="grow">{loadError}</span>
            {retry}
          </div>
        ) : (
          <RecordSkeleton label={L("Loading", "جارٍ التحميل")} />
        )}
      </RecordPage>
    );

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
  const nothingCounted = counted === 0 && !rejections.length;

  return (
    <>
      <RecordPage
        title={<bdi>{state.supplierName}</bdi>}
        onBack={back}
        backLabel={backLabel}
        meta={
          <>
            <bdi dir="ltr">{state.poNumber}</bdi> ·{" "}
            {L(
              "Stock changes only after the draft is approved.",
              "المخزون ما بيتغيّر إلا بعد اعتماد المسودة.",
            )}
          </>
        }
        menuLabel={L("Order actions", "إجراءات الطلب")}
        menu={[
          {
            key: "order",
            label: L("View order", "عرض الطلب"),
            icon: FileText,
            onSelect: () => navigate(`/dashboard/purchase-orders/${poId}`),
          },
        ]}
        actions={
          open ? (
            <>
              <button
                type="button"
                className="sc-btn"
                aria-pressed={muted}
                onClick={() => {
                  saveScanMuted(!muted);
                  setMuted(!muted);
                }}
              >
                {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
                {muted ? L("Sound off", "الصوت مطفأ") : L("Sound on", "الصوت شغّال")}
              </button>
              <button
                type="button"
                className="sc-btn is-primary"
                disabled={busy || nothingCounted || queue.pending.length > 0}
                onClick={() => void finish()}
              >
                {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {L("Create receiving draft", "إنشاء مسودة الاستلام")}
              </button>
            </>
          ) : state.draftId ? (
            <button
              type="button"
              className="sc-btn is-primary"
              onClick={() => navigate(`/dashboard/receivings/${state.draftId}`)}
            >
              {L("Open draft", "فتح المسودة")}
            </button>
          ) : null
        }
      >
        {loadError ? (
          <div className="sc-notice" role="alert">
            <span className="grow">{loadError}</span>
            {retry}
          </div>
        ) : null}
        {state.blockedReason ? (
          <div className="sc-notice" role="status">
            <CircleSlash aria-hidden="true" />
            <span className="grow">
              {scanErrorMessage(
                state.blockedReason === "draft_exists"
                  ? "receiving_draft_exists"
                  : "purchase_order_not_open",
                ar,
              )}
            </span>
          </div>
        ) : null}
        {/* A scan saved offline can be refused after the order closed: never hide it. */}
        {!open && notice?.kind === "error" ? (
          <div role="alert">
            <NoticeCard
              notice={notice}
              lines={state.lines}
              ar={ar}
              onPick={() => undefined}
              onLink={setLinkCode}
            />
          </div>
        ) : null}

        <div className={`sc-od-grid rc-scan${open ? "" : " is-blocked"}`}>
          <div className="sc-od-col">
            {open ? (
              <RecordCard title={L("Scan", "المسح")} className="rc-scan-card">
                <div ref={scanPanelRef} className="rc-scan-body">
                  <div className="rc-scan-row">
                    <label className="rc-scan-field">
                      <ScanLine aria-hidden="true" />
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
                      />
                    </label>
                    <button
                      type="button"
                      className="sc-btn is-icon rc-scan-camera"
                      aria-pressed={camera}
                      aria-label={L("Scan with camera", "المسح بالكاميرا")}
                      title={L("Scan with camera", "المسح بالكاميرا")}
                      onClick={() => setCamera(!camera)}
                    >
                      <Camera aria-hidden="true" />
                    </button>
                  </div>
                  <div className="rc-scan-options">
                    <div role="group" aria-label={L("Condition", "الحالة")} className="sc-seg">
                      {(["usable", "damaged"] as const).map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={condition === value}
                          data-value={value}
                          onClick={() => setCondition(value)}
                        >
                          {value === "usable" ? L("Good", "سليم") : L("Damaged", "تالف")}
                        </button>
                      ))}
                    </div>
                    <label className="rc-scan-count">
                      {L("Quantity for next scan", "كمية المسحة التالية")}
                      <input
                        className="sc-od-input"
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
                      />
                    </label>
                  </div>
                  {camera ? <CameraScanner onCode={scan} onClose={() => setCamera(false)} /> : null}
                  {queue.pending.length ? (
                    <div
                      role="status"
                      className="sc-notice"
                      data-tone={queue.stalled ? undefined : "neutral"}
                    >
                      {queue.stalled ? (
                        <WifiOff aria-hidden="true" />
                      ) : (
                        <Loader2 className="animate-spin" aria-hidden="true" />
                      )}
                      <span className="grow">
                        {queue.stalled
                          ? L(
                              `${queue.pending.length} scans saved on this device, waiting for the connection.`,
                              `${queue.pending.length} مسحات محفوظة عالجهاز ناطرة الاتصال.`,
                            )
                          : L(
                              `Checking ${queue.pending.length}…`,
                              `جارٍ التحقق من ${queue.pending.length}…`,
                            )}
                      </span>
                      {queue.stalled ? (
                        <button
                          type="button"
                          className="sc-link"
                          onClick={() => queueRef.current?.retry()}
                        >
                          {L("Try again", "جرّب من جديد")}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div aria-live="assertive">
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
                      <p className="sc-muted">
                        {L(
                          "Ready. The product and its picture appear here after each scan.",
                          "جاهز. المنتج وصورته بيبينوا هون بعد كل مسحة.",
                        )}
                      </p>
                    )}
                  </div>
                </div>
              </RecordCard>
            ) : null}

            <RecordCard
              title={L("Items on this order", "أصناف الطلب")}
              aside={
                <span className="sc-muted">
                  <Ratio value={counted} total={remaining} />
                </span>
              }
              flush
            >
              <ul className="rc-items">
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
            </RecordCard>

            {exceptions.length ? (
              <RecordCard
                title={L("Refused items", "عناصر مرفوضة")}
                aside={
                  <span className="sc-muted">
                    {L("None of these were counted.", "ولا واحد منها انحسب.")}
                  </span>
                }
                flush
              >
                <ExceptionList
                  items={exceptions}
                  onLink={(item) => setLinkCode(item.code)}
                  onDismiss={setClosing}
                />
              </RecordCard>
            ) : null}
          </div>

          {open ? (
            <div className="sc-od-col">
              <RecordCard title={L("Finish", "الإنهاء")}>
                <div className="rc-finish">
                  <span className="sc-muted">{L("Counted now", "المعدود الآن")}</span>
                  <strong>
                    <Ratio value={counted} total={remaining} />
                  </strong>
                  <span className="sc-bar" aria-hidden="true">
                    <i
                      style={{
                        inlineSize: `${remaining ? Math.min(100, (counted / remaining) * 100) : 0}%`,
                      }}
                    />
                  </span>
                  <span className="rc-finish-value">
                    <span className="sc-ink2">{L("Value at order cost", "القيمة بسعر الطلب")}</span>
                    <bdi dir="ltr">{formatMoney(amount, state.currency)}</bdi>
                  </span>
                </div>
                <div className="sc-pu-stack rc-finish-form">
                  <PurchaseInput
                    label={L("Supplier invoice number", "رقم فاتورة المورّد")}
                    ref={invoiceRef}
                    value={invoice}
                    maxLength={120}
                    dir="ltr"
                    autoComplete="off"
                    aria-invalid={finishError && !invoice.trim() ? true : undefined}
                    onChange={(event) => setInvoice(event.target.value)}
                  />
                  <PurchaseInput
                    label={L("Received by (optional)", "المستلم (اختياري)")}
                    value={receiver}
                    maxLength={120}
                    dir="auto"
                    onChange={(event) => setReceiver(event.target.value)}
                  />
                  <PurchaseTextarea
                    label={L("Notes (optional)", "ملاحظات (اختياري)")}
                    value={notes}
                    maxLength={2000}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                  {rejections.length ? (
                    <ul className="sc-pu-files">
                      {rejections.map((item) => (
                        <li key={item.poItemId} data-testid="scan-rejection">
                          <span className="grow">
                            <bdi className="sc-strong">
                              {state.lines.find((line) => line.poItemId === item.poItemId)?.title}
                            </bdi>
                            <span className="sc-sub-line">
                              {L("Rejected", "مرفوض")} {item.quantity} · <bdi>{item.reason}</bdi>
                            </span>
                          </span>
                          <button
                            type="button"
                            className="sc-btn is-icon is-ghost"
                            aria-label={L("Remove rejection", "حذف الرفض")}
                            title={L("Remove rejection", "حذف الرفض")}
                            onClick={() =>
                              setRejections((current) =>
                                current.filter((entry) => entry.poItemId !== item.poItemId),
                              )
                            }
                          >
                            <X aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <button type="button" className="sc-btn" onClick={() => setRejecting(true)}>
                    {L("Record rejected units", "تسجيل قطع مرفوضة")}
                  </button>
                  {finishError ? (
                    <p role="alert" className="sc-notice" data-tone="bad">
                      {finishError}
                    </p>
                  ) : null}
                  <p className="sc-muted">
                    {nothingCounted
                      ? L("Scan at least one item first.", "امسح قطعة وحدة عالقليلة أول.")
                      : L(
                          "Next you can edit costs, add gifts, photos and IMEI, then approve.",
                          "بعدها بتعدّل التكلفة وبتضيف الهدايا والصور وIMEI وبتعتمد.",
                        )}
                  </p>
                </div>
              </RecordCard>

              {state.recent.length ? (
                <RecordCard
                  title={L("Last scans", "آخر المسحات")}
                  aside={
                    <button
                      type="button"
                      className="sc-link"
                      disabled={busy || !lastAccepted || queue.pending.length > 0}
                      onClick={() => lastAccepted && void act(() => undoScan(lastAccepted.scanId))}
                    >
                      <Undo2 className="size-3.5" aria-hidden="true" />
                      {L("Undo last", "تراجع عن الأخيرة")}
                    </button>
                  }
                >
                  <ul className="rc-recent">
                    {state.recent.map((entry) => (
                      <li key={entry.scanId} data-undone={entry.undone || undefined}>
                        {entry.result === "accepted" ? (
                          <CheckCircle2 className="sc-good" aria-hidden="true" />
                        ) : (
                          <XCircle className="sc-bad" aria-hidden="true" />
                        )}
                        <span className="grow">
                          <span className="sc-one-line">
                            {entry.title ?? <bdi>{entry.code}</bdi>}
                          </span>
                          <span className="sc-sub-line">
                            {entry.undone
                              ? L("Undone", "تم التراجع")
                              : entry.result === "accepted"
                                ? [
                                    entry.condition === "damaged" ? L("Damaged", "تالف") : "",
                                    entry.method === "manual"
                                      ? L("Counted by hand", "عدّ يدوي")
                                      : "",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ") || L("Counted", "تم العدّ")
                                : entry.result === "ambiguous"
                                  ? L("Shared code, not counted", "كود مشترك، ما انحسب")
                                  : OUTCOME_TEXT[entry.result][ar ? 1 : 0]}
                          </span>
                        </span>
                        {entry.result === "accepted" ? (
                          <bdi dir="ltr" className="sc-strong">
                            +{entry.units}
                          </bdi>
                        ) : null}
                        {entry.result === "accepted" && !entry.undone ? (
                          <button
                            type="button"
                            className="sc-btn is-icon is-ghost"
                            disabled={busy || queue.pending.length > 0}
                            aria-label={L(`Undo ${entry.title}`, `تراجع عن ${entry.title}`)}
                            title={L("Undo", "تراجع")}
                            onClick={() => void act(() => undoScan(entry.scanId))}
                          >
                            <Undo2 aria-hidden="true" />
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  {counted ? (
                    <button
                      type="button"
                      className="sc-link rc-reset"
                      disabled={busy || queue.pending.length > 0}
                      onClick={() => setConfirmReset(true)}
                    >
                      {L("Start the count again", "بدء العدّ من جديد")}
                    </button>
                  ) : null}
                </RecordCard>
              ) : null}
            </div>
          ) : null}
        </div>
      </RecordPage>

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
    </>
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
  if (notice.kind === "error")
    return (
      <div className="rc-outcome" data-tone="bad">
        <XCircle aria-hidden="true" />
        <div className="grow">
          <p className="sc-strong">{notice.message}</p>
          {notice.code ? (
            <bdi dir="ltr" className="sc-muted">
              {notice.code}
            </bdi>
          ) : null}
        </div>
      </div>
    );

  const { result } = notice;
  const line = lines.find((entry) => entry.poItemId === result.poItemId);
  const ok = result.result === "accepted";
  if (result.result === "ambiguous")
    return (
      <div className="rc-outcome is-choice" data-tone="warn">
        <p className="sc-strong">{OUTCOME_TEXT.ambiguous[ar ? 1 : 0]}</p>
        <p className="sc-muted">
          {L("These items share one barcode.", "هالأصناف إلها نفس الباركود.")}
        </p>
        <div className="rc-candidates">
          {lines
            .filter((entry) => result.candidates.includes(entry.poItemId))
            .map((entry) => (
              <button key={entry.poItemId} type="button" onClick={() => onPick(entry.poItemId)}>
                <Thumb src={entry.imageUrl} size={48} />
                <span className="grow" dir="auto">
                  {entry.title}
                </span>
              </button>
            ))}
        </div>
      </div>
    );

  return (
    <div
      data-testid="receiving-scan-result"
      data-result={result.result}
      data-tone={ok ? "good" : "bad"}
      className="rc-outcome"
    >
      <Thumb src={result.product?.imageUrl ?? line?.imageUrl} size={88} />
      <div className="grow">
        <p className="rc-outcome-word">
          {ok ? <CheckCircle2 aria-hidden="true" /> : <XCircle aria-hidden="true" />}
          <span>
            {OUTCOME_TEXT[result.result][ar ? 1 : 0]}
            {ok && result.condition === "damaged" ? ` · ${L("Damaged", "تالف")}` : ""}
            {ok && result.units > 1 ? <bdi dir="ltr">{` +${result.units}`}</bdi> : null}
          </span>
        </p>
        <p className="rc-outcome-title">
          <bdi>{line?.title ?? result.product?.title ?? result.code}</bdi>
        </p>
        {result.counted !== null && result.remaining !== null ? (
          <p className="rc-outcome-count">
            <Ratio value={result.counted} total={result.remaining} />
          </p>
        ) : null}
        {result.result === "unknown_code" && result.code ? (
          <button type="button" className="sc-btn mt-2" onClick={() => onLink(result.code!)}>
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
    <li data-testid="receiving-scan-line" data-active={active || undefined}>
      <div className="rc-item-top">
        <Thumb src={line.imageUrl} size={44} />
        <div className="grow">
          <span className="sc-od-line-title" dir="auto">
            {line.title}
          </span>
          <span className="sc-sub-line sc-one-line">
            <bdi dir="ltr">
              {[line.sku, line.barcode].filter(Boolean).join(" · ") || L("No code", "بدون كود")}
            </bdi>
          </span>
          {level === "above_max" ? (
            <span className="rc-item-note">
              {L(
                `Stock will go above the maximum of ${line.maxStock}`,
                `المخزون رح يتخطى الحد الأعلى ${line.maxStock}`,
              )}
            </span>
          ) : null}
          {line.serialTracking ? (
            <span className="rc-item-note">
              {L("IMEI is added on the draft", "الـIMEI بينضاف بالمسودة")}
            </span>
          ) : null}
        </div>
        <span className={`rc-item-count${done ? " sc-good" : ""}`}>
          <Ratio value={line.counted} total={line.remaining} />
        </span>
        {onAdd ? (
          <button
            type="button"
            className="sc-btn is-icon"
            onClick={onAdd}
            aria-label={L(`Count ${line.title} by hand`, `عدّ ${line.title} يدوياً`)}
            title={L("Count by hand", "عدّ يدوي")}
          >
            <Plus aria-hidden="true" />
          </button>
        ) : done ? (
          <span className="rc-item-done">
            <CheckCircle2 className="sc-good" aria-label={L("Complete", "مكتمل")} />
          </span>
        ) : null}
      </div>
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
