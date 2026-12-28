import { useId, useMemo, useRef } from "react";
import { ArrowDown, ArrowUp, ImageIcon, Plus, Trash2, UploadCloud, X } from "lucide-react";
import {
  emptyServicePackage,
  parsePackagePrice,
  SERVICE_PACKAGE_GROUP_MAX,
  SERVICE_PACKAGE_LABEL_MAX,
  SERVICE_PACKAGE_LIMIT,
  type ServicePackageDraft,
  type ServicePackageField,
  type ServicePackageIssue,
  type ServicePackageIssueCode,
  type ServicePackageValidation,
} from "@/lib/servicePackages";
import { formatPrice } from "@/lib/productPricing";

export type PendingPackageImage = { file: File; preview: string };

const ISSUE_TEXT: Record<ServicePackageField, Partial<Record<ServicePackageIssueCode, { ar: string; en: string }>>> = {
  label: {
    required: { ar: "اكتب اسم الباقة.", en: "Name the package." },
    too_long: {
      ar: `الاسم أطول من ${SERVICE_PACKAGE_LABEL_MAX} حرف.`,
      en: `Keep the name under ${SERVICE_PACKAGE_LABEL_MAX} characters.`,
    },
    duplicate: {
      ar: "في باقة بنفس الاسم بنفس التبويب.",
      en: "Another package in this tab has the same name.",
    },
  },
  group: {
    too_long: {
      ar: `اسم التبويب أطول من ${SERVICE_PACKAGE_GROUP_MAX} حرف.`,
      en: `Keep the tab under ${SERVICE_PACKAGE_GROUP_MAX} characters.`,
    },
  },
  price: {
    required: { ar: "حطّ سعر الباقة.", en: "Set the package price." },
    invalid: { ar: "اكتب السعر كرقم أكبر من صفر، متل 3.34.", en: "Use a number above zero, like 3.34." },
  },
  compareAt: {
    invalid: { ar: "اكتب السعر قبل الخصم كرقم، متل 3.50.", en: "Use a number, like 3.50." },
    compare_at_not_higher: {
      ar: "السعر قبل الخصم لازم يكون أعلى من السعر.",
      en: "The compare-at price must be higher than the price.",
    },
  },
};

/** The message shown under a package field, also used by the publish review. */
export function servicePackageIssueText(issue: ServicePackageIssue, ar: boolean): string {
  return issueText(issue, ar);
}

function issueText(issue: ServicePackageIssue | undefined, ar: boolean) {
  if (!issue) return "";
  const text = ISSUE_TEXT[issue.field][issue.code];
  return text ? (ar ? text.ar : text.en) : "";
}

export default function ServicePackagesEditor({
  ar,
  serviceLabel,
  examples,
  packages,
  pendingImages,
  validation,
  disabled,
  currencyCode = "USD",
  onChange,
  onPickImage,
  onClearImage,
}: {
  ar: boolean;
  serviceLabel: string;
  /** Placeholders that fit the service: a plan for Alfa, a value for a gift card. */
  examples?: { label: string; group: string; price: string; compareAt: string };
  packages: ServicePackageDraft[];
  pendingImages: Record<string, PendingPackageImage>;
  /** Shown only after a save attempt, so typing is never interrupted. */
  validation: ServicePackageValidation | null;
  disabled: boolean;
  currencyCode?: string;
  onChange: (next: ServicePackageDraft[]) => void;
  onPickImage: (key: string, file: File) => void;
  onClearImage: (key: string) => void;
}) {
  const groupListId = useId();
  const fileInputs = useRef(new Map<string, HTMLInputElement>());
  const groups = useMemo(
    () => [...new Set(packages.map((entry) => entry.group.trim()).filter(Boolean))],
    [packages],
  );
  const issuesByKey = useMemo(() => {
    const map = new Map<string, Partial<Record<ServicePackageField, ServicePackageIssue>>>();
    for (const issue of validation?.issues ?? []) {
      const row = map.get(issue.key) ?? {};
      row[issue.field] ??= issue;
      map.set(issue.key, row);
    }
    return map;
  }, [validation]);

  const patch = (key: string, values: Partial<ServicePackageDraft>) =>
    onChange(packages.map((entry) => (entry.key === key ? { ...entry, ...values } : entry)));
  const move = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= packages.length) return;
    const next = [...packages];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const remove = (key: string) => {
    onClearImage(key);
    onChange(packages.filter((entry) => entry.key !== key));
  };
  const add = () => {
    const last = packages[packages.length - 1];
    onChange([...packages, emptyServicePackage(last?.group ?? "")]);
  };

  const inputClass = (invalid: boolean) =>
    `h-11 w-full rounded-lg border bg-card px-3 text-base text-foreground outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-muted ${invalid ? "border-rose-500" : "border-border"}`;

  return (
    <div className="space-y-4 p-5" data-testid="service-packages-editor">
      <p className="text-xs leading-5 text-muted-foreground">
        {ar
          ? `كل باقة من ${serviceLabel} بتطلع بالمتجر كبطاقة فيها الصورة والسعر والاسم. التبويب اختياري، وبيجمع الباقات متل «${examples?.group ?? "كروت مسبقة الدفع"}».`
          : `Each ${serviceLabel} package shows in the store as a card with its image, price and name. The tab is optional and groups packages, such as "${examples?.group ?? "Prepaid vouchers"}".`}
      </p>
      {validation?.listIssue ? (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {validation.listIssue === "empty"
            ? ar ? "زيد باقة وحدة على الأقل." : "Add at least one package."
            : ar ? `الحد الأقصى ${SERVICE_PACKAGE_LIMIT} باقة.` : `Use at most ${SERVICE_PACKAGE_LIMIT} packages.`}
        </p>
      ) : null}

      <datalist id={groupListId}>
        {groups.map((group) => (
          <option key={group} value={group} />
        ))}
      </datalist>

      <ol className="space-y-3">
        {packages.map((entry, index) => {
          const rowIssues = issuesByKey.get(entry.key) ?? {};
          const pending = pendingImages[entry.key];
          const image = pending?.preview || entry.imageUrl;
          const price = parsePackagePrice(entry.price);
          const number = index + 1;
          return (
            <li
              key={entry.key}
              data-testid="service-package-row"
              className="rounded-2xl border border-border bg-background p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {ar ? `باقة ${number}` : `Package ${number}`}
                  {price != null && price > 0 ? (
                    <span className="ms-2 text-xs font-normal text-muted-foreground" dir="ltr">
                      {formatPrice(price, currencyCode)}
                    </span>
                  ) : null}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={disabled || index === 0}
                    aria-label={ar ? `طلّع باقة ${number} لفوق` : `Move package ${number} up`}
                    className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground disabled:opacity-30"
                  >
                    <ArrowUp className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={disabled || index === packages.length - 1}
                    aria-label={ar ? `نزّل باقة ${number} لتحت` : `Move package ${number} down`}
                    className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground disabled:opacity-30"
                  >
                    <ArrowDown className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(entry.key)}
                    disabled={disabled}
                    aria-label={ar ? `شيل باقة ${number}` : `Remove package ${number}`}
                    className="grid size-9 place-items-center rounded-lg border border-border text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputs.current.get(entry.key)?.click()}
                    disabled={disabled}
                    data-add-image
                    aria-label={ar ? `صورة باقة ${number}` : `Image for package ${number}`}
                    className="grid aspect-[16/10] w-full place-items-center overflow-hidden rounded-xl border border-dashed border-border bg-muted/40"
                  >
                    {image ? (
                      <img src={image} alt="" className="size-full object-cover" />
                    ) : (
                      <span className="flex flex-col items-center gap-1 text-[11px] text-muted-foreground">
                        <ImageIcon className="size-5" />
                        {ar ? "صورة الكرت" : "Card image"}
                      </span>
                    )}
                  </button>
                  <input
                    ref={(node) => {
                      if (node) fileInputs.current.set(entry.key, node);
                      else fileInputs.current.delete(entry.key);
                    }}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.currentTarget.value = "";
                      if (file) onPickImage(entry.key, file);
                    }}
                  />
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => fileInputs.current.get(entry.key)?.click()}
                      disabled={disabled}
                      className="flex h-8 items-center gap-1 rounded-lg border border-border px-2 text-[11px] font-semibold text-muted-foreground disabled:opacity-40"
                    >
                      <UploadCloud className="size-3.5" />
                      {image ? (ar ? "غيّر" : "Change") : ar ? "ارفع" : "Upload"}
                    </button>
                    {image ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClearImage(entry.key);
                          patch(entry.key, { imageUrl: "" });
                        }}
                        disabled={disabled}
                        aria-label={ar ? `شيل صورة باقة ${number}` : `Remove image of package ${number}`}
                        className="grid size-8 place-items-center rounded-lg border border-border text-muted-foreground disabled:opacity-40"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <PackageInput
                    label={ar ? "اسم الباقة" : "Package name"}
                    fieldKey={"package:" + index + ":label"}
                    required
                    ar={ar}
                    value={entry.label}
                    placeholder={(ar ? "مثال: " : "e.g. ") + (examples?.label ?? (ar ? "30 يوم + 1$ رصيد" : "30 Days + $1 Credit"))}
                    error={issueText(rowIssues.label, ar)}
                    disabled={disabled}
                    maxLength={SERVICE_PACKAGE_LABEL_MAX}
                    wide
                    className={inputClass(Boolean(rowIssues.label))}
                    onChange={(value) => patch(entry.key, { label: value })}
                  />
                  <PackageInput
                    label={ar ? "التبويب" : "Tab"}
                    fieldKey={"package:" + index + ":group"}
                    ar={ar}
                    value={entry.group}
                    placeholder={(ar ? "مثال: " : "e.g. ") + (examples?.group ?? (ar ? "كروت مسبقة الدفع" : "Prepaid vouchers"))}
                    error={issueText(rowIssues.group, ar)}
                    disabled={disabled}
                    list={groupListId}
                    maxLength={SERVICE_PACKAGE_GROUP_MAX}
                    wide
                    className={inputClass(Boolean(rowIssues.group))}
                    onChange={(value) => patch(entry.key, { group: value })}
                  />
                  <PackageInput
                    label={ar ? "السعر" : "Price"}
                    fieldKey={"package:" + index + ":price"}
                    required
                    ar={ar}
                    value={entry.price}
                    placeholder={examples?.price ?? "3.34"}
                    numeric
                    error={issueText(rowIssues.price, ar)}
                    disabled={disabled}
                    className={inputClass(Boolean(rowIssues.price))}
                    onChange={(value) => patch(entry.key, { price: value })}
                  />
                  <PackageInput
                    label={ar ? "السعر قبل الخصم" : "Compare-at price"}
                    fieldKey={"package:" + index + ":compareAt"}
                    ar={ar}
                    value={entry.compareAt}
                    placeholder={examples?.compareAt ?? "3.50"}
                    numeric
                    error={issueText(rowIssues.compareAt, ar)}
                    disabled={disabled}
                    className={inputClass(Boolean(rowIssues.compareAt))}
                    onChange={(value) => patch(entry.key, { compareAt: value })}
                  />
                  <label className="flex items-center gap-2 text-sm font-semibold text-foreground sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={entry.available}
                      disabled={disabled}
                      onChange={(event) => patch(entry.key, { available: event.target.checked })}
                      className="size-4"
                    />
                    {ar ? "متوفرة للبيع" : "Available to buy"}
                    {!entry.available ? (
                      <span className="text-xs font-normal text-muted-foreground">
                        {ar ? "بتطلع «نفدت» بالمتجر" : "Shows as sold out in the store"}
                      </span>
                    ) : null}
                  </label>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <button
        type="button"
        onClick={add}
        disabled={disabled || packages.length >= SERVICE_PACKAGE_LIMIT}
        data-testid="service-package-add"
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-primary/50 text-sm font-semibold text-primary disabled:opacity-40"
      >
        <Plus className="size-4" />
        {ar ? "زيد باقة" : "Add package"}
      </button>
    </div>
  );
}

function PackageInput({
  label,
  fieldKey,
  value,
  onChange,
  placeholder,
  error,
  disabled,
  className,
  required = false,
  numeric = false,
  list,
  maxLength,
  wide = false,
  ar,
}: {
  label: string;
  fieldKey: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  error: string;
  disabled: boolean;
  className: string;
  required?: boolean;
  numeric?: boolean;
  list?: string;
  maxLength?: number;
  wide?: boolean;
  ar: boolean;
}) {
  const errorId = useId();
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-foreground">
        {label}
        <span className={`text-[11px] ${required ? "font-medium text-rose-700" : "font-normal text-muted-foreground"}`}>
          {required ? (ar ? "مطلوب" : "Required") : ar ? "اختياري" : "Optional"}
        </span>
      </span>
      <input
        value={value}
        data-product-field={fieldKey}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        list={list}
        maxLength={maxLength}
        inputMode={numeric ? "decimal" : undefined}
        dir={numeric ? "ltr" : undefined}
        autoComplete="off"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={className}
      />
      {error ? (
        <span id={errorId} className="mt-1 block text-xs font-semibold text-rose-700">
          {error}
        </span>
      ) : null}
    </label>
  );
}
