import { useLanguage } from "@/dashboard/i18n";
import { ChevronRight } from "lucide-react";

export type Stage<T extends string> = {
  value: T;
  label: string;
  count: number | null | undefined;
  /** Final states sit apart at the end of the strip, without an arrow. */
  end?: boolean;
  /** Tinted while nothing is selected, because it waits for the shop. */
  attention?: boolean;
};

/**
 * The stages of a flow (orders, purchase orders) with how many records stand
 * in each. A stage filters the list; pressing it again shows everything. Phones
 * show the same buttons as a row of chips that starts with "All".
 */
export default function StageStrip<T extends string>({
  label,
  stages,
  value,
  all,
  onChange,
}: {
  label: string;
  stages: Stage<T>[];
  value: T;
  /** The value for "everything" and its count. */
  all: { value: T; label: string; count: number | null | undefined };
  onChange: (value: T) => void;
}) {
  const { t } = useLanguage();
  const main = stages.filter((stage) => !stage.end).length;
  return (
    <nav
      className="sc-stages"
      aria-label={t(label)}
      style={{ "--stage-main": main, "--stage-end": stages.length - main } as React.CSSProperties}
    >
      <button
        type="button"
        className="sc-stage is-all"
        aria-pressed={value === all.value}
        onClick={() => onChange(all.value)}
      >
        <span className="sc-stage-label">{t(all.label)}</span>
        <span className="sc-stage-count">{all.count ?? "—"}</span>
      </button>
      {stages.map((stage, index) => (
        <button
          key={stage.value}
          type="button"
          className="sc-stage"
          data-end={stage.end || undefined}
          data-attention={(value === all.value && stage.attention) || undefined}
          aria-pressed={value === stage.value}
          onClick={() => onChange(value === stage.value ? all.value : stage.value)}
        >
          <span className="sc-stage-label">
            {t(stage.label)}
            {!stage.end && index < main - 1 ? (
              <ChevronRight className="sc-stage-arrow dashboard-directional" aria-hidden="true" />
            ) : null}
          </span>
          <span className="sc-stage-count">{stage.count ?? "—"}</span>
        </button>
      ))}
    </nav>
  );
}
