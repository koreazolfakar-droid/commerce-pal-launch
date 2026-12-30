import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export type MoreMenuItem = {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  /** A link instead of an action (tel:, a page). */
  href?: string;
  external?: boolean;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
};

/** The "⋯" menu: what a page or row can do beyond its main buttons. */
export default function MoreMenu({
  label,
  items,
  triggerClassName = "sc-btn is-icon",
  align = "end",
  up = false,
  text,
  disabled = false,
}: {
  label: string;
  items: (MoreMenuItem | false | null | undefined)[];
  triggerClassName?: string;
  align?: "start" | "end";
  /** Opens above the button, for menus at the bottom of a panel. */
  up?: boolean;
  /** Words on the button instead of the dots. */
  text?: string;
  disabled?: boolean;
}) {
  const shown = items.filter((item): item is MoreMenuItem => Boolean(item));
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    root.current
      ?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
      ?.focus({ preventScroll: true });
    root.current?.querySelector<HTMLElement>('[role="menu"]')?.scrollIntoView({ block: "nearest" });
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  if (!shown.length) return null;
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div
      ref={root}
      className="sc-more"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
          return;
        }
        if (event.key === "Tab") {
          setOpen(false);
          return;
        }
        const entries = [
          ...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ??
            []),
        ];
        const index = entries.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === "ArrowDown"
            ? (index + 1) % entries.length
            : event.key === "ArrowUp"
              ? (index + entries.length - 1) % entries.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? entries.length - 1
                  : -1;
        if (next < 0) return;
        event.preventDefault();
        entries[next]?.focus();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={triggerClassName}
        aria-label={label}
        title={text ? undefined : label}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        {text ?? <MoreHorizontal aria-hidden="true" />}
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className="sc-more-menu"
          data-align={align}
          data-up={up || undefined}
        >
          {shown.map((item) => {
            const Icon = item.icon;
            const content = (
              <>
                {Icon ? <Icon aria-hidden="true" /> : null}
                <span>{item.label}</span>
              </>
            );
            return item.href ? (
              <a
                key={item.key}
                role="menuitem"
                href={item.href}
                className="sc-more-item"
                {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                onClick={() => setOpen(false)}
              >
                {content}
              </a>
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                title={item.title}
                className={`sc-more-item${item.danger ? " is-danger" : ""}`}
                onClick={() => {
                  close();
                  item.onSelect?.();
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
