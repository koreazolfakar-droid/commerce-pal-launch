import { GripVertical } from "lucide-react";
import { useState } from "react";
import { useLanguage } from "@/dashboard/i18n";

/** Drag a row by its handle and let it go on another; the arrows do the same with the keyboard. */
export function useRowDrag(onDrop: (sourceId: string, targetId: string) => void, disabled = false) {
  const { t } = useLanguage();
  const [dragged, setDragged] = useState("");
  const [over, setOver] = useState("");
  const end = () => {
    setDragged("");
    setOver("");
  };
  const row = (id: string) => ({
    "data-dragged": dragged === id || undefined,
    "data-over": (over === id && dragged !== id) || undefined,
    onDragOver: (event: React.DragEvent) => {
      if (!dragged) return;
      event.preventDefault();
      if (over !== id) setOver(id);
    },
    onDrop: (event: React.DragEvent) => {
      if (!dragged) return;
      event.preventDefault();
      end();
      if (dragged !== id) onDrop(dragged, id);
    },
  });
  const grip = (id: string) => (
    <span
      className="st-grip"
      draggable={!disabled}
      data-off={disabled || undefined}
      aria-hidden="true"
      title={t("Drag to reorder")}
      onDragStart={(event) => {
        const line = event.currentTarget.closest("li");
        if (line) event.dataTransfer.setDragImage(line, 16, 16);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", id);
        setDragged(id);
      }}
      onDragEnd={end}
    >
      <GripVertical />
    </span>
  );
  return { row, grip };
}
