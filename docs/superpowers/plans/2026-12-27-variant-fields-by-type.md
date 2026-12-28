# Variant fields by product type: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [x]`) syntax.

**Goal:** the variant window shows the option fields of the product's type instead of the phone's.

**Architecture:** one list per type in `src/dashboard/lib/variantOptionFields.ts` (pure functions, unit tested). The window
draws whatever the list says. Names shoppers see live in `src/lib/productOptionDisplay.ts`, which has no imports.

**Tech Stack:** React 19, TypeScript, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-variant-fields-by-type-design.md`

## Global Constraints
- No database change. Stored option names are English and match live data exactly.
- Every text the staff sees exists in Arabic and English.

## Review Focus
- A headphone with a saved RAM value: the value stays visible and is not lost on save.
- `length` and `Length` on sibling variants: one field, one stored name.
- A value of spaces only: dropped, not sent (the database rejects blank values).
- A custom option named like a field on screen: refused with a message; like a field that is not on screen: accepted.
- "Band color" beside "color" on a watch: two labels in the shop, not "Color" twice.

### Task 1: The list per type and its helpers
**Files:** Create `src/dashboard/lib/variantOptionFields.ts`; test `e2e/dashboard-variant-option-fields.test.mjs`
**Produces:** `variantOptionFields(typeId)`, `GENERAL_VARIANT_OPTION_FIELDS`, `variantTypeHasColor(typeId)`,
`variantStorageSuggestions(typeId)`, `readVariantOption(options, key)`, `writeVariantOption(options, key, value)`,
`otherVariantOptionNames(sources, shownKeys)`, `cleanVariantOptions(options)`, `variantTitleFromOptions(options, fields)`,
`variantGeneratorExample(typeId)`
- [x] Failing tests: every hardware type has the approved fields, services and unknown types return null, the Review Focus cases
- [x] Implement, run, commit

### Task 2: Names and words in the shop
**Files:** Modify `src/lib/productOptionDisplay.ts`, `src/lib/productCardOptions.ts`, `src/lib/productDetailDisplay.ts`,
`src/components/product/VariantPicker.tsx`; test `e2e/product-option-display.test.mjs`, `e2e/product-specification-experience.test.mjs`
- [x] Failing tests: Arabic names, "Band color" is not "Color", suggested words in Arabic, a matching specification row is replaced and not repeated
- [x] Implement, run, commit

### Task 3: The window
**Files:** Create `src/dashboard/components/products/VariantOptionInput.tsx`; modify `ProductVariantManager.tsx`, `ProductFormPage.tsx`;
browser check `e2e/dashboard-variant-fields-browser.mjs`
- [x] Failing browser check: headphones, laptop, phone, unknown type, saved RAM on headphones, save payload
- [x] Implement, run, commit

### Task 4: Verify
- [x] Unit suite, typecheck, lint, build, product editor browser check, before/after pictures, push
