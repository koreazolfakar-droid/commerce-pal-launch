/**
 * Pure supplier-mapping rules shared by the mapping workspace and the
 * purchase-order forms. No Supabase access here, so it is unit-tested directly.
 */

export type SupplierProductLink = {
  id: string;
  supplierId: string;
  productId: string;
  variantId: string | null;
  supplierSku: string | null;
  supplierProductName: string | null;
  unitCost: number | null;
  currency: string;
  minOrderQuantity: number;
  leadTimeDays: number | null;
  isPreferred: boolean;
  isActive: boolean;
  notes: string | null;
  updatedAt: string;
};

export type MappingTarget = { productId: string; variantId: string | null };

export type SupplierLinkDraft = {
  id?: string;
  supplierId: string;
  productId: string;
  variantId: string | null;
  supplierSku: string;
  supplierProductName: string;
  unitCost: string;
  currency: string;
  minOrderQuantity: string;
  leadTimeDays: string;
  isPreferred: boolean;
  isActive: boolean;
  notes: string;
};

export type MappingCoverage = {
  total: number;
  mapped: number;
  unmapped: number;
  withoutPreferred: number;
  suppliersUsed: number;
};

export function mappingKey(productId: string, variantId: string | null) {
  return variantId ? `${productId}:${variantId}` : productId;
}

function byPreference(a: SupplierProductLink, b: SupplierProductLink) {
  if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
  if (a.isPreferred !== b.isPreferred) return a.isPreferred ? -1 : 1;
  const costA = a.unitCost ?? Number.POSITIVE_INFINITY;
  const costB = b.unitCost ?? Number.POSITIVE_INFINITY;
  if (costA !== costB) return costA - costB;
  return a.id.localeCompare(b.id);
}

/**
 * Links that apply to one product/variant: links made for that exact variant
 * first, then links made for the whole product (variantId null), each sorted
 * active, preferred, cheapest.
 */
export function linksForTarget(links: SupplierProductLink[], target: MappingTarget) {
  const exact = links
    .filter((link) => link.productId === target.productId && link.variantId === target.variantId)
    .sort(byPreference);
  if (!target.variantId) return exact;
  const productLevel = links
    .filter((link) => link.productId === target.productId && link.variantId === null)
    .filter((link) => !exact.some((item) => item.supplierId === link.supplierId))
    .sort(byPreference);
  return [...exact, ...productLevel];
}

/** The supplier to restock from: exact preferred, then product-level preferred. */
export function preferredLink(links: SupplierProductLink[], target: MappingTarget) {
  const exact = links.find(
    (link) =>
      link.isActive &&
      link.isPreferred &&
      link.productId === target.productId &&
      link.variantId === target.variantId,
  );
  if (exact || !target.variantId) return exact ?? null;
  return (
    links.find(
      (link) =>
        link.isActive &&
        link.isPreferred &&
        link.productId === target.productId &&
        link.variantId === null,
    ) ?? null
  );
}

/** The link a given supplier has for this product/variant, exact before product-level. */
export function supplierLinkFor(
  links: SupplierProductLink[],
  supplierId: string,
  target: MappingTarget,
) {
  return (
    linksForTarget(links, target).find((link) => link.supplierId === supplierId && link.isActive) ??
    null
  );
}

export type PurchaseLinePrefill = {
  unitCost: string | null;
  expectedQuantity: string | null;
  supplierSku: string | null;
  currencyMismatch: boolean;
};

/**
 * What a purchase-order line should be filled with when the user picks this
 * supplier and product. Cost is only filled when the link's currency is the
 * PO currency, so a LBP price never lands in a USD order.
 */
export function purchaseLinePrefill(
  links: SupplierProductLink[],
  supplierId: string,
  target: MappingTarget,
  poCurrency: string,
): PurchaseLinePrefill | null {
  if (!supplierId) return null;
  const link = supplierLinkFor(links, supplierId, target);
  if (!link) return null;
  const sameCurrency = link.currency.toUpperCase() === poCurrency.toUpperCase();
  return {
    unitCost: sameCurrency && link.unitCost !== null ? link.unitCost.toFixed(2) : null,
    expectedQuantity: link.minOrderQuantity > 1 ? String(link.minOrderQuantity) : null,
    supplierSku: link.supplierSku,
    currencyMismatch: !sameCurrency && link.unitCost !== null,
  };
}

/** A unit cost the user has not typed yet: empty or zero. */
export function isBlankCost(value: string) {
  const trimmed = value.trim();
  return !trimmed || Number(trimmed) === 0;
}

export function mappingCoverage(
  targets: MappingTarget[],
  links: SupplierProductLink[],
): MappingCoverage {
  let mapped = 0;
  let withoutPreferred = 0;
  for (const target of targets) {
    const active = linksForTarget(links, target).filter((link) => link.isActive);
    if (!active.length) continue;
    mapped += 1;
    if (!preferredLink(links, target)) withoutPreferred += 1;
  }
  return {
    total: targets.length,
    mapped,
    unmapped: targets.length - mapped,
    withoutPreferred,
    suppliersUsed: new Set(links.filter((link) => link.isActive).map((link) => link.supplierId))
      .size,
  };
}

/** Gross margin of the selling price over the cost, as a percentage. */
export function marginPercent(price: number | null, cost: number | null) {
  if (price === null || cost === null || !Number.isFinite(price) || !Number.isFinite(cost))
    return null;
  if (price <= 0) return null;
  return Math.round(((price - cost) / price) * 1000) / 10;
}

export type DraftErrors = Partial<
  Record<
    | "supplierId"
    | "productId"
    | "unitCost"
    | "minOrderQuantity"
    | "leadTimeDays"
    | "currency"
    | "supplierSku",
    string
  >
>;

export function validateLinkDraft(draft: SupplierLinkDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.supplierId) errors.supplierId = "Choose a supplier.";
  if (!draft.productId) errors.productId = "Choose a product.";
  if (draft.unitCost.trim()) {
    const cost = Number(draft.unitCost);
    if (!Number.isFinite(cost) || cost < 0 || cost > 9_999_999_999.99)
      errors.unitCost = "Enter a cost of 0 or more.";
  }
  const moq = Number(draft.minOrderQuantity || "1");
  if (!Number.isInteger(moq) || moq < 1 || moq > 1_000_000)
    errors.minOrderQuantity = "Minimum order must be a whole number from 1.";
  if (draft.leadTimeDays.trim()) {
    const days = Number(draft.leadTimeDays);
    if (!Number.isInteger(days) || days < 0 || days > 365)
      errors.leadTimeDays = "Lead time must be 0 to 365 days.";
  }
  if (!/^[A-Za-z]{3}$/.test(draft.currency.trim())) errors.currency = "Use a 3-letter currency.";
  if (draft.supplierSku.trim().length > 120) errors.supplierSku = "Supplier code is too long.";
  return errors;
}

/** Turn a valid draft into the row the database stores. */
export function draftToRow(draft: SupplierLinkDraft) {
  const cost = draft.unitCost.trim() ? Math.round(Number(draft.unitCost) * 100) / 100 : null;
  return {
    supplier_id: draft.supplierId,
    product_id: draft.productId,
    variant_id: draft.variantId,
    supplier_sku: draft.supplierSku.trim() || null,
    supplier_product_name: draft.supplierProductName.trim() || null,
    unit_cost: cost,
    currency: draft.currency.trim().toUpperCase(),
    min_order_quantity: Number(draft.minOrderQuantity || "1"),
    lead_time_days: draft.leadTimeDays.trim() ? Number(draft.leadTimeDays) : null,
    is_preferred: draft.isActive && draft.isPreferred,
    is_active: draft.isActive,
    notes: draft.notes.trim() || null,
  };
}

export function linkToDraft(link: SupplierProductLink): SupplierLinkDraft {
  return {
    id: link.id,
    supplierId: link.supplierId,
    productId: link.productId,
    variantId: link.variantId,
    supplierSku: link.supplierSku ?? "",
    supplierProductName: link.supplierProductName ?? "",
    unitCost: link.unitCost === null ? "" : link.unitCost.toFixed(2),
    currency: link.currency,
    minOrderQuantity: String(link.minOrderQuantity),
    leadTimeDays: link.leadTimeDays === null ? "" : String(link.leadTimeDays),
    isPreferred: link.isPreferred,
    isActive: link.isActive,
    notes: link.notes ?? "",
  };
}

export function blankLinkDraft(
  target: Partial<MappingTarget> & { supplierId?: string } = {},
): SupplierLinkDraft {
  return {
    supplierId: target.supplierId ?? "",
    productId: target.productId ?? "",
    variantId: target.variantId ?? null,
    supplierSku: "",
    supplierProductName: "",
    unitCost: "",
    currency: "USD",
    minOrderQuantity: "1",
    leadTimeDays: "",
    isPreferred: false,
    isActive: true,
    notes: "",
  };
}

/** Map a database row (snake_case) to the app shape. */
export function rowToLink(row: Record<string, unknown>): SupplierProductLink {
  const num = (value: unknown) =>
    value === null || value === undefined || value === "" ? null : Number(value);
  return {
    id: String(row.id),
    supplierId: String(row.supplier_id),
    productId: String(row.product_id),
    variantId: row.variant_id ? String(row.variant_id) : null,
    supplierSku: (row.supplier_sku as string | null) ?? null,
    supplierProductName: (row.supplier_product_name as string | null) ?? null,
    unitCost: num(row.unit_cost),
    currency: String(row.currency ?? "USD"),
    minOrderQuantity: Number(row.min_order_quantity ?? 1),
    leadTimeDays: num(row.lead_time_days),
    isPreferred: Boolean(row.is_preferred),
    isActive: row.is_active !== false,
    notes: (row.notes as string | null) ?? null,
    updatedAt: String(row.updated_at ?? ""),
  };
}

/** Plain-language message for database errors the user can act on. */
export function mappingErrorMessage(message: string) {
  if (message.includes("store_supplier_products_unique_link") || message.includes("duplicate key"))
    return "This supplier is already linked to that product. Edit the existing link instead.";
  if (message.includes("store_supplier_products_one_preferred"))
    return "Another supplier was made preferred at the same time. Refresh and try again.";
  if (message.includes("variant_not_in_product"))
    return "That variant belongs to another product. Pick the product again.";
  if (message.includes("mapping_target_immutable"))
    return "A link's supplier and product can't change. Remove it and add a new one.";
  if (message.includes("dashboard_staff_required") || message.includes("row-level security"))
    return "Your dashboard session can't change supplier links. Sign in again.";
  return message;
}

export type PrefillableLine = { id: string; expectedQuantity: string; unitCost: string };
/** Values this feature wrote into a line, so a later change can replace them but never a typed value. */
export type LineAutofill = { unitCost: string | null; expectedQuantity: string | null };

/**
 * Fill a purchase-order line from the supplier link. A value the user typed is
 * kept; a value this feature filled earlier is replaced (or cleared when the
 * new product has no link), so switching product or supplier stays correct.
 */
export function applyLinePrefill<T extends PrefillableLine>(
  line: T,
  prefill: PurchaseLinePrefill | null,
  previous: LineAutofill | undefined,
): { line: T; autofill: LineAutofill } {
  const costIsOurs =
    isBlankCost(line.unitCost) ||
    (previous?.unitCost != null && line.unitCost === previous.unitCost);
  const qtyIsOurs =
    line.expectedQuantity.trim() === "1" ||
    !line.expectedQuantity.trim() ||
    (previous?.expectedQuantity != null && line.expectedQuantity === previous.expectedQuantity);
  let unitCost = line.unitCost;
  let expectedQuantity = line.expectedQuantity;
  const autofill: LineAutofill = { unitCost: null, expectedQuantity: null };
  if (costIsOurs) {
    if (prefill?.unitCost) {
      unitCost = prefill.unitCost;
      autofill.unitCost = prefill.unitCost;
    } else if (previous?.unitCost != null && line.unitCost === previous.unitCost) {
      unitCost = "0";
    }
  }
  if (qtyIsOurs) {
    if (prefill?.expectedQuantity) {
      expectedQuantity = prefill.expectedQuantity;
      autofill.expectedQuantity = prefill.expectedQuantity;
    } else if (
      previous?.expectedQuantity != null &&
      line.expectedQuantity === previous.expectedQuantity
    ) {
      expectedQuantity = "1";
    }
  }
  if (unitCost === line.unitCost && expectedQuantity === line.expectedQuantity)
    return { line, autofill };
  return { line: { ...line, unitCost, expectedQuantity }, autofill };
}

export type PurchaseOption = { key: string; productId: string; variantId: string | null };

/**
 * Purchase-order options this supplier is linked to: exact variant links, and
 * whole-product links when the product has a single purchasable option.
 * Preferred links come first.
 */
export function optionsLinkedToSupplier<O extends PurchaseOption>(
  links: SupplierProductLink[],
  supplierId: string,
  options: O[],
): O[] {
  const result: O[] = [];
  const seen = new Set<string>();
  const supplierLinks = links
    .filter((link) => link.supplierId === supplierId && link.isActive)
    .sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred));
  for (const link of supplierLinks) {
    const matches = options.filter((option) => option.productId === link.productId);
    const picked = link.variantId
      ? matches.filter((option) => option.variantId === link.variantId)
      : matches.length === 1
        ? matches
        : [];
    for (const option of picked) {
      if (seen.has(option.key)) continue;
      seen.add(option.key);
      result.push(option);
    }
  }
  return result;
}
