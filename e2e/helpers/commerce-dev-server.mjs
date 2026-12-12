import { createServer } from "vite";
import { join } from "node:path";
import { tmpdir } from "node:os";

const api = new URL(process.env.SPACE_CALL_LOCAL_API_URL);
if (api.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(api.hostname))
  throw new Error("Commerce acceptance proxy requires a local Supabase API");

// Only this isolated test server redirects the public catalog client. Production
// continues to enforce its canonical project. Use an exact source anchor and
// fail closed if the public client changes rather than silently reading production.
const localPublicUrl = "http://localhost:5173/__test-supabase";
if (process.env.VITE_SUPABASE_URL !== localPublicUrl || !process.env.VITE_SUPABASE_PUBLISHABLE_KEY)
  throw new Error("Isolated commerce frontend requires its local proxy URL and test publishable key");
const localCatalog = {
  name: "isolated-commerce-public-catalog",
  enforce: "pre",
  transform(code, id) {
    if (!id.split("?")[0].replaceAll("\\", "/").endsWith("/src/integrations/supabase/publicClient.ts")) return;
    const anchor = "if (isCanonicalSupabaseUrl(viteUrl)) {";
    if (!code.includes(anchor)) throw new Error("Public catalog test override anchor changed");
    return code.replace(anchor, 'if (viteUrl === "http://localhost:5173/__test-supabase" || isCanonicalSupabaseUrl(viteUrl)) {');
  },
};
const server = await createServer({
  plugins: [localCatalog],
  cacheDir: join(
    process.env.SPACE_CALL_TEST_STACK_DIR || join(tmpdir(), "space-call-commerce-test"),
    "vite-cache",
  ),
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      // Route the real customer-pii Edge Function handler to the isolated
      // Deno test server. Without this, supabase.functions.invoke() falls
      // through to PostgREST and produces browser-level pii_gateway_failed
      // errors even though the handler itself is running on port 8010.
      "/__test-supabase/functions/v1": {
        target: "http://127.0.0.1:8010",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/__test-supabase\/functions\/v1/, ""),
      },
      "/__test-supabase": {
        target: api.origin,
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/__test-supabase/, ""),
      },
    },
  },
});
await server.listen();
console.log("Local commerce frontend ready on port 5173.");
