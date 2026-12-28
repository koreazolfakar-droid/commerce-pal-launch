import { useLanguage } from "@/dashboard/i18n";
import { MoreHorizontal, Trash2, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type CatalogRowAction = {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
};

export default function CatalogRowActions({
  entityName,
  entityType,
  actions,
  onDelete,
}: {
  entityName: string;
  entityType: "Brand" | "Category";
  actions: CatalogRowAction[];
  onDelete: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Under one of the last rows the end of the menu would lie below the window: show
    // it whole. Focus must not scroll as well, that would stop the page halfway.
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    menu.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className="relative">
      <button
        type="button"
        ref={trigger}
        aria-label={ar ? `إجراءات ${entityName}` : `Actions for ${entityName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        className="grid size-11 place-items-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-95 sm:size-11"
      >
        <MoreHorizontal className="size-4" />
      </button>

      {open ? (
        <>
          <button
            type="button"
            aria-label={ar ? "إغلاق الإجراءات" : `Close ${entityType.toLowerCase()} actions`}
            className="fixed inset-0 z-[55] cursor-default bg-slate-950/20 lg:z-40 lg:bg-transparent"
            onClick={close}
          />

          <div
            ref={menu}
            role="menu"
            aria-label={ar ? `إجراءات ${entityName}` : `Actions for ${entityName}`}
            onKeyDown={(event) => {
              if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
              const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
              if (!items.length) return;
              const index = items.indexOf(document.activeElement as HTMLButtonElement);
              const next = event.key === "ArrowDown" ? (index + 1) % items.length : event.key === "ArrowUp" ? (index + items.length - 1) % items.length : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
              if (next >= 0) { event.preventDefault(); items[next]?.focus(); }
            }}
            className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[60] max-h-[70dvh] overflow-y-auto rounded-2xl border border-border bg-card p-2 shadow-2xl lg:absolute lg:inset-x-auto lg:bottom-auto lg:end-0 lg:top-11 lg:z-50 lg:max-h-none lg:w-56 lg:max-w-[calc(100vw-2rem)] lg:overflow-hidden lg:rounded-xl lg:p-1.5 lg:shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="px-2.5 pb-2 pt-1 lg:hidden">
              <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-muted-foreground/30" />
              <div className="truncate text-sm font-black text-foreground">{entityName}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {entityType} {t("actions")}
              </div>
            </div>

            {actions.map(({ label, icon: Icon, onClick }) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                onClick={() => run(onClick)}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-foreground transition hover:bg-muted active:bg-muted lg:min-h-11 lg:gap-2 lg:rounded-lg lg:px-3 lg:py-2 lg:text-sm"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground lg:size-3.5" />
                <span className="truncate">{t(label)}</span>
              </button>
            ))}

            <div className="my-1 border-t border-border" />
            <button
              type="button"
              role="menuitem"
              onClick={() => run(onDelete)}
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-destructive transition hover:bg-destructive/10 active:bg-destructive/15 lg:min-h-11 lg:gap-2 lg:rounded-lg lg:px-3 lg:py-2 lg:text-sm"
            >
              <Trash2 className="size-4 shrink-0 lg:size-3.5" />
              {t("Delete")}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
