# Space Call repository map

Use this map when locating code or deciding where a new feature belongs. Existing routes, migrations and public APIs must retain their contracts.

| Path | Responsibility |
| --- | --- |
| `src/routes/` | TanStack route definitions and loaders |
| `src/components/` | Storefront and shared UI, including support chat |
| `src/dashboard/pages/` | Dashboard page composition |
| `src/dashboard/components/` | Dashboard feature UI |
| `src/dashboard/hooks/` | Dashboard React hooks |
| `src/dashboard/lib/` | Dashboard domain logic and reusable helpers |
| `src/dashboard/data/` | Dashboard data access and mutations |
| `src/lib/` | Shared application/domain logic |
| `src/integrations/` | External integration clients and generated types |
| `src/security/`, `src/dashboard/security/` | Security-related application boundaries |
| `src/stores/` | Shared application state |
| `supabase/`, `drizzle/`, `backend/` | Database, migrations and backend |
| `android/` | Android application |
| `e2e/` | Unit, contract, browser and SSR tests |
| `scripts/` | Build, route-generation and security tooling |
| `docs/` | Architecture, release and audit documentation |

## Refactoring conventions

- Keep page components focused on composition and orchestration; extract pure calculations to domain helpers and stateful behavior to focused hooks.
- Prefer the existing feature directories over introducing competing layouts or generic utility dumping grounds.
- Use type-only imports when a helper does not need runtime dependencies.
- Keep authorization, server-only boundaries, encryption, RLS, database migrations and deployment settings unchanged during structural refactors.
- Preserve generated route and database files; regenerate using existing tooling instead of editing generated outputs manually.
- Keep changes focused and reviewable. Do not rewrite published history or delete active features.
- Add behavioral regression tests for extracted logic; run the existing checks before merging. Use `bun install --frozen-lockfile`, `bun run check`, `bun run security:scan` and relevant browser tests.

## Architecture references

- [Dashboard architecture](dashboard-architecture.md)
- [Support chat V2 rollout](support-chat-v2-rollout.md)
- [Support encryption threat model](support-e2ee-threat-model.md)
- [Hosting and rollback](cloudflare-workers-migration.md)
- [Dashboard reliability](dashboard-reliability.md)

## Incremental cleanup

Start with pure logic in large pages before extracting UI or effects. Brand search, indexing and sorting now belong to `src/dashboard/lib/brandWorkspace.ts`. Large product editor, receiving and support-chat components should be refactored independently with feature-specific regression checks; their current size alone is not evidence of a bug.

Phase 2: category search, filtering and sorting live in `src/dashboard/lib/categoryWorkspace.ts`. Category product counts are computed once per product-list change using exact category IDs. Receiving quantity parsing, currency formatting and purchase-order progress live in `src/dashboard/lib/receivingWorkspace.ts`. Regression coverage is in `e2e/dashboard-workspace-refactor.test.mjs`.

Phase 3: product editor panel/field primitives, SEO and custom specifications are isolated in `src/dashboard/components/products/`. Support thread display/date helpers, bounded archive search and outbox rendering are isolated in `src/components/support/`. The original parent components still own editor saves, drafts, queries, realtime, authorization, message sends and mutations; no new requests or storage were introduced. Keep existing source contracts and add behavioral tests for extracted archive and display helpers.

Dashboard modular migration: see [Dashboard modular architecture](dashboard-modular-architecture.md) for domain ownership and incremental migration. First batch extracts order presentation, inventory pagination and collection transformations while retaining page-level server mutations.
