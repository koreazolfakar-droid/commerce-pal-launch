/**
 * Shared handling for the persisted brand logo display controls
 * (`logo_scale`, `logo_offset_x`, `logo_offset_y` on `cms_brands`).
 *
 * One implementation for the dashboard data layer, the storefront directory
 * merge and the `BrandLogo` renderer, so a value means the same thing — and
 * is clamped the same way — everywhere it is read. Non-finite input (null,
 * undefined, NaN from a stale cache payload) falls back to the neutral
 * default instead of propagating NaN into a CSS transform, which would
 * silently hide the logo.
 */

export const LOGO_SCALE_MIN = 0.5;
export const LOGO_SCALE_MAX = 2.5;
export const LOGO_OFFSET_MIN = -50;
export const LOGO_OFFSET_MAX = 50;

export const LOGO_SCALE_DEFAULT = 1;
export const LOGO_OFFSET_DEFAULT = 0;

function finiteOr(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Clamps a stored scale to the range the database check constraint allows. */
export function clampLogoScale(value: unknown): number {
  return Math.min(
    LOGO_SCALE_MAX,
    Math.max(LOGO_SCALE_MIN, finiteOr(value ?? LOGO_SCALE_DEFAULT, LOGO_SCALE_DEFAULT)),
  );
}

/** Clamps a stored horizontal/vertical offset (percent) to ±50. */
export function clampLogoOffset(value: unknown): number {
  return Math.min(
    LOGO_OFFSET_MAX,
    Math.max(LOGO_OFFSET_MIN, finiteOr(value ?? LOGO_OFFSET_DEFAULT, LOGO_OFFSET_DEFAULT)),
  );
}

export type BrandLogoDisplay = {
  logoScale: number;
  logoOffsetX: number;
  logoOffsetY: number;
};

/** Normalizes the three display controls from any partial/stale source row. */
export function brandLogoDisplay(source: {
  logoScale?: unknown;
  logoOffsetX?: unknown;
  logoOffsetY?: unknown;
  logo_scale?: unknown;
  logo_offset_x?: unknown;
  logo_offset_y?: unknown;
}): BrandLogoDisplay {
  return {
    logoScale: clampLogoScale(source.logoScale ?? source.logo_scale),
    logoOffsetX: clampLogoOffset(source.logoOffsetX ?? source.logo_offset_x),
    logoOffsetY: clampLogoOffset(source.logoOffsetY ?? source.logo_offset_y),
  };
}
