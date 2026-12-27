# Dashboard image editor: simpler screen, more tools (design)

Status: approved by the owner on 2026-12-27, with plain-background removal only.

## Intent

The owner prepares logos, product photos and banners from a phone and finds
the current editor hard to use. Goal: a picture can be made ready on a phone,
quickly, without another app.

What makes it hard today:

- on a phone the picture scrolls out of view when the controls are used;
- four sliders (zoom, horizontal, vertical, padding) all move or size the image;
- no pinch, no undo; "Reset" throws everything away;
- background removal exists only for brand logos, outside the editor, white only;
- **bug:** above 100% width the preview is squashed (`max-width: 100%` wins over
  `max-w-none`), so the preview does not match the saved file.

## What it does

- The picture stays on screen; one tool is open at a time below it (beside it
  on a computer): Size, Rotate, Background, Colours. Products add "In store".
- Opens auto-arranged as today. Same button re-runs it ("Auto arrange").
- One finger moves, two fingers zoom, wheel zooms on a computer, arrow keys and
  +/- work on the focused picture. Guides snap to the centre.
- Undo and redo. One drag or one slider pull is one step. Reset is undoable.
- Rotate by 90°, mirror both ways, straighten ±30°.
- Remove a white or single-colour background, with strength, optional clearing
  of enclosed gaps (inside letters), and a fill colour: none, white, the
  picture's own background colour, or any colour. If the background is not a
  single colour the tool says so and does not touch the picture.
- Brightness, contrast, saturation.
- Before / after button.
- Horizontal, vertical and padding stay as numbers under "Fine tuning".

## Rules

- Hero, section banner and ad card pictures always fill their frame, at any
  angle or position.
- Output sizes and formats do not change. No database, storage or Edge Function
  change. No new dependency; everything runs in the browser.
- The preview matches the saved file.
- Arabic and English, light and dark, 320px and up, 44px touch targets,
  keyboard, reduced motion.
- Colour changes are computed per pixel on save: Safari has no canvas `filter`.

Non-goals: AI removal of photographic backgrounds, free-form cropping, text or
stickers, saving an edit to resume later.

## Approaches

1. **One picture, one open tool (picked).** Everything stays visible; familiar
   from phone photo apps. Costs a rewrite of the dialog's layout.
2. Keep the layout and pin the preview on top. Smaller change, but the long
   list of sliders stays and new tools make it longer.
3. An image-editor library. Fast features, but heavy, hard to fit to the
   storefront frames, Arabic and the dashboard's look.

Background removal floods inward from the picture's edges, matching the colour
found along its border, and then cleans the fringe. The other option, an AI
model, means a large download on a phone or a paid service; the owner chose not
to have it now.

## Left to the builder

Slider ranges, icons, exact wording, file layout.
