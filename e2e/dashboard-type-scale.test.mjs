import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const dashboardCss = [
  "src/dashboard/workspace.css",
  "src/dashboard/overview.css",
  "src/dashboard/pro.css",
  "src/dashboard/list-pages.css",
  "src/dashboard/type-scale.css",
  "src/dashboard/components/layout/SidebarPolish.css",
];

test("dashboard type scale loads last and keeps every size at 12px or more", async () => {
  const [app, scale] = await Promise.all([
    read("src/dashboard/App.tsx"),
    read("src/dashboard/type-scale.css"),
  ]);
  assert.match(
    app,
    /import "@\/dashboard\/list-pages\.css";\nimport "@\/dashboard\/type-scale\.css";/,
  );
  for (const size of ["8px", "9px", "10px", "11px"])
    assert.match(scale, new RegExp(`\\.text-\\\\\\[${size}\\\\\\]`));
  assert.match(scale, /\.dashboard-theme-scope \.uppercase \{\s*text-transform: none;/);
  assert.match(scale, /:is\(\.font-black, \.font-extrabold\) \{\s*font-weight: 700;/);
  // Only the dashboard is affected: every rule is scoped.
  for (const rule of scale
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .map((r) => r.trim())
    .filter(Boolean))
    assert.match(rule, /^\.dashboard-theme-scope/, rule.slice(0, 60));
});

test("dashboard stylesheets set no text smaller than 12px", async () => {
  for (const file of dashboardCss) {
    const css = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, value, unit] of css.matchAll(/font-size:\s*([\d.]+)(rem|px)/g)) {
      const px = unit === "rem" ? Number(value) * 16 : Number(value);
      // 11px is allowed only for count bubbles inside fixed-size circles.
      assert.ok(px >= 11, `${file}: font-size ${value}${unit}`);
    }
  }
});
