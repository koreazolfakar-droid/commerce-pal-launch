import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

export const stackDir = resolve(
  process.env.SPACE_CALL_TEST_STACK_DIR || join(tmpdir(), "space-call-commerce-test"),
);
export const root = fileURLToPath(new URL("../../", import.meta.url));
if (stackDir === resolve(root))
  throw new Error("Use a separate temporary directory for the test stack");
const cli = (args) =>
  execFileSync("npx", ["--yes", "supabase@2.121.0", ...args, "--workdir", stackDir], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });

if (process.argv.includes("--stop")) {
  if (existsSync(join(stackDir, "supabase/config.toml"))) cli(["stop", "--no-backup"]);
  else console.log("No local test stack was initialized; nothing to stop.");
} else {
  mkdirSync(stackDir, { recursive: true, mode: 0o700 });
  cli(["init", "--force"]);
  const configPath = join(stackDir, "supabase/config.toml");
  let config = readFileSync(configPath, "utf8");
  // Concurrent Supabase-backed workflows must not contend for the CLI's
  // default host ports (especially PostgreSQL 54322).
  const portBase = 55000 + (Number(process.env.GITHUB_RUN_ID || process.pid) % 1000) * 6;
  const setPort = (section, key, value) => {
    const lines = config.split("\n");
    let inSection = false;
    let updated = false;
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      if (line.trimStart().startsWith("[") && line.trim().endsWith("]")) {
        inSection = line.trim() === `[${section}]`;
      } else if (inSection && line.trimStart().startsWith(`${key} =`)) {
        lines[index] = `${line.slice(0, line.indexOf("=") + 1)} ${value}`;
        updated = true;
        break;
      }
    }
    if (!updated) throw new Error(`Missing Supabase [${section}].${key} setting`);
    config = lines.join("\n");
  };
  setPort("api", "port", portBase);
  setPort("db", "port", portBase + 1);
  setPort("db", "shadow_port", portBase + 2);
  setPort("studio", "port", portBase + 3);
  setPort("analytics", "port", portBase + 5);
  config = config.replace(
    "[auth.mfa.totp]\nenroll_enabled = false\nverify_enabled = false",
    "[auth.mfa.totp]\nenroll_enabled = true\nverify_enabled = true",
  );
  writeFileSync(configPath, config);
  const migrationDir = join(stackDir, "supabase/migrations");
  rmSync(migrationDir, { recursive: true, force: true });
  mkdirSync(migrationDir);
  // Production-record files (CSC-02) hold support rollouts that the commerce
  // acceptance test installs itself from docs/ to check the before/after states.
  const productionRecordOnly = new Set([
    "20261129213455_support_chat_key_rotation_v2.sql",
    "20261129213845_deny_service_role_direct_support_message_access.sql",
    "20261130182631_support_media_schema_disabled.sql",
  ]);
  const originals = readdirSync(join(root, "supabase/migrations")).filter(
    (name) => name.endsWith(".sql") && !productionRecordOnly.has(name),
  );
  const fixtures = {
    "20260914030000_test_only_cms_baseline.sql": "e2e/fixtures/legacy-cms-baseline.sql",
    "20260921111900_test_only_taxonomy.sql": "e2e/fixtures/local-canonical-categories.sql",
    // The security migration revokes this function before its repository
    // definition. Bootstrap the real, idempotent definition, never a mock.
    "20260927090000_test_specification_prerequisite.sql":
      "supabase/migrations/20260928060000_product_specifications_end_to_end.sql",
    // SEC-13: superseded files that must never reach a real database live in
    // supabase/migrations_archive/. The local stack still replays them under
    // their original names, so its order and content stay the same.
    "20260914025402_638b1b0b-44c0-4f90-82e7-68cedf08cc7a.sql":
      "supabase/migrations_archive/20260914025402_638b1b0b-44c0-4f90-82e7-68cedf08cc7a.sql",
    "20260914025419_a48f3676-ba5b-40cf-8bfe-94379bf33beb.sql":
      "supabase/migrations_archive/20260914025419_a48f3676-ba5b-40cf-8bfe-94379bf33beb.sql",
    "20260914025459_bf008291-531f-42a8-b8e8-fbe7de044a99.sql":
      "supabase/migrations_archive/20260914025459_bf008291-531f-42a8-b8e8-fbe7de044a99.sql",
    "20260914034000_security_scan_hardening.sql":
      "supabase/migrations_archive/20260914034000_security_scan_hardening.sql",
    "20260914040500_disable_admin_self_promotion.sql":
      "supabase/migrations_archive/20260914040500_disable_admin_self_promotion.sql",
    "20260923221858_69bb4a02-53a1-4a64-8c01-6446cc744c58.sql":
      "supabase/migrations_archive/20260923221858_69bb4a02-53a1-4a64-8c01-6446cc744c58.sql",
    "20260924014746_a25421de-e73a-4d12-ae05-2af37ca06c5b.sql":
      "supabase/migrations_archive/20260924014746_a25421de-e73a-4d12-ae05-2af37ca06c5b.sql",
  };
  const files = [...originals, ...Object.keys(fixtures)].sort();
  // Two historical files share a version. Use unique local versions, keeping
  // every source SQL file unchanged and in its original chronological order.
  files.forEach((name, index) => {
    const source = fixtures[name]
      ? join(root, fixtures[name])
      : join(root, "supabase/migrations", name);
    // Production applied these scripts transactionally; LOCK TABLE in the
    // ledger reconciliation needs the same boundary in a fresh CLI database.
    writeFileSync(
      join(
        migrationDir,
        `${String(index + 1).padStart(14, "0")}_${name.replace(/\.sql$/, "")}.sql`,
      ),
      `begin;\n${readFileSync(source, "utf8")}\ncommit;\n`,
    );
  });
  console.log("Starting isolated Supabase with repository migrations and TOTP enabled…");
  cli([
    "start",
    ...(process.env.SPACE_CALL_IGNORE_CONTAINER_HEALTHCHECK === "1"
      ? ["--ignore-health-check"]
      : []),
    "--exclude",
    // SPACE_CALL_STACK_WITH_STORAGE=1 keeps the real Storage API for the
    // Care attachment tests; every other suite runs without it.
    process.env.SPACE_CALL_STACK_WITH_STORAGE === "1"
      ? "imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor"
      : "storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor",
  ]);
  const status = JSON.parse(cli(["status", "--output", "json"]));
  let authReady = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      authReady = (
        await fetch(`${status.API_URL}/auth/v1/health`, { headers: { apikey: status.ANON_KEY } })
      ).ok;
    } catch {
      /* starting */
    }
    if (authReady) break;
    await pause(500);
  }
  if (!authReady) throw new Error("Local Auth API failed its real HTTP health check");
  writeFileSync(join(stackDir, "status.json"), JSON.stringify(status), {
    mode: 0o600,
  });
  console.log("Local Supabase ready. Credentials remain in the temporary test directory.");
}
