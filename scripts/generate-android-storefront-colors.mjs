import { readFileSync, writeFileSync } from "node:fs";

const css = readFileSync("src/styles.css", "utf8");
const darkOverride = readFileSync("src/dark-black.css", "utf8");
const destination = "android/app/src/main/kotlin/store/spacecallapp/app/StorefrontColors.kt";
const mapping = {
  Background: "background", Surface: "card", SurfaceVariant: "surface", Text: "foreground",
  Muted: "muted-foreground", Primary: "primary", OnPrimary: "primary-foreground",
  Border: "border", ImageStage: "image-stage", Accent: "accent", Hero: "hero",
  Error: "destructive", OnError: "destructive-foreground",
  Success: "success", OnSuccess: "success-foreground",
};
const toHex = (l, c, h) => {
  const a = c * Math.cos(h * Math.PI / 180);
  const b = c * Math.sin(h * Math.PI / 180);
  const x = (l + .3963377774 * a + .2158037573 * b) ** 3;
  const y = (l - .1055613458 * a - .0638541728 * b) ** 3;
  const z = (l - .0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621*x-3.3077115913*y+.2309699292*z,
    -1.2684380046*x+2.6097574011*y-.3413193965*z,
    -.0041960863*x-.7034186147*y+1.7076147010*z].map(v => {
    const channel = Math.min(1, Math.max(0, v < .0031308 ? 12.92*v : 1.055*v**(1/2.4)-.055));
    return Math.round(channel * 255).toString(16).padStart(2, "0");
  }).join("");
};

let out = "// Generated from the storefront CSS by scripts/generate-android-storefront-colors.mjs.\n";
out += "package store.spacecallapp.app\n\ninternal object StorefrontColors {\n";
for (const [prefix, selector] of [["light", ":root"], ["dark", ".dark"]]) {
  const block = css.split(`${selector} {`)[1]?.split("}")[0];
  if (!block) throw new Error(`Missing CSS selector ${selector}`);
  for (const [name, token] of Object.entries(mapping)) {
    const pattern = new RegExp(`--${token}: oklch\\(([0-9.]+) ([0-9.]+) ([0-9.]+)\\)`);
    const override = selector === ".dark" ? darkOverride.split(".dark {")[1]?.split("}")[0] : null;
    const m = override?.match(pattern) ?? block.match(pattern);
    if (!m) throw new Error(`Missing or unsupported ${selector} --${token}`);
    out += `    const val ${prefix}${name} = 0xff${toHex(...m.slice(1).map(Number))}L\n`;
  }
}
out += "}\n";
if (process.argv.includes("--check")) {
  if (out !== readFileSync(destination, "utf8")) throw new Error("Android storefront colours are stale");
  console.log("Android storefront colours match the web token source.");
} else writeFileSync(destination, out);
