import { useEffect, useId, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { BookmarkPlus, Check, X } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";

type View = { name: string; query: string };
export default function DashboardListViews({
  scope,
  keys,
  presets = [],
}: {
  scope: string;
  keys: readonly string[];
  /** Leave out when the page already offers these filters, for example as tabs. */
  presets?: View[];
}) {
  const { t } = useLanguage();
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
  return (
    <section className="dashboard-list-views" aria-label={t("List views")}>
      {hasViews && (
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
            {active(view) && <Check className="dashboard-view-check size-3.5" aria-hidden="true" />}
            {index < presets.length ? t(view.name) : view.name}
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
        disabled={!filterQuery}
        onClick={() => {
          setName("");
          setEditing(true);
        }}
      >
        <BookmarkPlus className="size-3.5" />
        {t("Save view")}
      </button>
      {editing && (
        <form
          className="dashboard-view-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!trimmedName || !filterQuery || (full && !replaces)) return;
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
