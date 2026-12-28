import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const root = new URL("../src/dashboard/", import.meta.url);
const compile = (source) =>
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

function load(source, dependencies = {}) {
  const module = { exports: {} };
  new Function("require", "module", "exports", compile(source))(
    (name) => dependencies[name],
    module,
    module.exports,
  );
  return module.exports;
}

const messages = load(await readFile(new URL("messageTranslations.ts", root), "utf8"));
const shown = [];
const record = (kind) => (message) => shown.push([kind, message]);
const { localizeMessage, toast } = load(await readFile(new URL("lib/toast.ts", root), "utf8"), {
  sonner: { toast: { success: record("success"), error: record("error"), info: record("info") } },
  "@/dashboard/messageTranslations": messages,
});

test("English stays as written and unknown messages are never swallowed", () => {
  assert.equal(localizeMessage("Orders refreshed.", "en"), "Orders refreshed.");
  assert.equal(localizeMessage("Something new happened.", "ar"), "Something new happened.");
});

test("Arabic messages keep the numbers and names of the original", () => {
  assert.match(
    localizeMessage("PO PO-2026-9 submitted for approval.", "ar"),
    /PO-2026-9.*للموافقة/,
  );
  assert.match(
    localizeMessage("Receiving approved: +12 stock unit(s), 3 damaged recorded.", "ar"),
    /\+12 .*3 /,
  );
  assert.match(
    localizeMessage(
      "Approve receipt #7 for PO A-1? This will add 40 usable unit(s) to stock and record purchase movements.",
      "ar",
    ),
    /#7.*A-1.*40/,
  );
  assert.doesNotMatch(localizeMessage("Passkey added.", "ar"), /undefined|\u2068\u2069|\$/);
});

test("every pattern fills its own placeholders", () => {
  for (const [pattern, arabic] of messages.messagePatternsAr) {
    const groups = new RegExp(`${pattern.source}|`).exec("").length - 1;
    for (const [, index] of arabic.matchAll(/\$(\d)/g)) {
      assert.ok(Number(index) <= groups, `${pattern} has no group ${index}`);
    }
  }
});

test("a toast follows the dashboard language", () => {
  globalThis.document = { documentElement: { lang: "ar" } };
  try {
    toast.success("Orders refreshed.");
    toast.error("Save failed.");
  } finally {
    delete globalThis.document;
  }
  assert.deepEqual(shown, [
    ["success", messages.messageTranslationsAr["Orders refreshed."]],
    ["error", messages.messageTranslationsAr["Save failed."]],
  ]);
});

test("dashboard pages use the localized toast", async () => {
  const direct = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), directory);
      if (entry.isDirectory()) await walk(url);
      else if (/\.tsx?$/.test(entry.name)) {
        if (/import \{[^}]*\btoast\b[^}]*\} from "sonner"/.test(await readFile(url, "utf8"))) {
          direct.push(url.pathname.split("/dashboard/")[1]);
        }
      }
    }
  }
  await walk(root);
  // The wrapper itself, and the home report, whose own messages already follow the language.
  assert.deepEqual(
    direct.filter((file) => !["lib/toast.ts"].includes(file)),
    [],
  );
});
