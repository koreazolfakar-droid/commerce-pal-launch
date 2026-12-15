import { useEffect, useRef, useState } from "react";
import { isMappingUnavailable, loadSupplierLinks } from "@/dashboard/data/supplierMapping";
import {
  applyLinePrefill,
  purchaseLinePrefill,
  type LineAutofill,
  type PrefillableLine,
  type PurchaseOption,
  type SupplierProductLink,
} from "@/dashboard/lib/supplierMapping";

type Line = PrefillableLine & { optionKey: string };

/**
 * Fill purchase-order lines with the supplier's linked cost and minimum order
 * whenever the supplier, currency or a line's product changes. Values the user
 * typed are never overwritten. If the mapping table isn't there yet, it does nothing.
 */
export function useSupplierLinePrefill<L extends Line>({
  enabled,
  supplierId,
  currency,
  lines,
  setLines,
  options,
  shouldPrefill,
}: {
  enabled: boolean;
  supplierId: string;
  currency: string;
  lines: L[];
  setLines: (update: (current: L[]) => L[]) => void;
  options: PurchaseOption[];
  /** Skip lines that must keep their saved values, such as lines loaded from an existing draft. */
  shouldPrefill?: (line: L) => boolean;
}) {
  const [links, setLinks] = useState<SupplierProductLink[]>([]);
  const autofill = useRef(new Map<string, LineAutofill>());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadSupplierLinks()
      .then((next) => {
        if (active) setLinks(next);
      })
      .catch((cause) => {
        // Missing table (migration not applied yet) or no session: PO entry works as before.
        if (!isMappingUnavailable(cause)) console.warn("Supplier mapping unavailable", cause);
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  const lineKeys = lines.map((line) => `${line.id}=${line.optionKey}`).join("|");
  useEffect(() => {
    if (!enabled || !links.length) return;
    const optionByKey = new Map(options.map((option) => [option.key, option]));
    setLines((current) => {
      let changed = false;
      const next = current.map((line) => {
        if (shouldPrefill && !shouldPrefill(line)) return line;
        const option = optionByKey.get(line.optionKey);
        const prefill = option ? purchaseLinePrefill(links, supplierId, option, currency) : null;
        const result = applyLinePrefill(line, prefill, autofill.current.get(line.id));
        autofill.current.set(line.id, result.autofill);
        if (result.line !== line) changed = true;
        return result.line;
      });
      return changed ? next : current;
    });
    // lineKeys covers added lines and product changes without reacting to typed costs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, links, supplierId, currency, lineKeys, options]);

  const hintFor = (optionKey: string) => {
    const option = options.find((item) => item.key === optionKey);
    if (!option || !supplierId) return null;
    return purchaseLinePrefill(links, supplierId, option, currency);
  };

  return { links, hintFor };
}
