/** Only validated RGB colors may reach CSS or the public CMS. */
export function normalizeBrandColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim())
    ? value.trim().toLowerCase()
    : null;
}

type RGB = [number, number, number];

function rgb(hex: string): RGB {
  return [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)) as RGB;
}

function hex(color: RGB): string {
  return "#" + color.map((channel) => channel.toString(16).padStart(2, "0")).join("");
}

function luminance(color: RGB): number {
  const linear = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
}

function contrast(a: RGB, b: RGB): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function accessibleColor(color: RGB, background: RGB, target: RGB): RGB {
  for (let step = 0; step <= 100; step++) {
    const mixed = color.map((channel, index) =>
      Math.round(channel + (target[index]! - channel) * (step / 100)),
    ) as RGB;
    if (contrast(mixed, background) >= 4.5) return mixed;
  }
  return target;
}

export function brandPalette(value: unknown) {
  const normalized = normalizeBrandColor(value);
  if (!normalized) return null;
  const color = rgb(normalized);
  const black: RGB = [0, 0, 0];
  const white: RGB = [255, 255, 255];
  const light = accessibleColor(color, [245, 245, 245], black);
  // A black or grey brand would only be lightened to a flat mid grey on dark
  // surfaces, which reads as a disabled button. Neutral brands use white there.
  const neutral = Math.max(...color) - Math.min(...color) < 16;
  const dark = neutral ? white : accessibleColor(color, [55, 55, 55], white);
  const text = (background: RGB) =>
    contrast(background, white) >= contrast(background, black) ? "#ffffff" : "#000000";
  return { light: hex(light), dark: hex(dark), lightText: text(light), darkText: text(dark) };
}
