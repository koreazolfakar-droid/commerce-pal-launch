import { useState } from "react";
import { mergeSpecificationTemplates } from "@/lib/specificationTemplateMerge";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { useLanguage } from "@/dashboard/i18n";
import { typedSlug } from "@/dashboard/lib/catalogRecords";
import {
  normalizeSpecificationKey,
  type ProductSpecificationTemplate,
} from "@/lib/productSpecifications";
import {
  SPECIFICATION_PRESETS,
  copySpecificationPreset,
  recommendSpecificationPreset,
  specificationPresetById,
} from "@/lib/specificationPresets";

function nextFieldKey(label: string, used: Set<string>) {
  const base = normalizeSpecificationKey(label) || "field";
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

export default function CategorySpecificationTemplateEditor({
  value,
  onChange,
  categorySlug,
  categoryName,
}: {
  value: ProductSpecificationTemplate;
  onChange: (value: ProductSpecificationTemplate) => void;
  categorySlug?: string;
  categoryName?: string;
}) {
  const { lang, t } = useLanguage();
  const ar = lang === "ar";
  const template = value;
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [presetMessage, setPresetMessage] = useState("");
  const [showTechnical, setShowTechnical] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const recommended =
    recommendSpecificationPreset(categorySlug || "") ??
    recommendSpecificationPreset(categoryName || "");
  const effectivePresetId = selectedPresetId || recommended?.id || "";
  const chosenPreset = specificationPresetById(effectivePresetId);
  const mergePreview = chosenPreset
    ? mergeSpecificationTemplates(template, chosenPreset.template)
    : null;
  const addMissingFields = () => {
    if (!mergePreview?.added) return;
    onChange(mergePreview.template);
    setPresetMessage(
      ar
        ? "انضاف " + mergePreview.added + " حقل، والحقول الحالية ما تغيّرت. احفظ التصنيف لتعتمدهن."
        : "Added " +
            mergePreview.added +
            " fields without replacing existing definitions. Save the category to persist.",
    );
  };
  const applyPreset = () => {
    const preset = specificationPresetById(effectivePresetId);
    if (!preset) return;
    onChange(copySpecificationPreset(preset));
    setPresetMessage(
      ar
        ? "صار القالب جاهز. احفظ التصنيف لتعتمدو."
        : "Template prepared. Save the category to persist it.",
    );
  };
  // Replacing fields that products already use is asked first.
  const requestPreset = () => {
    if (template.sections.some((section) => section.fields.length)) setReplacing(true);
    else applyPreset();
  };
  const changeSection = (
    sectionIndex: number,
    next: Partial<ProductSpecificationTemplate["sections"][number]>,
  ) => {
    const sections = [...template.sections];
    sections[sectionIndex] = { ...sections[sectionIndex], ...next };
    commit({ sections });
  };
  const changeField = (
    sectionIndex: number,
    fieldIndex: number,
    next: Partial<ProductSpecificationTemplate["sections"][number]["fields"][number]>,
  ) => {
    const fields = [...template.sections[sectionIndex].fields];
    fields[fieldIndex] = { ...fields[fieldIndex], ...next };
    changeSection(sectionIndex, { fields });
  };
  const deleteField = (sectionIndex: number, fieldIndex: number) => {
    const fields = template.sections[sectionIndex].fields.filter((_, i) => i !== fieldIndex);
    // A section without fields says nothing, so it goes with its last one.
    if (fields.length) changeSection(sectionIndex, { fields });
    else commit({ sections: template.sections.filter((_, i) => i !== sectionIndex) });
  };
  const addField = (sectionIndex: number) => {
    const used = new Set(
      template.sections.flatMap((section) => section.fields.map((field) => field.key)),
    );
    changeSection(sectionIndex, {
      fields: [
        ...template.sections[sectionIndex].fields,
        { key: nextFieldKey("new field", used), label: "New field", labelAr: "حقل جديد" },
      ],
    });
  };

  const commit = (next: ProductSpecificationTemplate) => {
    onChange(next);
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= template.sections.length) return;
    const sections = [...template.sections];
    [sections[index], sections[target]] = [sections[target], sections[index]];
    commit({ sections });
  };
  const moveField = (sectionIndex: number, fieldIndex: number, direction: -1 | 1) => {
    const sections = [...template.sections];
    const section = sections[sectionIndex];
    const target = fieldIndex + direction;
    if (target < 0 || target >= section.fields.length) return;
    const fields = [...section.fields];
    [fields[fieldIndex], fields[target]] = [fields[target], fields[fieldIndex]];
    sections[sectionIndex] = { ...section, fields };
    commit({ sections });
  };

  const addSection = () => {
    if (template.sections.length >= 16) return;
    const index = template.sections.length + 1;
    const used = new Set(
      template.sections.flatMap((section) => section.fields.map((field) => field.key)),
    );
    const key = nextFieldKey(`field ${index}`, used);
    commit({
      sections: [
        ...template.sections,
        {
          title: `Specifications ${index}`,
          titleAr: `المواصفات ${index}`,
          fields: [{ key, label: "New field", labelAr: "حقل جديد" }],
        },
      ],
    });
  };

  const fieldCount = template.sections.reduce((sum, section) => sum + section.fields.length, 0);

  return (
    <div className="cb-spec">
      <div className="cb-section-line">
        <p className="sc-muted grow">
          {ar
            ? "هالحقول بتطلع لحالها بكل منتج من هالتصنيف، وبتقسّم المواصفات بالمتجر."
            : t(
                "These fields appear automatically in products assigned to this category and define the storefront specification sections.",
              )}
        </p>
        <button
          type="button"
          className="sc-link"
          aria-pressed={showTechnical}
          onClick={() => setShowTechnical((previous) => !previous)}
        >
          {showTechnical
            ? ar
              ? "إخفاء المعرّفات"
              : "Hide field IDs"
            : ar
              ? "خيارات تقنية"
              : "Technical options"}
        </button>
      </div>

      {showTechnical ? (
        <p role="note" className="sc-notice">
          {ar
            ? "معرّف الحقل بيربط المواصفة بالمنتجات. إذا غيّرتو بعد ما تنشر منتجات، ممكن تختفي قيمها القديمة. غيّرو بس بحقل جديد."
            : "Field IDs link specs to existing products. Changing one may hide previously saved values. Leave existing IDs unchanged unless creating a new field."}
        </p>
      ) : null}

      <div className="cb-preset">
        <label className="cb-field">
          <span>{ar ? "ابدأ من قالب جاهز" : "Start from an electronics template"}</span>
          <select
            aria-label={ar ? "نوع قالب المواصفات" : "Specification template type"}
            value={effectivePresetId}
            onChange={(event) => setSelectedPresetId(event.target.value)}
          >
            <option value="">{ar ? "اختار نوع الجهاز" : "Choose device type"}</option>
            {SPECIFICATION_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {ar ? preset.labelAr : preset.label}
                {recommended?.id === preset.id ? (ar ? " · مقترح" : " · Suggested") : ""}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="sc-btn is-tall"
          onClick={addMissingFields}
          disabled={!mergePreview?.added}
        >
          {ar ? "إضافة الناقص" : "Add missing fields"}
          {mergePreview?.added ? " (+" + mergePreview.added + ")" : ""}
        </button>
        <button
          type="button"
          className="sc-btn is-tall is-ghost"
          onClick={requestPreset}
          disabled={!effectivePresetId}
        >
          {ar ? "استبدال القالب" : "Replace template"}
        </button>
        {mergePreview ? (
          <p className="sc-muted cb-preset-note" aria-live="polite">
            {ar ? "موجود من قبل" : "Already present"}: {mergePreview.alreadyPresent}
            {" · "}
            {ar ? "فيك تضيف" : "Can add"}: {mergePreview.added}
            {mergePreview.skippedForLimit > 0 ? (
              <span className="cb-missing">
                {" · "}
                {ar ? "ما بيساع بالقالب" : "Template limit reached"}: {mergePreview.skippedForLimit}
              </span>
            ) : null}
          </p>
        ) : null}
        {presetMessage ? (
          <p role="status" className="cb-preset-note sc-good">
            {presetMessage}
          </p>
        ) : null}
      </div>

      {template.sections.map((section, sectionIndex) => (
        <section key={sectionIndex} className="cb-spec-section" aria-label={section.title}>
          <div className="cb-spec-row is-title" data-technical={showTechnical || undefined}>
            <input
              value={section.title}
              dir="ltr"
              onChange={(event) => changeSection(sectionIndex, { title: event.target.value })}
              placeholder={t("Section title")}
              aria-label={t("Specification section title")}
            />
            <input
              value={section.titleAr ?? ""}
              dir="rtl"
              onChange={(event) =>
                changeSection(sectionIndex, { titleAr: event.target.value || undefined })
              }
              placeholder="عنوان القسم"
              aria-label={t("Arabic specification section title")}
            />
            <span className="cb-spec-actions">
              <button
                type="button"
                className="sc-btn is-icon is-ghost"
                disabled={sectionIndex === 0}
                aria-label={(ar ? "نقل القسم للأعلى: " : "Move section up: ") + section.title}
                onClick={() => moveSection(sectionIndex, -1)}
              >
                <ArrowUp aria-hidden="true" />
              </button>
              <button
                type="button"
                className="sc-btn is-icon is-ghost"
                disabled={sectionIndex === template.sections.length - 1}
                aria-label={(ar ? "نقل القسم للأسفل: " : "Move section down: ") + section.title}
                onClick={() => moveSection(sectionIndex, 1)}
              >
                <ArrowDown aria-hidden="true" />
              </button>
              <button
                type="button"
                className="sc-btn is-icon is-ghost is-danger"
                aria-label={t("Delete specification section")}
                title={t("Delete specification section")}
                onClick={() =>
                  commit({
                    sections: template.sections.filter((_, index) => index !== sectionIndex),
                  })
                }
              >
                <Trash2 aria-hidden="true" />
              </button>
            </span>
          </div>

          {section.fields.map((field, fieldIndex) => (
            <div
              key={fieldIndex}
              className="cb-spec-row"
              data-technical={showTechnical || undefined}
            >
              <input
                value={field.label}
                dir="ltr"
                onChange={(event) =>
                  changeField(sectionIndex, fieldIndex, { label: event.target.value })
                }
                placeholder={t("Label")}
                aria-label={t("Specification field label")}
              />
              <input
                value={field.labelAr ?? ""}
                dir="rtl"
                onChange={(event) =>
                  changeField(sectionIndex, fieldIndex, {
                    labelAr: event.target.value || undefined,
                  })
                }
                placeholder="الاسم بالعربية"
                aria-label={t("Arabic specification field label")}
              />
              {showTechnical ? (
                <input
                  value={field.key}
                  dir="ltr"
                  onChange={(event) =>
                    changeField(sectionIndex, fieldIndex, {
                      key: typedSlug(event.target.value, normalizeSpecificationKey, "_"),
                    })
                  }
                  placeholder="field_key"
                  aria-label={t("Specification field key")}
                />
              ) : null}
              <input
                value={field.unit ?? ""}
                dir="ltr"
                onChange={(event) =>
                  changeField(sectionIndex, fieldIndex, { unit: event.target.value || undefined })
                }
                placeholder={t("Unit")}
                aria-label={t("Specification field unit")}
              />
              <span className="cb-spec-actions">
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost"
                  disabled={fieldIndex === 0}
                  aria-label={(ar ? "نقل الحقل للأعلى: " : "Move field up: ") + field.label}
                  onClick={() => moveField(sectionIndex, fieldIndex, -1)}
                >
                  <ArrowUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost"
                  disabled={fieldIndex === section.fields.length - 1}
                  aria-label={(ar ? "نقل الحقل للأسفل: " : "Move field down: ") + field.label}
                  onClick={() => moveField(sectionIndex, fieldIndex, 1)}
                >
                  <ArrowDown aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost is-danger"
                  aria-label={t("Delete specification field")}
                  title={t("Delete specification field")}
                  onClick={() => deleteField(sectionIndex, fieldIndex)}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </span>
            </div>
          ))}
          <button
            type="button"
            className="sc-link cb-spec-add"
            onClick={() => addField(sectionIndex)}
            disabled={section.fields.length >= 24}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            {ar ? "إضافة حقل" : t("Add field")}
          </button>
        </section>
      ))}

      {!template.sections.length ? (
        <p className="cb-none">
          {ar
            ? "ما في حقول مواصفات بعد. ابدأ من قالب جاهز أو ضيف قسم."
            : t(
                "No specification fields yet. Add a section to make this category specification-aware.",
              )}
        </p>
      ) : null}
      <div className="cb-section-line">
        <button
          type="button"
          className="sc-btn"
          onClick={addSection}
          disabled={template.sections.length >= 16}
        >
          <Plus aria-hidden="true" />
          {ar ? "إضافة قسم" : t("Add section")}
        </button>
        {fieldCount ? (
          <span className="sc-muted">
            {ar
              ? `الحقول: ${fieldCount} · الأقسام: ${template.sections.length}`
              : `${fieldCount} fields in ${template.sections.length} sections`}
          </span>
        ) : null}
      </div>

      <DashboardConfirmDialog
        open={replacing}
        title={ar ? "استبدال القالب الحالي؟" : "Replace the current template?"}
        description={
          ar
            ? "ممكن بعض المواصفات القديمة ما تعود تبيّن بالمتجر. القيم المحفوظة بالمنتجات ما بتنحذف."
            : "Some existing specifications may no longer display in the storefront. Saved product values will not be deleted."
        }
        confirmLabel={ar ? "استبدال" : "Replace template"}
        destructive
        onClose={() => setReplacing(false)}
        onConfirm={() => {
          setReplacing(false);
          applyPreset();
        }}
      />
    </div>
  );
}
