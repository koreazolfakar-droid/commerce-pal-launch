import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const drawer = readFileSync(
  new URL("../src/dashboard/components/inventory/InventoryMovementHistoryDrawer.tsx", import.meta.url),
  "utf8",
);

// Reference types the live database writes (product editor saves and the 2026-09-26 ledger
// reconciliation) get a readable label in both languages instead of the raw key.
test("ledger rows from the product editor and the reconciliation have labels", () => {
  assert.match(drawer, /product_editor: \{ ar: "[^"]+", en: "Product editor" \}/);
  assert.match(drawer, /inventory_reconciliation: \{ ar: "[^"]+", en: "Opening balance reconciliation" \}/);
  assert.match(drawer, /const extra = EXTRA_REFERENCE_NAMES\[value\];/);
});
