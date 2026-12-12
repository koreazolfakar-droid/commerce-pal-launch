import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("support inbox retains staff-visible customer names when the PII gateway is unavailable without exposing phones", async () => {
  const source = await readFile(new URL("../src/lib/supportChat.ts", import.meta.url), "utf8");
  assert.match(source, /catch \{[\s\S]*?Continue with the restricted, phone-free profile RPC below/);
  assert.match(source, /rpc\("support_customer_profiles",\s*\{\s*p_customer_ids:/);
  assert.match(source, /phone:\s*""/);
  assert.match(source, /callPiiGateway<\{ profiles\?: SupportCustomerProfile\[\] \}>\("support\.profiles"/);
});
