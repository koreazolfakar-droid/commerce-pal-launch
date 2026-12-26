import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("product page hides reviews while the feedback database functions are unreleased", async () => {
  const source = await readFile(new URL("../src/components/product/ProductFeedback.tsx", import.meta.url), "utf8");
  assert.match(source, /const FEEDBACK_NOT_RELEASED = "PGRST202";/);
  assert.match(source, /if \(error\?\.code === FEEDBACK_NOT_RELEASED\) \{\s*rememberStorefrontFeedbackUnreleased\(\);\s*return null;\s*\}/);
  // The missing-function check runs before the generic error, so customers never see the error block for it.
  assert.ok(
    source.indexOf("FEEDBACK_NOT_RELEASED) {") < source.indexOf('throw new Error("Feedback unavailable")'),
  );
  assert.match(source, /if \(data === null \|\| isStorefrontFeedbackKnownUnreleased\(\)\) return null;\s*return \(/);
  // Real outages still show the retry block.
  assert.match(source, /Feedback is temporarily unavailable\./);
});
