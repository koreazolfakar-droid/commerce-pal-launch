import { AlertTriangle, Loader2, Pencil, Plus, Power, RefreshCw, Shapes } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "@/dashboard/lib/toast";

import DashboardResponsiveTable from "@/dashboard/components/DashboardResponsiveTable";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { CareDialog } from "@/dashboard/components/care/CareDialog";
import { careInputClass } from "@/dashboard/components/care/CareFieldInput";
import { CareFormField } from "@/dashboard/components/care/CareFormField";
import { CareGate } from "@/dashboard/components/care/CareGate";
import {
  CARE_CATALOG_MESSAGES,
  CARE_CATALOG_SECTIONS,
  CARE_FIELD_TYPES,
  CARE_IDENTIFIER_RULES,
  careFieldKey,
  careSlug,
  catalogDraft,
  catalogPayload,
  categoryChoicesForParent,
  validateCatalogDraft,
  type CareCatalogSection,
  type CatalogDraft,
  type CatalogErrors,
  type CatalogKind,
} from "@/dashboard/care/catalog";
import {
  CARE_CATALOG_ADD_LABELS,
  CARE_CATALOG_EDIT_TITLES,
  CARE_CATALOG_NEW_TITLES,
  CARE_CATALOG_SECTION_HINTS,
  CARE_CATALOG_SECTION_LABELS,
  CARE_FIELD_TYPE_LABELS,
  CARE_IDENTIFIER_RULE_LABELS,
} from "@/dashboard/care/labels";
import { careErrorMessage } from "@/dashboard/care/messages";
import { useCareText } from "@/dashboard/care/useCareText";
import {
  CareError,
  loadCareCatalog,
  saveCareCatalogEntry,
  type CareCatalog,
  type CareFieldType,
  type CareIdentifierRule,
} from "@/dashboard/data/care";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";

const KIND_FOR_SECTION: Record<CareCatalogSection, CatalogKind> = {
  categories: "category",
  types: "type",
  brands: "brand",
  models: "model",
  fields: "field",
};

const errorCode = (error: unknown) => (error instanceof CareError ? error.code : "care_unexpected");

/** The aria-describedby value for a control inside CareFormField. */
function describedBy(id: string, { hint, error }: { hint?: unknown; error?: unknown }) {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

type Named = { name_en: string; name_ar: string };
type Editing = { draft: CatalogDraft; id: string | null };

export default function CareSetupPage() {
  return (
    <CareGate area="setup">
      <CareSetup />
    </CareGate>
  );
}

function CareSetup() {
  const { t, lang } = useCareText();
  const [section, setSection] = useDashboardQueryState<CareCatalogSection>(
    "section",
    "categories",
    CARE_CATALOG_SECTIONS,
  );
  const [catalog, setCatalog] = useState<CareCatalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const baseId = useId();
  const tabId = (value: CareCatalogSection) => `${baseId}-tab-${value}`;
  const panelId = `${baseId}-panel`;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCatalog(await loadCareCatalog());
      setLoadError(null);
    } catch (error) {
      setLoadError(errorCode(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const nameOf = useCallback(
    (item: Named | undefined) => (item ? (lang === "ar" ? item.name_ar : item.name_en) : "—"),
    [lang],
  );
  const lookups = useMemo(
    () => ({
      categories: new Map((catalog?.categories ?? []).map((item) => [item.id, item])),
      types: new Map((catalog?.types ?? []).map((item) => [item.id, item])),
      brands: new Map((catalog?.brands ?? []).map((item) => [item.id, item])),
    }),
    [catalog],
  );

  const kind = KIND_FOR_SECTION[section];
  const counts: Record<CareCatalogSection, number | undefined> = {
    categories: catalog?.categories.length,
    types: catalog?.types.length,
    brands: catalog?.brands.length,
    models: catalog?.models.length,
    fields: catalog?.fields.length,
  };

  async function toggle(entryKind: CatalogKind, item: { id: string; is_active: boolean }) {
    if (toggling) return;
    setToggling(item.id);
    try {
      await saveCareCatalogEntry(entryKind, item.id, { is_active: !item.is_active });
      toast.success(item.is_active ? t("Deactivated.") : t("Activated."));
      await load();
    } catch (error) {
      toast.error(careErrorMessage(errorCode(error), lang));
    } finally {
      setToggling(null);
    }
  }

  const rowActions = (entryKind: CatalogKind, item: { id: string; is_active: boolean }) => ({
    onEdit: () => {
      if (!catalog) return;
      const records = {
        category: catalog.categories,
        type: catalog.types,
        brand: catalog.brands,
        model: catalog.models,
        field: catalog.fields,
      } as const;
      const record = (records[entryKind] as readonly { id: string }[]).find(
        (entry) => entry.id === item.id,
      );
      if (!record) return;
      setEditing({
        id: item.id,
        draft: catalogDraft(entryKind, record as never) as CatalogDraft,
      });
    },
    onToggle: () => void toggle(entryKind, item),
    busy: toggling === item.id,
  });

  const secondary = (item: Named) => (lang === "ar" ? item.name_en : item.name_ar);
  // Types in different categories can share a name, so the category goes underneath.
  const typeCell = (typeId: string) => {
    const type = lookups.types.get(typeId);
    return (
      <NameCell
        key="type"
        primary={nameOf(type)}
        secondary={type ? nameOf(lookups.categories.get(type.category_id)) : undefined}
      />
    );
  };

  function sectionTable() {
    if (!catalog) return null;
    switch (section) {
      case "categories":
        return (
          <CatalogTable
            headers={[t("Name"), t("Slug"), t("Parent category"), t("Device types")]}
            items={catalog.categories}
            actions={(item) => rowActions("category", item)}
            cells={(item) => [
              <NameCell key="name" primary={nameOf(item)} secondary={secondary(item)} />,
              <Code key="slug">{item.slug}</Code>,
              item.parent_id ? nameOf(lookups.categories.get(item.parent_id)) : "—",
              catalog.types.filter((type) => type.category_id === item.id).length,
            ]}
          />
        );
      case "types":
        return (
          <CatalogTable
            headers={[t("Name"), t("Device category"), t("IMEI"), t("Serial number")]}
            items={catalog.types}
            actions={(item) => rowActions("type", item)}
            cells={(item) => [
              <NameCell key="name" primary={nameOf(item)} secondary={secondary(item)} />,
              nameOf(lookups.categories.get(item.category_id)),
              t(CARE_IDENTIFIER_RULE_LABELS[item.imei_policy]),
              t(CARE_IDENTIFIER_RULE_LABELS[item.serial_policy]),
            ]}
          />
        );
      case "brands":
        return (
          <CatalogTable
            headers={[t("Name"), t("Slug"), t("Models")]}
            items={catalog.brands}
            actions={(item) => rowActions("brand", item)}
            cells={(item) => [
              <NameCell key="name" primary={item.name} />,
              <Code key="slug">{item.slug}</Code>,
              catalog.models.filter((model) => model.brand_id === item.id).length,
            ]}
          />
        );
      case "models":
        return (
          <CatalogTable
            headers={[t("Name"), t("Brand"), t("Device type")]}
            items={catalog.models}
            actions={(item) => rowActions("model", item)}
            cells={(item) => [
              <NameCell key="name" primary={item.name} />,
              lookups.brands.get(item.brand_id)?.name ?? "—",
              item.device_type_id ? typeCell(item.device_type_id) : t("Any type"),
            ]}
          />
        );
      case "fields":
        return (
          <CatalogTable
            headers={[t("Label"), t("Key"), t("Applies to"), t("Answer type"), t("Required")]}
            items={catalog.fields}
            actions={(item) => rowActions("field", item)}
            cells={(item) => [
              <NameCell
                key="name"
                primary={lang === "ar" ? item.label_ar : item.label_en}
                secondary={lang === "ar" ? item.label_en : item.label_ar}
              />,
              <Code key="key">{item.key}</Code>,
              item.device_type_id
                ? typeCell(item.device_type_id)
                : nameOf(lookups.categories.get(item.category_id ?? "")),
              t(CARE_FIELD_TYPE_LABELS[item.data_type]),
              item.is_required ? t("Yes") : t("No"),
            ]}
          />
        );
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Care / Setup"
        title="Repair setup"
        description="Device categories, types, brands, models and the questions asked at intake."
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          {t("Refresh")}
        </button>
      </PageHeader>

      <div className="dashboard-catalog-panel overflow-hidden rounded-2xl border border-border bg-card">
        <div
          role="tablist"
          aria-label={t("Catalog sections")}
          className="flex gap-1 overflow-x-auto border-b border-border px-3 pt-3 scrollbar-none"
        >
          {CARE_CATALOG_SECTIONS.map((value) => {
            const selected = section === value;
            const count = counts[value];
            return (
              <button
                key={value}
                id={tabId(value)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                onClick={() => setSection(value)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  const forward = (event.key === "ArrowRight") !== (lang === "ar");
                  const index = CARE_CATALOG_SECTIONS.indexOf(value);
                  const next =
                    CARE_CATALOG_SECTIONS[
                      (index + (forward ? 1 : -1) + CARE_CATALOG_SECTIONS.length) %
                        CARE_CATALOG_SECTIONS.length
                    ];
                  setSection(next);
                  document.getElementById(tabId(next))?.focus();
                }}
                className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 pb-3 pt-1 text-[12px] font-semibold ${
                  selected
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {t(CARE_CATALOG_SECTION_LABELS[value])}
                <span className="min-w-6 rounded-full bg-muted px-1.5 py-0.5 text-center text-[10px] tabular-nums text-muted-foreground">
                  {count === undefined ? "–" : count.toLocaleString(lang === "ar" ? "ar" : "en")}
                </span>
              </button>
            );
          })}
        </div>

        <div id={panelId} role="tabpanel" aria-labelledby={tabId(section)}>
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4">
            <p className="min-w-0 flex-1 text-[12px] text-muted-foreground">
              {t(CARE_CATALOG_SECTION_HINTS[section])}
            </p>
            <button
              type="button"
              onClick={() => setEditing({ id: null, draft: catalogDraft(kind, null) })}
              disabled={!catalog}
              className="dashboard-button dashboard-button-primary"
            >
              <Plus className="size-4" aria-hidden="true" />
              {t(CARE_CATALOG_ADD_LABELS[kind])}
            </button>
          </div>

          {loadError ? (
            <div
              role="alert"
              className="m-5 flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
            >
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{careErrorMessage(loadError, lang)}</span>
              <button type="button" onClick={() => void load()} className="dashboard-button">
                {t("Try again")}
              </button>
            </div>
          ) : !catalog ? (
            <div className="grid place-items-center px-6 py-14 text-muted-foreground">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
              <span className="sr-only">{t("Loading…")}</span>
            </div>
          ) : (
            sectionTable()
          )}
        </div>
      </div>

      {editing && catalog ? (
        <CatalogEditor
          key={`${editing.draft.kind}-${editing.id ?? "new"}`}
          initial={editing.draft}
          id={editing.id}
          catalog={catalog}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function NameCell({ primary, secondary }: { primary: string; secondary?: string }) {
  return (
    <div className="min-w-0">
      <div className="break-words font-semibold text-foreground">{primary}</div>
      {secondary ? (
        <div className="break-words text-[11px] text-muted-foreground">{secondary}</div>
      ) : null}
    </div>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code dir="ltr" className="break-all rounded bg-muted px-1.5 py-0.5 text-[11px]">
      {children}
    </code>
  );
}

function CatalogTable<T extends { id: string; is_active: boolean }>({
  headers,
  items,
  cells,
  actions,
}: {
  headers: string[];
  items: readonly T[];
  cells: (item: T) => ReactNode[];
  actions: (item: T) => { onEdit: () => void; onToggle: () => void; busy: boolean };
}) {
  const { t } = useCareText();
  if (!items.length) {
    return (
      <div className="px-6 py-14 text-center">
        <Shapes className="mx-auto size-8 text-slate-300" aria-hidden="true" />
        <div className="mt-3 text-sm font-bold text-foreground">{t("Nothing here yet.")}</div>
        <div className="mx-auto mt-1 max-w-md text-[12px] text-muted-foreground">
          {t("Entries you add here are offered to staff at intake.")}
        </div>
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <DashboardResponsiveTable>
        <table className="w-full min-w-[760px] text-start">
          <thead className="bg-muted/40">
            <tr className="border-b border-border text-[10px] uppercase tracking-[.12em] text-slate-400">
              {headers.map((header, index) => (
                <th key={header} className={`${index ? "px-3" : "px-5"} py-3 text-start`}>
                  {header}
                </th>
              ))}
              <th className="px-3 py-3 text-start">{t("Status")}</th>
              <th className="px-5 py-3 text-start">{t("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const { onEdit, onToggle, busy } = actions(item);
              return (
                <tr
                  key={item.id}
                  className="border-b border-border text-[12px] last:border-0 max-md:!grid-cols-1"
                >
                  {cells(item).map((cell, index) => (
                    <td key={index} className={`${index ? "px-3" : "px-5"} py-3`}>
                      {cell}
                    </td>
                  ))}
                  <td className="px-3 py-3">
                    <span
                      className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        item.is_active
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {item.is_active ? t("Active") : t("Inactive")}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={onEdit} className="dashboard-button">
                        <Pencil className="size-3.5" aria-hidden="true" />
                        {t("Edit")}
                      </button>
                      <button
                        type="button"
                        onClick={onToggle}
                        disabled={busy}
                        className="dashboard-button"
                      >
                        {busy ? (
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Power className="size-3.5" aria-hidden="true" />
                        )}
                        {item.is_active ? t("Deactivate") : t("Activate")}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </DashboardResponsiveTable>
    </div>
  );
}

function CatalogEditor({
  initial,
  id,
  catalog,
  onClose,
  onSaved,
}: {
  initial: CatalogDraft;
  id: string | null;
  catalog: CareCatalog;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, lang } = useCareText();
  const formId = useId();
  const editing = id !== null;
  const [draft, setDraft] = useState<CatalogDraft>(initial);
  const [errors, setErrors] = useState<CatalogErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A new entry's slug and key follow its English name until edited by hand.
  const [autoSlug, setAutoSlug] = useState(!editing);
  const [autoKey, setAutoKey] = useState(!editing);

  const nameOf = (item: Named) => (lang === "ar" ? item.name_ar : item.name_en);
  const withState = (item: Named & { is_active: boolean }, context?: Named) => {
    const name = context ? `${nameOf(item)} · ${nameOf(context)}` : nameOf(item);
    return item.is_active ? name : `${name} (${t("Inactive")})`;
  };
  const categoryOf = (item: { category_id: string }) =>
    catalog.categories.find((category) => category.id === item.category_id);

  function change(patch: Record<string, unknown>) {
    setDraft((current) => ({ ...current, ...patch }) as CatalogDraft);
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key];
      return next;
    });
    setServerError(null);
  }

  const value = (key: string) => String((draft as Record<string, unknown>)[key] ?? "");
  const error = (key: string) => {
    const message = errors[key];
    return message ? t(message) : undefined;
  };
  const fieldId = (key: string) => `${formId}-${key}`;
  const control = (key: string, hint?: string) => ({
    id: fieldId(key),
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": describedBy(fieldId(key), { hint, error: errors[key] }),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const found = validateCatalogDraft(draft, editing);
    setErrors(found);
    setServerError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await saveCareCatalogEntry(draft.kind, id, catalogPayload(draft, editing));
      toast.success(t("Saved."));
      onSaved();
    } catch (failure) {
      const code = errorCode(failure);
      if (code === "care_duplicate") {
        setErrors({ [draft.kind === "field" ? "key" : "slug"]: CARE_CATALOG_MESSAGES.duplicate });
      } else {
        setServerError(careErrorMessage(code, lang));
      }
    } finally {
      setSaving(false);
    }
  }

  const textInput = (
    key: string,
    label: string,
    options: {
      required?: boolean;
      dir?: "ltr" | "rtl";
      maxLength?: number;
      hint?: string;
      disabled?: boolean;
      onChange?: (value: string) => void;
    } = {},
  ) => (
    <CareFormField
      id={fieldId(key)}
      label={label}
      required={options.required}
      error={error(key)}
      hint={options.hint}
    >
      <input
        {...control(key, options.hint)}
        aria-required={options.required || undefined}
        value={value(key)}
        dir={options.dir}
        maxLength={options.maxLength}
        disabled={options.disabled}
        autoComplete="off"
        onChange={(event) =>
          options.onChange
            ? options.onChange(event.target.value)
            : change({ [key]: event.target.value })
        }
        className={`${careInputClass} disabled:opacity-60`}
      />
    </CareFormField>
  );

  const slugHint = t("Lowercase English letters, numbers and hyphens. It must be unique.");
  const slugInput = () =>
    textInput("slug", t("Slug"), {
      required: true,
      dir: "ltr",
      maxLength: 80,
      hint: slugHint,
      onChange: (next) => {
        setAutoSlug(false);
        change({ slug: next });
      },
    });
  const englishName = (key: "nameEn" | "name", label: string, maxLength: number) =>
    textInput(key, label, {
      required: true,
      maxLength,
      onChange: (next) =>
        change(autoSlug ? { [key]: next, slug: careSlug(next) } : { [key]: next }),
    });

  const sortOrderInput = () => (
    <CareFormField id={fieldId("sortOrder")} label={t("Sort order")} error={error("sortOrder")}>
      <input
        {...control("sortOrder")}
        type="number"
        step={1}
        inputMode="numeric"
        value={value("sortOrder")}
        onChange={(event) => change({ sortOrder: event.target.value })}
        className={careInputClass}
      />
    </CareFormField>
  );

  const checkbox = (key: "isActive" | "isRequired", label: string) => (
    <label className="flex min-h-10 items-center gap-2 self-end text-[12px] font-semibold">
      <input
        type="checkbox"
        checked={Boolean((draft as Record<string, unknown>)[key])}
        onChange={(event) => change({ [key]: event.target.checked })}
        className="size-4 rounded border-border"
      />
      {label}
    </label>
  );

  const ruleSelect = (key: "imeiPolicy" | "serialPolicy", label: string) => (
    <CareFormField id={fieldId(key)} label={label}>
      <select
        {...control(key)}
        value={value(key)}
        onChange={(event) => change({ [key]: event.target.value as CareIdentifierRule })}
        className={careInputClass}
      >
        {CARE_IDENTIFIER_RULES.map((rule) => (
          <option key={rule} value={rule}>
            {t(CARE_IDENTIFIER_RULE_LABELS[rule])}
          </option>
        ))}
      </select>
    </CareFormField>
  );

  function body() {
    switch (draft.kind) {
      case "category": {
        const parents = categoryChoicesForParent(catalog.categories, id);
        return (
          <>
            {englishName("nameEn", t("Name in English"), 120)}
            {textInput("nameAr", t("Name in Arabic"), {
              required: true,
              dir: "rtl",
              maxLength: 120,
            })}
            {slugInput()}
            <CareFormField id={fieldId("parentId")} label={t("Parent category")}>
              <select
                {...control("parentId")}
                value={draft.parentId}
                onChange={(event) => change({ parentId: event.target.value })}
                className={careInputClass}
              >
                <option value="">{t("None")}</option>
                {parents.map((item) => (
                  <option key={item.id} value={item.id}>
                    {withState(item)}
                  </option>
                ))}
              </select>
            </CareFormField>
            <CareFormField
              id={fieldId("description")}
              label={t("Description")}
              error={error("description")}
              wide
            >
              <textarea
                {...control("description")}
                value={draft.description}
                maxLength={1000}
                rows={3}
                onChange={(event) => change({ description: event.target.value })}
                className={`${careInputClass} h-auto py-2`}
              />
            </CareFormField>
            {sortOrderInput()}
            {checkbox("isActive", t("Active"))}
          </>
        );
      }
      case "type":
        return (
          <>
            <CareFormField
              id={fieldId("categoryId")}
              label={t("Device category")}
              required
              error={error("categoryId")}
              wide
            >
              <select
                {...control("categoryId")}
                value={draft.categoryId}
                onChange={(event) => change({ categoryId: event.target.value })}
                className={careInputClass}
              >
                <option value="">{t("Select…")}</option>
                {catalog.categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {withState(item)}
                  </option>
                ))}
              </select>
            </CareFormField>
            {englishName("nameEn", t("Name in English"), 120)}
            {textInput("nameAr", t("Name in Arabic"), {
              required: true,
              dir: "rtl",
              maxLength: 120,
            })}
            {slugInput()}
            {sortOrderInput()}
            {ruleSelect("imeiPolicy", t("IMEI"))}
            {ruleSelect("serialPolicy", t("Serial number"))}
            {checkbox("isActive", t("Active"))}
          </>
        );
      case "brand":
        return (
          <>
            {englishName("name", t("Name"), 120)}
            {slugInput()}
            {checkbox("isActive", t("Active"))}
          </>
        );
      case "model":
        return (
          <>
            <CareFormField
              id={fieldId("brandId")}
              label={t("Brand")}
              required
              error={error("brandId")}
            >
              <select
                {...control("brandId")}
                value={draft.brandId}
                onChange={(event) => change({ brandId: event.target.value })}
                className={careInputClass}
              >
                <option value="">{t("Select…")}</option>
                {catalog.brands.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.is_active ? item.name : `${item.name} (${t("Inactive")})`}
                  </option>
                ))}
              </select>
            </CareFormField>
            <CareFormField id={fieldId("deviceTypeId")} label={t("Device type")}>
              <select
                {...control("deviceTypeId")}
                value={draft.deviceTypeId}
                onChange={(event) => change({ deviceTypeId: event.target.value })}
                className={careInputClass}
              >
                <option value="">{t("Any type")}</option>
                {catalog.types.map((item) => (
                  <option key={item.id} value={item.id}>
                    {withState(item, categoryOf(item))}
                  </option>
                ))}
              </select>
            </CareFormField>
            {textInput("name", t("Name"), { required: true, maxLength: 160 })}
            {checkbox("isActive", t("Active"))}
          </>
        );
      case "field": {
        const type = draft.dataType;
        const choices = type === "select" || type === "multiselect";
        const numeric = type === "number" || type === "integer";
        const optionsHint = t("One per line. To add labels, write: value | English | Arabic");
        return (
          <>
            {editing ? (
              <p className="rounded-xl bg-muted px-3 py-2 text-[12px] text-muted-foreground sm:col-span-2">
                {t(
                  "The key, where the field applies and its answer type cannot change after it is created. Create a new field instead.",
                )}
              </p>
            ) : null}
            <CareFormField
              id={fieldId("scope")}
              label={t("Applies to")}
              required
              error={error("scope")}
              wide
            >
              <select
                {...control("scope")}
                value={draft.scope}
                disabled={editing}
                onChange={(event) => change({ scope: event.target.value })}
                className={`${careInputClass} disabled:opacity-60`}
              >
                <option value="">{t("Select…")}</option>
                <optgroup label={t("Categories")}>
                  {catalog.categories.map((item) => (
                    <option key={item.id} value={`category:${item.id}`}>
                      {withState(item)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t("Device types")}>
                  {catalog.types.map((item) => (
                    <option key={item.id} value={`type:${item.id}`}>
                      {withState(item, categoryOf(item))}
                    </option>
                  ))}
                </optgroup>
              </select>
            </CareFormField>
            {textInput("labelEn", t("Label in English"), {
              required: true,
              maxLength: 120,
              onChange: (next) =>
                change(autoKey ? { labelEn: next, key: careFieldKey(next) } : { labelEn: next }),
            })}
            {textInput("labelAr", t("Label in Arabic"), {
              required: true,
              dir: "rtl",
              maxLength: 120,
            })}
            {textInput("key", t("Key"), {
              required: true,
              dir: "ltr",
              maxLength: 41,
              disabled: editing,
              hint: t(
                "Lowercase English letters, numbers and underscores. Stored with each device.",
              ),
              onChange: (next) => {
                setAutoKey(false);
                change({ key: next });
              },
            })}
            <CareFormField id={fieldId("dataType")} label={t("Answer type")}>
              <select
                {...control("dataType")}
                value={type}
                disabled={editing}
                onChange={(event) => change({ dataType: event.target.value as CareFieldType })}
                className={`${careInputClass} disabled:opacity-60`}
              >
                {CARE_FIELD_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {t(CARE_FIELD_TYPE_LABELS[item])}
                  </option>
                ))}
              </select>
            </CareFormField>
            {choices ? (
              <CareFormField
                id={fieldId("options")}
                label={t("Options")}
                required
                error={error("options")}
                hint={optionsHint}
                wide
              >
                <textarea
                  {...control("options", optionsHint)}
                  value={draft.options}
                  rows={4}
                  dir="auto"
                  onChange={(event) => change({ options: event.target.value })}
                  className={`${careInputClass} h-auto py-2`}
                />
              </CareFormField>
            ) : null}
            {numeric ? (
              <>
                {textInput("minValue", t("Minimum"), { dir: "ltr", maxLength: 24 })}
                {textInput("maxValue", t("Maximum"), { dir: "ltr", maxLength: 24 })}
              </>
            ) : null}
            {type === "text"
              ? textInput("maxLength", t("Maximum length"), { dir: "ltr", maxLength: 4 })
              : null}
            {sortOrderInput()}
            {checkbox("isRequired", t("Required at intake"))}
            {checkbox("isActive", t("Active"))}
          </>
        );
      }
    }
  }

  const title = editing
    ? CARE_CATALOG_EDIT_TITLES[draft.kind]
    : CARE_CATALOG_NEW_TITLES[draft.kind];
  return (
    <CareDialog
      title={t(title)}
      eyebrow={t("Repair setup")}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="dashboard-button">
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving}
            className="dashboard-button dashboard-button-primary"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            {t("Save")}
          </button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {body()}
        {serverError ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-800 sm:col-span-2 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
          >
            {serverError}
          </p>
        ) : null}
      </form>
    </CareDialog>
  );
}
