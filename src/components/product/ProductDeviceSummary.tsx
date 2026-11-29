import {
  CONDITION_LABELS,
  type CatalogDetails,
  type ProductCondition,
} from "@/lib/advancedProduct";
import type { StoreProductNode } from "@/lib/storeTypes";

export function ProductDeviceSummary({
  node,
  variant,
  language,
}: {
  node: StoreProductNode;
  variant: StoreProductNode["variants"]["edges"][number]["node"] | undefined;
  language: "en" | "ar";
}) {
  const ar = language === "ar";
  const label = (en: string, arabic: string) => (ar ? arabic : en);
  const condition: ProductCondition | undefined = variant?.condition ?? node.condition;
  const details: CatalogDetails | undefined = variant?.catalogDetails?.condition
    ? variant.catalogDetails
    : condition === node.condition
      ? node.catalogDetails
      : undefined;
  const warranty = variant?.warrantyOverride
    ? variant?.catalogDetails?.warranty
    : node.catalogDetails?.warranty;
  const units = { days: "يوم", months: "شهر", years: "سنة" };
  const rows: Array<[string, string | number | null | undefined]> = [
    [label("Condition", "الحالة"), condition ? CONDITION_LABELS[condition][ar ? 1 : 0] : undefined],
    [
      label("Model number", "رقم الطراز"),
      variant?.catalogDetails?.modelNumber || details?.modelNumber,
    ],
    [label("Cosmetic grade", "درجة الحالة الخارجية"), details?.grade],
    [
      label("Battery health", "صحة البطارية"),
      details?.batteryHealth == null ? null : `${details.batteryHealth}%`,
    ],
    [label("Battery cycles", "دورات البطارية"), details?.batteryCycles],
    [label("Defects", "العيوب"), details?.defects],
    [label("Repairs", "الإصلاحات"), details?.repairs],
    [label("Included accessories", "الملحقات المرفقة"), details?.accessories],
    [
      label("Original box", "العلبة الأصلية"),
      details?.originalBox == null
        ? null
        : details.originalBox
          ? label("Included", "موجودة")
          : label("Missing", "غير موجودة"),
    ],
    [
      label("Warranty", "الكفالة"),
      warranty && warranty.type !== "none" && warranty.duration
        ? [warranty.provider, `${warranty.duration} ${ar ? units[warranty.unit] : warranty.unit}`]
            .filter(Boolean)
            .join(" · ")
        : null,
    ],
    ...(variant?.catalogDetails?.customSpecs ?? []).map(({ name, value }): [string, string] => [
      name,
      value,
    ]),
  ];
  const visible = rows.filter(([, value]) => value != null && value !== "");
  if (!visible.length) return null;
  return (
    <details className="rounded-xl border border-border/70 bg-card px-3 py-2.5 text-sm">
      <summary className="cursor-pointer font-semibold">
        {condition
          ? CONDITION_LABELS[condition][ar ? 1 : 0]
          : label("Device details", "تفاصيل الجهاز")}
      </summary>
      <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
        {visible.map(([name, value]) => (
          <div className="min-w-0" key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="mt-0.5 whitespace-pre-wrap break-words font-medium" dir="auto">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {warranty?.type !== "none" && warranty?.terms ? (
        <p className="mt-3 whitespace-pre-wrap break-words text-xs text-muted-foreground">
          {warranty.terms}
        </p>
      ) : null}
    </details>
  );
}
