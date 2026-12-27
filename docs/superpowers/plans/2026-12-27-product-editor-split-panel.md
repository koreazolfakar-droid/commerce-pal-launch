# Product editor split panel: implementation plan

**Spec:** `docs/superpowers/specs/2026-12-27-product-editor-split-panel-design.md`

**Global constraints:** no migration; save payload unchanged; Arabic and English for every new text; dashboard tokens only.

- [x] 1. `src/dashboard/lib/productMeasurements.ts` with `readMeasurement` and `writeCustomMeasurement` (test: `e2e/dashboard-product-split-panel.test.mjs`)
- [x] 2. `loadDashboardProductStatusCounts()` and `DashboardProduct.updatedAt` in `data/catalog.ts`
- [x] 3. `ProductReviewStrip` (strip + drawer), `ProductPublishReview` and `ProductFormMap` inside the drawer
- [x] 4. `ProductPendingGallery`, `ProductDescriptionFields`, `ProductMeasurementsRow`, one select in `ProductTypePicker`
- [x] 5. Panels in `ProductFormPage.tsx`, layout in `styles/product-form.css`
- [x] 6. Browser checks at 320 to 1920 px, Arabic, dark mode, drawer jumps, Arabic tab reveal
- [x] 7. Two separate cards after the owner's reference picture: `ProductGalleryTiles`, `ProductSaveBar`, sections folded below

**Review focus:** switching category after typing a weight; 24 custom rows already used; jump to an Arabic field while the
English tab is open; publishing with blockers; refresh with unsaved edits.
