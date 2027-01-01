import { useLanguage } from "@/dashboard/i18n";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { useState, type ReactNode } from "react";

type Row = { id: string; name: string };

/** The whole list in the order customers see it: arrows on each row, or drag the handle. */
export default function ReorderList<T extends Row>({
  items,
  nameOf,
  mark,
  onMove,
  onDrop,
}: {
  items: T[];
  nameOf: (item: T) => string;
  mark: (item: T) => ReactNode;
  onMove: (id: string, direction: -1 | 1) => void;
  onDrop: (sourceId: string, destinationId: string) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [dragged, setDragged] = useState("");
  const [over, setOver] = useState("");
  const end = () => {
    setDragged("");
    setOver("");
  };
  return (
    <ol className="cb-order">
      {items.map((item, index) => {
        const name = nameOf(item);
        return (
          <li
            key={item.id}
            data-dragged={dragged === item.id || undefined}
            data-over={(over === item.id && dragged !== item.id) || undefined}
            onDragOver={(event) => {
              if (!dragged) return;
              event.preventDefault();
              if (over !== item.id) setOver(item.id);
            }}
            onDrop={(event) => {
              if (!dragged) return;
              event.preventDefault();
              onDrop(dragged, item.id);
              end();
            }}
          >
            <span
              className="cb-grip"
              draggable
              title={ar ? "اسحب لإعادة الترتيب" : "Drag to reorder"}
              aria-hidden="true"
              onDragStart={(event) => {
                event.dataTransfer.setData("text/plain", item.id);
                event.dataTransfer.effectAllowed = "move";
                const row = event.currentTarget.closest("li");
                if (row) event.dataTransfer.setDragImage(row, 20, 20);
                setDragged(item.id);
              }}
              onDragEnd={end}
            >
              <GripVertical />
            </span>
            <span className="cb-order-number">{index + 1}</span>
            {mark(item)}
            <span className="grow">
              <bdi className="sc-one-line sc-strong">{name}</bdi>
            </span>
            <button
              type="button"
              className="sc-btn is-icon"
              disabled={index === 0}
              onClick={() => onMove(item.id, -1)}
              aria-label={ar ? `نقل ${name} إلى الأعلى` : `Move ${name} up`}
            >
              <ChevronUp aria-hidden="true" />
            </button>
            <button
              type="button"
              className="sc-btn is-icon"
              disabled={index === items.length - 1}
              onClick={() => onMove(item.id, 1)}
              aria-label={ar ? `نقل ${name} إلى الأسفل` : `Move ${name} down`}
            >
              <ChevronDown aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ol>
  );
}
