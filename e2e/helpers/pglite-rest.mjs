// Answers the dashboard's table reads and RPC calls from a PGlite database, with
// the caller's role, so a page is tested against the real migrations. It covers
// plain columns and the simple filters these pages use, not all of PostgREST.
import { as, one } from "./receiving-db.mjs";

const NAME = /^[a-z_][a-z0-9_]*$/;
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;

function condition(column, filter) {
  if (!NAME.test(column)) throw new Error(`column ${column}`);
  const negate = filter.startsWith("not.");
  const [, op, value] = (negate ? filter.slice(4) : filter).match(/^(\w+)\.([\s\S]*)$/) ?? [];
  const list = () =>
    value
      .slice(1, -1)
      .split(",")
      .map((item) => literal(item.replace(/^"|"$/g, "")))
      .join(",");
  const sql = {
    eq: () => `${column} = ${literal(value)}`,
    neq: () => `${column} <> ${literal(value)}`,
    is: () => `${column} is ${value === "null" ? "null" : value === "true"}`,
    in: () => `${column} in (${list()})`,
  }[op]?.();
  if (!sql) throw new Error(`filter ${filter}`);
  return negate ? `not (${sql})` : sql;
}

/** Routes every table and function that exists in the database; the rest keep their fixtures. */
export async function serveFromDatabase(context, db, currentUser) {
  const tables = new Set(
    (await db.query("select tablename n from pg_tables where schemaname='public'")).rows.map(
      (r) => r.n,
    ),
  );
  const functions = new Map(
    (
      await db.query(
        "select proname n, bool_or(proretset) s from pg_proc where pronamespace='public'::regnamespace group by 1",
      )
    ).rows.map((r) => [r.n, r.s]),
  );
  let turn = Promise.resolve();
  const run = (work) => {
    const next = turn.then(() => as(db, currentUser(), work));
    turn = next.catch(() => {});
    return next;
  };

  await context.route(
    (url) => {
      const [, rpc, name] = url.pathname.match(/\/rest\/v1\/(rpc\/)?(\w+)$/) ?? [];
      return rpc
        ? functions.has(name)
        : tables.has(name) && !/[()]/.test(url.searchParams.get("select") ?? "");
    },
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const name = url.pathname.split("/").pop();
      try {
        if (url.pathname.includes("/rpc/")) {
          const args = Object.entries(request.postDataJSON() ?? {});
          const call = `public.${name}(${args.map(([key], i) => `${key} => $${i + 1}`).join(", ")})`;
          const text = functions.get(name)
            ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]') v from ${call} t`
            : `select to_jsonb(${call}) v`;
          const value = await run(
            async () =>
              (
                await one(
                  db,
                  text,
                  args.map(([, v]) => v),
                )
              ).v,
          );
          return await route.fulfill({ json: value ?? null });
        }
        const p = url.searchParams;
        const where = [...p]
          .filter(([key]) => !["select", "order", "limit", "offset"].includes(key))
          .map(([key, value]) => condition(key, value));
        const order = (p.get("order") ?? "")
          .split(",")
          .filter(Boolean)
          .map((part) => {
            const [column, direction] = part.split(".");
            return `${column} ${direction === "desc" ? "desc" : "asc"}`;
          });
        const rows = await run(
          async () =>
            (
              await one(
                db,
                `select coalesce(jsonb_agg(to_jsonb(t)), '[]') v from (
        select ${p.get("select") || "*"} from public.${name}
        ${where.length ? `where ${where.join(" and ")}` : ""}
        ${order.length ? `order by ${order.join(", ")}` : ""}
        limit ${Number(p.get("limit") ?? 1000)} offset ${Number(p.get("offset") ?? 0)}) t`,
              )
            ).v,
        );
        const single = request.headers().accept?.includes("vnd.pgrst.object");
        if (single && !rows.length)
          return await route.fulfill({
            status: 406,
            json: {
              code: "PGRST116",
              message: "no rows",
              details: "The result contains 0 rows",
              hint: null,
            },
          });
        return await route.fulfill({
          json: single ? rows[0] : rows,
          headers: { "content-range": `0-${Math.max(0, rows.length - 1)}/${rows.length}` },
        });
      } catch (error) {
        return route.fulfill({
          status: 400,
          json: { message: error.message, code: error.code ?? "P0001", details: null, hint: null },
        });
      }
    },
  );
}
