import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import MoreMenu, { type MoreMenuItem } from "@/dashboard/components/page/MoreMenu";
import { useLanguage } from "@/dashboard/i18n";
import { Switch } from "@/dashboard/components/homepage/fields";

/** One part of the home page as drawn: menu, picture, name, what it holds, switch, edit. */
export function SectionRow({
  id,
  name,
  detail,
  icon: Icon,
  state,
  on,
  off = false,
  nested = false,
  selected,
  menu,
  dragId,
  onDropOn,
  onToggle,
  onSelect,
  onEdit,
}: {
  id: string;
  name: string;
  detail: string;
  icon: LucideIcon;
  /** Replaces the word "Shown": a draft, a schedule, a count. */
  state?: ReactNode;
  /** Without it the row has no switch of its own. */
  on?: boolean;
  off?: boolean;
  /** Belongs to the row above and moves with it. */
  nested?: boolean;
  selected: boolean;
  menu?: (MoreMenuItem | false)[];
  dragId?: string;
  onDropOn?: (source: string) => void;
  onToggle?: () => void;
  onSelect: () => void;
  onEdit: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <li
      className="sc-box hp-row"
      data-section={id}
      data-selected={selected || undefined}
      data-off={off || undefined}
      data-nested={nested || undefined}
      draggable={dragId ? true : undefined}
      onDragStart={(event) => {
        if (dragId) event.dataTransfer.setData("section-id", dragId);
      }}
      onDragOver={(event) => {
        if (onDropOn) event.preventDefault();
      }}
      onDrop={(event) => {
        const source = event.dataTransfer.getData("section-id");
        if (!onDropOn || !source) return;
        event.preventDefault();
        onDropOn(source);
      }}
    >
      {menu ? (
        <MoreMenu
          label={ar ? `خيارات ${name}` : `Options for ${name}`}
          align="start"
          triggerClassName="hp-row-menu"
          items={menu}
        />
      ) : (
        <span className="hp-row-menu" aria-hidden="true" />
      )}
      <span className="hp-row-icon" aria-hidden="true">
        <Icon />
      </span>
      <button
        type="button"
        className="hp-row-main"
        aria-current={selected ? "true" : undefined}
        onClick={() => {
          // Phones have no preview to point at, so a press opens the section.
          if (window.matchMedia("(max-width: 1023px)").matches) onEdit();
          else onSelect();
        }}
      >
        <bdi className="hp-row-name">{name}</bdi>
        <span className="sc-sub-line hp-row-detail">{detail}</span>
      </button>
      <span className="hp-row-state">
        {state ?? (
          <span className="hp-row-word">
            {off ? (ar ? "مخفي" : "Hidden") : ar ? "ظاهر" : "Shown"}
          </span>
        )}
      </span>
      {onToggle ? (
        <Switch
          checked={Boolean(on)}
          onChange={onToggle}
          label={ar ? `ظاهر بالمتجر: ${name}` : `Shown in the store: ${name}`}
        />
      ) : null}
      <button
        type="button"
        id={`hp-edit-${id}`}
        className="sc-link hp-row-edit"
        aria-label={ar ? `تعديل ${name}` : `Edit ${name}`}
        onClick={onEdit}
      >
        {ar ? "تعديل" : "Edit"}
      </button>
    </li>
  );
}
