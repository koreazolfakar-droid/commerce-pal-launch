import { useEffect, useId, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { BookmarkPlus, Check, X, type LucideIcon } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { useLanguage } from "@/dashboard/i18n";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";

type View = { name: string; query: string };
type Preset = View & { label?: string; icon?: LucideIcon; count?: number | null };
export default function DashboardListViews({
  scope,
  keys,
  presets = [],
  quiet = false,
}: {
  scope: string;
  keys: readonly string[];
  /** Leave out when the page already offers these filters, for example as tabs. */
  presets?: Preset[];
  /** Plain links beside the page's tabs instead of a row of buttons. */
  quiet?: boolean;
}) {
  const { t, lang } = useLanguage();
  const [path, navigate] = useLocation();
  const search = useSearch();
  const [saved, setSaved] = useState<View[]>([]);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const id = useId();
  const storageKey = `spacecall-list-views:${scope}`;
  useEffect(() => {
    try {
      const parsed: unknown = JSON.parse(readPreference(storageKey) || "[]");
      setSaved(
        Array.isArray(parsed)
          ? parsed
              .filter(
                (row): row is View =>
                  row &&
                  typeof row.name === "string" &&
                  row.name.length <= 60 &&
                  typeof row.query === "string" &&
                  row.query.length <= 1500,
              )
              .slice(0, 5)
          : [],
      );
    } catch {
      setSaved([]);
    }
  }, [storageKey]);
  const params = new URLSearchParams(search);
  const filterQuery = new URLSearchParams(
    [...params].filter(([key]) => keys.includes(key)),
  ).toString();
  const persist = (views: View[]) => {
    setSaved(views);
    writePreference(storageKey, JSON.stringify(views));
  };
  /** Replaces only this list's filters; every other query parameter stays. */
  const applyQuery = (query: string) => {
    const next = new URLSearchParams(window.location.search);
    keys.forEach((key) => next.delete(key));
    next.delete("page");
    for (const [key, value] of new URLSearchParams(query))
      if (keys.includes(key)) next.set(key, value);
    const search = next.toString();
    navigate(`${path}${search ? `?${search}` : ""}`, { replace: true });
  };
  const active = (view: View) => {
    const candidate = new URLSearchParams(view.query);
    return keys.every((key) => (candidate.get(key) || "") === (params.get(key) || ""));
  };
  const hasViews = presets.length + saved.length > 0;
  const full = saved.length >= 5;
  const trimmedName = name.trim();
  const replaces = saved.some((view) => view.name === trimmedName);
  const limitText = t("You can keep up to 5 saved views. Remove one to save another.");
  if (!hasViews && !filterQuery) return null;
  const presetAt = (index: number): Preset | undefined => presets[index];
  return (
    <section
      className={`dashboard-list-views${quiet ? " is-quiet" : ""}`}
      aria-label={t("List views")}
    >
      {hasViews && !quiet && (
        <span className="text-xs font-semibold text-muted-foreground">{t("Views")}</span>
      )}
      {[...presets, ...saved].map((view, index) => (
        <div
          key={`${index}-${view.name}`}
          className={`dashboard-view ${active(view) ? "is-active" : ""}`}
        >
          <button
            type="button"
            // A pressed view is a toggle: pressing it again clears its filters.
            onClick={() => applyQuery(active(view) ? "" : view.query)}
            aria-pressed={active(view)}
            title={index < presets.length ? t(view.name) : view.name}
          >
            {active(view) && !quiet && (
              <Check className="dashboard-view-check size-3.5" aria-hidden="true" />
            )}
            <PresetIcon icon={presetAt(index)?.icon} />
            {index < presets.length ? (presetAt(index)?.label ?? t(view.name)) : view.name}
            {typeof presetAt(index)?.count === "number" ? (
              <span className="dashboard-view-count" aria-hidden="true">
                {presetAt(index)?.count}
              </span>
            ) : null}
          </button>
          {index >= presets.length && (
            <button
              type="button"
              onClick={() => persist(saved.filter((_, i) => i !== index - presets.length))}
              aria-label={`${t("Remove view")} ${view.name}`}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className="dashboard-save-view"
        disabled={!quiet && !filterQuery}
        onClick={() => {
          if (!filterQuery) {
            toast.info(t("Choose a filter first, then save it as a view."));
            return;
          }
          setName("");
          setEditing(true);
        }}
      >
        {quiet ? <span aria-hidden="true">+</span> : <BookmarkPlus className="size-3.5" />}
        {quiet && lang === "ar" ? "حفظ عرض" : t("Save view")}
      </button>
      {editing && (
        <form
          className="dashboard-view-form"
          onKeyDown={(event) => {
            if (event.key === "Escape") setEditing(false);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!trimmedName || (full && !replaces)) return;
            if (!filterQuery) {
              toast.info(t("Choose a filter first, then save it as a view."));
              return;
            }
            persist(
              [
                ...saved.filter((view) => view.name !== trimmedName),
                { name: trimmedName, query: filterQuery },
              ].slice(-5),
            );
            setEditing(false);
          }}
        >
          <label className="text-xs font-semibold" htmlFor={id}>
            {t("View name")}
          </label>
          <input
            id={id}
            autoFocus
            maxLength={60}
            aria-describedby={full ? `${id}-limit` : undefined}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-sm"
          />
          <button
            className="dashboard-button"
            disabled={!trimmedName || (full && !replaces)}
            type="submit"
          >
            {t(replaces ? "Update saved view" : "Save")}
          </button>
          <button type="button" className="dashboard-button" onClick={() => setEditing(false)}>
            {t("Cancel")}
          </button>
          {full && (
            <p id={`${id}-limit`} role="status" className="dashboard-view-limit">
              {limitText}
            </p>
          )}
        </form>
      )}
    </section>
  );
}

function PresetIcon({ icon: Icon }: { icon?: LucideIcon }) {
  return Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null;
}
