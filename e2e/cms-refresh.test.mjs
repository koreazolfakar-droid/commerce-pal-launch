import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const cms = fs.readFileSync("src/lib/cms.ts", "utf8");
const cmsQuery = fs.readFileSync("src/lib/cmsQuery.ts", "utf8");
const publicClient = fs.readFileSync("src/integrations/supabase/publicClient.ts", "utf8");
const publicCmsEdge = fs.readFileSync("supabase/functions/public-cms/index.ts", "utf8");

test("public storefront CMS reads only through the resilient public edge gateway", () => {
  assert.match(cms, /functions\/v1\/public-cms/);
  assert.match(cms, /CMS_PUBLIC_READ_TIMEOUT_MS = 4_000/);
  assert.match(cms, /AbortController/);
  assert.match(cms, /return EMPTY_CMS/);
  assert.match(cms, /normalizeCmsSnapshot/);
  assert.doesNotMatch(cms, /service_role|SUPABASE_SECRET|sb_secret_/);
  assert.doesNotMatch(cms, /localStorage|CMS_BROWSER_FALLBACK_KEY/);
  assert.match(publicClient, /export function getPublicSupabaseConfig/);
});

test("storefront CMS query refreshes safely without pinning stale dashboard content forever", () => {
  assert.match(cmsQuery, /queryKey: \["storefront", "public-cms"\]/);
  assert.match(cmsQuery, /queryFn: fetchCmsSnapshot/);
  assert.match(cmsQuery, /placeholderData: EMPTY_CMS/);
  assert.match(cmsQuery, /staleTime: 60_000/);
  assert.match(cmsQuery, /gcTime: 5 \* 60_000/);
  assert.match(cmsQuery, /retry: 1/);
  assert.doesNotMatch(cmsQuery, /dashboard-disconnected/);
  assert.doesNotMatch(cmsQuery, /Number\.POSITIVE_INFINITY/);
});


test("general CMS remains cached while authoritative current-hero reads bypass stale caches", () => {
  assert.match(publicCmsEdge, /public, max-age=30, s-maxage=60, stale-while-revalidate=300/);
  assert.match(publicCmsEdge, /private, no-store, max-age=0, must-revalidate/);
  assert.match(publicCmsEdge, /scope === "hero"/);
  assert.match(publicCmsEdge, /updated_at/);
  assert.match(publicCmsEdge, /hero_v/);
  assert.match(cms, /searchParams\.set\("request", requestId\)/);
  assert.match(cms, /"Cache-Control": "no-cache"/);
  assert.doesNotMatch(publicCmsEdge, /Cache-Control": "no-store"/);
});
