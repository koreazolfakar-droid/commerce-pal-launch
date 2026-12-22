import { useLanguage } from "@/dashboard/i18n";

export type ListStatusTab<T extends string> = {
  value: T;
  label: string;
  count?: number | null;
};

/**
 * One row of status filters with their counts. It replaces the separate
 * summary cards on list pages, so each count is shown once, next to the
 * control that filters by it.
 */
export default function ListStatusTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  disabled,
}: {
  label: string;
  tabs: ListStatusTab<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <nav className="sc-list-tabs" aria-label={t(label)}>
      <div className="sc-list-tabs-track">
        {tabs.map((tab) => {
          const active = tab.value === value;
          return (
            <button
              key={tab.value}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChange(tab.value)}
              className={`sc-list-tab${active ? " is-active" : ""}`}
            >
              <span>{t(tab.label)}</span>
              {tab.count === undefined ? null : (
                <span className="sc-list-tab-count">{tab.count ?? "—"}</span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
