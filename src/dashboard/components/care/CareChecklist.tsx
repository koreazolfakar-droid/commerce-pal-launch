import {
  CARE_CHECKLIST_RESULT_LABELS,
  type CareChecklistItem,
  type CareChecklistResult,
  type CareChecklistRow,
} from "@/dashboard/care/diagnostics";
import { useCareText } from "@/dashboard/care/useCareText";

const RESULT_TONE: Record<CareChecklistResult, string> = {
  pass: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
  fail: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  not_applicable: "bg-muted text-muted-foreground",
};

export const careInputClass =
  "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-[13px] outline-none focus:border-indigo-400";

/** A recorded checklist, read-only. */
export function CareChecklistView({ items }: { items: readonly CareChecklistItem[] }) {
  const { t } = useCareText();
  if (!items.length) return null;
  return (
    <ul aria-label={t("Checklist")} className="mt-2 space-y-1">
      {items.map((item) => (
        <li key={item.key} className="flex flex-wrap items-center gap-2 text-[12px]">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${RESULT_TONE[item.result]}`}
          >
            {t(CARE_CHECKLIST_RESULT_LABELS[item.result])}
          </span>
          <span className="font-semibold text-foreground">{item.label}</span>
          {item.note ? <span className="text-muted-foreground">— {item.note}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Editable checklist rows: a result and an optional note for each item. */
export function CareChecklistEditor({
  rows,
  onChange,
  disabled = false,
}: {
  rows: readonly CareChecklistRow[];
  onChange: (rows: CareChecklistRow[]) => void;
  disabled?: boolean;
}) {
  const { t } = useCareText();
  if (!rows.length) return null;
  const update = (index: number, change: Partial<CareChecklistRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-[12px] font-semibold">{t("Checklist")}</legend>
      {rows.map((row, index) => (
        <div
          key={row.key}
          className="grid gap-2 rounded-xl bg-muted/40 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_150px_minmax(0,1fr)] sm:items-center"
        >
          <span className="text-[12px] font-semibold text-foreground">{row.label}</span>
          <label className="text-[11px] text-muted-foreground">
            <span className="sr-only">
              {t("Result")}: {row.label}
            </span>
            <select
              value={row.result}
              onChange={(event) =>
                update(index, { result: event.target.value as CareChecklistResult })
              }
              className={careInputClass}
            >
              {(Object.keys(CARE_CHECKLIST_RESULT_LABELS) as CareChecklistResult[]).map(
                (result) => (
                  <option key={result} value={result}>
                    {t(CARE_CHECKLIST_RESULT_LABELS[result])}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className="text-[11px] text-muted-foreground">
            <span className="sr-only">
              {t("Note")}: {row.label}
            </span>
            <input
              value={row.note}
              onChange={(event) => update(index, { note: event.target.value })}
              maxLength={1000}
              placeholder={t("Note (optional)")}
              className={careInputClass}
            />
          </label>
        </div>
      ))}
    </fieldset>
  );
}
