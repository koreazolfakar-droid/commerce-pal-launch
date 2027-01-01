import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import SupplierProductMapping from "@/dashboard/components/procurement/SupplierProductMapping";
import FormDialog from "@/dashboard/components/purchasing/FormDialog";
import { PurchaseInput } from "@/dashboard/components/purchasing/PurchaseField";
import SupplierDialog from "@/dashboard/components/purchasing/SupplierDialog";
import {
  loadReceivingWorkspace,
  saveProcurementLocation,
  type ProcurementLocation,
  type ReceivingSupplier,
  type ReceivingWorkspace,
} from "@/dashboard/data/receiving";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useLanguage } from "@/dashboard/i18n";
import { formatDate, formatDayMonth, formatMoney } from "@/dashboard/lib/format";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import {
  ClipboardList,
  Link2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Users,
  Warehouse,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";

const VIEWS = ["suppliers", "mapping"] as const;
type View = (typeof VIEWS)[number];

export default function SuppliersPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const phone = useMediaQuery("(max-width: 1023px)");
  const [, navigate] = useLocation();
  const [workspace, setWorkspace] = useState<ReceivingWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const requestVersion = useRef(0);
  const mounted = useRef(true);
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [view, setView] = useDashboardQueryState<View>("view", "suppliers", VIEWS);
  const [, setMappingSupplier] = useDashboardQueryState<string>("supplier", "");
  /** The dialog that is open: a new record, or the one being changed. */
  const [supplierForm, setSupplierForm] = useState<ReceivingSupplier | "new" | null>(null);
  const [locationForm, setLocationForm] = useState<ProcurementLocation | "new" | null>(null);

  const load = useCallback(async () => {
    const request = ++requestVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const next = await loadReceivingWorkspace({
        includeReceivings: false,
        includeProductOptions: false,
        includeAudit: false,
        includeSerials: false,
      });
      if (request !== requestVersion.current || !mounted.current) return;
      setWorkspace(next);
    } catch (cause) {
      if (request !== requestVersion.current || !mounted.current) return;
      setLoadError(cause instanceof Error ? cause.message : "Unable to load suppliers.");
    } finally {
      if (request === requestVersion.current && mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
    };
  }, [load]);

  const supplierStats = useMemo(() => {
    const result = new Map<string, { poCount: number; spend: number; lastPoAt: string | null }>();
    for (const po of workspace?.purchaseOrders ?? []) {
      const current = result.get(po.supplierId) ?? { poCount: 0, spend: 0, lastPoAt: null };
      current.poCount += 1;
      if (!["cancelled", "rejected"].includes(po.status))
        current.spend += po.grandTotal * po.exchangeRate;
      if (!current.lastPoAt || new Date(po.createdAt) > new Date(current.lastPoAt))
        current.lastPoAt = po.createdAt;
      result.set(po.supplierId, current);
    }
    return result;
  }, [workspace]);

  const suppliers = workspace?.suppliers ?? [];
  const locations = workspace?.locations ?? [];
  const needle = query.trim().toLowerCase();
  const shown = suppliers.filter((supplier) =>
    [supplier.name, supplier.code, supplier.phone, supplier.email]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
  const showMapping = (supplierId = "") => {
    setSupplierForm(null);
    setView("mapping");
    setMappingSupplier(supplierId);
  };
  const statsOf = (supplier: ReceivingSupplier) =>
    supplierStats.get(supplier.id) ?? { poCount: 0, spend: 0, lastPoAt: null };
  const orders = (count: number) =>
    ar ? `أوامر الشراء: ${count}` : `${count} ${count === 1 ? "order" : "orders"}`;
  const searchName = t("Search suppliers by name, code, phone or email");
  const paused = (supplier: { isActive: boolean }) =>
    supplier.isActive ? null : <Pill tone="neutral">{ar ? "موقوف" : "Inactive"}</Pill>;

  const tab = (value: View, label: string, open: () => void) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === value}
      onClick={open}
      className={`sc-list-tab${view === value ? " is-active" : ""}`}
    >
      {label}
    </button>
  );

  /** On phones the actions stand in the search row of both views. */
  const phoneActions = phone ? (
    <>
      <button
        type="button"
        className="sc-btn is-icon is-primary"
        aria-label={t("New supplier")}
        title={t("New supplier")}
        disabled={!workspace}
        onClick={() => setSupplierForm("new")}
      >
        <Plus aria-hidden="true" />
      </button>
      <MoreMenu
        label={ar ? "إجراءات الموردين" : "Supplier actions"}
        items={[
          {
            key: "location",
            icon: MapPin,
            label: t("New location"),
            disabled: !workspace,
            onSelect: () => setLocationForm("new"),
          },
        ]}
      />
    </>
  ) : null;

  return (
    <div className="sc-page has-late-actions sc-suppliers" aria-busy={loading}>
      <PageHeader
        eyebrow="Commerce / Procurement"
        title="Suppliers & Locations"
        description="Manage supplier contacts, purchasing history and receiving destinations."
      >
        {phone ? null : (
          <>
            <button
              type="button"
              className="sc-btn"
              disabled={!workspace}
              onClick={() => setLocationForm("new")}
            >
              <MapPin aria-hidden="true" />
              {t("New location")}
            </button>
            <button
              type="button"
              className="sc-btn is-primary"
              disabled={!workspace}
              onClick={() => setSupplierForm("new")}
            >
              <Plus aria-hidden="true" />
              {t("New supplier")}
            </button>
          </>
        )}
      </PageHeader>

      <div className="sc-tabs-row">
        <div
          className="sc-list-tabs"
          role="tablist"
          aria-label={ar ? "أقسام الموردين" : "Supplier sections"}
        >
          <div className="sc-list-tabs-track" role="presentation">
            {tab("suppliers", ar ? "الموردين والمواقع" : "Suppliers & locations", () =>
              setView("suppliers"),
            )}
            {tab("mapping", ar ? "ربط المنتجات بالموردين" : "Product mapping", () => showMapping())}
          </div>
        </div>
      </div>

      {loadError ? (
        <div className="sc-notice" data-tone={workspace ? undefined : "bad"} role="alert">
          <span className="grow break-words">{localizeMessage(loadError, lang)}</span>
          <button type="button" className="sc-link" disabled={loading} onClick={() => void load()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      {view === "mapping" ? (
        <SupplierProductMapping suppliers={suppliers} actions={phoneActions} />
      ) : (
        <>
          <div className="sc-tools">
            <label className="sc-search">
              <span className="sr-only">{searchName}</span>
              <Search aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={
                  ar
                    ? phone
                      ? "الاسم أو الهاتف"
                      : "الاسم، الرمز، الهاتف أو الإيميل"
                    : phone
                      ? "Name or phone"
                      : searchName
                }
              />
            </label>
            {phoneActions}
          </div>

          <div className="sc-split has-side sc-suppliers-split">
            <div className="min-w-0">
              <div className="sc-box sc-table-box">
                {!workspace ? (
                  loadError ? null : (
                    <div role="status">
                      <span className="sr-only">{t("Loading…")}</span>
                      <div className="sc-pu-skeleton animate-pulse" aria-hidden="true">
                        {Array.from({ length: 5 }, (_, index) => (
                          <div key={index}>
                            <span />
                            <span />
                            <span />
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                ) : !shown.length ? (
                  <div className="sc-empty" role="status">
                    <Users className="size-8" aria-hidden="true" />
                    <p className="sc-strong text-foreground">
                      {needle
                        ? ar
                          ? "ما في مورّد بيطابق البحث."
                          : "No matching suppliers. Try another search or clear it."
                        : ar
                          ? "ما في مورّدين بعد."
                          : "No suppliers added yet."}
                    </p>
                    {needle ? (
                      <button type="button" className="sc-btn" onClick={() => setQuery("")}>
                        {t("Clear search")}
                      </button>
                    ) : null}
                  </div>
                ) : phone ? (
                  <ul className="sc-pu-rows">
                    {shown.map((supplier) => {
                      const stats = statsOf(supplier);
                      return (
                        <li key={supplier.id}>
                          <button type="button" onClick={() => setSupplierForm(supplier)}>
                            <span className="sc-avatar" aria-hidden="true">
                              {supplier.name.trim().charAt(0).toUpperCase() || "#"}
                            </span>
                            <span className="grow">
                              <bdi className="sc-strong sc-one-line">{supplier.name}</bdi>
                              <span className="sc-sub-line">
                                {orders(stats.poCount)}
                                {stats.lastPoAt
                                  ? ` · ${ar ? "آخر أمر" : "last"} ${formatDayMonth(stats.lastPoAt, lang)}`
                                  : ""}
                              </span>
                            </span>
                            <span className="sc-pu-rows-end">
                              <bdi dir="ltr" className="sc-strong">
                                {formatMoney(stats.spend)}
                              </bdi>
                              {paused(supplier)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="relative overflow-x-auto">
                    <table className="sc-table">
                      <thead>
                        <tr>
                          <th>{t("Supplier")}</th>
                          <th>{ar ? "التواصل" : "Contact"}</th>
                          <th>{t("POs")}</th>
                          <th className="is-end">{t("Spend")}</th>
                          <th>{t("Last PO")}</th>
                          <th>
                            <span className="sr-only">{t("Actions")}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((supplier) => {
                          const stats = statsOf(supplier);
                          return (
                            <tr
                              key={supplier.id}
                              data-open
                              onClick={() => setSupplierForm(supplier)}
                            >
                              <td>
                                <span className="sc-side-row">
                                  <span className="sc-avatar" aria-hidden="true">
                                    {supplier.name.trim().charAt(0).toUpperCase() || "#"}
                                  </span>
                                  <span className="min-w-0">
                                    <button
                                      type="button"
                                      className="sc-row-button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setSupplierForm(supplier);
                                      }}
                                    >
                                      <bdi>{supplier.name}</bdi>
                                    </button>
                                    <span
                                      className="sc-sub-line sc-pu-notes"
                                      title={supplier.notes || undefined}
                                    >
                                      {supplier.code ? (
                                        <bdi dir="ltr">{supplier.code}</bdi>
                                      ) : (
                                        t("No code")
                                      )}
                                      {supplier.notes ? (
                                        <>
                                          {" · "}
                                          <bdi>{supplier.notes}</bdi>
                                        </>
                                      ) : null}
                                    </span>
                                  </span>
                                  {paused(supplier)}
                                </span>
                              </td>
                              <td className="sc-ink2">
                                {supplier.phone ? (
                                  <bdi dir="ltr">{supplier.phone}</bdi>
                                ) : (
                                  <span className="sc-muted">{t("No phone")}</span>
                                )}
                                <span className="sc-sub-line sc-one-line">
                                  {supplier.email ? <bdi>{supplier.email}</bdi> : t("No email")}
                                </span>
                              </td>
                              <td>{stats.poCount}</td>
                              <td className="is-end sc-strong">
                                <bdi dir="ltr">{formatMoney(stats.spend)}</bdi>
                              </td>
                              <td
                                className="sc-ink2 whitespace-nowrap"
                                title={
                                  stats.lastPoAt ? formatDate(stats.lastPoAt, lang) : undefined
                                }
                              >
                                {stats.lastPoAt ? formatDayMonth(stats.lastPoAt, lang) : "—"}
                              </td>
                              <td className="sc-menu-cell">
                                <MoreMenu
                                  label={ar ? "إجراءات المورّد" : "Supplier actions"}
                                  triggerClassName="sc-btn is-icon is-ghost"
                                  items={[
                                    {
                                      key: "edit",
                                      label: t("Edit supplier"),
                                      icon: Pencil,
                                      onSelect: () => setSupplierForm(supplier),
                                    },
                                    {
                                      key: "products",
                                      label: ar ? "منتجات هالمورّد" : "This supplier's products",
                                      icon: Link2,
                                      onSelect: () => showMapping(supplier.id),
                                    },
                                    supplier.isActive && {
                                      key: "order",
                                      label: t("Create Purchase Order"),
                                      icon: ClipboardList,
                                      onSelect: () =>
                                        navigate(
                                          `/dashboard/purchase-orders/new?supplier=${supplier.id}`,
                                        ),
                                    },
                                  ]}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {workspace ? (
                <div className="sc-foot mt-3">
                  <span role="status">
                    {ar
                      ? `عدد الموردين: ${shown.length}`
                      : `${shown.length} ${shown.length === 1 ? "supplier" : "suppliers"}`}
                  </span>
                  <button
                    type="button"
                    className="sc-btn is-ghost"
                    disabled={loading}
                    onClick={() => void load()}
                  >
                    <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
                    {t(loading ? "Refreshing…" : "Refresh")}
                  </button>
                </div>
              ) : null}
            </div>

            {workspace ? (
              <section className="sc-box sc-od-card" aria-labelledby="sc-places">
                <div className="sc-od-card-head">
                  <h2 id="sc-places">{t("Stores / Warehouses")}</h2>
                  <span className="sc-muted">{locations.length}</span>
                </div>
                {locations.length ? (
                  <ul className="sc-pu-rows">
                    {locations.map((location) => (
                      <li key={location.id}>
                        <button type="button" onClick={() => setLocationForm(location)}>
                          <Warehouse aria-hidden="true" />
                          <span className="grow">
                            <bdi className="sc-strong sc-one-line">{location.name}</bdi>
                            <span className="sc-sub-line">
                              <bdi dir="ltr">{location.code}</bdi> ·{" "}
                              <bdi>{location.address || t("No address")}</bdi>
                            </span>
                          </span>
                          {paused(location)}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sc-pu-none">
                    {ar
                      ? "ضيف محل أو مستودع لتستعمله بأوامر الشراء والاستلام."
                      : "Add a store or warehouse to use for purchasing and receiving."}
                  </p>
                )}
              </section>
            ) : null}
          </div>
        </>
      )}

      {supplierForm ? (
        <SupplierDialog
          supplier={supplierForm === "new" ? undefined : supplierForm}
          onClose={() => setSupplierForm(null)}
          onShowProducts={showMapping}
          onSaved={() => {
            setSupplierForm(null);
            void load();
          }}
        />
      ) : null}
      {locationForm ? (
        <LocationDialog
          location={locationForm === "new" ? undefined : locationForm}
          onClose={() => setLocationForm(null)}
          onSaved={() => {
            setLocationForm(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

/** A store or warehouse that orders are delivered to. */
function LocationDialog({
  location,
  onClose,
  onSaved,
}: {
  location?: ProcurementLocation;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, lang } = useLanguage();
  const [draft, setDraft] = useState({
    name: location?.name ?? "",
    code: location?.code ?? "",
    address: location?.address ?? "",
    isActive: location?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const guard = useDashboardFormGuard(true, draft, saving, onClose);

  const save = async () => {
    if (lock.current) return;
    if (!draft.name.trim() || !draft.code.trim()) {
      toast.error(
        lang === "ar"
          ? "اكتب اسم الموقع ورمزه قبل الحفظ."
          : "Enter a location name and code before saving.",
      );
      return;
    }
    lock.current = true;
    setSaving(true);
    try {
      await saveProcurementLocation({ id: location?.id, ...draft });
      if (!mounted.current) return;
      toast.success(t(location ? "Location updated." : "Location created."));
      guard.markSaved();
      onSaved();
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : t("Saving location failed."));
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <FormDialog
      title={t(location ? "Edit location" : "New store / warehouse")}
      submitLabel={t("Save location")}
      busy={saving}
      typed={guard.dirty}
      disabled={!draft.name.trim() || !draft.code.trim()}
      onClose={guard.close}
      onSubmit={() => void save()}
    >
      <div className="sc-pu-fields">
        <PurchaseInput
          className="is-wide"
          label={t("Location name")}
          value={draft.name}
          dir="auto"
          autoComplete="off"
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
        <PurchaseInput
          label={t("Code")}
          value={draft.code}
          dir="ltr"
          autoComplete="off"
          onChange={(event) => setDraft({ ...draft, code: event.target.value })}
        />
        <label className="sc-pu-tick">
          <input
            type="checkbox"
            className="sc-check"
            checked={draft.isActive}
            onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })}
          />
          {t("Active")}
        </label>
        <PurchaseInput
          className="is-wide"
          label={t("Address")}
          value={draft.address}
          dir="auto"
          autoComplete="off"
          onChange={(event) => setDraft({ ...draft, address: event.target.value })}
        />
      </div>
    </FormDialog>
  );
}
