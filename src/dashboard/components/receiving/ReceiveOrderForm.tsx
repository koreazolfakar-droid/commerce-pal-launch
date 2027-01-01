import RecordPage, { RecordCard } from "@/dashboard/components/orders/RecordPage";
import { PurchaseInput, PurchaseSelect } from "@/dashboard/components/purchasing/PurchaseField";
import {
  createReceiving,
  type PurchaseOrderLine,
  type PurchaseOrderSummary,
} from "@/dashboard/data/receiving";
import { previewReceivingLine } from "@/dashboard/data/receivingRules";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { integerOrZero } from "@/dashboard/lib/receivingWorkspace";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { AlertTriangle, Loader2, ScanLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";
import "@/dashboard/styles/receiving.css";

type LineDraft = {
  received: string;
  damaged: string;
  rejected: string;
  rejectionReason: string;
  unitCost: string;
  overageConfirmed: boolean;
  overageReason: string;
};

function emptyLines(po: PurchaseOrderSummary | undefined): Record<string, LineDraft> {
  return Object.fromEntries(
    (po?.items ?? [])
      .filter((item) => item.remainingQuantity > 0)
      .map((item) => [
        item.id,
        {
          received: "",
          damaged: "0",
          rejected: "0",
          rejectionReason: "",
          unitCost: String(item.unitCost),
          overageConfirmed: false,
          overageReason: "",
        },
      ]),
  );
}

/** What the typed numbers mean for the order, or null while they are not numbers. */
function previewLine(item: PurchaseOrderLine, line: LineDraft) {
  const received = integerOrZero(line.received);
  const damaged = integerOrZero(line.damaged);
  if (!Number.isInteger(received) || !Number.isInteger(damaged) || received + damaged <= 0)
    return null;
  try {
    return previewReceivingLine({
      remainingQuantity: item.remainingQuantity,
      receivedQuantity: received,
      damagedQuantity: damaged,
      overageConfirmed: line.overageConfirmed,
      overageReason: line.overageReason,
    });
  } catch {
    return null;
  }
}

/** Count one delivery by hand against an issued order; it becomes a draft receipt. */
export default function ReceiveOrderForm({
  orders,
  initialOrderId,
  onClose,
  onScan,
  onCreated,
}: {
  /** The issued orders that still wait for goods. */
  orders: PurchaseOrderSummary[];
  initialOrderId: string;
  onClose: () => void;
  onScan: (purchaseOrderId: string) => void;
  onCreated: (receivingId: string) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [orderId, setOrderId] = useState(initialOrderId);
  const po = orders.find((order) => order.id === orderId);
  const [lines, setLines] = useState(() => emptyLines(po));
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [employee, setEmployee] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const dirty =
    Boolean(invoiceNumber || employee || notes) ||
    JSON.stringify(lines) !== JSON.stringify(emptyLines(po));
  const markSaved = useDashboardUnsavedChanges(dirty);
  /** Asks before typed numbers are thrown away. */
  const mayLeave = () => !lock.current && (!dirty || window.confirm(t("Discard unsaved changes?")));
  const close = () => {
    if (!mayLeave()) return;
    markSaved();
    onClose();
  };
  const chooseOrder = (id: string) => {
    if (!mayLeave()) return;
    setOrderId(id);
    setLines(emptyLines(orders.find((order) => order.id === id)));
  };
  const setLine = (id: string, part: Partial<LineDraft>) =>
    setLines((current) => ({ ...current, [id]: { ...current[id], ...part } }));

  const save = async () => {
    if (lock.current) return;
    if (!po) return toast.error("Select an open purchase order.");
    if (!invoiceNumber.trim()) return toast.error("Invoice number is required.");
    try {
      const items = po.items.flatMap((item) => {
        const line = lines[item.id];
        if (!line) return [];
        const receivedQuantity = integerOrZero(line.received);
        const damagedQuantity = integerOrZero(line.damaged);
        const rejectedQuantity = integerOrZero(line.rejected);
        const unitCost = Number(line.unitCost);
        if (![receivedQuantity, damagedQuantity, rejectedQuantity].every(Number.isInteger))
          throw new Error(`${item.title}: quantities must be non-negative whole numbers.`);
        if (!line.unitCost.trim() || !Number.isFinite(unitCost) || unitCost < 0)
          throw new Error(`${item.title}: cost must be zero or greater.`);
        if (receivedQuantity + damagedQuantity + rejectedQuantity === 0) return [];
        if (rejectedQuantity > 0 && !line.rejectionReason.trim())
          throw new Error(
            ar
              ? `${item.title}: اكتب سبب الرفض.`
              : `${item.title}: write why the units were rejected.`,
          );
        const preview =
          receivedQuantity + damagedQuantity === 0
            ? null
            : previewReceivingLine({
                remainingQuantity: item.remainingQuantity,
                receivedQuantity,
                damagedQuantity,
                overageConfirmed: line.overageConfirmed,
                overageReason: line.overageReason,
              });
        if (preview && !preview.canSubmit)
          throw new Error(`\u2068${item.title}\u2069: ${localizeMessage(preview.errors[0], lang)}`);
        return [
          {
            purchaseOrderItemId: item.id,
            receivedQuantity,
            damagedQuantity,
            rejectedQuantity,
            rejectionReason: line.rejectionReason,
            unitCost,
            overageConfirmed: line.overageConfirmed,
            overageReason: line.overageReason,
          },
        ];
      });
      if (!items.length)
        throw new Error("Enter at least one received, damaged or rejected quantity.");

      lock.current = true;
      setSaving(true);
      const receivingId = await createReceiving({
        purchaseOrderId: po.id,
        invoiceNumber,
        employeeLabel: employee,
        notes,
        lines: items,
      });
      if (!mounted.current) return;
      toast.success("Receiving draft created. Review serials, invoice matching, then approve.");
      markSaved();
      onCreated(receivingId);
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Receiving draft creation failed.");
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const open = po?.items.filter((item) => lines[item.id]) ?? [];
  const units = open.reduce((sum, item) => sum + (integerOrZero(lines[item.id].received) || 0), 0);
  const number = (
    item: PurchaseOrderLine,
    key: "received" | "damaged" | "rejected" | "unitCost",
    label: string,
    name: string,
  ) => (
    <PurchaseInput
      label={label}
      aria-label={name}
      type="number"
      min={0}
      step={key === "unitCost" ? "0.01" : 1}
      inputMode={key === "unitCost" ? "decimal" : "numeric"}
      value={lines[item.id][key]}
      onChange={(event) => setLine(item.id, { [key]: event.target.value })}
    />
  );

  return (
    <fieldset disabled={saving} className="min-w-0">
      <RecordPage
        title={t("Receive purchase order")}
        onBack={close}
        backLabel={t("Close panel")}
        busy={saving}
        meta={
          po ? (
            <>
              <bdi dir="ltr">{po.poNumber}</bdi> · <bdi>{po.supplierName}</bdi>
            </>
          ) : null
        }
        actions={
          <>
            {po ? (
              <button type="button" className="sc-btn is-ghost" onClick={() => onScan(po.id)}>
                <ScanLine aria-hidden="true" />
                {ar ? "امسح واستلم" : "Scan & receive"}
              </button>
            ) : null}
            <button type="button" className="sc-btn sc-pu-desk" onClick={close}>
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="sc-btn is-primary"
              disabled={saving || !po}
              onClick={() => void save()}
            >
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {t("Create receiving draft")}
            </button>
          </>
        }
      >
        <div className="sc-od-grid sc-pu-form">
          <div className="sc-od-col">
            <RecordCard
              title={ar ? "الأصناف" : "Items"}
              aside={
                po ? (
                  <button
                    type="button"
                    className="sc-link"
                    onClick={() =>
                      setLines((current) =>
                        Object.fromEntries(
                          open.map((item) => [
                            item.id,
                            {
                              ...current[item.id],
                              received: String(item.remainingQuantity),
                              damaged: "0",
                              overageConfirmed: false,
                              overageReason: "",
                            },
                          ]),
                        ),
                      )
                    }
                  >
                    {ar ? "وصل كل شي" : "Everything arrived"}
                  </button>
                ) : null
              }
              flush
            >
              {po ? (
                <ul className="rc-tally">
                  {open.map((item) => {
                    const line = lines[item.id];
                    const preview = previewLine(item, line);
                    return (
                      <li key={item.id}>
                        <div className="rc-tally-head">
                          <div className="grow">
                            <span className="sc-od-line-title" dir="auto">
                              {item.title}
                            </span>
                            <span className="sc-sub-line">
                              {item.sku ? (
                                <>
                                  <bdi dir="ltr">SKU {item.sku}</bdi>
                                  {" · "}
                                </>
                              ) : null}
                              {t("Expected")} {item.expectedQuantity}
                              {item.freeQuantity > 0
                                ? ar
                                  ? ` (منها ${item.freeQuantity} مجاني)`
                                  : ` (${item.freeQuantity} of these are free)`
                                : ""}
                              {" · "}
                              {t("Remaining")} {item.remainingQuantity}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="sc-link"
                            aria-label={`${t("Fill remaining")} · ${item.title}`}
                            onClick={() =>
                              setLine(item.id, {
                                received: String(item.remainingQuantity),
                                damaged: "0",
                                overageConfirmed: false,
                                overageReason: "",
                              })
                            }
                          >
                            {t("Fill remaining")}
                          </button>
                        </div>
                        <div className="rc-tally-fields">
                          {number(
                            item,
                            "received",
                            t("Received"),
                            `${t("Received")} · ${item.title}`,
                          )}
                          {number(item, "damaged", t("Damaged"), `${t("Damaged")} · ${item.title}`)}
                          {number(
                            item,
                            "rejected",
                            ar ? "مرفوض" : "Rejected",
                            `${ar ? "مرفوض" : "Rejected"}: ${item.title}`,
                          )}
                          {number(item, "unitCost", t("Cost"), `${t("Cost")} · ${item.title}`)}
                          <dl>
                            <div>
                              <dt>{t("Difference")}</dt>
                              <dd className={(preview?.difference ?? 0) > 0 ? "rc-warn" : ""}>
                                <bdi dir="ltr">{preview?.difference ?? "—"}</bdi>
                              </dd>
                            </div>
                            <div>
                              <dt>{t("Missing")}</dt>
                              <dd className={(preview?.missingQuantity ?? 0) > 0 ? "sc-bad" : ""}>
                                {preview?.missingQuantity ?? "—"}
                              </dd>
                            </div>
                          </dl>
                        </div>
                        {Number(line.rejected) > 0 ? (
                          <PurchaseInput
                            className="rc-tally-reason"
                            label={ar ? "سبب الرفض" : "Rejection reason"}
                            aria-label={`${ar ? "سبب الرفض" : "Rejection reason"}: ${item.title}`}
                            value={line.rejectionReason}
                            maxLength={500}
                            dir="auto"
                            placeholder={t("Reason required")}
                            onChange={(event) =>
                              setLine(item.id, { rejectionReason: event.target.value })
                            }
                          />
                        ) : null}
                        {preview?.requiresOverageConfirmation ? (
                          <div className="rc-excess">
                            <label className="sc-pu-tick">
                              <input
                                type="checkbox"
                                className="sc-check"
                                checked={line.overageConfirmed}
                                onChange={(event) =>
                                  setLine(item.id, { overageConfirmed: event.target.checked })
                                }
                              />
                              {t("Confirm excess delivery")}
                            </label>
                            <input
                              className="sc-od-input"
                              value={line.overageReason}
                              maxLength={500}
                              dir="auto"
                              aria-label={t("Reason required")}
                              placeholder={t("Reason required")}
                              onChange={(event) =>
                                setLine(item.id, { overageReason: event.target.value })
                              }
                            />
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="sc-pu-none">
                  {t("Select an open PO to load expected and remaining quantities.")}
                </p>
              )}
            </RecordCard>
          </div>

          <div className="sc-od-col rc-delivery">
            <RecordCard title={ar ? "الشحنة" : "Delivery"}>
              <div className="sc-pu-stack">
                <PurchaseSelect
                  label={t("Purchase order")}
                  value={orderId}
                  dir={orderId ? "ltr" : undefined}
                  onChange={(event) => chooseOrder(event.target.value)}
                >
                  <option value="">{t("Select open PO")}</option>
                  {orders.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.poNumber} · {order.supplierName} · {order.remainingUnits}{" "}
                      {t("remaining")}
                    </option>
                  ))}
                </PurchaseSelect>
                <PurchaseInput
                  label={t("Invoice number")}
                  value={invoiceNumber}
                  dir="ltr"
                  autoComplete="off"
                  placeholder={t("INV-001")}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                />
                <PurchaseInput
                  label={t("Receiving employee")}
                  value={employee}
                  dir="auto"
                  placeholder={t("Optional display name")}
                  onChange={(event) => setEmployee(event.target.value)}
                />
                <PurchaseInput
                  label={t("Receiving notes")}
                  value={notes}
                  dir="auto"
                  placeholder={t("Optional notes")}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </div>
              {po ? (
                <p className="rc-counted">
                  <span>{ar ? "القطع المستلمة" : "Units received"}</span>
                  <b>
                    {units} {t("of")} {po.remainingUnits}
                  </b>
                </p>
              ) : null}
            </RecordCard>
            <p className="sc-od-note">
              <AlertTriangle aria-hidden="true" />
              <span>
                {ar
                  ? "المستلم يعني القطع السليمة بس. التالف بيتسجّل لحاله وما بيزيد المخزون. أي زيادة عن الطلب بدها تأشير وسبب. المخزون بيتغيّر بس لما تعتمد المسودة."
                  : "Received means usable units only. Damaged units are recorded separately and add no stock. Anything above the order needs a tick and a reason. Stock changes only when the draft is approved."}
              </span>
            </p>
          </div>
        </div>
      </RecordPage>
    </fieldset>
  );
}
