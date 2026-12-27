// The image editor's decisions: geometry, background removal, colours, undo.
import assert from "node:assert/strict";
import test from "node:test";
import {
  adjustColors,
  autoArrange,
  change,
  clampOffset,
  colorFilter,
  contentBounds,
  flatBackground,
  layout,
  mirror,
  NEUTRAL_EDIT,
  redo,
  removeFlatBackground,
  resize,
  rotate,
  snap,
  startHistory,
  undo,
  zoomAt,
} from "../src/dashboard/lib/imageEditor.ts";

const near = (actual, expected, message, by = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= by, `${message ?? ""} ${actual} ≈ ${expected}`);
const edit = (patch = {}) => ({ ...NEUTRAL_EDIT, ...patch });
const square = { width: 1200, height: 1200 };
const wide = { width: 1600, height: 800 };

/** A picture described by a function from x, y to [r, g, b, a?]. */
function picture(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a = 255] = paint(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  return { data, width, height };
}
const pixel = ({ data, width }, x, y) => [
  ...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4),
];
const WHITE = [255, 255, 255];
const BLUE = [20, 60, 180];
const inside = (x, y, l, t, r, b) => x >= l && x < r && y >= t && y < b;

/** Is every corner of the frame covered by the drawn picture? */
function coversFrame(state, image, frame) {
  const box = layout(state, image, frame);
  const a = (-box.angle * Math.PI) / 180;
  return [
    [0, 0],
    [frame.width, 0],
    [0, frame.height],
    [frame.width, frame.height],
  ].every(([px, py]) => {
    const dx = px - box.centerX;
    const dy = py - box.centerY;
    const lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= box.width / 2 + 0.5 && Math.abs(ly) <= box.height / 2 + 0.5;
  });
}

test("fit shows the whole picture, fill covers the frame, and proportions never change", () => {
  const fit = layout(edit({ fit: "contain" }), wide, square);
  assert.deepEqual([fit.width, fit.height], [1200, 600]);
  const fill = layout(edit({ fit: "cover" }), wide, square);
  assert.deepEqual([fill.width, fill.height], [2400, 1200]);
  const zoomed = layout(edit({ zoom: 2.4, padding: 10 }), wide, square);
  near(zoomed.width / zoomed.height, 2, "aspect ratio");
});

test("a quarter turn fits the picture by its turned size", () => {
  const box = layout(edit({ fit: "contain", quarter: 1 }), wide, square);
  assert.deepEqual([box.width, box.height, box.angle], [1200, 600, 90]);
  const banner = layout(edit({ fit: "contain", quarter: 1 }), wide, { width: 1000, height: 400 });
  near(banner.width, 400, "the long side now runs down the frame");
});

test("a picture that must fill its frame leaves no empty corner at any angle or position", () => {
  const frame = { width: 2400, height: 320 };
  const photo = { width: 1500, height: 1500 };
  for (const quarter of [0, 1, 2, 3])
    for (const straighten of [-30, -7, 0, 12.5, 30])
      for (const zoom of [1, 1.7])
        for (const [x, y] of [
          [0, 0],
          [90, 400],
          [-90, 400],
          [60, -900],
        ]) {
          const state = clampOffset(
            edit({ fit: "cover", quarter, straighten, zoom, x, y }),
            photo,
            frame,
            true,
          );
          assert.ok(coversFrame(state, photo, frame), JSON.stringify(state));
        }
});

test("a tall photo in a wide banner can still be moved to its very top", () => {
  const frame = { width: 2400, height: 320 };
  const photo = { width: 1500, height: 1500 };
  const state = clampOffset(edit({ fit: "cover", y: 9999 }), photo, frame, true);
  const box = layout(state, photo, frame);
  near(box.centerY - box.height / 2, 0, "top edge");
});

test("a free picture cannot be dragged completely out of sight", () => {
  const state = clampOffset(edit({ x: 900, y: -900 }), wide, square, false);
  const box = layout(state, wide, square);
  assert.ok(box.centerX - box.width / 2 < square.width * 0.95);
  assert.ok(box.centerY + box.height / 2 > square.height * 0.05);
});

test("auto arrange centres the subject and respects the padding, also when turned or mirrored", () => {
  const image = { width: 1600, height: 1000 };
  const bounds = { left: 300, top: 300, right: 700, bottom: 600 };
  for (const patch of [{}, { quarter: 1 }, { quarter: 3, flipX: true }, { flipY: true }]) {
    const state = autoArrange(edit({ padding: 10, ...patch }), image, square, bounds);
    const box = layout(state, image, square);
    // Follow the subject's centre through the same mirror, turn and scale.
    const a = (box.angle * Math.PI) / 180;
    const sx = (500 - 800) * box.scale * (state.flipX ? -1 : 1);
    const sy = (450 - 500) * box.scale * (state.flipY ? -1 : 1);
    near(
      box.centerX + sx * Math.cos(a) - sy * Math.sin(a),
      600,
      `centre x ${JSON.stringify(patch)}`,
      0.5,
    );
    near(
      box.centerY + sx * Math.sin(a) + sy * Math.cos(a),
      600,
      `centre y ${JSON.stringify(patch)}`,
      0.5,
    );
    near(400 * box.scale, 960, "the subject's long side fills the padded frame", 0.5);
  }
});

test("rotating turns the view around the frame's centre and four turns change nothing", () => {
  const frameFor = () => square;
  const start = edit({ zoom: 1.5, x: 20, y: -5 });
  const once = rotate(start, wide, frameFor, { quarter: 1 });
  near(once.x, 5);
  near(once.y, 20);
  let state = start;
  for (let i = 0; i < 4; i += 1)
    state = rotate(state, wide, frameFor, { quarter: state.quarter + 1 });
  near(state.x, start.x);
  near(state.y, start.y);
  assert.equal(state.quarter, 0);
  assert.equal(rotate(start, wide, frameFor, { quarter: -1 }).quarter, 3);
  assert.equal(
    rotate(start, wide, frameFor, { straighten: 80 }).straighten,
    30,
    "straighten stays in range",
  );
});

test("mirroring flips what is on screen, even after a turn, and undoes itself", () => {
  const start = edit({ quarter: 1, straighten: 6, x: 12, y: 4 });
  const flipped = mirror(start, "x");
  assert.deepEqual(
    [flipped.quarter, flipped.straighten, flipped.x, flipped.y, flipped.flipX],
    [3, -6, -12, 4, true],
  );
  assert.deepEqual(mirror(flipped, "x"), start);
  assert.deepEqual(mirror(mirror(start, "y"), "y"), start);
});

test("zooming keeps the point under the fingers in place", () => {
  const start = edit({ zoom: 1, x: 10, y: 0 });
  const point = { x: 30, y: -10 };
  const next = zoomAt(start, 2, point);
  assert.equal(next.zoom, 2);
  // The point's distance to the picture's centre doubles with the zoom.
  near(point.x - next.x, 2 * (point.x - start.x));
  near(point.y - next.y, 2 * (point.y - start.y));
  assert.equal(zoomAt(start, 99, point).zoom, 5);
  assert.equal(zoomAt(start, 0.01, point).zoom, 0.5);
  assert.equal(
    zoomAt(start, 0.01, point, 1).zoom,
    1,
    "a filling picture never shrinks below its frame",
  );
});

test("changing the size or the fit keeps what is in the middle in the middle", () => {
  // The point of the picture that sits in the frame's centre, in picture pixels.
  const middle = (state) => {
    const box = layout(state, wide, square);
    return [(600 - box.centerX) / box.scale, (600 - box.centerY) / box.scale];
  };
  const start = edit({ zoom: 1.4, x: 12, y: -7 });
  for (const patch of [{ zoom: 3 }, { fit: "cover" }, { padding: 20 }]) {
    const next = resize(start, patch, wide, square);
    near(middle(next)[0], middle(start)[0], JSON.stringify(patch));
    near(middle(next)[1], middle(start)[1], JSON.stringify(patch));
  }
});

test("dragging snaps to a nearby centre and to nothing else", () => {
  assert.deepEqual(snap(0.8, [0, 12], 1.5), { value: 0, snapped: true });
  assert.deepEqual(snap(11.2, [0, 12], 1.5), { value: 12, snapped: true });
  assert.deepEqual(snap(5, [0, 12], 1.5), { value: 5, snapped: false });
});

test("a plain background is recognised, also with noise and a subject touching an edge", () => {
  const noisy = picture(80, 60, (x, y) =>
    inside(x, y, 0, 20, 40, 40) ? BLUE : [250 + ((x * 7 + y) % 5), 251, 249 + (y % 4)],
  );
  const found = flatBackground(noisy);
  assert.equal(found.kind, "flat");
  assert.ok(found.color.every((value) => value >= 248));
  const green = flatBackground(
    picture(60, 60, (x, y) => (inside(x, y, 20, 20, 40, 40) ? BLUE : [30, 160, 70])),
  );
  assert.deepEqual(green, { kind: "flat", color: [30, 160, 70] });
});

test("a photographic background is refused and a transparent one is reported", () => {
  const photo = picture(80, 80, (x, y) => [(x * 3) % 256, (y * 3) % 256, ((x + y) * 5) % 256]);
  assert.equal(flatBackground(photo).kind, "mixed");
  const cutout = picture(60, 60, (x, y) => (inside(x, y, 20, 20, 40, 40) ? BLUE : [0, 0, 0, 0]));
  assert.equal(flatBackground(cutout).kind, "transparent");
});

test("removing the background keeps enclosed white unless gaps are cleared too", () => {
  const ring = () =>
    picture(60, 60, (x, y) =>
      inside(x, y, 10, 10, 50, 50) && !inside(x, y, 25, 25, 35, 35) ? BLUE : WHITE,
    );
  const kept = ring();
  removeFlatBackground(kept, WHITE, 36, false);
  assert.equal(pixel(kept, 2, 2)[3], 0, "outside is transparent");
  assert.deepEqual(pixel(kept, 15, 15), [...BLUE, 255], "the subject is untouched");
  assert.deepEqual(pixel(kept, 30, 30), [...WHITE, 255], "the white inside stays");
  const cleared = ring();
  removeFlatBackground(cleared, WHITE, 36, true);
  assert.equal(pixel(cleared, 30, 30)[3], 0, "the gap is cleared on request");
  assert.deepEqual(pixel(cleared, 15, 15), [...BLUE, 255]);
});

test("small gaps such as the inside of an e are cleared, stray specks are not", () => {
  const letter = picture(1000, 1000, (x, y) =>
    inside(x, y, 100, 100, 900, 900) && !inside(x, y, 300, 300, 306, 306) && !inside(x, y, 500, 500, 502, 502)
      ? BLUE
      : WHITE,
  );
  removeFlatBackground(letter, WHITE, 36, true);
  assert.equal(pixel(letter, 303, 303)[3], 0, "36 pixels are a gap");
  assert.equal(pixel(letter, 500, 500)[3], 255, "4 pixels are a highlight");
});

test("any single colour can be removed, and strength decides how much goes with it", () => {
  const make = () =>
    picture(60, 60, (x, y) =>
      inside(x, y, 20, 20, 40, 40)
        ? [200, 30, 40]
        : inside(x, y, 0, 0, 60, 10)
          ? [60, 180, 100]
          : [30, 160, 70],
    );
  const gentle = make();
  removeFlatBackground(gentle, [30, 160, 70], 20, false);
  assert.equal(pixel(gentle, 5, 50)[3], 0);
  assert.equal(pixel(gentle, 5, 4)[3], 255, "the lighter strip stays");
  const strong = make();
  removeFlatBackground(strong, [30, 160, 70], 80, false);
  assert.equal(pixel(strong, 5, 4)[3], 0, "the lighter strip goes");
  assert.deepEqual(pixel(strong, 30, 30), [200, 30, 40, 255]);
});

test("the soft edge loses the background's tint instead of leaving a pale halo", () => {
  const half = BLUE.map((value) => Math.round((value + 255) / 2));
  const soft = picture(60, 60, (x, y) =>
    inside(x, y, 21, 21, 39, 39) ? BLUE : inside(x, y, 20, 20, 40, 40) ? half : WHITE,
  );
  removeFlatBackground(soft, WHITE, 36, false);
  const [r, g, b, a] = pixel(soft, 20, 30);
  near(a, 128, "half covered", 12);
  near(r, BLUE[0], "red", 12);
  near(g, BLUE[1], "green", 12);
  near(b, BLUE[2], "blue", 12);
  assert.deepEqual(pixel(soft, 25, 30), [...BLUE, 255]);
});

test("pixels that are already transparent stop the removal", () => {
  const badge = picture(60, 60, (x, y) => (inside(x, y, 20, 20, 40, 40) ? WHITE : [0, 0, 0, 0]));
  removeFlatBackground(badge, WHITE, 36, false);
  assert.deepEqual(pixel(badge, 30, 30), [...WHITE, 255], "a white mark on transparent stays");
});

test("the subject's bounds ignore a plain background", () => {
  const image = picture(100, 80, (x, y) => (inside(x, y, 30, 20, 70, 50) ? BLUE : WHITE));
  assert.deepEqual(contentBounds(image), { left: 30, top: 20, right: 70, bottom: 50 });
  const blank = picture(100, 80, () => WHITE);
  assert.deepEqual(contentBounds(blank), { left: 0, top: 0, right: 100, bottom: 80 });
});

test("colour changes follow the CSS filter formulas the preview uses", () => {
  assert.equal(colorFilter(edit()), "none");
  assert.equal(
    colorFilter(edit({ brightness: 20, contrast: -10, saturation: 50 })),
    "brightness(1.2) contrast(0.9) saturate(1.5)",
  );
  const run = (rgba, patch) => {
    const data = new Uint8ClampedArray(rgba);
    adjustColors(data, edit(patch));
    return [...data];
  };
  assert.deepEqual(run([100, 100, 100, 200], { brightness: 20 }), [120, 120, 120, 200]);
  assert.deepEqual(run([228, 28, 128, 255], { contrast: -50 }), [178, 78, 128, 255]);
  const grey = run([200, 50, 50, 255], { saturation: -100 });
  assert.ok(grey[0] === grey[1] && grey[1] === grey[2], "no saturation is grey");
});

test("undo and redo step through edits, and one gesture is one step", () => {
  let history = startHistory(edit());
  history = change(history, edit({ x: 1 }), "drag-1");
  history = change(history, edit({ x: 9 }), "drag-1");
  history = change(history, edit({ x: 9, zoom: 2 }), "zoom");
  assert.equal(history.present.zoom, 2);
  history = undo(history);
  assert.deepEqual(history.present, edit({ x: 9 }), "the whole drag stays one step");
  history = undo(history);
  assert.deepEqual(history.present, edit());
  assert.equal(undo(history), history, "nothing left to undo");
  history = redo(history);
  assert.equal(history.present.x, 9);
  history = change(history, edit({ x: 3 }), "drag-2");
  assert.equal(redo(history), history, "a new edit drops the undone ones");
});

test("an edit that changes nothing adds no step, and undo separates equal tags", () => {
  const start = startHistory(edit());
  assert.equal(change(start, edit(), "zoom"), start);
  let history = change(start, edit({ zoom: 2 }), "zoom");
  history = undo(history);
  history = change(history, edit({ zoom: 3 }), "zoom");
  assert.deepEqual(undo(history).present, edit(), "the step after an undo can itself be undone");
});
