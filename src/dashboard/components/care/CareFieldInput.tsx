import { useId } from "react";

import { useCareText } from "@/dashboard/care/useCareText";
import type { CareFieldDefinition, CareFieldOption } from "@/dashboard/data/care";

export const careInputClass =
  "mt-1 h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-[13px] outline-none focus:border-indigo-400 aria-[invalid=true]:border-rose-500";

function optionValue(option: CareFieldOption) {
  return typeof option === "string" ? option : option.value;
}

function optionLabel(option: CareFieldOption, lang: "en" | "ar") {
  if (typeof option === "string") return option;
  return (lang === "ar" ? option.label_ar : option.label_en) || option.value;
}

/** One custom device field, rendered by its data type with the server's limits. */
export function CareFieldInput({
  field,
  value,
  onChange,
  error,
}: {
  field: CareFieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
}) {
  const { t, lang } = useCareText();
  const id = useId();
  const errorId = `${id}-error`;
  const label = lang === "ar" ? field.label_ar : field.label_en;
  const invalid = Boolean(error);
  const described = invalid ? errorId : undefined;
  const heading = (
    <>
      {label}
      {field.is_required ? (
        <span className="text-rose-600" aria-hidden="true">
          {" "}
          *
        </span>
      ) : null}
    </>
  );

  let control;
  switch (field.data_type) {
    case "number":
    case "integer":
      control = (
        <input
          id={id}
          type="number"
          inputMode={field.data_type === "integer" ? "numeric" : "decimal"}
          step={field.data_type === "integer" ? 1 : "any"}
          min={field.min_value ?? undefined}
          max={field.max_value ?? undefined}
          value={typeof value === "number" ? value : ""}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next === "" || Number.isNaN(Number(next)) ? undefined : Number(next));
          }}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
          dir="ltr"
        />
      );
      break;
    case "boolean":
      control = (
        <select
          id={id}
          value={value === true ? "true" : value === false ? "false" : ""}
          onChange={(event) =>
            onChange(event.target.value === "" ? undefined : event.target.value === "true")
          }
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        >
          <option value="">{t("Select…")}</option>
          <option value="true">{t("Yes")}</option>
          <option value="false">{t("No")}</option>
        </select>
      );
      break;
    case "date":
      control = (
        <input
          id={id}
          type="date"
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value || undefined)}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        />
      );
      break;
    case "select":
      control = (
        <select
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value || undefined)}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        >
          <option value="">{t("Select…")}</option>
          {field.options.map((option) => (
            <option key={optionValue(option)} value={optionValue(option)}>
              {optionLabel(option, lang)}
            </option>
          ))}
        </select>
      );
      break;
    case "multiselect": {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      return (
        <fieldset className="min-w-0" aria-describedby={described}>
          <legend className="text-[12px] font-semibold">{heading}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {field.options.map((option) => {
              const optionKey = optionValue(option);
              const checked = selected.includes(optionKey);
              return (
                <label
                  key={optionKey}
                  className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-[12px]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      onChange(
                        checked
                          ? selected.filter((item) => item !== optionKey)
                          : [...selected, optionKey],
                      )
                    }
                  />
                  {optionLabel(option, lang)}
                </label>
              );
            })}
          </div>
          {error ? (
            <p
              id={errorId}
              className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
            >
              {error}
            </p>
          ) : null}
        </fieldset>
      );
    }
    default:
      control = (
        <input
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
          maxLength={field.max_length ?? 500}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        />
      );
  }

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[12px] font-semibold">
        {heading}
      </label>
      {control}
      {error ? (
        <p id={errorId} className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
