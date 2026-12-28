import { AlertTriangle, Link2, Loader2, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "@/dashboard/lib/toast";
import { Link, useLocation } from "wouter";

import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { CareFieldInput, careInputClass } from "@/dashboard/components/care/CareFieldInput";
import { CareFormField } from "@/dashboard/components/care/CareFormField";
import { CareGate } from "@/dashboard/components/care/CareGate";
import { CareSecretDialog } from "@/dashboard/components/care/CareSecretDialog";
import { CARE_PORTAL_BUILD_ENABLED } from "@/lib/care/env";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import { CARE_HREFS, careRepairHref, hasCareCapability } from "@/dashboard/care/domain";
import {
  CARE_CONTACT_CHANNELS,
  CARE_PRIORITIES,
  buildIntakePayload,
  emptyIntakeDraft,
  missingRequiredFields,
  validateIntakeDraft,
  type CareContactChannel,
  type CareIntakeDraft,
  type CarePriority,
} from "@/dashboard/care/intake";
import { CARE_CHANNEL_LABELS, CARE_PRIORITY_LABELS } from "@/dashboard/care/labels";
import { careErrorMessage } from "@/dashboard/care/messages";
import { useCareText } from "@/dashboard/care/useCareText";
import {
  CareError,
  createCareRepair,
  getCareDeviceFields,
  getCareSettings,
  loadCareCatalog,
  type CareCatalog,
  type CareCreatedRepair,
  type CareFieldDefinition,
} from "@/dashboard/data/care";
import { listDashboardCustomers, type DashboardCustomerListItem } from "@/dashboard/data/customers";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";

// Where the server's care_* codes belong on the form.
const FIELD_FOR_CODE: Record<string, string> = {
  care_contact_name_required: "contact.name",
  care_contact_name_invalid: "contact.name",
  care_contact_phone_invalid: "contact.phone",
  care_contact_phone_required: "contact.phone",
  care_contact_email_invalid: "contact.email",
  care_contact_required: "contact.phone",
  care_contact_channel_invalid: "contact.preferredChannel",
  care_store_customer_not_found: "storeCustomer",
  care_device_category_invalid: "device.categoryId",
  care_device_type_invalid: "device.deviceTypeId",
  care_device_type_category_mismatch: "device.deviceTypeId",
  care_device_brand_invalid: "device.brandId",
  care_device_model_invalid: "device.modelId",
  care_device_model_brand_mismatch: "device.modelId",
  care_device_model_type_mismatch: "device.modelId",
  care_device_name_required: "device.customName",
  care_device_name_invalid: "device.customName",
  care_device_serial_invalid: "device.serialNumber",
  care_device_serial_required: "device.serialNumber",
  care_device_serial_not_applicable: "device.serialNumber",
  care_device_imei_invalid: "device.imei",
  care_device_imei_required: "device.imei",
  care_device_imei_not_applicable: "device.imei",
  care_device_description_invalid: "device.description",
  care_problem_description_required: "problem.description",
  care_problem_description_invalid: "problem.description",
  care_problem_category_invalid: "problem.category",
  care_problem_symptoms_invalid: "problem.symptoms",
  care_problem_started_on_invalid: "problem.startedOn",
  care_intake_condition_invalid: "conditionNotes",
  care_intake_accessories_invalid: "accessories",
  care_customer_note_invalid: "customerNote",
  care_priority_invalid: "priority",
};

const ATTRIBUTE_CODES = new Set([
  "care_attribute_required",
  "care_attribute_invalid",
  "care_attribute_too_long",
  "care_attribute_out_of_range",
  "care_attribute_unknown",
]);

function localToday() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function newIdempotencyKey() {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
}

export default function CareIntakePage() {
  return (
    <CareGate area="intake">
      <CareIntake />
    </CareGate>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dashboard-catalog-panel min-w-0 rounded-2xl border border-border bg-card">
      <h2 className="border-b border-border px-5 py-3 text-[13px] font-bold text-foreground">
        {title}
      </h2>
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function CareIntake() {
  const { t, lang } = useCareText();
  const [, navigate] = useLocation();
  const { capabilities } = useCareAccess();
  const [draft, setDraft] = useState<CareIntakeDraft>(emptyIntakeDraft);
  const [catalog, setCatalog] = useState<CareCatalog | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [fields, setFields] = useState<CareFieldDefinition[]>([]);
  const [careEnabled, setCareEnabled] = useState<boolean | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CareCreatedRepair | null>(null);
  const [createdPhone, setCreatedPhone] = useState<string | null>(null);
  const [trackingOn, setTrackingOn] = useState(false);
  const [linked, setLinked] = useState<DashboardCustomerListItem | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerResults, setCustomerResults] = useState<DashboardCustomerListItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [accessory, setAccessory] = useState("");
  const lock = useRef(false);
  const idempotency = useRef<{ payload: string; key: string } | null>(null);
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(emptyIntakeDraft()),
    [draft],
  );
  const markSaved = useDashboardUnsavedChanges(dirty && !created);

  useEffect(() => {
    let active = true;
    void loadCareCatalog()
      .then((next) => active && setCatalog(next))
      .catch(
        (cause) =>
          active &&
          setCatalogError(
            careErrorMessage(cause instanceof CareError ? cause.code : "care_unexpected", lang),
          ),
      );
    void getCareSettings()
      .then((settings) => {
        if (!active) return;
        setCareEnabled(settings?.care_enabled ?? null);
        // The tracking link is offered only while customers can open it.
        setTrackingOn(
          CARE_PORTAL_BUILD_ENABLED &&
            Boolean(settings?.care_enabled && settings.public_tracking_enabled),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [lang]);

  const { categoryId, deviceTypeId, brandId } = draft.device;
  useEffect(() => {
    if (!categoryId) {
      setFields([]);
      return;
    }
    let active = true;
    void getCareDeviceFields(categoryId, deviceTypeId || null)
      .then((next) => active && setFields(next ?? []))
      .catch(() => active && setFields([]));
    return () => {
      active = false;
    };
  }, [categoryId, deviceTypeId]);

  useEffect(() => {
    const query = customerSearch.trim();
    if (query.length < 2) {
      setCustomerResults([]);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void listDashboardCustomers({ search: query, pageSize: 5 })
        .then((result) => active && setCustomerResults(result.customers))
        .catch(() => active && setCustomerResults([]))
        .finally(() => active && setSearching(false));
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [customerSearch]);

  const name = (item: { name_en: string; name_ar: string }) =>
    lang === "ar" ? item.name_ar : item.name_en;
  const categories = useMemo(() => {
    const local = (item: { name_en: string; name_ar: string }) =>
      lang === "ar" ? item.name_ar : item.name_en;
    const list = (catalog?.categories ?? []).filter((item) => item.is_active);
    const byId = new Map(list.map((item) => [item.id, item]));
    return list.map((item) => {
      const parent = item.parent_id ? byId.get(item.parent_id) : null;
      return { id: item.id, label: parent ? `${local(parent)} › ${local(item)}` : local(item) };
    });
  }, [catalog, lang]);
  const types = (catalog?.types ?? []).filter(
    (item) => item.is_active && item.category_id === categoryId,
  );
  const selectedType = types.find((item) => item.id === deviceTypeId) ?? null;
  const brands = (catalog?.brands ?? []).filter((item) => item.is_active);
  const models = (catalog?.models ?? []).filter(
    (item) =>
      item.is_active &&
      (!brandId || item.brand_id === brandId) &&
      (!deviceTypeId || !item.device_type_id || item.device_type_id === deviceTypeId),
  );
  const imeiPolicy = selectedType?.imei_policy ?? "hidden";
  const serialPolicy = selectedType?.serial_policy ?? "optional";
  const activeFields = fields.filter((field) => field.is_active);

  const update = (change: (current: CareIntakeDraft) => CareIntakeDraft) => {
    setDraft(change);
    setSummary("");
  };
  const setContact = (key: keyof CareIntakeDraft["contact"], value: string) =>
    update((current) => ({ ...current, contact: { ...current.contact, [key]: value } }));
  const setDevice = (change: Partial<CareIntakeDraft["device"]>) =>
    update((current) => ({ ...current, device: { ...current.device, ...change } }));
  const setProblem = (key: keyof CareIntakeDraft["problem"], value: string) =>
    update((current) => ({ ...current, problem: { ...current.problem, [key]: value } }));

  const errorFor = (field: string) => errors[field];
  const invalidProps = (field: string, id: string) =>
    errors[field] ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};

  const linkCustomer = (customer: DashboardCustomerListItem) => {
    setLinked(customer);
    setCustomerSearch("");
    setCustomerResults([]);
    update((current) => ({
      ...current,
      storeCustomerId: customer.id,
      contact: {
        ...current.contact,
        name: current.contact.name || customer.name,
        phone: current.contact.phone || customer.phone || "",
        email: current.contact.email || customer.email || "",
      },
    }));
  };

  const addAccessory = () => {
    const value = accessory.trim();
    if (!value) return;
    update((current) =>
      current.accessories.includes(value)
        ? current
        : { ...current, accessories: [...current.accessories, value] },
    );
    setAccessory("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || created) return;
    // Identifiers the selected type does not use are never sent.
    const allowedKeys = new Set(activeFields.map((field) => field.key));
    const prepared: CareIntakeDraft = {
      ...draft,
      device: {
        ...draft.device,
        imei: imeiPolicy === "hidden" ? "" : draft.device.imei,
        serialNumber: serialPolicy === "hidden" ? "" : draft.device.serialNumber,
        attributes: Object.fromEntries(
          Object.entries(draft.device.attributes).filter(([key]) => allowedKeys.has(key)),
        ),
      },
    };
    const problems = validateIntakeDraft(prepared, localToday(), selectedType);
    const nextErrors: Record<string, string> = {};
    for (const problem of problems)
      nextErrors[problem.field] ??= careErrorMessage(problem.code, lang);
    for (const key of missingRequiredFields(activeFields, prepared.device.attributes)) {
      nextErrors[`attr.${key}`] = careErrorMessage("care_attribute_required", lang);
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setSummary(t("Check the highlighted fields."));
      return;
    }

    const payload = buildIntakePayload(prepared);
    const serialized = JSON.stringify(payload);
    // One key per payload: a double click or a retry of the same form is the
    // same request; any change to the form is a new one.
    if (idempotency.current?.payload !== serialized) {
      idempotency.current = { payload: serialized, key: newIdempotencyKey() };
    }
    lock.current = true;
    setBusy(true);
    setSummary("");
    try {
      const result = await createCareRepair(payload, idempotency.current.key);
      markSaved();
      idempotency.current = null;
      const phone = (payload as { contact?: { phone?: unknown } }).contact?.phone;
      setCreatedPhone(typeof phone === "string" ? phone : null);
      setCreated(result);
      if (!result.tracking_secret) {
        toast.success(t("Device received."));
        navigate(careRepairHref(result.id));
      }
    } catch (cause) {
      const code = cause instanceof CareError ? cause.code : "care_unexpected";
      const message = careErrorMessage(code, lang);
      const detail = cause instanceof CareError ? cause.detail : null;
      const field = ATTRIBUTE_CODES.has(code) && detail ? `attr.${detail}` : FIELD_FOR_CODE[code];
      if (field) setErrors({ [field]: message });
      setSummary(message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  if (catalogError) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-border bg-amber-50 px-5 py-4 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
      >
        {catalogError}
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Care / Intake"
        title="Receive a device"
        description="Register the customer, the device and the problem."
      >
        <Link href={CARE_HREFS.queue} className="dashboard-button">
          {t("Back to repairs")}
        </Link>
      </PageHeader>

      {careEnabled === false ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {t(
              "Repair intake is switched off. Staff cannot receive devices until it is turned on.",
            )}
          </span>
          {hasCareCapability(capabilities, "care.admin") ? (
            <Link href={CARE_HREFS.settings} className="dashboard-button">
              {t("Open repair settings")}
            </Link>
          ) : null}
        </div>
      ) : null}

      {!catalog ? (
        <div
          role="status"
          className="grid min-h-[320px] place-items-center rounded-2xl border border-border bg-card"
        >
          <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
          <span className="sr-only">{t("Loading…")}</span>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Section title={t("Customer")}>
              <div className="min-w-0 sm:col-span-2">
                {linked ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-[12px]">
                    <Link2 className="size-3.5 text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">
                      {t("Linked store customer:")} <strong>{linked.name}</strong>
                    </span>
                    <button
                      type="button"
                      className="dashboard-button"
                      onClick={() => {
                        setLinked(null);
                        update((current) => ({ ...current, storeCustomerId: null }));
                      }}
                    >
                      {t("Unlink")}
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <label
                      htmlFor="care-customer-search"
                      className="block text-[12px] font-semibold"
                    >
                      {t("Find a store customer (optional)")}
                    </label>
                    <div className="relative mt-1">
                      <Search
                        className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="care-customer-search"
                        type="search"
                        value={customerSearch}
                        onChange={(event) => setCustomerSearch(event.target.value)}
                        placeholder={t("Name, phone or email")}
                        className={`${careInputClass} mt-0 ps-9`}
                      />
                    </div>
                    {customerSearch.trim().length >= 2 ? (
                      <ul
                        aria-label={t("Store customers")}
                        className="mt-2 divide-y divide-border rounded-xl border border-border"
                      >
                        {searching ? (
                          <li className="px-3 py-2 text-[12px] text-muted-foreground">
                            {t("Searching…")}
                          </li>
                        ) : customerResults.length ? (
                          customerResults.map((customer) => (
                            <li
                              key={customer.id}
                              className="flex items-center justify-between gap-3 px-3 py-2"
                            >
                              <span className="min-w-0 text-[12px]">
                                <strong className="block truncate">{customer.name}</strong>
                                <span className="text-muted-foreground" dir="ltr">
                                  {customer.phone}
                                </span>
                              </span>
                              <button
                                type="button"
                                className="dashboard-button"
                                onClick={() => linkCustomer(customer)}
                              >
                                {t("Link")}
                              </button>
                            </li>
                          ))
                        ) : (
                          <li className="px-3 py-2 text-[12px] text-muted-foreground">
                            {t("No store customer found.")}
                          </li>
                        )}
                      </ul>
                    ) : null}
                  </div>
                )}
              </div>
              <CareFormField
                id="care-contact-name"
                label={t("Customer name")}
                required
                error={errorFor("contact.name")}
              >
                <input
                  id="care-contact-name"
                  value={draft.contact.name}
                  onChange={(event) => setContact("name", event.target.value)}
                  maxLength={120}
                  autoComplete="off"
                  className={careInputClass}
                  {...invalidProps("contact.name", "care-contact-name")}
                />
              </CareFormField>
              <CareFormField
                id="care-contact-phone"
                label={t("Phone")}
                error={errorFor("contact.phone")}
              >
                <input
                  id="care-contact-phone"
                  type="tel"
                  value={draft.contact.phone}
                  onChange={(event) => setContact("phone", event.target.value)}
                  maxLength={32}
                  autoComplete="off"
                  dir="ltr"
                  className={careInputClass}
                  {...invalidProps("contact.phone", "care-contact-phone")}
                />
              </CareFormField>
              <CareFormField
                id="care-contact-email"
                label={t("Email")}
                error={errorFor("contact.email")}
              >
                <input
                  id="care-contact-email"
                  type="email"
                  value={draft.contact.email}
                  onChange={(event) => setContact("email", event.target.value)}
                  maxLength={200}
                  autoComplete="off"
                  dir="ltr"
                  className={careInputClass}
                  {...invalidProps("contact.email", "care-contact-email")}
                />
              </CareFormField>
              <CareFormField
                id="care-contact-channel"
                label={t("Preferred contact")}
                error={errorFor("contact.preferredChannel")}
              >
                <select
                  id="care-contact-channel"
                  value={draft.contact.preferredChannel}
                  onChange={(event) =>
                    setContact("preferredChannel", event.target.value as CareContactChannel)
                  }
                  className={careInputClass}
                >
                  <option value="">{t("Phone call")}</option>
                  {CARE_CONTACT_CHANNELS.filter((channel) => channel !== "phone").map((channel) => (
                    <option key={channel} value={channel}>
                      {t(CARE_CHANNEL_LABELS[channel])}
                    </option>
                  ))}
                </select>
              </CareFormField>
              <p className="text-[11px] text-muted-foreground sm:col-span-2">
                {t("Add a phone, an email or a store customer so the customer can be reached.")}
              </p>
            </Section>

            <Section title={t("Device")}>
              <CareFormField
                id="care-device-category"
                label={t("Device category")}
                required
                error={errorFor("device.categoryId")}
              >
                <select
                  id="care-device-category"
                  value={categoryId}
                  onChange={(event) =>
                    setDevice({
                      categoryId: event.target.value,
                      deviceTypeId: "",
                      modelId: "",
                      attributes: {},
                    })
                  }
                  className={careInputClass}
                  {...invalidProps("device.categoryId", "care-device-category")}
                >
                  <option value="">{t("Select…")}</option>
                  {categories.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </CareFormField>
              <CareFormField
                id="care-device-type"
                label={t("Device type")}
                error={errorFor("device.deviceTypeId")}
              >
                <select
                  id="care-device-type"
                  value={deviceTypeId}
                  disabled={!categoryId}
                  onChange={(event) =>
                    setDevice({ deviceTypeId: event.target.value, modelId: "", imei: "" })
                  }
                  className={careInputClass}
                >
                  <option value="">
                    {categoryId ? t("Any type") : t("Choose a category first")}
                  </option>
                  {types.map((item) => (
                    <option key={item.id} value={item.id}>
                      {name(item)}
                    </option>
                  ))}
                </select>
              </CareFormField>
              <CareFormField
                id="care-device-brand"
                label={t("Brand")}
                error={errorFor("device.brandId")}
              >
                <select
                  id="care-device-brand"
                  value={brandId}
                  onChange={(event) => setDevice({ brandId: event.target.value, modelId: "" })}
                  className={careInputClass}
                >
                  <option value="">{t("No brand")}</option>
                  {brands.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </CareFormField>
              <CareFormField
                id="care-device-model"
                label={t("Model")}
                error={errorFor("device.modelId")}
              >
                <select
                  id="care-device-model"
                  value={draft.device.modelId}
                  onChange={(event) => {
                    const model = models.find((item) => item.id === event.target.value);
                    setDevice({
                      modelId: event.target.value,
                      ...(model ? { brandId: model.brand_id } : {}),
                    });
                  }}
                  className={careInputClass}
                >
                  <option value="">{t("No model")}</option>
                  {models.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </CareFormField>
              <CareFormField
                id="care-device-name"
                label={t("Device name")}
                required={!deviceTypeId && !draft.device.modelId}
                error={errorFor("device.customName")}
                wide
              >
                <input
                  id="care-device-name"
                  value={draft.device.customName}
                  onChange={(event) => setDevice({ customName: event.target.value })}
                  maxLength={160}
                  placeholder={t("For example: office printer, espresso machine")}
                  className={careInputClass}
                  {...invalidProps("device.customName", "care-device-name")}
                />
              </CareFormField>
              {serialPolicy !== "hidden" ? (
                <CareFormField
                  id="care-device-serial"
                  label={t("Serial number")}
                  required={serialPolicy === "required"}
                  error={errorFor("device.serialNumber")}
                >
                  <input
                    id="care-device-serial"
                    value={draft.device.serialNumber}
                    onChange={(event) => setDevice({ serialNumber: event.target.value })}
                    maxLength={120}
                    dir="ltr"
                    autoComplete="off"
                    className={careInputClass}
                    {...invalidProps("device.serialNumber", "care-device-serial")}
                  />
                </CareFormField>
              ) : null}
              {imeiPolicy !== "hidden" ? (
                <CareFormField
                  id="care-device-imei"
                  label="IMEI"
                  required={imeiPolicy === "required"}
                  error={errorFor("device.imei")}
                >
                  <input
                    id="care-device-imei"
                    value={draft.device.imei}
                    onChange={(event) => setDevice({ imei: event.target.value })}
                    inputMode="numeric"
                    maxLength={24}
                    dir="ltr"
                    autoComplete="off"
                    className={careInputClass}
                    {...invalidProps("device.imei", "care-device-imei")}
                  />
                </CareFormField>
              ) : null}
              {activeFields.map((field) => (
                <CareFieldInput
                  key={field.id}
                  field={field}
                  value={draft.device.attributes[field.key]}
                  error={errorFor(`attr.${field.key}`)}
                  onChange={(value) =>
                    setDevice({ attributes: { ...draft.device.attributes, [field.key]: value } })
                  }
                />
              ))}
              <CareFormField
                id="care-device-description"
                label={t("Device description")}
                error={errorFor("device.description")}
                wide
              >
                <textarea
                  id="care-device-description"
                  value={draft.device.description}
                  onChange={(event) => setDevice({ description: event.target.value })}
                  maxLength={2000}
                  rows={2}
                  className={`${careInputClass} h-auto py-2`}
                />
              </CareFormField>
            </Section>

            <Section title={t("Problem")}>
              <CareFormField
                id="care-problem-description"
                label={t("Problem description")}
                required
                error={errorFor("problem.description")}
                wide
              >
                <textarea
                  id="care-problem-description"
                  value={draft.problem.description}
                  onChange={(event) => setProblem("description", event.target.value)}
                  maxLength={4000}
                  rows={4}
                  className={`${careInputClass} h-auto py-2`}
                  {...invalidProps("problem.description", "care-problem-description")}
                />
              </CareFormField>
              <CareFormField
                id="care-problem-category"
                label={t("Problem category")}
                error={errorFor("problem.category")}
              >
                <input
                  id="care-problem-category"
                  value={draft.problem.category}
                  onChange={(event) => setProblem("category", event.target.value)}
                  maxLength={80}
                  placeholder={t("For example: screen, battery, water damage")}
                  className={careInputClass}
                />
              </CareFormField>
              <CareFormField
                id="care-problem-started"
                label={t("Problem started on")}
                error={errorFor("problem.startedOn")}
              >
                <input
                  id="care-problem-started"
                  type="date"
                  value={draft.problem.startedOn}
                  max={localToday()}
                  onChange={(event) => setProblem("startedOn", event.target.value)}
                  className={careInputClass}
                  {...invalidProps("problem.startedOn", "care-problem-started")}
                />
              </CareFormField>
              <CareFormField
                id="care-problem-symptoms"
                label={t("Symptoms")}
                error={errorFor("problem.symptoms")}
                wide
              >
                <textarea
                  id="care-problem-symptoms"
                  value={draft.problem.symptoms}
                  onChange={(event) => setProblem("symptoms", event.target.value)}
                  maxLength={2000}
                  rows={2}
                  className={`${careInputClass} h-auto py-2`}
                />
              </CareFormField>
            </Section>

            <Section title={t("Intake")}>
              <CareFormField
                id="care-condition"
                label={t("Condition at intake")}
                error={errorFor("conditionNotes")}
                wide
              >
                <textarea
                  id="care-condition"
                  value={draft.conditionNotes}
                  onChange={(event) =>
                    update((current) => ({ ...current, conditionNotes: event.target.value }))
                  }
                  maxLength={4000}
                  rows={2}
                  placeholder={t("Scratches, dents, missing screws…")}
                  className={`${careInputClass} h-auto py-2`}
                />
              </CareFormField>
              <div className="min-w-0 sm:col-span-2">
                <label htmlFor="care-accessory" className="block text-[12px] font-semibold">
                  {t("Accessories")}
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    id="care-accessory"
                    value={accessory}
                    onChange={(event) => setAccessory(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addAccessory();
                      }
                    }}
                    maxLength={120}
                    placeholder={t("Charger, case, SIM tray…")}
                    className={`${careInputClass} mt-0 flex-1`}
                  />
                  <button
                    type="button"
                    className="dashboard-button"
                    onClick={addAccessory}
                    disabled={!accessory.trim() || draft.accessories.length >= 50}
                    aria-label={t("Add accessory")}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                  </button>
                </div>
                {draft.accessories.length ? (
                  <ul
                    aria-label={t("Accessories received")}
                    className="mt-2 flex flex-wrap gap-1.5"
                  >
                    {draft.accessories.map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-1 rounded-full bg-muted py-1 pe-1 ps-2.5 text-[11px] font-semibold"
                      >
                        {item}
                        <button
                          type="button"
                          aria-label={`${t("Remove")} ${item}`}
                          className="grid size-5 place-items-center rounded-full hover:bg-background"
                          onClick={() =>
                            update((current) => ({
                              ...current,
                              accessories: current.accessories.filter((value) => value !== item),
                            }))
                          }
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {errorFor("accessories") ? (
                  <p className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    {errorFor("accessories")}
                  </p>
                ) : null}
              </div>
              <CareFormField
                id="care-customer-note"
                label={t("Customer note")}
                error={errorFor("customerNote")}
                wide
              >
                <textarea
                  id="care-customer-note"
                  value={draft.customerNote}
                  onChange={(event) =>
                    update((current) => ({ ...current, customerNote: event.target.value }))
                  }
                  maxLength={2000}
                  rows={2}
                  className={`${careInputClass} h-auto py-2`}
                />
              </CareFormField>
              <CareFormField id="care-priority" label={t("Priority")} error={errorFor("priority")}>
                <select
                  id="care-priority"
                  value={draft.priority}
                  onChange={(event) =>
                    update((current) => ({
                      ...current,
                      priority: event.target.value as CarePriority,
                    }))
                  }
                  className={careInputClass}
                >
                  {CARE_PRIORITIES.map((value) => (
                    <option key={value} value={value}>
                      {t(CARE_PRIORITY_LABELS[value])}
                    </option>
                  ))}
                </select>
              </CareFormField>
            </Section>
          </div>

          <div className="dashboard-catalog-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4">
            <div className="min-w-0 flex-1 text-[12px]">
              {summary ? (
                <p role="alert" className="font-semibold text-rose-700 dark:text-rose-300">
                  {summary}
                </p>
              ) : (
                <p className="text-muted-foreground">
                  {t(
                    "The customer gets a reference and a tracking code after you receive the device.",
                  )}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={busy || careEnabled === false}
              className="dashboard-button dashboard-button-primary"
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {t("Receive device")}
            </button>
          </div>
        </form>
      )}

      {created?.tracking_secret ? (
        <CareSecretDialog
          reference={created.reference}
          secret={created.tracking_secret}
          contactPhone={createdPhone}
          trackingOn={trackingOn}
          onClose={() => {
            const id = created.id;
            setCreated(null);
            setDraft(emptyIntakeDraft());
            navigate(careRepairHref(id));
          }}
        />
      ) : null}
    </div>
  );
}
