import {
  createElement,
  lazy,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from "react";

export type DashboardPageMeta = {
  eyebrow: string;
  title: string;
  description: string;
};

export type DashboardNavigationItem = {
  label: string;
  href: string;
  icon: string;
};

export type DashboardNavigationSection = {
  label: string;
  items: DashboardNavigationItem[];
  visible?: number;
  untitled?: boolean;
};

type LazyPage = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Each route render adapter supplies a different page prop shape.
  Component: LazyExoticComponent<ComponentType<any>>;
  preload: () => Promise<unknown>;
};

type RouteMatch = {
  params: Record<string, string>;
};

type DashboardRouteDefinition = {
  id: string;
  path?: string;
  aliases?: string[];
  match?: (path: string) => RouteMatch | null;
  page: LazyPage;
  render?: (page: LazyPage["Component"], match: RouteMatch, path: string) => ReactNode;
  meta?: DashboardPageMeta;
  /** Where the item sits (section and order) comes from NAVIGATION_GROUPS. */
  navigation?: {
    label: string;
    icon: string;
  };
};

/** The only list that decides a destination's group and position. The sidebar,
 * the drawer, the command center and "Related sections" all read it. */
const NAVIGATION_GROUPS: {
  label: string;
  items: string[];
  /** How many items show before the group's "+N" toggle; the rest stay one tap away. */
  visible?: number;
  /** The daily group and the footer group show no heading. */
  untitled?: boolean;
}[] = [
  // Grouped by how often the shop uses them: the daily work first, the
  // storefront and administration last.
  { label: "Daily work", untitled: true, items: ["Dashboard", "Orders", "Point of sale", "Messages"] },
  {
    label: "Products & stock",
    visible: 5,
    items: ["Products", "Inventory", "Categories", "Brands", "Collections", "Add New Product"],
  },
  { label: "Customers & reports", visible: 3, items: ["Customers", "Invoices", "Sales", "Analytics"] },
  {
    label: "Purchasing & suppliers",
    visible: 2,
    items: ["Purchase Orders", "Suppliers", "Receiving", "Procurement"],
  },
  {
    label: "Storefront & marketing",
    visible: 2,
    items: [
      "Homepage",
      "Promotions",
      "Deals",
      "Hero banners",
      "Section banners",
      "Ad cards",
      "Navigation",
      "Media library",
      "Campaigns",
      "Coupons",
      "SEO",
      "Reviews",
    ],
  },
  // Space Call Care. Shown only to Care staff: navigation consumers filter
  // these items with canSeeCareHref and drop the group when none remain.
  { label: "Repairs", visible: 1, items: ["Repairs", "New repair", "Repair setup", "Repair settings"] },
  // Pinned to the bottom of the sidebar, under Settings.
  {
    label: "Administration",
    untitled: true,
    visible: 1,
    items: ["Settings", "Users", "Security", "Activity logs", "Billing settings"],
  },
];

const DASHBOARD_ROUTE_CHUNK_RELOAD_KEY = "space-call:dashboard-route-chunk-reload";

function isRouteChunkLoadError(error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);

  return /failed to fetch dynamically imported module|importing a module script failed|chunkloaderror|loading chunk|error loading dynamically imported module/i.test(
    message,
  );
}

async function recoverRouteChunk(error: unknown): Promise<never> {
  if (typeof window === "undefined" || !isRouteChunkLoadError(error)) {
    throw error;
  }

  let alreadyReloaded = false;
  try {
    alreadyReloaded = window.sessionStorage.getItem(DASHBOARD_ROUTE_CHUNK_RELOAD_KEY) === "1";
  } catch {
    throw error;
  }

  if (alreadyReloaded) throw error;

  try {
    window.sessionStorage.setItem(DASHBOARD_ROUTE_CHUNK_RELOAD_KEY, "1");
  } catch {
    throw error;
  }

  window.location.reload();
  return await new Promise<never>(() => undefined);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Props are supplied by the matching route adapter.
function lazyPage<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>): LazyPage {
  let request: Promise<{ default: T }> | null = null;

  const load = async () => {
    request ??= loader();
    try {
      const module = await request;
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(DASHBOARD_ROUTE_CHUNK_RELOAD_KEY);
        } catch {
          // Session storage is optional after a successful chunk load.
        }
      }
      return module;
    } catch (error) {
      request = null;
      throw error;
    }
  };

  const Component = lazy(async () => {
    try {
      return await load();
    } catch (error) {
      return recoverRouteChunk(error);
    }
  });

  return {
    Component,
    preload: async () => {
      try {
        await load();
      } catch {
        // Preloading must never navigate or reload the dashboard. Rendering the
        // route retries the import and performs guarded stale-chunk recovery.
      }
    },
  };
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function exact(path: string) {
  return (candidate: string): RouteMatch | null => (candidate === path ? { params: {} } : null);
}

function pattern(regex: RegExp, names: string[]) {
  return (candidate: string): RouteMatch | null => {
    const result = candidate.match(regex);
    if (!result) return null;
    const params: Record<string, string> = {};
    names.forEach((name, index) => {
      params[name] = safeDecode(result[index + 1] ?? "");
    });
    return { params };
  };
}

export function normalizeDashboardPath(pathname: string) {
  const withoutQuery = pathname.split("?")[0]?.split("#")[0] || "/dashboard";
  if (withoutQuery === "/dashboard/") return "/dashboard";
  return withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, "") : withoutQuery;
}

const analyticsPage = lazyPage(() => import("@/dashboard/pages/AnalyticsPage"));
const homePage = lazyPage(() => import("@/dashboard/pages/DashboardHomePage"));
const ordersPage = lazyPage(() => import("@/dashboard/pages/OrdersPage"));
const orderDetailPage = lazyPage(() => import("@/dashboard/pages/OrderDetailPage"));
const salesPage = lazyPage(() => import("@/dashboard/pages/SalesPage"));
const posPage = lazyPage(() => import("@/dashboard/pages/PosPage"));
const invoicesPage = lazyPage(() => import("@/dashboard/pages/InvoicesPage"));
const invoiceDetailPage = lazyPage(() => import("@/dashboard/pages/InvoiceDetailPage"));
const billingSettingsPage = lazyPage(() => import("@/dashboard/pages/BillingSettingsPage"));
const productsPage = lazyPage(() => import("@/dashboard/pages/ProductsPage"));
const productFormPage = lazyPage(() => import("@/dashboard/pages/ProductFormPage"));
const collectionsPage = lazyPage(() => import("@/dashboard/pages/CollectionsPage"));
const collectionDetailPage = lazyPage(() => import("@/dashboard/pages/CollectionDetailPage"));
const categoriesPage = lazyPage(() => import("@/dashboard/pages/CategoriesPage"));
const inventoryPage = lazyPage(() => import("@/dashboard/pages/InventoryManagerPage"));
const procurementPage = lazyPage(() => import("@/dashboard/pages/ProcurementAnalyticsPage"));
const purchaseOrdersPage = lazyPage(() => import("@/dashboard/pages/PurchaseOrdersPage"));
const purchaseOrderCreatePage = lazyPage(() => import("@/dashboard/pages/PurchaseOrderCreatePage"));
const purchaseOrderDetailPage = lazyPage(() => import("@/dashboard/pages/PurchaseOrderDetailPage"));
const purchaseOrderEditPage = lazyPage(() => import("@/dashboard/pages/PurchaseOrderEditPage"));
const receivingPage = lazyPage(() => import("@/dashboard/pages/ReceivingPage"));
const receivingDetailPage = lazyPage(() => import("@/dashboard/pages/ReceivingDetailPage"));
const receivingScanPage = lazyPage(() => import("@/dashboard/pages/ReceivingScanPage"));
const suppliersPage = lazyPage(() => import("@/dashboard/pages/SuppliersPage"));
const customersPage = lazyPage(() => import("@/dashboard/pages/CustomersPage"));
const customerDetailPage = lazyPage(() => import("@/dashboard/pages/CustomerDetailPage"));
const homepagePage = lazyPage(() => import("@/dashboard/pages/HomepageBuilder"));
const heroBannersPage = lazyPage(() => import("@/dashboard/pages/HeroBannersPage"));
const sectionBannersPage = lazyPage(() => import("@/dashboard/pages/SectionBannersPage"));
const adCardsPage = lazyPage(() => import("@/dashboard/pages/AdCardsPage"));
const brandsPage = lazyPage(() => import("@/dashboard/pages/BrandsPage"));
const navigationPage = lazyPage(() => import("@/dashboard/pages/NavigationPage"));
const seoPage = lazyPage(() => import("@/dashboard/pages/SeoPage"));
const mediaPage = lazyPage(() => import("@/dashboard/pages/MediaLibraryPage"));
const securityPage = lazyPage(() => import("@/dashboard/pages/SecurityPage"));
const settingsPage = lazyPage(() => import("@/dashboard/pages/SettingsPage"));
const productFeedbackPage = lazyPage(() => import("@/dashboard/pages/ProductFeedbackPage"));
const workspacePage = lazyPage(() => import("@/dashboard/pages/WorkspacePage"));
const supportMessagesPage = lazyPage(() => import("@/dashboard/pages/SupportMessagesPage"));
const loginPage = lazyPage(() => import("@/dashboard/pages/LoginPage"));
const careQueuePage = lazyPage(() => import("@/dashboard/pages/care/CareQueuePage"));
const careRepairPage = lazyPage(() => import("@/dashboard/pages/care/CareRepairPage"));
const careIntakePage = lazyPage(() => import("@/dashboard/pages/care/CareIntakePage"));
const careSetupPage = lazyPage(() => import("@/dashboard/pages/care/CareSetupPage"));
const careSettingsPage = lazyPage(() => import("@/dashboard/pages/care/CareSettingsPage"));

function staticRoute(
  definition: Omit<DashboardRouteDefinition, "match"> & { path: string },
): DashboardRouteDefinition {
  return {
    ...definition,
    match: exact(definition.path),
  };
}

const routes: DashboardRouteDefinition[] = [
  staticRoute({
    id: "home",
    path: "/dashboard",
    page: homePage,
    meta: {
      eyebrow: "Overview",
      title: "Dashboard",
      description: "A live overview of store performance and operations.",
    },
    navigation: {
      label: "Dashboard",
      icon: "LayoutDashboard",
    },
  }),
  staticRoute({
    id: "analytics",
    path: "/dashboard/analytics",
    page: analyticsPage,
    meta: {
      eyebrow: "Management / Insights",
      title: "Analytics",
      description: "Explore a clear view of store performance and trends.",
    },
    navigation: {
      label: "Analytics",
      icon: "ChartNoAxesCombined",
    },
  }),
  staticRoute({
    id: "orders",
    path: "/dashboard/orders",
    page: ordersPage,
    meta: {
      eyebrow: "Commerce / Orders",
      title: "Orders",
      description: "Track, filter, and manage every customer order.",
    },
    navigation: {
      label: "Orders",
      icon: "ShoppingBag",
    },
  }),
  staticRoute({
    id: "sales",
    path: "/dashboard/sales",
    page: salesPage,
    meta: {
      eyebrow: "Commerce / Sales",
      title: "Sales",
      description: "Review completed order snapshots recorded when orders reach DONE.",
    },
    navigation: {
      label: "Sales",
      icon: "ChartNoAxesCombined",
    },
  }),
  staticRoute({
    id: "pos",
    path: "/dashboard/pos",
    page: posPage,
    meta: {
      eyebrow: "Sales / Register",
      title: "Point of sale",
      description: "Scan, charge and print in seconds.",
    },
    navigation: {
      label: "Point of sale",
      icon: "Store",
    },
  }),
  staticRoute({
    id: "invoices",
    path: "/dashboard/invoices",
    page: invoicesPage,
    meta: {
      eyebrow: "Sales / Billing",
      title: "Invoices",
      description: "Every sale from the register and the website, with credit notes and payments.",
    },
    navigation: {
      label: "Invoices",
      icon: "Receipt",
    },
  }),
  {
    id: "invoice-detail",
    page: invoiceDetailPage,
    match: pattern(/^\/dashboard\/invoices\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id, key: match.params.id }),
  },
  staticRoute({
    id: "billing-settings",
    path: "/dashboard/billing-settings",
    page: billingSettingsPage,
    meta: {
      eyebrow: "Sales / Billing",
      title: "Billing settings",
      description: "Exchange rate, tax, invoice numbers and what prints on receipts.",
    },
    navigation: {
      label: "Billing settings",
      icon: "Receipt",
    },
  }),
  {
    id: "order-detail",
    page: orderDetailPage,
    match: pattern(/^\/dashboard\/orders\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
  staticRoute({
    id: "products-new",
    path: "/dashboard/products/new",
    page: productFormPage,
    meta: {
      eyebrow: "Commerce / Catalog",
      title: "Add New Product",
      description: "Create a product with images, price, stock, brand, category and collections.",
    },
    navigation: {
      label: "Add New Product",
      icon: "PackagePlus",
    },
  }),
  staticRoute({
    id: "products",
    path: "/dashboard/products",
    page: productsPage,
    meta: {
      eyebrow: "Commerce / Catalog",
      title: "Products",
      description: "Keep your product catalog clean, current, and ready to sell.",
    },
    navigation: {
      label: "Products",
      icon: "Package",
    },
  }),
  {
    id: "product-detail",
    page: productFormPage,
    match: pattern(/^\/dashboard\/products\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
  staticRoute({
    id: "collections",
    path: "/dashboard/collections",
    page: collectionsPage,
    meta: {
      eyebrow: "Commerce / Catalog",
      title: "Collections",
      description: "Curate product groups for your storefront experience.",
    },
    navigation: {
      label: "Collections",
      icon: "Layers3",
    },
  }),
  {
    id: "collection-detail",
    page: collectionDetailPage,
    match: pattern(/^\/dashboard\/collections\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
  staticRoute({
    id: "categories",
    path: "/dashboard/categories",
    page: categoriesPage,
    meta: {
      eyebrow: "Commerce / Catalog",
      title: "Categories",
      description: "Organize your catalog with a clear browsing structure.",
    },
    navigation: {
      label: "Categories",
      icon: "Tags",
    },
  }),
  staticRoute({
    id: "inventory",
    path: "/dashboard/inventory",
    page: inventoryPage,
    meta: {
      eyebrow: "Commerce / Operations",
      title: "Inventory",
      description: "Stay ahead of stock levels across products and variants.",
    },
    navigation: {
      label: "Inventory",
      icon: "Boxes",
    },
  }),
  staticRoute({
    id: "procurement",
    path: "/dashboard/procurement",
    page: procurementPage,
    meta: {
      eyebrow: "Commerce / Procurement",
      title: "Procurement Analytics",
      description: "Track purchasing spend, supplier performance and reorder needs.",
    },
    navigation: {
      label: "Procurement",
      icon: "ChartNoAxesCombined",
    },
  }),
  staticRoute({
    id: "purchase-orders-new",
    path: "/dashboard/purchase-orders/new",
    page: purchaseOrderCreatePage,
  }),
  {
    id: "purchase-order-edit",
    page: purchaseOrderEditPage,
    match: pattern(/^\/dashboard\/purchase-orders\/([^/]+)\/edit$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
  staticRoute({
    id: "purchase-orders",
    path: "/dashboard/purchase-orders",
    page: purchaseOrdersPage,
    meta: {
      eyebrow: "Commerce / Procurement",
      title: "Purchase Orders",
      description: "Create, submit and track supplier purchase orders before receiving.",
    },
    navigation: {
      label: "Purchase Orders",
      icon: "ClipboardList",
    },
  }),
  {
    id: "purchase-order-detail",
    page: purchaseOrderDetailPage,
    match: pattern(/^\/dashboard\/purchase-orders\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
  staticRoute({
    id: "receiving",
    path: "/dashboard/receiving",
    page: receivingPage,
    meta: {
      eyebrow: "Commerce / Operations",
      title: "Receiving",
      description: "Receive issued purchase orders, review invoices and approve stock intake.",
    },
    navigation: {
      label: "Receiving",
      icon: "ClipboardList",
    },
  }),
  {
    id: "receiving-po-detail",
    page: receivingPage,
    match: pattern(/^\/dashboard\/receiving\/([^/]+)$/, ["purchaseOrderId"]),
    render: (Page, match) => createElement(Page, { purchaseOrderId: match.params.purchaseOrderId }),
  },
  staticRoute({
    id: "receiving-scan",
    path: "/dashboard/receiving-scan",
    page: receivingScanPage,
    meta: {
      eyebrow: "Commerce / Receiving",
      title: "Scan & Receive",
      description: "Scan supplier deliveries against an open purchase order.",
    },
  }),
  {
    id: "receiving-scan-po",
    page: receivingScanPage,
    match: pattern(/^\/dashboard\/receiving-scan\/([^/]+)$/, ["purchaseOrderId"]),
    render: (Page, match) => createElement(Page, { purchaseOrderId: match.params.purchaseOrderId }),
  },
  {
    id: "receiving-detail",
    page: receivingDetailPage,
    match: pattern(/^\/dashboard\/receivings\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
  staticRoute({
    id: "suppliers",
    path: "/dashboard/suppliers",
    page: suppliersPage,
    meta: {
      eyebrow: "Commerce / Procurement",
      title: "Suppliers & Locations",
      description: "Manage supplier contacts and purchasing destinations.",
    },
    navigation: {
      label: "Suppliers",
      icon: "UserCog",
    },
  }),
  staticRoute({
    id: "customers",
    path: "/dashboard/customers",
    page: customersPage,
    meta: {
      eyebrow: "Commerce / Relationships",
      title: "Customers",
      description: "Understand your customer base and build stronger relationships.",
    },
    navigation: {
      label: "Customers",
      icon: "Users",
    },
  }),
  {
    id: "customer-detail",
    page: customerDetailPage,
    match: pattern(/^\/dashboard\/customers\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
  staticRoute({
    id: "homepage",
    path: "/dashboard/homepage",
    aliases: ["/dashboard/homepage/sections"],
    page: homepagePage,
    meta: {
      eyebrow: "Store content / CMS",
      title: "Homepage manager",
      description: "Shape the storefront with saved content controls.",
    },
    navigation: {
      label: "Homepage",
      icon: "PanelsTopLeft",
    },
  }),
  staticRoute({
    id: "deals",
    path: "/dashboard/deals",
    page: homepagePage,
    render: (Page) => createElement(Page, { initialDeals: true }),
    meta: {
      eyebrow: "Storefront & marketing",
      title: "Deals",
      description: "Select products and manage homepage offers.",
    },
    navigation: {
      label: "Deals",
      icon: "Tags",
    },
  }),
  staticRoute({
    id: "hero-banners",
    path: "/dashboard/homepage/hero",
    page: heroBannersPage,
    meta: {
      eyebrow: "Store content / CMS",
      title: "Hero banners",
      description: "Plan the first impression with campaign-ready hero content.",
    },
    navigation: {
      label: "Hero banners",
      icon: "Image",
    },
  }),
  staticRoute({
    id: "section-banners",
    path: "/dashboard/homepage/section-banners",
    page: sectionBannersPage,
    meta: {
      eyebrow: "Store content / CMS",
      title: "Section banners",
      description: "A picture above a brand or category on the home page.",
    },
    navigation: {
      label: "Section banners",
      icon: "Images",
    },
  }),
  staticRoute({
    id: "ad-cards",
    path: "/dashboard/homepage/ad-cards",
    page: adCardsPage,
    meta: {
      eyebrow: "Store content / CMS",
      title: "Ad cards",
      description: "A picture and three products of one brand or collection on the home page.",
    },
    navigation: {
      label: "Ad cards",
      icon: "GalleryVerticalEnd",
    },
  }),
  staticRoute({
    id: "brands",
    path: "/dashboard/brands",
    page: brandsPage,
    meta: {
      eyebrow: "Store content",
      title: "Brands",
      description: "Manage the brands that make Space Call distinctive.",
    },
    navigation: {
      label: "Brands",
      icon: "Badge",
    },
  }),
  staticRoute({
    id: "navigation",
    path: "/dashboard/navigation",
    page: navigationPage,
    meta: {
      eyebrow: "Store content / CMS",
      title: "Navigation",
      description: "Design desktop, mobile, and footer menus in one place.",
    },
    navigation: {
      label: "Navigation",
      icon: "Menu",
    },
  }),
  staticRoute({
    id: "promotions",
    path: "/dashboard/promotions",
    page: workspacePage,
    meta: {
      eyebrow: "Store content / Marketing",
      title: "Promotions",
      description: "Plan offers and promotional moments for your customers.",
    },
    navigation: {
      label: "Promotions",
      icon: "BadgePercent",
    },
    render: (Page, _match, path) => createElement(Page, { path, key: path }),
  }),
  staticRoute({
    id: "marketing",
    path: "/dashboard/marketing",
    page: workspacePage,
    meta: {
      eyebrow: "Marketing / Campaigns",
      title: "Campaigns",
      description: "Manage campaign workspace integrations as they become operational.",
    },
    navigation: {
      label: "Campaigns",
      icon: "Megaphone",
    },
    render: (Page, _match, path) => createElement(Page, { path, key: path }),
  }),
  staticRoute({
    id: "coupons",
    path: "/dashboard/coupons",
    page: workspacePage,
    meta: {
      eyebrow: "Marketing / Offers",
      title: "Coupons",
      description: "Manage coupon workspace integrations as they become operational.",
    },
    navigation: {
      label: "Coupons",
      icon: "TicketPercent",
    },
    render: (Page, _match, path) => createElement(Page, { path, key: path }),
  }),
  staticRoute({
    id: "seo",
    path: "/dashboard/seo",
    page: seoPage,
    meta: {
      eyebrow: "Marketing / Discoverability",
      title: "SEO",
      description: "Prepare search and social metadata before integration.",
    },
    navigation: {
      label: "SEO",
      icon: "SearchCheck",
    },
  }),
  staticRoute({
    id: "messages",
    path: "/dashboard/messages",
    page: supportMessagesPage,
    meta: {
      eyebrow: "Management / Inbox",
      title: "Messages",
      description: "Read and reply to private customer support conversations.",
    },
    navigation: {
      label: "Messages",
      icon: "Mail",
    },
    render: (Page, _match, path) => createElement(Page, { path, key: path }),
  }),
  staticRoute({
    id: "reviews",
    path: "/dashboard/reviews",
    page: productFeedbackPage,
    meta: {
      eyebrow: "Management / Reviews",
      title: "Reviews & Q&A",
      description: "Manage verified reviews, product questions, and moderation reports.",
    },
    navigation: {
      label: "Reviews",
      icon: "Star",
    },
  }),
  staticRoute({
    id: "media",
    path: "/dashboard/media",
    page: mediaPage,
    meta: {
      eyebrow: "Management / Assets",
      title: "Media library",
      description: "Browse the visual assets that power your store.",
    },
    navigation: {
      label: "Media library",
      icon: "FolderOpen",
    },
  }),
  staticRoute({
    id: "users",
    path: "/dashboard/users",
    page: workspacePage,
    meta: {
      eyebrow: "System / Access",
      title: "Users",
      description: "Manage admin team members and access roles.",
    },
    navigation: {
      label: "Users",
      icon: "UserCog",
    },
    render: (Page, _match, path) => createElement(Page, { path, key: path }),
  }),
  staticRoute({
    id: "activity",
    path: "/dashboard/activity",
    page: workspacePage,
    meta: {
      eyebrow: "System / Audit",
      title: "Activity logs",
      description: "Review the latest changes across the admin workspace.",
    },
    navigation: {
      label: "Activity logs",
      icon: "ScrollText",
    },
    render: (Page, _match, path) => createElement(Page, { path, key: path }),
  }),
  staticRoute({
    id: "security",
    path: "/dashboard/security",
    page: securityPage,
    meta: {
      eyebrow: "System / Security",
      title: "Security Center",
      description: "Review MFA, session controls, bot protection and security activity.",
    },
    navigation: {
      label: "Security",
      icon: "LockKeyhole",
    },
  }),
  staticRoute({
    id: "settings",
    path: "/dashboard/settings",
    page: settingsPage,
    meta: {
      eyebrow: "System / Workspace",
      title: "Settings",
      description: "Configure the store workspace and integrations.",
    },
    navigation: {
      label: "Settings",
      icon: "Settings2",
    },
  }),
  staticRoute({
    id: "care-queue",
    path: "/dashboard/care",
    page: careQueuePage,
    meta: {
      eyebrow: "Care / Repairs",
      title: "Repairs queue",
      description: "Every device in for service, by stage.",
    },
    navigation: {
      label: "Repairs",
      icon: "Wrench",
    },
  }),
  staticRoute({
    id: "care-intake",
    path: "/dashboard/care/new",
    page: careIntakePage,
    meta: {
      eyebrow: "Care / Intake",
      title: "Receive a device",
      description: "Register the customer, the device and the problem.",
    },
    navigation: {
      label: "New repair",
      icon: "ClipboardPlus",
    },
  }),
  staticRoute({
    id: "care-setup",
    path: "/dashboard/care/setup",
    page: careSetupPage,
    meta: {
      eyebrow: "Care / Setup",
      title: "Repair setup",
      description: "Device categories, types, brands, models and the questions asked at intake.",
    },
    navigation: {
      label: "Repair setup",
      icon: "Shapes",
    },
  }),
  staticRoute({
    id: "care-settings",
    path: "/dashboard/care/settings",
    page: careSettingsPage,
    meta: {
      eyebrow: "Care / Settings",
      title: "Repair settings",
      description: "Who works in Care, and how repairs are received.",
    },
    navigation: {
      label: "Repair settings",
      icon: "ShieldCheck",
    },
  }),
  {
    id: "care-repair",
    page: careRepairPage,
    match: pattern(/^\/dashboard\/care\/repairs\/([^/]+)$/, ["id"]),
    render: (Page, match) => createElement(Page, { id: match.params.id }),
  },
];

function routeMatches(definition: DashboardRouteDefinition, path: string) {
  if (definition.path === path) return { params: {} };
  if (definition.aliases?.includes(path)) return { params: {} };
  return definition.match?.(path) ?? null;
}

function findRoute(pathname: string) {
  const path = normalizeDashboardPath(pathname);
  for (const definition of routes) {
    const match = routeMatches(definition, path);
    if (match) return { definition, match, path };
  }
  return null;
}

export function resolveDashboardRoute(pathname: string): ReactNode {
  const resolved = findRoute(pathname);
  if (!resolved) {
    const path = normalizeDashboardPath(pathname);
    return createElement(workspacePage.Component, { path, key: path });
  }

  const { definition, match, path } = resolved;
  if (definition.render) {
    return definition.render(definition.page.Component, match, path);
  }
  return createElement(definition.page.Component);
}

export function preloadDashboardRoute(pathname: string) {
  const resolved = findRoute(pathname);
  return (resolved?.definition.page ?? workspacePage).preload();
}

export const dashboardNavigationSections: DashboardNavigationSection[] = NAVIGATION_GROUPS.map(
  (group) => ({
    label: group.label,
    visible: group.visible,
    untitled: group.untitled,
    items: group.items
      .map((label) => routes.find((route) => route.navigation?.label === label && route.path))
      .filter((route): route is DashboardRouteDefinition => Boolean(route))
      .map((route) => ({
        label: route.navigation!.label,
        href: route.path!,
        icon: route.navigation!.icon,
      })),
  }),
).filter((section) => section.items.length > 0);

function navigationPlacement(label: string) {
  const group = NAVIGATION_GROUPS.find((candidate) => candidate.items.includes(label));
  return { section: group?.label ?? null, order: group?.items.indexOf(label) ?? -1 };
}

/** The navigation destination a path belongs to, including detail pages whose
 * address does not start with the address of their list. */
export function activeDashboardNavigationItem(pathname: string): DashboardNavigationItem | null {
  const path = normalizeDashboardPath(pathname).replace(
    /^\/dashboard\/(receivings|receiving-scan)(?=\/|$)/,
    "/dashboard/receiving",
  );
  const alias = routes.find((route) => route.aliases?.includes(path))?.path;
  const target = alias ?? path;
  return (
    dashboardNavigationSections
      .flatMap((section) => section.items)
      .filter(
        (item) =>
          target === item.href ||
          (item.href !== "/dashboard" && target.startsWith(`${item.href}/`)),
      )
      .sort((first, second) => second.href.length - first.href.length)[0] ?? null
  );
}

export const dashboardPageMeta: Record<string, DashboardPageMeta> = Object.fromEntries(
  routes.flatMap((route) => {
    if (!route.meta || !route.path) return [];
    return [
      [route.path, route.meta],
      ...(route.aliases ?? []).map((alias) => [alias, route.meta!] as const),
    ];
  }),
);

export const DashboardLoginPage = loginPage.Component;
export const preloadDashboardLogin = loginPage.preload;

export const dashboardRouteDefinitions = routes.map((route) => ({
  id: route.id,
  path: route.path ?? null,
  aliases: route.aliases ?? [],
  navigation: route.navigation
    ? { ...route.navigation, ...navigationPlacement(route.navigation.label) }
    : null,
  dynamic: Boolean(route.match && !route.path),
}));
