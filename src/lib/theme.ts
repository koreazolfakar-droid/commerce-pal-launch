/**
 * Theme tokens live in src/styles.css (`:root` for light, `.dark` for dark).
 * This module only owns *which* class is applied, and persistence of the choice.
 */
export type Theme = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "space-cell:theme";

/**
 * Browser chrome colour (mobile address bar / PWA title bar) per appearance.
 * Matches `--background` in src/styles.css (light `:root`, dark "Deep Space Night").
 */
export const THEME_CHROME_COLORS = { light: "#fbfcfc", dark: "#0e121d" } as const;

function syncThemeColorMeta(resolved: "light" | "dark") {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = THEME_CHROME_COLORS[resolved];
}

/** Resolves the effective appearance for a stored preference. */
export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme !== "system") return theme;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function readStoredTheme(): Theme {
  if (typeof window === "undefined") return "system";
  const value = window.localStorage.getItem(THEME_STORAGE_KEY);
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

/** Toggles the `dark` class and keeps native UI (scrollbars, form controls) in sync. */
export function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const resolved = resolveTheme(theme);
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
  root.dataset["theme"] = theme;
  syncThemeColorMeta(resolved);
}

/**
 * Runs before hydration so the first paint already matches the stored choice —
 * this is what prevents a light flash and a theme-related hydration mismatch.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var k="${THEME_STORAGE_KEY}";var s=localStorage.getItem(k);var t=(s==="light"||s==="dark"||s==="system")?s:"system";var d=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";r.dataset.theme=t;var m=document.querySelector('meta[name="theme-color"]');if(!m){m=document.createElement("meta");m.name="theme-color";document.head.appendChild(m);}m.content=d?"${THEME_CHROME_COLORS.dark}":"${THEME_CHROME_COLORS.light}";}catch(e){}})();`;
