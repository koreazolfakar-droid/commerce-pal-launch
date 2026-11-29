// Deploy only in an isolated, non-root scanner worker with current ClamAV signatures.
// Never place the service role key in client-side builds. No file names, content,
// RPC error bodies or customer identifiers are logged.
import { spawn } from "node:child_process";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_BASE64 = Math.ceil(MAX_BYTES / 3) * 4;
const SCAN_TIMEOUT_MS = 60_000;
const allowedMime = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf", "audio/webm", "audio/ogg", "audio/mp4"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export function scanBytes(bytes) {
  return new Promise((resolve, reject) => {
    const child = spawn("clamscan", ["--no-summary", "--stdout", "--official-db-only=yes",
      "--fail-if-cvd-older-than=2", "--max-filesize=5M", "--max-scansize=20M",
      "--alert-exceeds-max=yes", "--alert-encrypted=yes", "-"], {
      shell: false, stdio: ["pipe", "ignore", "ignore"],
      env: { PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C", HOME: "/tmp" }
    });
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("Scan timed out")); }, SCAN_TIMEOUT_MS);
    child.on("error", () => { clearTimeout(timeout); reject(new Error("Scanner unavailable")); });
    child.stdin.on("error", () => { child.kill("SIGKILL"); clearTimeout(timeout); reject(new Error("Scanner input failed")); });
    child.on("close", (code, signal) => {
      clearTimeout(timeout);
      if (signal || (code !== 0 && code !== 1)) reject(new Error("Scanner failed"));
      else resolve(code === 0);
    });
    child.stdin.end(bytes);
  });
}

export async function processBatch(rpc, scan = scanBytes) {
  const clean = await scan(Buffer.from("Space Call scanner health check"));
  if (!clean) throw new Error("Scanner health check failed");
  const rows = await rpc("list_pending_support_media", {});
  if (!Array.isArray(rows) || rows.length > 10) throw new Error("Invalid scan queue");
  for (const row of rows) {
    if (!row || !uuid.test(row.id)) throw new Error("Invalid queue ID");
    const item = await rpc("scan_support_media_item", { p_id: row.id });
    if (item === null) continue;
    if (!item || !allowedMime.has(item.mime) || typeof item.base64 !== "string" || item.base64.length > MAX_BASE64 + 100000) throw new Error("Invalid scan payload");
    const encoded = item.base64.replace(/\s/g, "");
    if (encoded.length > MAX_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("Invalid encoded payload");
    const bytes = Buffer.from(encoded, "base64");
    if (!bytes.length || bytes.length > MAX_BYTES || bytes.toString("base64") !== encoded) throw new Error("Invalid attachment size");
    const approved = await scan(bytes);
    if (typeof approved !== "boolean") throw new Error("Invalid scan result");
    await rpc("finish_support_media_scan", { p_id: row.id, p_clean: approved });
    // Refresh health only after completed scanner work, never on a failed verdict transport.
    await rpc("support_media_scanner_heartbeat", {});
  }
  await rpc("prune_pending_support_media", {});
  await rpc("support_media_scanner_heartbeat", {});
}

async function main() {
  const base = new URL(process.env.SUPABASE_URL || "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (base.protocol !== "https:" || !base.hostname.endsWith(".supabase.co") || base.username || base.password || base.port || !secret) throw new Error("Invalid scanner configuration");
  const rpc = async (name, args) => {
    const response = await fetch(new URL("/rest/v1/rpc/" + name, base), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { apikey: secret, Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      body: JSON.stringify(args)
    });
    if (!response.ok) throw new Error("Scanner RPC failed");
    const value = await response.text();
    if (value.length > MAX_BASE64 + 200000) throw new Error("Scanner response too large");
    return value ? JSON.parse(value) : null;
  };
  while (true) {
    try { await processBatch(rpc); console.info("Support scanner cycle completed"); }
    catch { console.error("Support scanner cycle failed; uploads remain unapproved"); }
    await delay(15_000);
  }
}
if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  main().catch(() => { console.error("Support scanner startup failed"); process.exitCode = 1; });
}
