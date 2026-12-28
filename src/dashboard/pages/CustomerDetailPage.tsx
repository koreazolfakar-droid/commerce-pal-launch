import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { ArrowLeft, Loader2, Lock, Save, ShieldAlert, Star } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import {
  getDashboardCustomer,
  updateDashboardCustomer,
  type DashboardCustomerDetail,
} from "@/dashboard/data/customers";
import { dashboardLocale, formatDateTime, formatMoney } from "@/dashboard/lib/format";
import "@/dashboard/styles/messages-customer.css";

function Panel({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <section className="scc-panel">
      <div className="scc-panel-head">
        <div className="min-w-0">
          <h2 className="scc-panel-title">{t(title)}</h2>
          {subtitle ? <p className="scc-panel-sub">{t(subtitle)}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

// Order and payment states shown as readable words instead of database values.
const ORDER_STATUS_LABELS: Record<string, [string, string]> = {
  new: ["New", "جديد"],
  confirmed: ["Confirmed", "مؤكد"],
  processing: ["Processing", "قيد التجهيز"],
  ready: ["Ready", "جاهز"],
  out_for_delivery: ["Out for delivery", "قيد التوصيل"],
  delivered: ["Delivered", "تم التوصيل"],
  done: ["Completed", "مكتمل"],
  cancelled: ["Cancelled", "ملغى"],
};
const PAYMENT_STATUS_LABELS: Record<string, [string, string]> = {
  pending: ["Payment pending", "الدفع معلّق"],
  unpaid: ["Unpaid", "غير مدفوع"],
  paid: ["Paid", "مدفوع"],
  refunded: ["Refunded", "مسترد"],
  partially_refunded: ["Partially refunded", "مسترد جزئياً"],
};
function statusTone(status: string) {
  if (status === "delivered" || status === "done") return "success";
  if (status === "cancelled") return "danger";
  if (status === "new") return "attention";
  return "neutral";
}

export default function CustomerDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const locale = dashboardLocale(lang);
  const requestVersion = useRef(0);
  const saveLock = useRef<string | null>(null);
  const activeCustomerId = useRef(id);
  activeCustomerId.current = id;
  const [, navigate] = useLocation();
  const [customer, setCustomer] = useState<DashboardCustomerDetail | null>(null);
  useDashboardRecordLabel(customer?.name);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    email: "",
    city: "",
    defaultAddress: "",
    tags: "",
    internalNotes: "",
    isVip: false,
    isBlocked: false,
  });

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setSaving(false);
    setError("");
    try {
      const next = await getDashboardCustomer(id);
      if (version !== requestVersion.current || activeCustomerId.current !== id) return;
      setCustomer(next);
      if (next) {
        setForm({
          name: next.name,
          email: next.email ?? "",
          city: next.city ?? "",
          defaultAddress: next.defaultAddress ?? "",
          tags: next.tags.join(", "),
          internalNotes: next.internalNotes ?? "",
          isVip: next.isVip,
          isBlocked: next.isBlocked,
        });
      }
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
    return (
      form.name !== customer.name ||
      form.email !== (customer.email ?? "") ||
      form.city !== (customer.city ?? "") ||
      form.defaultAddress !== (customer.defaultAddress ?? "") ||
      form.tags !== customer.tags.join(", ") ||
      form.internalNotes !== (customer.internalNotes ?? "") ||
      form.isVip !== customer.isVip ||
      form.isBlocked !== customer.isBlocked
    );
  }, [customer, form, id]);
  useDashboardUnsavedChanges(dirty);

  const save = async () => {
    if (saveLock.current === id || loading || !dirty || !customer || customer.id !== id) return;
    if (form.name.trim().length < 2) {
      toast.error(t("Enter a valid customer name."));
      return;
    }
    const version = requestVersion.current;
    const customerId = customer.id;
    saveLock.current = customerId;
    setSaving(true);
    try {
      const next = await updateDashboardCustomer(customer.id, {
        name: form.name,
        email: form.email,
        city: form.city,
        defaultAddress: form.defaultAddress,
        tags: form.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        internalNotes: form.internalNotes,
        isVip: form.isVip,
        isBlocked: form.isBlocked,
      });
      if (version !== requestVersion.current || activeCustomerId.current !== customerId) return;
      if (!next) throw new Error(t("Customer save could not be confirmed. Your edits are retained."));
      setCustomer(next);
      if (next) {
        setForm({
          name: next.name,
          email: next.email ?? "",
          city: next.city ?? "",
          defaultAddress: next.defaultAddress ?? "",
          tags: next.tags.join(", "),
          internalNotes: next.internalNotes ?? "",
          isVip: next.isVip,
          isBlocked: next.isBlocked,
        });
      }
      toast.success(t("Customer profile saved."));
    } catch (cause) {
      if (version === requestVersion.current && activeCustomerId.current === customerId) {
        toast.error(cause instanceof Error ? cause.message : t("Customer save failed."));
      }
    } finally {
      if (saveLock.current === customerId) saveLock.current = null;
      if (version === requestVersion.current && activeCustomerId.current === customerId) setSaving(false);
    }
  };

  const ar = lang === "ar";
  const backToList = () => navigate(dashboardListHref("/dashboard/customers"));

  if (loading && (!customer || customer.id !== id)) {
    return (
      <div className="scc-page" aria-busy="true">
        <div role="status" className="scc-loading">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
          <span>{ar ? "جارٍ تحميل العميل…" : "Loading customer…"}</span>
        </div>
      </div>
    );
  }

  if (!customer || customer.id !== id) {
    return (
      <div className="scc-page">
        <div className="scc-head">
          <button type="button" onClick={backToList} className="scc-back" aria-label={t("Back to customers")} title={t("Back to customers")}>
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        </div>
        <div className="scc-panel scc-empty">
          <div role={error ? "alert" : "status"} className="text-sm">
            {error || t("Customer not found.")}
          </div>
          {error ? (
            <button type="button" disabled={loading} onClick={() => void load()} className="dashboard-button mt-4">
              {t("Retry")}
            </button>
          ) : (
            <button type="button" onClick={backToList} className="dashboard-button mt-4">
              {t("Back to customers")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const money = (value: number, currency = "USD") => formatMoney(value, currency || "USD");
  const tagList = form.tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const statusLabel = (labels: Record<string, [string, string]>, value: string) =>
    labels[value]?.[ar ? 1 : 0] ?? value.replace(/_/g, " ");

  return (
    <div className="scc-page">
      <header className="scc-head">
        <button type="button" onClick={backToList} className="scc-back" aria-label={t("Back to customers")} title={t("Back to customers")}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
        </button>
        <div className="scc-head-main">
          <div className="scc-title-row">
            <h1 className="scc-title">{customer.name}</h1>
            {customer.isVip ? (
              <span className="scc-badge" data-tone="vip">
                <Star className="size-3" aria-hidden="true" />
                {t("VIP")}
              </span>
            ) : null}
            {customer.isBlocked ? (
              <span className="scc-badge" data-tone="danger">
                <ShieldAlert className="size-3" aria-hidden="true" />
                {t("Blocked")}
              </span>
            ) : null}
          </div>
          <p className="scc-subtitle">
            <bdi dir="ltr">{customer.phone}</bdi>
            <span aria-hidden="true" className="scc-sep" />
            <span>
              {ar ? "عميل منذ" : "Customer since"} {new Date(customer.createdAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })}
            </span>
            {customer.city ? (
              <>
                <span aria-hidden="true" className="scc-sep" />
                <span>{customer.city}</span>
              </>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || saving || loading}
          className="dashboard-button dashboard-button-primary scc-save"
        >
          {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
          {t("Save changes")}
        </button>
      </header>

      <dl className="scc-stats" aria-label={ar ? "ملخص العميل" : "Customer summary"}>
        <div className="scc-stat">
          <dt>{t("Orders")}</dt>
          <dd>{customer.totalOrders}</dd>
        </div>
        <div className="scc-stat">
          <dt>{t("Total spent")}</dt>
          <dd>
            <bdi dir="ltr">{money(customer.totalSpent)}</bdi>
          </dd>
        </div>
        <div className="scc-stat">
          <dt>{ar ? "متوسط الطلب" : "Average order"}</dt>
          <dd>
            {customer.totalOrders > 0 ? <bdi dir="ltr">{money(customer.totalSpent / customer.totalOrders)}</bdi> : <span className="scc-muted">—</span>}
          </dd>
        </div>
        <div className="scc-stat">
          <dt>{t("Last order")}</dt>
          <dd>
            {customer.lastOrderAt ? (
              new Date(customer.lastOrderAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })
            ) : (
              <span className="scc-muted">{t("No orders")}</span>
            )}
          </dd>
        </div>
      </dl>

      <fieldset disabled={saving || loading} className="scc-layout">
        <div className="scc-main">
          <Panel
            title={t("Order history")}
            subtitle={t("Matched by normalized customer phone")}
            action={customer.orders.length ? <span className="scc-count">{customer.orders.length}</span> : null}
          >
            {customer.orders.length ? (
              <ul className="scc-orders">
                {customer.orders.map((order) => (
                  <li key={order.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/dashboard/orders/${order.id}`)}
                      className="scc-order"
                    >
                      <span className="scc-order-main">
                        <span className="scc-order-number">
                          {t("Order #")} <bdi dir="ltr">{order.publicOrderNumber}</bdi>
                        </span>
                        <span className="scc-order-date">
                          {formatDateTime(order.createdAt, lang)}
                        </span>
                      </span>
                      <span className="scc-order-badges">
                        <span className="scc-badge" data-tone={statusTone(order.status)}>{statusLabel(ORDER_STATUS_LABELS, order.status)}</span>
                        <span className="scc-badge" data-tone={order.paymentStatus === "paid" ? "neutral" : order.paymentStatus === "refunded" ? "danger" : "attention"}>
                          {statusLabel(PAYMENT_STATUS_LABELS, order.paymentStatus)}
                        </span>
                      </span>
                      <span className="scc-order-total">
                        <bdi dir="ltr">{money(order.total, order.currency)}</bdi>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="scc-empty-row">{t("No orders for this customer yet.")}</div>
            )}
          </Panel>

          <Panel title={t("Customer information")} subtitle={t("Staff-managed profile data")}>
            <div className="scc-form">
              {[
                ["Name", "name"],
                ["Email", "email"],
                ["City", "city"],
                ["Address", "defaultAddress"],
              ].map(([label, key]) => (
                <label key={key} className={"scc-field" + (key === "defaultAddress" ? " is-wide" : "")}>
                  <span className="scc-label">{t(label)}</span>
                  <input
                    type={key === "email" ? "email" : "text"}
                    dir={key === "email" ? "ltr" : undefined}
                    value={form[key as keyof typeof form] as string}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, [key]: event.target.value }))
                    }
                    className="scc-input"
                  />
                </label>
              ))}
            </div>
          </Panel>
        </div>

        <aside className="scc-side">
          <Panel title={t("Customer status")}>
            <div className="scc-toggles">
              <label className="scc-toggle">
                <input
                  type="checkbox"
                  checked={form.isVip}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, isVip: event.target.checked }))
                  }
                />
                <span>
                  <span className="scc-toggle-title">
                    <Star className="size-3.5" aria-hidden="true" /> {t("VIP customer")}
                  </span>
                  <span className="scc-toggle-help">{t("Use for priority service and segmentation.")}</span>
                </span>
              </label>
              <label className="scc-toggle" data-tone="danger">
                <input
                  type="checkbox"
                  checked={form.isBlocked}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, isBlocked: event.target.checked }))
                  }
                />
                <span>
                  <span className="scc-toggle-title">
                    <ShieldAlert className="size-3.5" aria-hidden="true" /> {t("Block customer")}
                  </span>
                  <span className="scc-toggle-help">{t("Flags this CRM record as restricted.")}</span>
                </span>
              </label>
            </div>
          </Panel>

          <Panel title={t("Tags")}>
            <div className="scc-panel-body">
              <label className="scc-field">
                <span className="sr-only">{t("Tags")}</span>
                <input
                  value={form.tags}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, tags: event.target.value }))
                  }
                  placeholder={t("VIP, Beirut, Wholesale")}
                  className="scc-input"
                />
              </label>
              <p className="scc-hint">{ar ? "افصل بين الوسوم بفاصلة." : "Separate tags with commas."}</p>
              <div className="scc-tags">
                {tagList.map((tag) => (
                  <span key={tag} className="scc-tag">
                    {tag}
                  </span>
                ))}
                {!tagList.length ? <span className="scc-muted">{t("No tags yet.")}</span> : null}
              </div>
            </div>
          </Panel>

          <Panel title={t("Internal notes")} subtitle={ar ? "تظهر للموظفين فقط" : "Visible to staff only"}>
            <div className="scc-panel-body">
              <label className="scc-field">
                <span className="sr-only">{t("Internal notes")}</span>
                <textarea
                  value={form.internalNotes}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, internalNotes: event.target.value }))
                  }
                  placeholder={ar ? "أضف ملاحظة عن هذا العميل" : "Add a note about this customer"}
                  className="scc-input scc-textarea"
                />
              </label>
            </div>
          </Panel>

          <Panel title={t("Identity")}>
            <div className="scc-panel-body scc-identity">
              <div className="scc-identity-row">
                <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <bdi dir="ltr" className="scc-identity-phone">{customer.phone}</bdi>
                  <p className="scc-hint">{t("Phone identity is locked to protect order history.")}</p>
                </div>
              </div>
              <p className="scc-hint">
                {ar
                  ? "تبقى أرقام المنتجات والطلبات تلقائية حتى بعد أن يعدّل الموظفون هذا الملف."
                  : t("Product and order metrics remain automatic even after staff edits this profile.")}
              </p>
            </div>
          </Panel>
        </aside>
      </fieldset>

      {dirty ? (
        <div className="dashboard-save-bar scc-save-bar fixed left-1/2 z-40 flex -translate-x-1/2 items-center gap-3">
          <span className="scc-save-dot" aria-hidden="true" />
          <span className="scc-save-text">{t("Unsaved customer changes")}</span>
          <button type="button" onClick={() => void save()} disabled={saving} className="dashboard-button dashboard-button-primary">
            {t("Save")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
