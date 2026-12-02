import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("Android storefront colors stay in sync with the web theme", () => {
  execFileSync(process.execPath, ["scripts/generate-android-storefront-colors.mjs", "--check"]);
});
