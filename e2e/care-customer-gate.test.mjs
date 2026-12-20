// Launch gate for the Care customer portal. The *_internal customer functions
// trust the p_user_id they receive (see private.care_require_user), so the
// only safe caller is an Edge Function that verified the customer's JWT and
// passes that user's id. These guards run in `bun run test:unit`.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const functionsDir = new URL("../supabase/functions/", import.meta.url);
const customerPaths = /care_customer_\w+_internal|care_claim_repair_internal/;

function functionSources() {
  return readdirSync(functionsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
    .map((entry) => new URL(`${entry.name}/index.ts`, functionsDir))
    .filter((file) => existsSync(file))
    .map((file) => ({ name: file.pathname.split("/").at(-2), source: readFileSync(file, "utf8") }));
}

test("only the care-customer Edge Function may call the customer database paths", () => {
  for (const { name, source } of functionSources()) {
    if (name === "care-customer") continue;
    assert.doesNotMatch(source, customerPaths, `${name} must not call Care customer paths`);
  }
});

const careCustomer = new URL("care-customer/index.ts", functionsDir);

test(
  "care-customer takes the user id only from a verified JWT",
  { skip: !existsSync(careCustomer) && "care-customer is not built yet (portal phase)" },
  () => {
    const source = readFileSync(careCustomer, "utf8");
    const config = readFileSync(new URL("../supabase/config.toml", import.meta.url), "utf8");
    assert.match(
      config,
      /\[functions\.care-customer\][^[]*verify_jwt\s*=\s*true/,
      "the gateway must also reject requests without a valid JWT",
    );
    assert.match(source, /\.auth\.getUser\(/, "the user must come from auth.getUser(token)");
    const userIds = [...source.matchAll(/p_user_id\s*:\s*([^,\n}]+)/g)].map((m) => m[1].trim());
    assert.ok(userIds.length > 0, "customer paths are called with p_user_id");
    for (const value of userIds) {
      assert.equal(value, "user.id", "p_user_id must be the verified user's id");
    }
    assert.doesNotMatch(
      source,
      /\b(body|payload|input|params)\??\.(user_id|userId|customer_user_id)\b/,
      "a user id from the request must never be used",
    );
  },
);
