// Runs a Supabase Edge Function entry point inside Node, the same way
// e2e/security-attack-regression.test.mjs does: transpile with TypeScript,
// evaluate in a fresh VM context, and capture the handler given to Deno.serve.
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";

const read = (path) => readFile(new URL("../../" + path, import.meta.url), "utf8");
export const carePublicSource = await read("supabase/functions/care-public/index.ts");
const bodySource = await read("supabase/functions/_shared/requestBody.ts");

function evaluate(source, require, extra = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  vm.runInNewContext(
    outputText,
    {
      exports,
      require,
      Request,
      Response,
      Headers,
      FormData,
      TextEncoder,
      TextDecoder,
      URL,
      AbortSignal,
      crypto: webcrypto,
      console: { warn() {}, error() {}, log() {} },
      ...extra,
    },
    { timeout: 5000 },
  );
  return exports;
}

const bodyModule = evaluate(bodySource, () => {
  throw new Error("Unexpected dependency");
});

/**
 * @param {object} options
 * @param {(url: string, key: string) => unknown} options.createClient
 * @param {Record<string, string>} options.env
 * @param {typeof fetch} [options.fetch]
 */
export function loadHandler(source, { createClient, env, fetch: fetchImpl }) {
  let handler;
  evaluate(
    source,
    (name) => {
      if (name === "../_shared/requestBody.ts") return bodyModule;
      if (name.startsWith("npm:@supabase/supabase-js")) return { createClient };
      if (name.startsWith("jsr:")) return {};
      throw new Error("Unexpected dependency " + name);
    },
    {
      fetch:
        fetchImpl ??
        (async () => {
          throw new Error("network disabled in tests");
        }),
      Deno: {
        env: { get: (key) => env[key] },
        serve: (fn) => {
          handler = fn;
        },
      },
    },
  );
  if (!handler) throw new Error("Deno.serve was not called");
  return handler;
}

export function turnstileStub(outcome) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), form: Object.fromEntries(init.body.entries()) });
    if (outcome === "throw") throw new Error("network down");
    if (outcome === "http-error") return new Response("", { status: 500 });
    const body =
      outcome === "pass"
        ? { success: true, action: "care_submit" }
        : outcome === "wrong-action"
          ? { success: true, action: "login" }
          : { success: false, "error-codes": ["invalid-input-response"] };
    return Response.json(body);
  };
  return { fetch: fetchImpl, calls };
}

export function request(body, headers = {}) {
  return new Request("https://fixture.supabase.co/functions/v1/care-public", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
