# Dashboard modular architecture

## Migration strategy

Preserve the existing public routes, lazy-loaded page entry points, permissions, API contracts and visual behavior. Introduce domain modules within the existing layout rather than moving all files at once. Pages own orchestration and effects; feature components own presentation; pure helpers own calculations; data modules own authenticated server calls. No cross-domain private state or new polling is introduced in this phase.

| Domain | Existing locations | Migration direction |
| --- | --- | --- |
| Core | config, contexts, App.tsx, hooks, components/layout | Preserve route and authorization contracts |
| Catalog | pages/ProductsPage, ProductFormPage, BrandsPage, CategoriesPage; components/products, brands, categories; data/catalog | Keep editor orchestration and feature components separate |
| Sales | pages/OrdersPage, OrderDetailPage, SalesPage, CustomersPage; components/orders; data/orders | Isolate read-only presentation and formatting first |
| Inventory | pages/InventoryManagerPage; components/inventory; data/inventory | Isolate pagination and grouping; preserve stock mutation guards |
| Procurement | pages/ReceivingPage, PurchaseOrderDetailPage, SuppliersPage; data/receiving | Preserve atomic mutations and receiving workflow |
| Support | pages/SupportMessagesPage; shared src/components/support; src/lib/supportChat.ts | Preserve account-scoped keys, encryption and realtime |
| Marketing | pages/CollectionsPage, CollectionDetailPage, HeroBannersPage, HomepageBuilder; data/collections, hero, homepage | Extract pure collection transformations first |
| Analytics | pages/AnalyticsPage, ProcurementAnalyticsPage; components/analytics; data/analytics | Preserve lazy-loading and query contracts |
| Security | pages/SecurityPage, LoginPage; security; components/auth | No changes to authorization or cryptographic boundaries |
| Shared | components, hooks, lib | Promote helpers only when real reuse is demonstrated |

## Phase 1: orders, inventory, collections

- Order list status badges, metric cards and skeleton now live in `components/orders/OrderListPresentation.tsx`; currency and date formatting in `lib/orderWorkspace.ts`.
- Inventory pagination now lives in `components/inventory/inventoryPagination.ts`.
- Collection search, handle normalization and reorder planning now live in `lib/collectionWorkspace.ts`. The page retains mutation locks, optimistic update, rollback, RPC and toasts.
- No dependencies, database changes, additional requests, CSS changes or route moves.
- Existing tests remain intact. Behavioral tests cover the extracted helpers. Require typecheck, lint, all unit tests, build, security, browser and staging checks before merge; no performance parity claim without comparative measurement.

## Next migration candidates

Extract larger inventory and orders UI blocks, then split receiving and homepage builder along existing feature boundaries. Review source-level assertions and add behavioral coverage before each extraction. Benchmark initial bundle size and browser interactions against main before accepting performance-sensitive changes.
