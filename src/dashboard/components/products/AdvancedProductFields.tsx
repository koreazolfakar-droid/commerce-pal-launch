import type { ReactNode } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";
import { latinNumberInput } from "@/lib/numberInput";
import {
  CONDITION_LABELS,
  EMPTY_WARRANTY,
  PRODUCT_CONDITIONS,
  optionalNumber,
  priceMetrics,
  type CatalogDetails,
  type WarrantyPolicy,
} from "@/lib/advancedProduct";

const inputClass =
  "dashboard-editor-input w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground";
const labelClass = "grid content-start gap-1.5 text-xs font-semibold text-foreground";

export function EditorInput({
  label,
  value,
  onChange,
  maxLength,
  min,
  max,
  step,
  placeholder,
}: {
  label: string;
  value: string | number | null;
  onChange: (value: string) => void;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
}) {
  return (
    <label className={labelClass}>
      {label}
      <input
        className={inputClass}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(event) =>
          onChange(min === undefined ? event.target.value : latinNumberInput(event.target.value))
        }
        type="text"
        inputMode={
          min === undefined ? undefined : step !== undefined && step < 1 ? "decimal" : "numeric"
        }
        dir={min === undefined ? undefined : "ltr"}
        data-min={min}
        data-max={max}
        maxLength={maxLength}
      />
    </label>
  );
}

export function ConditionSelect({
  value,
  onChange,
  inherit,
}: {
  value: CatalogDetails["condition"];
  onChange: (value: CatalogDetails["condition"]) => void;
  inherit?: boolean;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <label className={labelClass}>
      {ar ? "حالة المنتج" : "Product condition"}
      <select
        aria-label={ar ? "حالة المنتج" : "Product condition"}
        className={inputClass}
        value={value}
        onChange={(event) => onChange(event.target.value as CatalogDetails["condition"])}
      >
        <option value="">
          {inherit
            ? ar
              ? "استخدم حالة المنتج"
              : "Use product condition"
            : ar
              ? "غير محددة"
              : "Unspecified"}
        </option>
        {PRODUCT_CONDITIONS.map((condition) => (
          <option key={condition} value={condition}>
            {CONDITION_LABELS[condition][ar ? 1 : 0]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ConditionFields({
  value,
  onChange,
}: {
  value: CatalogDetails;
  onChange: (value: CatalogDetails) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const label = (en: string, arabic: string) => (ar ? arabic : en);
  const change = <Key extends keyof CatalogDetails>(key: Key, next: CatalogDetails[Key]) =>
    onChange({ ...value, [key]: next });
  return (
    <div className="grid gap-4 p-5 sm:grid-cols-2">
      <ConditionSelect
        value={value.condition}
        onChange={(condition) =>
          onChange({
            ...value,
            condition,
            ...(condition === "used" || condition === "refurbished"
              ? {}
              : {
                  grade: "",
                  batteryHealth: null,
                  batteryCycles: null,
                  defects: "",
                  repairs: "",
                  accessories: "",
                  originalBox: null,
                }),
          })
        }
      />
      <EditorInput
        label={label("Model number", "رقم الطراز")}
        value={value.modelNumber}
        maxLength={120}
        onChange={(next) => change("modelNumber", next)}
      />
      {value.condition === "used" || value.condition === "refurbished" ? (
        <>
          <label className={labelClass}>
            {label("Cosmetic grade", "درجة الحالة الخارجية")}
            <select
              aria-label={label("Cosmetic grade", "درجة الحالة الخارجية")}
              className={inputClass}
              value={value.grade}
              onChange={(event) => change("grade", event.target.value as CatalogDetails["grade"])}
            >
              <option value="">{label("Unspecified", "غير محددة")}</option>
              {["A+", "A", "B", "C"].map((grade) => (
                <option key={grade}>{grade}</option>
              ))}
            </select>
          </label>
          <EditorInput
            label={label("Battery health (%)", "صحة البطارية (%)")}
            min={0}
            max={100}
            value={value.batteryHealth}
            onChange={(next) => change("batteryHealth", optionalNumber(next))}
          />
          <EditorInput
            label={label("Battery cycle count", "عدد دورات البطارية")}
            min={0}
            max={100000}
            value={value.batteryCycles}
            onChange={(next) => change("batteryCycles", optionalNumber(next))}
          />
          <label className={labelClass}>
            {label("Original box", "العلبة الأصلية")}
            <select
              className={inputClass}
              value={value.originalBox === null ? "" : String(value.originalBox)}
              onChange={(event) =>
                change(
                  "originalBox",
                  event.target.value === "" ? null : event.target.value === "true",
                )
              }
            >
              <option value="">{label("Unspecified", "غير محددة")}</option>
              <option value="true">{label("Included", "موجودة")}</option>
              <option value="false">{label("Missing", "غير موجودة")}</option>
            </select>
          </label>
          <EditorInput
            label={label("Device defects", "عيوب الجهاز")}
            value={value.defects}
            maxLength={1000}
            onChange={(next) => change("defects", next)}
          />
          <EditorInput
            label={label("Repair history", "سجل الإصلاحات")}
            value={value.repairs}
            maxLength={1000}
            onChange={(next) => change("repairs", next)}
          />
          <EditorInput
            label={label("Included accessories", "الملحقات المرفقة")}
            value={value.accessories}
            maxLength={1000}
            onChange={(next) => change("accessories", next)}
          />
        </>
      ) : null}
    </div>
  );
}

export function WarrantyFields({
  value,
  onChange,
}: {
  value: WarrantyPolicy;
  onChange: (value: WarrantyPolicy) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const label = (en: string, arabic: string) => (ar ? arabic : en);
  return (
    <div className="grid gap-4 p-5 sm:grid-cols-2">
      <label className={labelClass}>
        {label("Warranty type", "نوع الكفالة")}
        <select
          aria-label={label("Warranty type", "نوع الكفالة")}
          className={inputClass}
          value={value.type}
          onChange={(event) => {
            const type = event.target.value as WarrantyPolicy["type"];
            onChange(type === "none" ? EMPTY_WARRANTY : { ...value, type });
          }}
        >
          <option value="none">{label("No warranty", "بلا كفالة")}</option>
          <option value="store">{label("Store warranty", "كفالة المتجر")}</option>
          <option value="local">{label("Local warranty", "كفالة محلية")}</option>
          <option value="international">{label("International warranty", "كفالة دولية")}</option>
        </select>
      </label>
      {value.type !== "none" ? (
        <>
          <EditorInput
            label={label("Duration", "المدة")}
            value={value.duration}
            min={1}
            max={value.unit === "years" ? 25 : value.unit === "months" ? 300 : 9125}
            onChange={(next) => onChange({ ...value, duration: optionalNumber(next) })}
          />
          <label className={labelClass}>
            {label("Duration unit", "وحدة المدة")}
            <select
              className={inputClass}
              value={value.unit}
              onChange={(event) =>
                onChange({ ...value, unit: event.target.value as WarrantyPolicy["unit"] })
              }
            >
              <option value="days">{label("Days", "أيام")}</option>
              <option value="months">{label("Months", "أشهر")}</option>
              <option value="years">{label("Years", "سنوات")}</option>
            </select>
          </label>
          <label className={labelClass}>
            {label("Coverage starts on", "تبدأ التغطية عند")}
            <select
              className={inputClass}
              value={value.start}
              onChange={(event) =>
                onChange({ ...value, start: event.target.value as WarrantyPolicy["start"] })
              }
            >
              <option value="sale">{label("Sale", "البيع")}</option>
              <option value="activation">{label("Activation", "التفعيل")}</option>
            </select>
          </label>
          <EditorInput
            label={label("Warranty provider", "جهة الكفالة")}
            value={value.provider}
            maxLength={160}
            onChange={(provider) => onChange({ ...value, provider })}
          />
          <label className={`${labelClass} sm:col-span-2`}>
            {label("Warranty terms", "شروط الكفالة")}
            <textarea
              className={inputClass}
              rows={3}
              value={value.terms}
              maxLength={2000}
              onChange={(event) => onChange({ ...value, terms: event.target.value })}
            />
          </label>
        </>
      ) : null}
    </div>
  );
}

export function ProfitDetails({
  price,
  compareAt,
  expectedCost,
  actualCost,
  onChange,
  beside,
  part = "all",
}: {
  price: string;
  compareAt: string;
  expectedCost: string;
  actualCost?: number;
  onChange: (value: string) => void;
  /** A field that shares the cost's row, such as the supplier. */
  beside?: ReactNode;
  /** The product form shows the fields and what they add up to in two places. */
  part?: "all" | "fields" | "summary";
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const label = (en: string, arabic: string) => (ar ? arabic : en);
  const expected = optionalNumber(expectedCost);
  const basis = actualCost && actualCost > 0 ? actualCost : expected;
  const metrics = priceMetrics(optionalNumber(price), optionalNumber(compareAt), basis);
  const money = (value: number) => formatMoney(value);
  const percent = (value: number) =>
    new Intl.NumberFormat("en-US", {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(value / 100);
  const rows: Array<[string, string | null]> = [
    [
      label("Average unit cost from receiving", "متوسط تكلفة الوحدة من الاستلام"),
      actualCost ? money(actualCost) : null,
    ],
    [label("Discount", "الخصم"), metrics.discount === null ? null : percent(metrics.discount)],
    [
      label("Estimated gross profit", "الربح الإجمالي المقدّر"),
      metrics.profit === null ? null : money(metrics.profit),
    ],
    [
      label("Gross profit margin", "هامش الربح الإجمالي"),
      metrics.margin === null ? null : percent(metrics.margin),
    ],
    [
      label("Markup", "نسبة الزيادة على التكلفة"),
      metrics.markup === null ? null : percent(metrics.markup),
    ],
  ];
  const costField = (
    <EditorInput
      label={label("Expected unit cost (optional)", "التكلفة")}
      placeholder={label("Optional", "اختياري")}
      min={0}
      max={9999999999.99}
      step={0.01}
      value={expectedCost}
      onChange={onChange}
    />
  );
  if (part === "fields")
    return (
      <>
        {costField}
        {beside}
      </>
    );
  return (
    <div className="space-y-3 px-5 pb-5">
      {part === "all" ? (
        <div className="pf-pair">
          {costField}
          {beside}
        </div>
      ) : null}
      {rows.some(([, value]) => value !== null) ? (
        <details className="pf-profit-details">
          <summary>
            {metrics.profit !== null ? (
              <span>
                {label("Profit", "الربح")} <bdi dir="ltr">{money(metrics.profit)}</bdi>
                {metrics.margin !== null ? (
                  <>
                    {" "}
                    · <bdi dir="ltr">{percent(metrics.margin)}</bdi>
                  </>
                ) : null}
              </span>
            ) : metrics.discount === null ? (
              <span>{label("Cost details", "تفاصيل التكلفة")}</span>
            ) : null}
            {metrics.discount !== null ? (
              <span>
                {label("Discount shown", "الخصم الظاهر")}{" "}
                <bdi dir="ltr">{percent(metrics.discount)}</bdi>
              </span>
            ) : null}
          </summary>
          <dl className="mt-2 grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
            {rows.map(([title, value]) =>
              value === null ? null : (
                <div key={title} className="flex justify-between gap-3">
                  <dt>{title}</dt>
                  <dd dir="ltr">{value}</dd>
                </div>
              ),
            )}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            {label(
              "Margin uses receiving cost when available. Shipping and taxes are excluded.",
              "يُحسب الهامش وفق تكلفة الاستلام عند توفرها، دون الشحن والضرائب.",
            )}
          </p>
        </details>
      ) : null}
      {metrics.profit !== null && metrics.profit < 0 ? (
        <p role="status" className="text-xs font-semibold text-rose-700 dark:text-rose-300">
          {label("Selling price is below cost.", "سعر البيع أقل من التكلفة.")}
        </p>
      ) : metrics.margin !== null && metrics.margin < 10 ? (
        <p role="status" className="text-xs font-semibold text-amber-800 dark:text-amber-300">
          {label("Gross margin is below 10%.", "هامش الربح الإجمالي أقل من 10%.")}
        </p>
      ) : null}
    </div>
  );
}
