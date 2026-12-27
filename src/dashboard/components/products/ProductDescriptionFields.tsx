import type { KeyboardEvent } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { Field } from "./ProductEditorFields";

export type DescriptionLanguage = "en" | "ar";

/**
 * Description in two tabs, so Arabic adds no length to the page. Both panels
 * stay mounted: a field that needs fixing exists before its tab opens.
 */
export default function ProductDescriptionFields({
  tab,
  onTabChange,
  description,
  titleAr,
  descriptionAr,
  onChange,
  example,
  errors,
}: {
  tab: DescriptionLanguage;
  onTabChange: (tab: DescriptionLanguage) => void;
  description: string;
  titleAr: string;
  descriptionAr: string;
  onChange: (key: "description" | "titleAr" | "descriptionAr", value: string) => void;
  example: (key: string) => string;
  errors: { titleAr?: string; descriptionAr?: string };
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const tabs: Array<{ id: DescriptionLanguage; label: string; short: string }> = [
    { id: "en", label: t("Description"), short: "EN" },
    { id: "ar", label: t("Arabic translation"), short: "AR" },
  ];
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "en" : event.key === "End" ? "ar" : tab === "en" ? "ar" : "en";
    onTabChange(next);
    document.getElementById(`product-description-tab-${next}`)?.focus();
  };
  const textareaClass =
    "w-full resize-y rounded-lg border border-border bg-card p-3 text-sm leading-6 font-normal text-foreground outline-none focus:border-primary placeholder:text-muted-foreground";
  return (
    <div id="product-description" tabIndex={-1} className="pf-block" data-product-section="product-description">
      <div className="pf-block-title">
        <h3>{t("Description")}</h3>
        <div role="tablist" aria-label={ar ? "لغة الوصف" : "Description language"} className="pf-tabs" onKeyDown={onKeyDown}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`product-description-tab-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls={`product-description-panel-${item.id}`}
              aria-label={`${item.short}: ${item.label}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => onTabChange(item.id)}
            >
              {item.id === "ar" ? <><b>AR</b> {t("Arabic translation")}</> : <b>EN</b>}
              {item.id === "ar" && (errors.titleAr || errors.descriptionAr)
                ? <span aria-hidden="true" className="pf-tab-error" /> : null}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" id="product-description-panel-en" aria-labelledby="product-description-tab-en" hidden={tab !== "en"}>
        <textarea
          aria-label={t("Description")}
          data-product-field="description"
          value={description}
          onChange={(event) => onChange("description", event.target.value)}
          rows={5}
          dir="auto"
          placeholder={example("description")}
          className={textareaClass}
        />
      </div>
      <div role="tabpanel" id="product-description-panel-ar" aria-labelledby="product-description-tab-ar" hidden={tab !== "ar"} dir="rtl" className="space-y-3">
        <Field
          label={t("Arabic title")}
          value={titleAr}
          onChange={(value) => onChange("titleAr", value)}
          fieldKey="titleAr"
          example={example("titleAr")}
          error={errors.titleAr}
        />
        <label className="block text-sm font-semibold">
          <span className="mb-1.5 block">{t("Arabic description")}</span>
          <textarea
            aria-label={t("Arabic description")}
            data-product-field="descriptionAr"
            aria-invalid={Boolean(errors.descriptionAr)}
            aria-describedby={errors.descriptionAr ? "product-descriptionAr-error" : undefined}
            value={descriptionAr}
            rows={4}
            maxLength={5000}
            placeholder={example("descriptionAr")}
            onChange={(event) => onChange("descriptionAr", event.target.value)}
            className={textareaClass}
          />
          {errors.descriptionAr ? (
            <span id="product-descriptionAr-error" className="mt-1 block text-xs font-semibold text-rose-700 dark:text-rose-300">
              {t(errors.descriptionAr)}
            </span>
          ) : null}
        </label>
      </div>
    </div>
  );
}
