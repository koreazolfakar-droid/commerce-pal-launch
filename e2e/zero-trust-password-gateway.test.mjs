import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
async function load(path) {
  const source = await read(path);
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import("data:text/javascript," + encodeURIComponent(js));
}
const { parsePwnedPasswordRange: parse } = await load("supabase/functions/_shared/pwnedPasswordRange.ts");
const { readBoundedText, RequestBodyTooLargeError } = await load("supabase/functions/_shared/requestBody.ts");
const target = "A".repeat(35);
const other = "B".repeat(35);

test("HIBP accepts real matches, clean results, and padded zero-count rows", () => {
  assert.equal(parse(target + ":123\r\n" + other + ":0\r\n", target), 123);
  assert.equal(parse(other + ":7\n", target), 0);
  assert.equal(parse(target + ":0\n" + other + ":7", target), 0);
});
test("HIBP fails closed on corrupt, empty, duplicate, and unsafe counts", () => {
  for (const body of ["", "<html>error</html>", target + ":0", target + ":4junk",
    target + ":9007199254740992", target + ":1\n" + target + ":0",
    target + ":1\nbad", target + ":-1", target + ":1\n\n" + other + ":2"]) {
    assert.throws(() => parse(body, target), /invalid_hibp_response/);
  }
  assert.throws(() => parse(other + ":1", "bad"), /invalid_hibp_suffix/);
});
test("external response stream is bounded before parsing", async () => {
  assert.equal(await readBoundedText(new Response("abc"), 3), "abc");
  await assert.rejects(readBoundedText(new Response("abcd"), 3), RequestBodyTooLargeError);
});
test("password mutation checks live staff session before and after HIBP", async () => {
  const source = await read("supabase/functions/dashboard-update-password/index.ts");
  const first = source.indexOf('const { data: ready, error: sessionError }');
  const screening = source.indexOf("await isPasswordCompromised(password)");
  const second = source.indexOf('const { data: stillReady, error: recheckError }');
  const mutation = source.indexOf("await admin.auth.admin.updateUserById(user.id");
  assert.ok(first >= 0 && first < screening && screening < second && second < mutation);
  assert.match(source, /if \(ready !== true\) return json/);
  assert.match(source, /if \(stillReady !== true\) return json/);
  assert.match(source, /readBoundedText\(response, 1024 \* 1024\)/);
  assert.match(source, /parsePwnedPasswordRange\(body, suffix\)/);
});
