# Space Call Dashboard refactoring progress

## Resume here

The plan proceeds in order. Update this file with the Git SHA, CI links, test totals, performance comparison, and deployment evidence for each phase before moving on. Keep the implementation, open pull request, and published Worker version identifiable separately.

| Phase | State | Boundary |
| --- | --- | --- |
| 1 | In progress | Reconcile previous pull requests, establish the baseline, and verify procurement PR #610 |
| 2 | Pending | Product editor, AI assist, variants, brands, and categories |
| 3 | Pending | Support inbox, conversation thread, orders, realtime, and outbox |
| 4 | Pending | Orders and inventory |
| 5 | Pending | Procurement, receiving, and suppliers |
| 6 | Pending | Homepage builder and hero banners |
| 7 | Pending | Collections and marketing |
| 8 | Pending | Customers and sales |
| 9 | Pending | Analytics and reports |
| 10 | Pending | Media and SEO |
| 11 | Pending | Settings and security |
| 12 | Pending | Dashboard shell, overview, identity, and routes |
| 13 | Pending | Shared UI, accessibility, and formatting |
| 14 | Pending | Data access, cache, query keys, errors, and mutation boundaries |
| 15 | Pending | Performance tuning based on measured bottlenecks |
| 16 | Pending | System regression and release audit |

## Phase 1 evidence

- Baseline on `main` at `3922294e7647829e1eee257570e1abbd12bf7390` includes PRs [#606](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/606), [#607](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/607), [#608](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/608), and [#609](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/609). Cloudflare production was verified on Worker version `42396df0-fb02-4488-ba0e-d7297e90fd60` from that commit.
- [PR #610](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/610) starts at `bee8d8d9`. Its prior head passed 11 checks. The two published histories were joined in local commit `2b983eb7` without conflicts. The 38 focused procurement and workspace tests passed on that combined checkout. Bun 1.4.5 installed the frozen lockfile, and `bun run security:scan` passed on both the baseline and combined checkout.
- The initial inventory covers 178 files under `src/dashboard`, including 33 pages and 26 data modules, plus 20 files under `src/components/support`. TypeScript module resolution found 733 internal import edges originating from 193 TypeScript source files in those directories. The only cycle involving those sources crossed a lazy route into `WorkspacePage`. Phase 12 owns its removal.
- The open PR inventory found 30 related path overlaps among 82 open PRs. Check [#475](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/475) before product editor work, [#569](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/569) before support, [#465](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/465) before receiving and core work, [#485](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/485) before homepage work, and [#588](https://github.com/koreazolfakar-droid/commerce-pal-launch/pull/588) before collections. All five showed merge conflicts at the start of implementation. Scope any portable fixes to failures that still reproduce on current code.
- The previous production-build log measured individual client chunks of 39.45 kB gzip for `ProductFormPage` and 28.77 kB gzip for `SupportThread`. Per-route asset totals, browser timings, and database counters require their own comparison.
- The original synchronized candidate increased the client script set from 199 to 200 chunks and added a 913-byte gzip chunk to the procurement routes. The fix keeps supplier and purchase-order draft helpers local to their lazy route chunks. The currency formatter consolidation was deferred because it caused the additional shared request. The six procurement regression tests keep their original assertions and import each helper from its new location.
- The purchase-order filter retains the clock call for each record and only constructs the date boundaries needed for the selected delivery filter. A local comparison against the original PR on 20,000 test purchase orders verified identical result arrays for all five delivery modes. Across 15 alternating measurements per mode, the median for `all` moved from 10.60 ms to 5.11 ms and the median for `today` moved from 14.84 ms to 13.12 ms. These are isolated function timings.
- The local full check passed on the baseline (1,016 tests) and the updated candidate (1,022 tests). Both builds passed the SSR smoke, and both lint runs reported 94 warnings and zero errors. The updated candidate security scan inspected 1,011 text files and the Bun audit reported no vulnerabilities among 629 packages.

### Dependency map

```mermaid
flowchart TD
  AppMount --> App
  App --> Providers[Dashboard providers and session gate]
  App --> Routes[Dashboard route registry]
  App --> Shell[Dashboard navigation and layout]
  Shell --> Navigation[Navigation metadata]
  Navigation --> Routes
  Routes -. lazy import .-> Workspace[WorkspacePage]
  Workspace --> Navigation
  Routes -. lazy import .-> Pages[Domain pages]
  Pages --> Feature[Feature components, hooks, and pure helpers]
  Pages --> Data[Dashboard data access]
  Feature --> Data
  Data --> Supabase[Supabase client and existing RPCs]
  Pages --> Support[Shared support components]
  Support --> Chat[Support services and realtime hooks]
  Chat --> Supabase
```

### Reproducing the browser baseline

Build each revision with the same Bun version and run its loopback production preview with the existing storefront fixtures. Run `node e2e/dashboard-performance-baseline.mjs /absolute/path/to/checkout http://127.0.0.1:4173 7` for each preview. Save stdout as JSON with the checkout SHA and browser version. The runner uses local browser fixtures for API calls. Compare initial paint, heading readiness, compressed JavaScript payload, API call count, layout shift, long tasks, and JS heap for the same routes and viewport. Use the isolated commerce workflow for database authorization and mutation evidence.

## Verification and release

Run the frozen Bun install, `bun run check`, security scan, relevant browser and commerce suites, and Cloudflare verification for the exact candidate. Use the isolated local commerce stack for writes. The Worker named `space-call-staging` serves production. Its branch-build record, local workerd smoke test, and an isolated hosted staging execution are distinct verification steps.

The Cloudflare API confirms a separate hosted branch deployment for PR #610's original head, `bee8d8d9`, with no reachable preview URL. The production account exposes one confirmed Supabase project. Hosted staging functional verification requires a private route to the candidate and isolated test bindings before merge.

Keep the current phase here until its review, exact-head CI, performance comparison, and staging gates are satisfied. Record separately any missing credentials, test resources, or workflow failures and the remaining verification.
