/**
 * The image editor's decisions, free of React and of the canvas so they can be
 * tested directly: where the picture sits in its frame, which pixels belong to
 * a plain background, how colours change, and undo.
 *
 * The preview and the saved file both read `layout`, so they cannot disagree.
 */

export type Size = { width: number; height: number };
export type Bounds = { left: number; top: number; right: number; bottom: number };
export type Rgb = [number, number, number];
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

export type EditState = {
  fit: "contain" | "cover";
  zoom: number;
  /** Offset of the picture's centre from the frame's centre, in % of the frame. */
  x: number;
  y: number;
  /** Empty margin on each side, in % of the frame. */
  padding: number;
  /** Clockwise quarter turns, 0 to 3. */
  quarter: number;
  /** Extra angle in degrees, for a picture that was taken slightly tilted. */
  straighten: number;
  flipX: boolean;
  flipY: boolean;
  removeBackground: boolean;
  /** How far a colour may be from the background and still count as background. */
  tolerance: number;
  /** Also clear background colour that is closed in, such as inside letters. */
  clearGaps: boolean;
  /** Colour behind the picture, or null to leave it transparent. */
  fill: string | null;
  /** -100 to 100, 0 is unchanged. */
  brightness: number;
  contrast: number;
  saturation: number;
};

export const NEUTRAL_EDIT: Readonly<EditState> = {
  fit: "contain",
  zoom: 1,
  x: 0,
  y: 0,
  padding: 0,
  quarter: 0,
  straighten: 0,
  flipX: false,
  flipY: false,
  removeBackground: false,
  tolerance: 36,
  clearGaps: false,
  fill: null,
  brightness: 0,
  contrast: 0,
  saturation: 0,
};

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 5;
export const STRAIGHTEN_MAX = 30;

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/**
 * The output frame a transparent logo should be cropped to: the visible
 * artwork's box plus `pad` pixels of air on every side, never larger than the
 * full frame. A wide wordmark fitted into a square frame otherwise keeps
 * ~37% empty height, so raising the editor zoom or the storefront scale can
 * never make the visible letters larger — the padding is baked into the file.
 * Returns the full frame when the artwork fills it or nothing is visible.
 */
export function trimmedLogoFrame(
  frame: Size,
  bounds: Bounds,
  pad = 24,
): { x: number; y: number; width: number; height: number } {
  const left = Math.max(0, Math.floor(bounds.left) - pad);
  const top = Math.max(0, Math.floor(bounds.top) - pad);
  const right = Math.min(frame.width, Math.ceil(bounds.right) + pad);
  const bottom = Math.min(frame.height, Math.ceil(bounds.bottom) + pad);
  const width = right - left;
  const height = bottom - top;
  // Degenerate bounds (nothing visible found) keep the whole frame rather
  // than producing a near-empty image.
  if (
    width <= 2 * pad ||
    height <= 2 * pad ||
    (width >= frame.width && height >= frame.height)
  ) {
    return { x: 0, y: 0, width: frame.width, height: frame.height };
  }
  return { x: left, y: top, width, height };
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const angleOf = (state: EditState) => state.quarter * 90 + state.straighten;

function turn(x: number, y: number, degrees: number) {
  const cos = Math.cos(radians(degrees));
  const sin = Math.sin(radians(degrees));
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** Size of the upright box around a box turned by `degrees`. */
function turnedSize({ width, height }: Size, degrees: number): Size {
  const cos = Math.abs(Math.cos(radians(degrees)));
  const sin = Math.abs(Math.sin(radians(degrees)));
  return { width: width * cos + height * sin, height: width * sin + height * cos };
}

/* ---------------------------------------------------------------- geometry */

/** Scale at 100% zoom. */
function baseScale(state: EditState, image: Size, frame: Size) {
  const margin = 1 - (state.padding / 100) * 2;
  const inner = { width: frame.width * margin, height: frame.height * margin };
  if (state.fit === "cover") {
    // Seen from the picture, the frame is what is turned; cover that.
    const needed = turnedSize(inner, angleOf(state));
    return Math.max(needed.width / image.width, needed.height / image.height);
  }
  // Straightening must not shrink the picture, so only quarter turns count.
  const sideways = state.quarter % 2 === 1;
  return Math.min(
    inner.width / (sideways ? image.height : image.width),
    inner.height / (sideways ? image.width : image.height),
  );
}

/** Where the picture is drawn, in frame pixels. Mirror first, then turn by `angle`. */
export function layout(state: EditState, image: Size, frame: Size) {
  const scale = baseScale(state, image, frame) * state.zoom;
  return {
    scale,
    width: image.width * scale,
    height: image.height * scale,
    centerX: frame.width / 2 + (state.x / 100) * frame.width,
    centerY: frame.height / 2 + (state.y / 100) * frame.height,
    angle: angleOf(state),
  };
}

/**
 * Keeps the picture where it belongs: a picture that fills its frame never
 * uncovers a corner, and any other picture never leaves the frame completely.
 */
export function clampOffset(
  state: EditState,
  image: Size,
  frame: Size,
  fillsFrame: boolean,
): EditState {
  const box = layout(state, image, frame);
  const dx = (state.x / 100) * frame.width;
  const dy = (state.y / 100) * frame.height;
  let next: { x: number; y: number };
  if (fillsFrame) {
    const needed = turnedSize(frame, box.angle);
    const slackX = Math.max(0, (box.width - needed.width) / 2);
    const slackY = Math.max(0, (box.height - needed.height) / 2);
    const local = turn(dx, dy, -box.angle);
    next = turn(clamp(local.x, -slackX, slackX), clamp(local.y, -slackY, slackY), box.angle);
  } else {
    const outer = turnedSize(box, box.angle);
    const limitX = outer.width / 2 + frame.width * 0.4;
    const limitY = outer.height / 2 + frame.height * 0.4;
    next = { x: clamp(dx, -limitX, limitX), y: clamp(dy, -limitY, limitY) };
  }
  return { ...state, x: (next.x / frame.width) * 100, y: (next.y / frame.height) * 100 };
}

/** Moves the picture so the visible subject sits in the middle, at the current zoom. */
export function centreSubject(
  state: EditState,
  image: Size,
  frame: Size,
  bounds: Bounds,
): EditState {
  const { scale, angle } = layout(state, image, frame);
  const centre = turn(
    ((bounds.left + bounds.right) / 2 - image.width / 2) * scale * (state.flipX ? -1 : 1),
    ((bounds.top + bounds.bottom) / 2 - image.height / 2) * scale * (state.flipY ? -1 : 1),
    angle,
  );
  return {
    ...state,
    x: (-centre.x / frame.width) * 100,
    y: (-centre.y / frame.height) * 100,
  };
}

/** Sizes and centres the visible subject, keeping the current turn and mirror. */
export function autoArrange(
  state: EditState,
  image: Size,
  frame: Size,
  bounds: Bounds,
  fillsFrame = false,
): EditState {
  const subject = {
    width: Math.max(1, bounds.right - bounds.left),
    height: Math.max(1, bounds.bottom - bounds.top),
  };
  const wanted = baseScale(state, subject, frame) / baseScale(state, image, frame);
  const zoom = clamp(wanted, fillsFrame ? 1 : ZOOM_MIN, ZOOM_MAX);
  const centred = centreSubject({ ...state, zoom }, image, frame, bounds);
  return clampOffset(centred, image, frame, fillsFrame);
}

/**
 * Turns the view around the frame's centre. The frame itself may change with a
 * quarter turn (a free-size picture swaps its sides), hence `frameFor`.
 */
export function rotate(
  state: EditState,
  image: Size,
  frameFor: (quarter: number) => Size,
  to: { quarter?: number; straighten?: number },
): EditState {
  const quarter = to.quarter ?? state.quarter;
  const straighten = clamp(to.straighten ?? state.straighten, -STRAIGHTEN_MAX, STRAIGHTEN_MAX);
  const from = frameFor(state.quarter);
  const next = { ...state, quarter: ((quarter % 4) + 4) % 4, straighten };
  const frame = frameFor(next.quarter);
  const ratio = baseScale(next, image, frame) / baseScale(state, image, from);
  const offset = turn(
    (state.x / 100) * from.width * ratio,
    (state.y / 100) * from.height * ratio,
    (quarter - state.quarter) * 90 + straighten - state.straighten,
  );
  return { ...next, x: (offset.x / frame.width) * 100, y: (offset.y / frame.height) * 100 };
}

/** Mirrors what is on screen left to right ("x") or top to bottom ("y"). */
export function mirror(state: EditState, axis: "x" | "y"): EditState {
  // A mirrored turn is a turn the other way. `0 - n` avoids a stray -0.
  const turned = {
    ...state,
    quarter: (4 - state.quarter) % 4,
    straighten: 0 - state.straighten,
  };
  return axis === "x"
    ? { ...turned, flipX: !state.flipX, x: 0 - state.x }
    : { ...turned, flipY: !state.flipY, y: 0 - state.y };
}

/** Zooms around `point` (in % from the frame's centre), so it stays put. */
export function zoomAt(
  state: EditState,
  zoom: number,
  point: { x: number; y: number },
  min = ZOOM_MIN,
): EditState {
  const next = clamp(zoom, min, ZOOM_MAX);
  const ratio = next / state.zoom;
  return {
    ...state,
    zoom: next,
    x: point.x - (point.x - state.x) * ratio,
    y: point.y - (point.y - state.y) * ratio,
  };
}

/** Changes the zoom, fit or padding while the middle of the view stays the middle. */
export function resize(
  state: EditState,
  patch: Partial<Pick<EditState, "zoom" | "fit" | "padding">>,
  image: Size,
  frame: Size,
): EditState {
  const next = { ...state, ...patch };
  const ratio = layout(next, image, frame).scale / layout(state, image, frame).scale;
  return { ...next, x: state.x * ratio, y: state.y * ratio };
}

/** Pulls `value` onto the closest target within `threshold`. */
export function snap(value: number, targets: number[], threshold: number) {
  for (const target of targets) {
    if (Math.abs(value - target) <= threshold) return { value: target, snapped: true };
  }
  return { value, snapped: false };
}

/* -------------------------------------------------------------- background */

export type FlatBackground =
  { kind: "flat"; color: Rgb } | { kind: "transparent" } | { kind: "mixed" };

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
}

/** Reads the picture's border to tell what kind of background it has. */
export function flatBackground({ data, width, height }: Pixels): FlatBackground {
  const border: number[] = [];
  for (let x = 0; x < width; x += 1) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) border.push(y * width, y * width + width - 1);

  const opaque = border.filter((index) => data[index * 4 + 3] >= 96);
  if (opaque.length < border.length / 2) return { kind: "transparent" };

  const color = [0, 1, 2].map((channel) =>
    median(opaque.map((index) => data[index * 4 + channel])),
  ) as Rgb;
  const close = opaque.filter((index) => {
    const at = index * 4;
    return Math.hypot(data[at] - color[0], data[at + 1] - color[1], data[at + 2] - color[2]) <= 32;
  });
  // The subject may touch an edge, so not every border pixel has to match.
  return close.length >= border.length * 0.6 ? { kind: "flat", color } : { kind: "mixed" };
}

/** The box around everything that is not plain background. */
export function contentBounds(pixels: Pixels): Bounds {
  const { data, width, height } = pixels;
  const whole = { left: 0, top: 0, right: width, bottom: height };
  const background = flatBackground(pixels);
  if (background.kind === "mixed") return whole;

  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  let found = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (data[at + 3] <= 28) continue;
      if (background.kind === "flat") {
        const [r, g, b] = background.color;
        if (Math.hypot(data[at] - r, data[at + 1] - g, data[at + 2] - b) <= 34) continue;
      }
      found += 1;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  return found < Math.max(20, width * height * 0.002) ? whole : { left, top, right, bottom };
}

/**
 * Makes a plain background transparent, in place. It floods inwards from the
 * edges, so the same colour inside the subject stays unless `clearGaps` is on.
 */
export function removeFlatBackground(
  { data, width, height }: Pixels,
  [red, green, blue]: Rgb,
  tolerance: number,
  clearGaps: boolean,
) {
  const count = width * height;
  const limit = tolerance * tolerance;
  const distance = (index: number) => {
    const at = index * 4;
    const r = data[at] - red;
    const g = data[at + 1] - green;
    const b = data[at + 2] - blue;
    return r * r + g * g + b * b;
  };
  // Transparent pixels are a boundary: a white mark on a transparent picture
  // must not be reached.
  const matches = (index: number) => data[index * 4 + 3] >= 240 && distance(index) <= limit;

  // 0 untouched, 1 queued or removed, 2 and 3 the first and second ring around it.
  const mark = new Uint8Array(count);
  const queue = new Int32Array(count);
  let tail = 0;
  const add = (index: number) => {
    if (mark[index] || !matches(index)) return;
    mark[index] = 1;
    queue[tail++] = index;
  };
  const flood = (from: number) => {
    for (let head = from; head < tail; head += 1) {
      const index = queue[head];
      const x = index % width;
      if (x > 0) add(index - 1);
      if (x + 1 < width) add(index + 1);
      if (index >= width) add(index - width);
      if (index + width < count) add(index + width);
    }
  };

  for (let x = 0; x < width; x += 1) {
    add(x);
    add((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    add(y * width);
    add(y * width + width - 1);
  }
  flood(0);

  if (clearGaps) {
    // Skip specks: a few matching pixels are a highlight, not a gap.
    const smallest = Math.max(12, count * 0.00001);
    for (let index = 0; index < count; index += 1) {
      if (mark[index] || !matches(index)) continue;
      const from = tail;
      add(index);
      flood(from);
      if (tail - from < smallest) {
        // Keep them marked as visited (4) so they are not walked again.
        for (let at = from; at < tail; at += 1) mark[queue[at]] = 4;
        tail = from;
      }
    }
  }
  if (!tail) return;

  // The soft edge of the subject is a mix of subject and background. Work out
  // how much of each, keep the subject's colour and make the rest transparent.
  const ring: number[] = [];
  const surround = (index: number, reach: number, visit: (neighbour: number) => void) => {
    const x = index % width;
    const y = Math.floor(index / width);
    for (let ny = Math.max(0, y - reach); ny <= Math.min(height - 1, y + reach); ny += 1)
      for (let nx = Math.max(0, x - reach); nx <= Math.min(width - 1, x + reach); nx += 1)
        visit(ny * width + nx);
  };
  for (let at = 0; at < tail; at += 1)
    surround(queue[at], 1, (index) => {
      if (mark[index]) return;
      mark[index] = 2;
      ring.push(index);
    });
  for (let at = 0, first = ring.length; at < first; at += 1)
    surround(ring[at], 1, (index) => {
      if (mark[index]) return;
      mark[index] = 3;
      ring.push(index);
    });

  const updates: Array<[index: number, r: number, g: number, b: number, a: number]> = [];
  for (const index of ring) {
    if (distance(index) <= limit) continue;
    let subject = index;
    let furthest = distance(index);
    surround(index, 3, (neighbour) => {
      if (mark[neighbour] === 1) return;
      const far = distance(neighbour);
      if (far > furthest) {
        furthest = far;
        subject = neighbour;
      }
    });
    if (subject === index) continue;
    const at = index * 4;
    const from = subject * 4;
    const share =
      ((data[at] - red) * (data[from] - red) +
        (data[at + 1] - green) * (data[from + 1] - green) +
        (data[at + 2] - blue) * (data[from + 2] - blue)) /
      furthest;
    if (share >= 0.95) continue;
    const cover = clamp(share, 0.02, 1);
    const clean = (value: number, base: number) => base + (value - base) / cover;
    updates.push([
      at,
      clean(data[at], red),
      clean(data[at + 1], green),
      clean(data[at + 2], blue),
      data[at + 3] * cover,
    ]);
  }
  for (const [at, r, g, b, a] of updates) {
    data[at] = r;
    data[at + 1] = g;
    data[at + 2] = b;
    data[at + 3] = a;
  }
  for (let at = 0; at < tail; at += 1) data[queue[at] * 4 + 3] = 0;
}

/* ----------------------------------------------------------------- colours */

type Colors = Pick<EditState, "brightness" | "contrast" | "saturation">;

export function hasColorChange({ brightness, contrast, saturation }: Colors) {
  return Boolean(brightness || contrast || saturation);
}

/** The CSS filter for the preview. `adjustColors` is the same maths on pixels. */
export function colorFilter(colors: Colors) {
  if (!hasColorChange(colors)) return "none";
  const factor = (value: number) => 1 + value / 100;
  return `brightness(${factor(colors.brightness)}) contrast(${factor(colors.contrast)}) saturate(${factor(colors.saturation)})`;
}

/** Used for the saved file because Safari's canvas has no `filter`. */
export function adjustColors(data: Uint8ClampedArray, colors: Colors) {
  if (!hasColorChange(colors)) return;
  const bright = 1 + colors.brightness / 100;
  const contrast = 1 + colors.contrast / 100;
  const s = 1 + colors.saturation / 100;
  const tone = new Float32Array(256);
  for (let value = 0; value < 256; value += 1) {
    const lit = clamp(value * bright, 0, 255);
    tone[value] = clamp((lit - 127.5) * contrast + 127.5, 0, 255);
  }
  for (let at = 0; at < data.length; at += 4) {
    if (!data[at + 3]) continue;
    const r = tone[data[at]];
    const g = tone[data[at + 1]];
    const b = tone[data[at + 2]];
    const grey = 0.213 * r + 0.715 * g + 0.072 * b;
    data[at] = grey + (r - grey) * s;
    data[at + 1] = grey + (g - grey) * s;
    data[at + 2] = grey + (b - grey) * s;
  }
}

/* -------------------------------------------------------------------- undo */

export type EditHistory = {
  past: EditState[];
  present: EditState;
  future: EditState[];
  /** The gesture that made `present`; more of the same gesture is one step. */
  tag: string | null;
};

const HISTORY_LIMIT = 100;

export function sameEdit(a: EditState, b: EditState) {
  return (Object.keys(a) as Array<keyof EditState>).every((key) => a[key] === b[key]);
}

export function startHistory(present: EditState): EditHistory {
  return { past: [], present, future: [], tag: null };
}

export function change(history: EditHistory, next: EditState, tag: string): EditHistory {
  if (sameEdit(history.present, next)) return history;
  if (history.tag === tag) return { ...history, present: next, future: [] };
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    tag,
  };
}

export function undo(history: EditHistory): EditHistory {
  const previous = history.past.at(-1);
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    tag: null,
  };
}

export function redo(history: EditHistory): EditHistory {
  const [next, ...future] = history.future;
  if (!next) return history;
  return { past: [...history.past, history.present], present: next, future, tag: null };
}
