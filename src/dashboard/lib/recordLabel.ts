import { useEffect, useSyncExternalStore } from "react";

/** The name of the record on screen (order number, product title…), shown in the
 * breadcrumb. Memory only, like the list context: it can hold a customer's name. */
let label = "";
const listeners = new Set<() => void>();

function publish(next: string) {
  if (next === label) return;
  label = next;
  listeners.forEach((listener) => listener());
}

/** Called by a detail page once its record is loaded. */
export function useDashboardRecordLabel(value: string | null | undefined) {
  const next = value?.trim() ?? "";
  useEffect(() => {
    publish(next);
    return () => publish("");
  }, [next]);
}

export function useCurrentRecordLabel() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => label,
    () => "",
  );
}
