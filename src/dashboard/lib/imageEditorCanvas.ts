import {
  adjustColors,
  contentBounds,
  flatBackground,
  hasColorChange,
  layout,
  removeFlatBackground,
  trimmedLogoFrame,
  type Bounds,
  type EditState,
  type FlatBackground,
  type Size,
} from "@/dashboard/lib/imageEditor";

export type LoadedPicture = Size & {
  element: HTMLImageElement;
  url: string;
  bounds: Bounds;
  background: FlatBackground;
};

/** Long side of the copy used to find the subject and the background colour. */
const SAMPLE_EDGE = 420;
/** Long side of the cut-out: as wide as the widest output, light enough for a phone. */
const CUTOUT_EDGE = 2400;

function draw(image: HTMLImageElement, maxEdge: number) {
  const ratio = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Image canvas is unavailable.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, context, pixels: context.getImageData(0, 0, canvas.width, canvas.height) };
}

/** Opens a file or a store image. The caller revokes `url` when done. */
export async function loadPicture(source: File | string): Promise<LoadedPicture> {
  let blob: Blob;
  if (source instanceof File) {
    blob = source;
  } else {
    const response = await fetch(source, { mode: "cors", credentials: "omit", cache: "no-store" });
    if (!response.ok) throw new Error("Could not load this image for editing.");
    blob = await response.blob();
  }

  const url = URL.createObjectURL(blob);
  try {
    const element = new Image();
    element.decoding = "async";
    element.src = url;
    await element.decode();
    const width = element.naturalWidth;
    const height = element.naturalHeight;
    const { pixels } = draw(element, SAMPLE_EDGE);
    const found = contentBounds(pixels);
    const back = width / pixels.width;
    // Two sample pixels of air, so the scaled-down copy never trims an edge.
    return {
      element,
      url,
      width,
      height,
      background: flatBackground(pixels),
      bounds: {
        left: Math.max(0, (found.left - 2) * back),
        top: Math.max(0, (found.top - 2) * back),
        right: Math.min(width, (found.right + 2) * back),
        bottom: Math.min(height, (found.bottom + 2) * back),
      },
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("Could not open this image.");
  }
}

/** The picture without its plain background, or null when there is none to remove. */
export function cutOut(picture: LoadedPicture, tolerance: number, clearGaps: boolean) {
  if (picture.background.kind !== "flat") return null;
  const { canvas, context, pixels } = draw(picture.element, CUTOUT_EDGE);
  removeFlatBackground(pixels, picture.background.color, tolerance, clearGaps);
  context.putImageData(pixels, 0, 0);
  return canvas;
}

export async function exportPicture({
  picture,
  cutout,
  state,
  frame,
  type,
  trimToContent = false,
}: {
  picture: LoadedPicture;
  cutout: HTMLCanvasElement | null;
  state: EditState;
  frame: Size;
  type: string;
  /**
   * Crop transparent padding around the visible artwork (brand logos). The
   * editor works in a fixed square frame, so a wordmark would otherwise be
   * saved with large empty bands that shrink it everywhere it renders.
   */
  trimToContent?: boolean;
}) {
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image canvas is unavailable.");

  const box = layout(state, picture, frame);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.translate(box.centerX, box.centerY);
  context.rotate((box.angle * Math.PI) / 180);
  context.scale(state.flipX ? -1 : 1, state.flipY ? -1 : 1);
  context.drawImage(
    cutout ?? picture.element,
    -box.width / 2,
    -box.height / 2,
    box.width,
    box.height,
  );
  context.resetTransform();

  if (hasColorChange(state)) {
    const pixels = context.getImageData(0, 0, frame.width, frame.height);
    adjustColors(pixels.data, state);
    context.putImageData(pixels, 0, 0);
  }
  if (state.fill) {
    // Behind the picture, after the colour change, so the fill keeps its exact colour.
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = state.fill;
    context.fillRect(0, 0, frame.width, frame.height);
  }

  let output: HTMLCanvasElement = canvas;
  if (trimToContent && !state.fill) {
    const pixels = context.getImageData(0, 0, frame.width, frame.height);
    const crop = trimmedLogoFrame(frame, contentBounds(pixels));
    if (crop.width < frame.width || crop.height < frame.height) {
      const cropped = document.createElement("canvas");
      cropped.width = crop.width;
      cropped.height = crop.height;
      const cropContext = cropped.getContext("2d");
      if (!cropContext) throw new Error("Image canvas is unavailable.");
      cropContext.drawImage(canvas, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
      output = cropped;
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    output.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not create the edited image."))),
      type,
      0.94,
    );
  });
}
