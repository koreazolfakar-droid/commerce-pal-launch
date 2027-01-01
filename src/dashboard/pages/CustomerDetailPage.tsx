import BlockCustomerDialog from "@/dashboard/components/customers/BlockCustomerDialog";
import {
  BlockedPill,
  CustomerAvatar,
  CustomerField,
  CustomerNote,
  CustomerTagEditor,
} from "@/dashboard/components/customers/CustomerParts";
import { phoneLabel } from "@/dashboard/lib/customerProfile";
import { StatusBadge } from "@/dashboard/components/orders/OrderListPresentation";
import {
  getDashboardCustomer,
  patchDashboardCustomer,
  updateDashboardCustomer,
  type DashboardCustomerDetail,
} from "@/dashboard/data/customers";
import {
  orderStatusLabel,
  paymentStatusLabel,
  type DashboardOrderStatus,
  type DashboardPaymentStatus,
} from "@/dashboard/data/orders";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { formatDate, formatDateTime, formatMoney } from "@/dashboard/lib/format";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { Loader2, Lock, MessageCircle, Phone, UserRound } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import "@/dashboard/styles/customers.css";

/** Orders shown before "show all". */
const FIRST_ORDERS = 8;

const EMPTY_FORM = {
  name: "",
  email: "",
  city: "",
  defaultAddress: "",
  tags: [] as string[],
  internalNotes: "",
};
type CustomerForm = typeof EMPTY_FORM;

const formOf = (customer: DashboardCustomerDetail): CustomerForm => ({
  name: customer.name,
  email: customer.email ?? "",
  city: customer.city ?? "",
  defaultAddress: customer.defaultAddress ?? "",
  tags: customer.tags,
  internalNotes: customer.internalNotes ?? "",
});
const same = (left: string | string[], right: string | string[]) =>
  JSON.stringify(left) === JSON.stringify(right);

function Card({
  id,
  title,
  note,
  end,
  children,
}: {
  /** Its place in the phone's order: see customers.css. */
  id: "orders" | "activity" | "status" | "contact" | "notes";
  title: string;
  note?: string;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sc-box sc-customer-card" data-card={id}>
      <header>
        <div>
          <h2>{title}</h2>
          {note ? <p className="sc-muted">{note}</p> : null}
        </div>
        {end}
      </header>
      {children}
    </section>
  );
}

export default function CustomerDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const requestVersion = useRef(0);
  const saveLock = useRef<string | null>(null);
  const activeCustomerId = useRef(id);
  activeCustomerId.current = id;
  const [, navigate] = useLocation();
  const [customer, setCustomer] = useState<DashboardCustomerDetail | null>(null);
  useDashboardRecordLabel(customer?.name);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<"profile" | "vip" | "block" | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<CustomerForm>(EMPTY_FORM);
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  const [allOrders, setAllOrders] = useState(false);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setSaving(null);
    setError("");
    setAllOrders(false);
    setConfirmingBlock(false);
    try {
      const next = await getDashboardCustomer(id);
      if (version !== requestVersion.current || activeCustomerId.current !== id) return;
      setCustomer(next);
      if (next) setForm(formOf(next));
      setError("");
    } catch (cause) {
      if (version !== requestVersion.current || activeCustomerId.current !== id) return;
      setCustomer(null);
      setError(cause instanceof Error ? cause.message : "Unable to load customer.");
    } finally {
      if (version === requestVersion.current && activeCustomerId.current === id) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load]);

  const dirty = useMemo(() => {
    if (!customer || customer.id !== id) return false;
    const saved = formOf(customer);
    return (Object.keys(saved) as (keyof CustomerForm)[]).some(
      (key) => !same(form[key], saved[key]),
    );
  }, [customer, form, id]);
  useDashboardUnsavedChanges(dirty);
  const set =
    <K extends keyof CustomerForm>(key: K) =>
    (value: CustomerForm[K]) =>
      setForm((current) => ({ ...current, [key]: value }));

  /** Runs one save at a time and ignores the answer once another customer is open. */
  const run = async (
    kind: "profile" | "vip" | "block",
    request: (customerId: string) => Promise<DashboardCustomerDetail | null>,
    done: string,
    apply: (next: DashboardCustomerDetail) => void,
  ) => {
    if (!customer || customer.id !== id || saveLock.current === id || loading) return;
    const version = requestVersion.current;
    const customerId = customer.id;
    const current = () =>
      version === requestVersion.current && activeCustomerId.current === customerId;
    saveLock.current = customerId;
    setSaving(kind);
    try {
      const next = await request(customerId);
      if (!current()) return;
      if (!next)
        throw new Error(t("Customer save could not be confirmed. Your edits are retained."));
      setCustomer(next);
      apply(next);
      toast.success(t(done));
    } catch (cause) {
      if (current())
        toast.error(cause instanceof Error ? cause.message : t("Customer save failed."));
    } finally {
      if (saveLock.current === customerId) saveLock.current = null;
      if (current()) setSaving(null);
    }
  };

  const save = async () => {
    if (!dirty || !customer) return;
    if (form.name.trim().length < 2) {
      toast.error(t("Enter a valid customer name."));
      return;
    }
    await run(
      "profile",
      (customerId) =>
        updateDashboardCustomer(customerId, {
          ...form,
          isVip: customer.isVip,
          isBlocked: customer.isBlocked,
        }),
      "Customer profile saved.",
      (next) => setForm(formOf(next)),
    );
  };

  /** VIP and blocked are saved at once; what is being typed stays as typed. */
  const setMark = async (kind: "vip" | "block", on: boolean, done: string) => {
    const before = customer ? formOf(customer) : EMPTY_FORM;
    await run(
      kind,
      (customerId) =>
        patchDashboardCustomer(customerId, () =>
          kind === "vip" ? { isVip: on } : { isBlocked: on },
        ),
      done,
      (next) => {
        const saved = formOf(next);
        setForm(
          (current) =>
            Object.fromEntries(
              (Object.keys(saved) as (keyof CustomerForm)[]).map((key) => [
                key,
                same(current[key], before[key]) ? saved[key] : current[key],
              ]),
            ) as CustomerForm,
        );
      },
    );
    setConfirmingBlock(false);
  };

  const backToList = () => navigate(dashboardListHref("/dashboard/customers"));

  if (loading && (!customer || customer.id !== id)) {
    return (
      <div className="sc-page sc-customer" aria-busy="true">
        <span role="status" className="sr-only">
          {ar ? "جارٍ تحميل العميل…" : "Loading customer…"}
        </span>
        <div aria-hidden="true" className="animate-pulse space-y-3.5">
          <div className="h-12 w-72 max-w-full rounded-lg bg-muted" />
          <div className="h-20 rounded-xl bg-muted" />
          <div className="h-72 rounded-xl bg-muted" />
        </div>
      </div>
    );
  }

  if (!customer || customer.id !== id) {
    return (
      <div className="sc-page sc-customer">
        <div className="sc-box sc-empty">
          <UserRound className="size-8" aria-hidden="true" />
          <p role={error ? "alert" : "status"} className="sc-strong text-foreground">
            {error ? localizeMessage(error, lang) : t("Customer not found.")}
          </p>
          <div className="sc-inline justify-center !gap-2">
            {error ? (
              <button
                type="button"
                className="sc-btn is-primary"
                disabled={loading}
                onClick={() => void load()}
              >
                {t("Retry")}
              </button>
            ) : null}
            <button type="button" className="sc-btn" onClick={backToList}>
              {t("Back to customers")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const busy = saving !== null || loading;
  const shownOrders = allOrders ? customer.orders : customer.orders.slice(0, FIRST_ORDERS);
  const firstOrder = customer.orders.at(-1);
  const saveButton = (
    <button
      type="button"
      className="sc-btn is-primary"
      disabled={!dirty || busy}
      aria-busy={saving === "profile"}
      onClick={() => void save()}
    >
      {saving === "profile" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {t("Save changes")}
    </button>
  );
  const activity = [
    { key: "order", label: t("Last order"), at: customer.lastOrderAt },
    {
      key: "first",
      label: ar ? "أول طلب" : "First order",
      at: customer.orders.length > 1 ? firstOrder?.createdAt : null,
    },
    { key: "updated", label: ar ? "آخر تحديث للملف" : "Profile updated", at: customer.updatedAt },
    {
      key: "created",
      label: ar ? "انضاف على العملاء" : "Added to customers",
      at: customer.createdAt,
    },
  ].filter((entry): entry is { key: string; label: string; at: string } => Boolean(entry.at));

  return (
    <div className="sc-page sc-customer">
      <header className="sc-customer-head">
        <CustomerAvatar name={customer.name} size={44} />
        <div className="grow">
          <div className="sc-customer-title">
            <h1 className="dashboard-page-title" dir="auto">
              <bdi>{customer.name}</bdi>
            </h1>
            {customer.isVip ? <span className="sc-pill sc-customer-tag">{t("VIP")}</span> : null}
            {customer.isBlocked ? <BlockedPill /> : null}
          </div>
          <p className="sc-customer-sub">
            <bdi dir="ltr">{phoneLabel(customer.phone)}</bdi>
            {" · "}
            {ar ? "عميل من" : "Customer since"} {formatDate(customer.createdAt, lang)}
            {customer.city ? (
              <>
                {" · "}
                <bdi>{customer.city}</bdi>
              </>
            ) : null}
          </p>
        </div>
        <div className="sc-customer-head-actions">
          {dirty ? (
            <span className="sc-muted sc-only-wide" role="status">
              {t("Unsaved customer changes")}
            </span>
          ) : null}
          {customer.customerUserId ? (
            <button
              type="button"
              className="sc-btn is-icon"
              aria-label={ar ? "فتح محادثة العميل" : "Open the customer's chat"}
              title={ar ? "فتح محادثة العميل" : "Open the customer's chat"}
              onClick={() =>
                navigate(
                  `/dashboard/messages?customer=${encodeURIComponent(customer.customerUserId!)}`,
                )
              }
            >
              <MessageCircle aria-hidden="true" />
            </button>
          ) : null}
          <a
            className="sc-btn is-icon"
            href={`tel:${customer.phone}`}
            aria-label={t("Call customer")}
            title={t("Call customer")}
          >
            <Phone aria-hidden="true" />
          </a>
          <span className="sc-only-wide">{saveButton}</span>
        </div>
      </header>

      <dl className="sc-figures" aria-label={ar ? "ملخص العميل" : "Customer summary"}>
        <div className="sc-figure">
          <dt>{t("Orders")}</dt>
          <dd>{customer.totalOrders}</dd>
        </div>
        <div className="sc-figure">
          <dt>{t("Total spent")}</dt>
          <dd>
            <bdi dir="ltr">{formatMoney(customer.totalSpent)}</bdi>
          </dd>
        </div>
        <div className="sc-figure">
          <dt>{ar ? "متوسط الطلب" : "Average order"}</dt>
          <dd>
            {customer.totalOrders > 0 ? (
              <bdi dir="ltr">{formatMoney(customer.totalSpent / customer.totalOrders)}</bdi>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div className="sc-figure">
          <dt>{t("Last order")}</dt>
          <dd>{customer.lastOrderAt ? formatDate(customer.lastOrderAt, lang) : t("No orders")}</dd>
        </div>
      </dl>

      <fieldset disabled={busy} className="sc-customer-layout">
        <div className="sc-customer-column">
          <Card
            id="orders"
            title={t("Order history")}
            note={t("Matched by normalized customer phone")}
            end={
              customer.orders.length ? (
                <span className="sc-muted">{customer.orders.length}</span>
              ) : null
            }
          >
            {customer.orders.length ? (
              <>
                <ul className="sc-customer-orders">
                  {shownOrders.map((order) => (
                    <li key={order.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/orders/${order.id}`)}
                        className="sc-customer-order-row"
                      >
                        <span className="sc-customer-order-name">
                          <span className="sr-only">{t("Order #")}</span>
                          <bdi dir="ltr" className="sc-strong">
                            #{order.publicOrderNumber}
                          </bdi>
                          <span className="sc-sub-line">
                            {formatDateTime(order.createdAt, lang)}
                          </span>
                        </span>
                        <span className="sc-customer-order-states">
                          <StatusBadge
                            status={orderStatusLabel(order.status as DashboardOrderStatus)}
                          />
                          <StatusBadge
                            status={paymentStatusLabel(
                              order.paymentStatus as DashboardPaymentStatus,
                            )}
                          />
                        </span>
                        <bdi dir="ltr" className="sc-customer-order-total">
                          {formatMoney(order.total, order.currency || "USD")}
                        </bdi>
                      </button>
                    </li>
                  ))}
                </ul>
                {shownOrders.length < customer.orders.length ? (
                  <button
                    type="button"
                    className="sc-link sc-customer-all"
                    onClick={() => setAllOrders(true)}
                  >
                    {ar
                      ? `كل الطلبات (${customer.orders.length})`
                      : `All orders (${customer.orders.length})`}
                  </button>
                ) : null}
              </>
            ) : (
              <p className="sc-muted sc-customer-card-body">
                {t("No orders for this customer yet.")}
              </p>
            )}
          </Card>

          <Card id="activity" title={ar ? "النشاط" : "Activity"}>
            <dl className="sc-customer-activity">
              {activity.map((entry) => (
                <div key={entry.key}>
                  <dt>{entry.label}</dt>
                  <dd>
                    <time dateTime={entry.at}>{formatDateTime(entry.at, lang)}</time>
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card id="status" title={t("Customer status")}>
            <ul className="sc-customer-marks">
              <li>
                <div className="grow">
                  <span className="sc-strong">{t("VIP customer")}</span>
                  <p className="sc-muted">{t("Use for priority service and segmentation.")}</p>
                </div>
                <button
                  type="button"
                  className="sc-btn"
                  onClick={() =>
                    void setMark(
                      "vip",
                      !customer.isVip,
                      customer.isVip ? "Customer is no longer VIP." : "Customer marked as VIP.",
                    )
                  }
                >
                  {saving === "vip" ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : null}
                  {customer.isVip
                    ? ar
                      ? "شيل التمييز"
                      : "Remove VIP"
                    : ar
                      ? "خلّيه مميز"
                      : "Make VIP"}
                </button>
              </li>
              <li>
                <div className="grow">
                  <span className="sc-strong">{t("Block customer")}</span>
                  <p className="sc-muted">{t("Flags this CRM record as restricted.")}</p>
                </div>
                {customer.isBlocked ? (
                  <button
                    type="button"
                    className="sc-btn"
                    onClick={() => void setMark("block", false, "Customer unblocked.")}
                  >
                    {saving === "block" ? (
                      <Loader2 className="animate-spin" aria-hidden="true" />
                    ) : null}
                    {ar ? "رفع الحظر" : "Unblock"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="sc-btn is-danger"
                    onClick={() => setConfirmingBlock(true)}
                  >
                    {ar ? "حظر" : "Block"}
                  </button>
                )}
              </li>
            </ul>
          </Card>
        </div>

        <div className="sc-customer-column">
          <Card id="contact" title={t("Customer information")}>
            <div className="sc-customer-card-body sc-customer-form">
              <CustomerField label={t("Name")} wide value={form.name} onChange={set("name")} />
              <div className="sc-customer-field is-wide">
                <span className="sc-customer-field-name">{t("Phone")}</span>
                <span className="sc-field sc-customer-locked" dir="ltr">
                  <bdi dir="ltr">{phoneLabel(customer.phone)}</bdi>
                  <Lock aria-hidden="true" />
                </span>
                <p className="sc-muted">
                  {t("Phone identity is locked to protect order history.")}
                </p>
              </div>
              <CustomerField
                label={t("Email")}
                type="email"
                ltr
                wide
                value={form.email}
                onChange={set("email")}
              />
              <CustomerField label={t("City")} wide value={form.city} onChange={set("city")} />
              <CustomerField
                label={t("Address")}
                wide
                value={form.defaultAddress}
                onChange={set("defaultAddress")}
              />
            </div>
          </Card>

          <Card id="notes" title={ar ? "الوسوم والملاحظات" : "Tags and notes"}>
            <div className="sc-customer-card-body sc-customer-form">
              <div className="sc-customer-field is-wide">
                <span className="sc-customer-field-name">{t("Tags")}</span>
                <CustomerTagEditor tags={form.tags} onChange={set("tags")} />
              </div>
              <CustomerNote
                label={t("Internal notes")}
                value={form.internalNotes}
                onChange={set("internalNotes")}
              />
              <p className="sc-muted is-wide">
                {ar ? "تظهر للموظفين فقط" : "Visible to staff only"}
              </p>
            </div>
          </Card>

          <p className="sc-muted">
            {ar
              ? "أرقام الطلبات والإنفاق بتضل تلقائية حتى بعد تعديل الملف."
              : t(
                  "Product and order metrics remain automatic even after staff edits this profile.",
                )}
          </p>
        </div>
      </fieldset>

      {dirty ? (
        <div className="dashboard-save-bar sc-customer-savebar">
          <span role="status">{t("Unsaved customer changes")}</span>
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="sc-btn is-primary"
          >
            {saving === "profile" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {t("Save")}
          </button>
        </div>
      ) : null}

      <BlockCustomerDialog
        open={confirmingBlock}
        name={customer.name}
        pending={saving === "block"}
        onClose={() => setConfirmingBlock(false)}
        onConfirm={() => void setMark("block", true, "Customer blocked.")}
      />
    </div>
  );
}
