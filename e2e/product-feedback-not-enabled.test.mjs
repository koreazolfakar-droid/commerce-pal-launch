import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  FEEDBACK_NOT_RELEASED_CODE,
  isFeedbackNotReleasedError,
  isStorefrontFeedbackKnownUnreleased,
  rememberStorefrontFeedbackUnreleased,
  resetStorefrontFeedbackReleaseCache,
} from "../src/lib/productFeedbackRelease.ts";

const [page, storefront, routes] = await Promise.all([
  readFile(new URL("../src/dashboard/pages/ProductFeedbackPage.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/components/product/ProductFeedback.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/dashboard/config/routes.tsx", import.meta.url), "utf8"),
]);

test("only PostgREST 'function not found' counts as not released", () => {
  assert.equal(FEEDBACK_NOT_RELEASED_CODE, "PGRST202");
  assert.equal(isFeedbackNotReleasedError({ code: "PGRST202" }), true);
  for (const error of [null, undefined, {}, { code: "42501" }, { code: "PGRST301" }, { code: "P0001" }, { code: null }]) {
    assert.equal(isFeedbackNotReleasedError(error), false);
  }
});

test("storefront remembers 'not released' for the rest of the page session", () => {
  resetStorefrontFeedbackReleaseCache();
  assert.equal(isStorefrontFeedbackKnownUnreleased(), false);
  rememberStorefrontFeedbackUnreleased();
  assert.equal(isStorefrontFeedbackKnownUnreleased(), true);
  resetStorefrontFeedbackReleaseCache();
  assert.equal(isStorefrontFeedbackKnownUnreleased(), false);
});

test("dashboard Reviews page shows a neutral 'not switched on yet' state for PGRST202, in English and Arabic", () => {
  const queryFn = page.slice(page.indexOf("queryFn: async"), page.indexOf("retry: false"));
  assert.match(queryFn, /Promise<FeedbackRow\[\] \| null>/);
  assert.match(queryFn, /if \(isFeedbackNotReleasedError\(error\)\) return null;\s*if \(error\) throw new Error\("Feedback unavailable"\);/);
  // the not-released branch is rendered before the error branch
  const notReleased = page.indexOf("query.data === null ?");
  assert.ok(notReleased > 0 && notReleased < page.indexOf("query.isError ?"));
  assert.match(page, /Reviews & Q&A aren't switched on yet/);
  assert.match(page, /المراجعات والأسئلة غير مفعّلة بعد/);
  assert.match(page, /\{ar \? "تحقق مجدداً" : "Check again"\}/);
  // real outages keep the error + retry state
  assert.match(page, /Couldn't load feedback/);
  assert.match(page, /\{ar \? "إعادة المحاولة" : "Retry"\}/);
  // moderation and the list keep working once the functions are installed
  assert.match(page, /"list_product_feedback_admin"/);
  assert.match(page, /"moderate_product_feedback"/);
  assert.match(page, /const rows = Array\.isArray\(query\.data\) \? query\.data : \[\];/);
});

test("the Reviews route and nav item are kept, so the page works as soon as the draft SQL is installed", () => {
  assert.match(routes, /\/dashboard\/reviews/);
});

test("storefront skips the feedback request once it is known to be unreleased", () => {
  const queryFn = storefront.slice(storefront.indexOf("queryFn: async"), storefront.indexOf("retry: false"));
  assert.ok(queryFn.indexOf("if (isStorefrontFeedbackKnownUnreleased()) return null;") >= 0);
  assert.ok(
    queryFn.indexOf("if (isStorefrontFeedbackKnownUnreleased()) return null;") < queryFn.indexOf('rpc("read_product_feedback"'),
  );
  assert.match(queryFn, /rememberStorefrontFeedbackUnreleased\(\);\s*return null;/);
});
