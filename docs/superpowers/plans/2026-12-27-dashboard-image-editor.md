# Dashboard Image Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the shared dashboard image editor easy on a phone and add rotate, background, colour, undo and compare tools.

**Architecture:** All decisions (geometry, pixels, history) live in one pure module with unit tests. A thin canvas module loads, processes and exports. The dialog previews with CSS transforms computed by the same geometry the export uses.

**Tech Stack:** React, Tailwind, canvas 2D, node:test, Playwright.

**Spec:** docs/superpowers/specs/2026-12-27-dashboard-image-editor-design.md

## Global Constraints

- `useSmartImageEditor()` keeps `editFile`, `editUrl`, `dialog`, `isEditing` and its options.
- `PRESET_SIZE` values unchanged; button names "Save adjustment" and "Use this crop" unchanged.
- Hero, section-banner and ad-card presets always fill the frame.
- No new dependency; no `ctx.filter`.
- Every visible string goes through `t()` and has Arabic text.

## Review Focus

- A picture whose background is not flat: removal must refuse, not eat the subject.
- A picture that is already transparent: nothing to remove, said plainly.
- A white logo detail that does not touch the edge: must survive removal.
- Straightened or rotated banner: no empty corner in the saved file.
- Zoom above 100%: preview keeps the picture's proportions.

---

### Task 1: Pure module `src/dashboard/lib/imageEditor.ts`

**Test:** `e2e/dashboard-image-editor-logic.test.mjs` (imports the module directly)

**Produces:**
- `EditState { fit, zoom, x, y, padding, quarter, straighten, flipX, flipY, removeBackground, tolerance, clearGaps, fill, brightness, contrast, saturation }`
- `layout(state, image, frame) -> { width, height, centerX, centerY, angle, scale }` in frame pixels
- `clampOffset(state, image, frame, fillsFrame)`, `autoArrange(state, image, frame, bounds)`
- `rotate(state, image, frameFor, { quarter, straighten })`, `mirror(state, "x" | "y")`, `zoomAt(state, zoom, point)`, `snap(value, targets, threshold)`
- `contentBounds(pixels)`, `flatBackground(pixels) -> { kind: "flat" | "transparent" | "mixed", color }`, `removeFlatBackground(pixels, color, tolerance, clearGaps)`, `adjustColors(data, state)`, `colorFilter(state)`
- `startHistory`, `change(history, next, tag, now)`, `undo`, `redo`

- [ ] Write tests for each function and the first four Review Focus lines; run, see them fail; implement; pass; commit.

### Task 2: Canvas module and the new dialog

**Files:** create `src/dashboard/lib/imageEditorCanvas.ts`, `src/dashboard/components/image-editor/{ImageStage,EditorTools}.tsx`; rewrite `src/dashboard/components/SmartImageEditor.tsx`; add strings to `uiTranslations.ts`; pass translated titles.

**Test:** `e2e/dashboard-image-editor-browser.mjs` (real dashboard, mocked backend), wired into `dashboard-workflows.yml`; update `e2e/dashboard-smart-image-editor.test.mjs`.

- [ ] Browser test first: picture and Save visible without scrolling at 320–1440px; preview keeps proportions above 100%; drag, pinch, undo, redo, rotate, remove background, colours, compare, save; saved pixels match the preview; Arabic has no English strings.
- [ ] Implement until it passes; commit.

### Task 3: Verify and show

- [ ] typecheck, lint, unit suite, build, browser suites that open the editor; before/after pictures; commit and push.
