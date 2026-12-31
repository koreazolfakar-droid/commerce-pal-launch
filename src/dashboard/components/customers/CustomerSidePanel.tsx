import BlockCustomerDialog from "@/dashboard/components/customers/BlockCustomerDialog";
import {
  BlockedPill,
  CustomerAvatar,
  CustomerNote,
  CustomerTags,
} from "@/dashboard/components/customers/CustomerParts";
import { mergeTags, phoneLabel } from "@/dashboard/lib/customerProfile";
import { StatusBadge } from "@/dashboard/components/orders/OrderListPresentation";
import {
  getDashboardCustomer,
  patchDashboardCustomer,
  type DashboardCustomerDetail,
  type DashboardCustomerInput,
} from "@/dashboard/data/customers";
import { orderStatusLabel, type DashboardOrderStatus } from "@/dashboard/data/orders";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { dashboardLocale, formatDate, formatMoney } from "@/dashboard/lib/format";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { Loader2, MessageCircle, Phone, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const SHOWN_ORDERS = 3;

/** "$2,210" for whole amounts, "$353.99" otherwise. */
const shortMoney = (value: number) =>
  formatMoney(value, "USD", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2 });

/** The month someone joined, with the year when it is not this year. */
function sinceLabel(value: string, lang: string) {
  const date = new Date(value);
  return date.toLocaleDateString(dashboardLocale(lang), {
    month: "long",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}

/**
 * The chosen customer beside the list on wide screens: what they bought, the
 * tags, the note and the block. The rest of the profile is on its own page.
 */
export default function CustomerSidePanel({
  customerId,
  /** Raised by the list when it was refreshed. */
  refreshKey,
  onOpenFull,
  onOpenOrder,
  onOpenMessages,
  onDirtyChange,
  onChanged,
}: {
  customerId: string;
  refreshKey: number;
  onOpenFull: (customerId: string) => void;
  onOpenOrder: (orderId: string) => void;
  onOpenMessages: (accountId: string) => void;
  /** A note was typed and not saved: the list asks before it shows someone else. */
  onDirtyChange: (dirty: boolean) => void;
  onChanged: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [customer, setCustomer] = useState<DashboardCustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<"tag" | "note" | "block" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const current = useRef(customerId);
  current.current = customerId;
  const saveLock = useRef(false);

  const shown = customer?.id === customerId ? customer : null;
  const dirty =
    Boolean(shown) &&
    ((note !== null && note !== (shown?.internalNotes ?? "")) || Boolean(tag?.trim()));
  useDashboardUnsavedChanges(dirty);
  const reportDirty = useRef(onDirtyChange);
  reportDirty.current = onDirtyChange;
  useEffect(() => {
    reportDirty.current(dirty);
    return () => reportDirty.current(false);
  }, [dirty]);

  /** Closes the tag field and gives the focus back to the button that opened it. */
  const tagArea = useRef<HTMLDivElement>(null);
  const closeTag = () => {
    setTag(null);
    requestAnimationFrame(() => tagArea.current?.querySelector("button")?.focus());
  };

  const load = useCallback(async () => {
    // A refresh must not replace the result of a change that is being saved.
    if (saveLock.current) return;
    const request = ++requestVersion.current;
    setLoading(true);
    setError("");
    try {
      const next = await getDashboardCustomer(customerId);
      if (request !== requestVersion.current) return;
      setCustomer(next);
      if (!next) setError("Customer not found.");
    } catch (cause) {
      if (request !== requestVersion.current) return;
      setError(cause instanceof Error ? cause.message : "Unable to load customer.");
    } finally {
      if (request === requestVersion.current) setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    setTag(null);
    setNote(null);
    setConfirming(false);
  }, [customerId]);
  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load, refreshKey]);

  const save = async (
    kind: "tag" | "note" | "block",
    change: (profile: DashboardCustomerInput) => Partial<DashboardCustomerInput>,
    done: string,
  ) => {
    if (!shown || saveLock.current) return false;
    const id = shown.id;
    saveLock.current = true;
    requestVersion.current += 1;
    setLoading(false);
    setSaving(kind);
    try {
      const next = await patchDashboardCustomer(id, change);
      if (!next) throw new Error("Customer save failed.");
      toast.success(done);
      if (current.current === id) setCustomer(next);
      onChanged();
      return current.current === id;
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Customer save failed.");
      return false;
    } finally {
      saveLock.current = false;
      setSaving(null);
      // Another customer was chosen while this one was being saved.
      if (current.current !== id) setReload((count) => count + 1);
    }
  };
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (reload) void load();
    // Only when asked for: `load` changes with the customer, which loads by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);

  const addTag = async () => {
    const typed = tag ?? "";
    if (!typed.trim()) {
      setTag(null);
      return;
    }
    if (mergeTags(shown?.tags ?? [], typed).length === (shown?.tags.length ?? 0)) {
      toast.info("This tag is already there.");
      return;
    }
    if (
      await save(
        "tag",
        (profile) => ({ tags: mergeTags(profile.tags, typed) }),
        "Customer tag added.",
      )
    )
      setTag(null);
  };
  const saveNote = async () => {
    const typed = note ?? "";
    if (await save("note", () => ({ internalNotes: typed }), "Customer note saved.")) setNote(null);
  };
  const setBlocked = async (isBlocked: boolean) => {
    await save(
      "block",
      () => ({ isBlocked }),
      isBlocked ? "Customer blocked." : "Customer unblocked.",
    );
    setConfirming(false);
  };

  const panelName = ar ? "تفاصيل العميل" : "Customer details";
  if (!shown) {
    return (
      <aside className="sc-box sc-side" aria-label={panelName} aria-busy={loading}>
        {error ? (
          <div className="sc-side-body" role="alert">
            <p className="sc-side-title">{localizeMessage("Unable to load customer.", lang)}</p>
            <p className="sc-muted">{t(localizeMessage(error, lang))}</p>
            <button type="button" className="sc-btn mt-3" onClick={() => void load()}>
              <RefreshCw aria-hidden="true" /> {t("Retry")}
            </button>
          </div>
        ) : (
          <div className="sc-side-body" role="status">
            <span className="sr-only">{ar ? "جارٍ تحميل العميل…" : "Loading customer…"}</span>
            <div aria-hidden="true" className="animate-pulse space-y-3">
              <div className="h-11 w-56 rounded bg-muted" />
              <div className="h-12 rounded bg-muted" />
              <div className="h-24 rounded bg-muted" />
              <div className="h-14 rounded bg-muted" />
            </div>
          </div>
        )}
      </aside>
    );
  }

  const busy = saving !== null;
  const contact = [phoneLabel(shown.phone), shown.email].filter(Boolean).join(" · ");
  return (
    <aside className="sc-box sc-side sc-customer-panel" aria-label={panelName} aria-busy={busy}>
      <div className="sc-customer-panel-head">
        <CustomerAvatar name={shown.name} size={44} />
        <div className="grow">
          <h2 className="sc-one-line" title={shown.name}>
            <bdi>{shown.name}</bdi>
          </h2>
          <span className="sc-sub-line sc-one-line" title={contact}>
            <bdi dir="ltr">{contact}</bdi>
          </span>
        </div>
        {shown.isBlocked ? <BlockedPill /> : null}
        {shown.customerUserId ? (
          <button
            type="button"
            className="sc-btn is-icon"
            aria-label={ar ? "فتح محادثة العميل" : "Open the customer's chat"}
            title={ar ? "فتح محادثة العميل" : "Open the customer's chat"}
            onClick={() => onOpenMessages(shown.customerUserId!)}
          >
            <MessageCircle aria-hidden="true" />
          </button>
        ) : (
          <a
            className="sc-btn is-icon"
            href={`tel:${shown.phone}`}
            aria-label={t("Call customer")}
            title={t("Call customer")}
          >
            <Phone aria-hidden="true" />
          </a>
        )}
      </div>

      <dl className="sc-customer-facts">
        <div>
          <dt>{ar ? "الإنفاق" : "Spent"}</dt>
          <dd>
            <bdi dir="ltr">{shortMoney(shown.totalSpent)}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t("Orders")}</dt>
          <dd>{shown.totalOrders}</dd>
        </div>
        <div>
          <dt>{ar ? "عميل من" : "Customer since"}</dt>
          <dd title={formatDate(shown.createdAt, lang)}>{sinceLabel(shown.createdAt, lang)}</dd>
        </div>
      </dl>

      <div className="sc-customer-panel-body">
        <div className="sc-customer-label">
          <h3>{ar ? "آخر الطلبات" : "Last orders"}</h3>
          {shown.orders.length > SHOWN_ORDERS ? (
            <button type="button" className="sc-link" onClick={() => onOpenFull(shown.id)}>
              {ar ? `كل الطلبات (${shown.orders.length})` : `All orders (${shown.orders.length})`}
            </button>
          ) : null}
        </div>
        {shown.orders.length ? (
          <ul>
            {shown.orders.slice(0, SHOWN_ORDERS).map((order) => (
              <li key={order.id}>
                <button
                  type="button"
                  className="sc-customer-order"
                  onClick={() => onOpenOrder(order.id)}
                >
                  <span className="grow">
                    <bdi dir="ltr">#{order.publicOrderNumber}</bdi>
                  </span>
                  <StatusBadge status={orderStatusLabel(order.status as DashboardOrderStatus)} />
                  <bdi dir="ltr" className="sc-customer-order-total">
                    {formatMoney(order.total, order.currency)}
                  </bdi>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sc-muted">{t("No orders for this customer yet.")}</p>
        )}

        <div className="sc-customer-label">
          <h3>{t("Tags")}</h3>
        </div>
        <div className="sc-customer-tags" ref={tagArea}>
          <CustomerTags isVip={shown.isVip} tags={shown.tags} />
          {tag === null ? (
            <button
              type="button"
              className="sc-link"
              disabled={busy}
              onClick={() => setTag("")}
              aria-label={ar ? "إضافة وسم" : "Add a tag"}
            >
              {ar ? "+ وسم" : "+ Tag"}
            </button>
          ) : (
            <form
              className="sc-customer-tag-form"
              onSubmit={(event) => {
                event.preventDefault();
                void addTag();
              }}
            >
              <input
                autoFocus
                dir="auto"
                value={tag}
                disabled={saving === "tag"}
                aria-label={ar ? "وسم جديد" : "New tag"}
                onChange={(event) => setTag(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") closeTag();
                }}
              />
              <button type="submit" className="sc-link" disabled={busy || !tag.trim()}>
                {saving === "tag" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                {ar ? "إضافة" : "Add"}
              </button>
              <button
                type="button"
                className="sc-link sc-customer-quiet"
                disabled={busy}
                onClick={closeTag}
              >
                {t("Cancel")}
              </button>
            </form>
          )}
        </div>

        <CustomerNote
          label={ar ? "ملاحظة" : "Note"}
          value={note ?? shown.internalNotes ?? ""}
          disabled={saving === "note"}
          onChange={setNote}
        />
        {dirty ? (
          <div className="sc-customer-note-actions">
            <button
              type="button"
              className="sc-link"
              disabled={busy}
              onClick={() => void saveNote()}
            >
              {saving === "note" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              {ar ? "حفظ الملاحظة" : "Save note"}
            </button>
            <button
              type="button"
              className="sc-link sc-customer-quiet"
              disabled={busy}
              onClick={() => setNote(null)}
            >
              {t("Cancel")}
            </button>
          </div>
        ) : null}

        <div className="sc-customer-panel-foot">
          <button type="button" className="sc-btn is-wide" onClick={() => onOpenFull(shown.id)}>
            {ar ? "تعديل" : "Edit"}
          </button>
          {shown.isBlocked ? (
            <button
              type="button"
              className="sc-btn is-wide"
              disabled={busy}
              onClick={() => void setBlocked(false)}
            >
              {ar ? "رفع الحظر" : "Unblock"}
            </button>
          ) : (
            <button
              type="button"
              className="sc-btn is-wide is-danger"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {ar ? "حظر" : "Block"}
            </button>
          )}
        </div>
      </div>

      <BlockCustomerDialog
        open={confirming}
        name={shown.name}
        pending={saving === "block"}
        onClose={() => setConfirming(false)}
        onConfirm={() => void setBlocked(true)}
      />
    </aside>
  );
}
