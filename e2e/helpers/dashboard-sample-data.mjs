// Made-up store data for dashboard screenshots. Every name, phone and number
// here is invented; nothing is read from or sent to the real store.
const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 20, 10, 0, 0);
const iso = (daysAgo) => new Date(now - daysAgo * day).toISOString();
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const brands = [
  {
    id: uuid(101),
    name: "Samsung",
    slug: "samsung",
    is_visible: true,
    logo_url: null,
    href: "/brands/samsung",
  },
  {
    id: uuid(102),
    name: "Apple",
    slug: "apple",
    is_visible: true,
    logo_url: null,
    href: "/brands/apple",
  },
  {
    id: uuid(103),
    name: "Anker",
    slug: "anker",
    is_visible: true,
    logo_url: null,
    href: "/brands/anker",
  },
  {
    id: uuid(104),
    name: "Xiaomi",
    slug: "xiaomi",
    is_visible: true,
    logo_url: null,
    href: "/brands/xiaomi",
  },
  {
    id: uuid(105),
    name: "UGREEN",
    slug: "ugreen",
    is_visible: false,
    logo_url: null,
    href: "/brands/ugreen",
  },
];
const categories = [
  {
    id: uuid(201),
    name: "Smartphones",
    name_ar: "هواتف ذكية",
    slug: "smartphones",
    is_active: true,
    spec_template: null,
  },
  {
    id: uuid(202),
    name: "Chargers",
    name_ar: "شواحن",
    slug: "chargers",
    is_active: true,
    spec_template: null,
  },
  {
    id: uuid(203),
    name: "Cables",
    name_ar: "كابلات",
    slug: "cables",
    is_active: true,
    spec_template: null,
  },
  {
    id: uuid(204),
    name: "Headphones",
    name_ar: "سماعات",
    slug: "headphones",
    is_active: false,
    spec_template: null,
  },
];
const productSeed = [
  ["Galaxy S25 Ultra 256GB", 101, 201, "phone", 1149, 1249, 4, "active"],
  ["iPhone 16 Pro 128GB", 102, 201, "phone", 1099, null, 2, "active"],
  ["Redmi Note 14 Pro", 104, 201, "phone", 329, 359, 9, "active"],
  ["Anker Nano 30W USB-C Charger", 103, 202, "charger", 24.99, 29.99, 38, "active"],
  ["Anker 322 USB-C to Lightning Cable 0.9m", 103, 203, "cable", 12, null, 0, "active"],
  ["UGREEN 100W GaN Charger 4 ports", 105, 202, "charger", 54, 64, 6, "draft"],
  ["Galaxy Buds3 Pro", 101, 204, "headphones", 219, 249, 12, "active"],
  ["Xiaomi 120W HyperCharge Cable 1m", 104, 203, "cable", 9.5, null, 1, "archived"],
];
const products = productSeed.map(
  ([title, brand, category, type, price, compare, stock, status], index) => ({
    id: uuid(301 + index),
    handle: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    title,
    title_ar: null,
    description: `${title}. Official warranty.`,
    brand_id: uuid(brand),
    category_id: uuid(category),
    product_type: type,
    product_kind: type === "phone" ? "phone" : "accessory",
    attributes: {},
    base_price: price,
    compare_at_price: compare,
    stock_quantity: stock,
    status,
    sku: `SC-${1000 + index}`,
    barcode: `62${String(9_000_000_000 + index * 137)}`,
    seo_title: null,
    seo_description: null,
    created_at: iso(40 - index * 3),
    updated_at: iso(index),
    track_inventory: true,
  }),
);
const variants = products.map((product, index) => ({
  id: uuid(401 + index),
  product_id: product.id,
  title: index < 3 ? "Black" : "Default",
  sku: product.sku,
  barcode: product.barcode,
  price: product.base_price,
  compare_at_price: product.compare_at_price,
  stock_quantity: product.stock_quantity,
  is_active: true,
  track_inventory: true,
  sort_order: 0,
  options: index < 3 ? { color: "Black" } : {},
}));
const customers = [
  ["Rami Haddad", "+96170000101", "rami@example.test", 3, 1874.5],
  ["Lea Khoury", "+96171000202", "lea@example.test", 2, 353.99],
  ["Omar Saleh", "+96176000303", null, 1, 24.99],
  ["Nour Abi Nader", "+96103000404", "nour@example.test", 4, 2210],
  ["Karim Jaber", "+96181000505", null, 0, 0],
].map(([name, phone, email, orders, spent], index) => ({
  id: uuid(501 + index),
  name,
  full_name: name,
  phone,
  email,
  orders_count: orders,
  order_count: orders,
  total_spent: spent,
  status: index === 4 ? "blocked" : index === 3 ? "vip" : "active",
  is_vip: index === 3,
  is_blocked: index === 4,
  city: ["Beirut", "Jounieh", "Tripoli", "Saida", "Zahle"][index],
  created_at: iso(60 - index * 9),
  updated_at: iso(index * 2),
  last_order_at: orders ? iso(index * 2) : null,
}));
const orderStatus = [
  "new",
  "confirmed",
  "processing",
  "out_for_delivery",
  "delivered",
  "cancelled",
];
const orders = orderStatus.map((status, index) => ({
  id: uuid(601 + index),
  order_number: `60336-2343${index}`,
  public_order_number: `60336-2343${index}`,
  status,
  payment_status: status === "delivered" ? "paid" : "pending",
  payment_method: index % 2 ? "cash_on_delivery" : "whish",
  customer_name: customers[index % 4].name,
  customer_phone: customers[index % 4].phone,
  customer_email: customers[index % 4].email,
  total: [1151, 24.99, 353.99, 329, 1099, 12][index],
  subtotal: [1149, 24.99, 351.99, 329, 1099, 12][index],
  shipping_total: 2,
  discount_total: 0,
  currency: "USD",
  created_at: iso(index * 2 + 0.3),
  updated_at: iso(index * 2),
}));
const suppliers = [
  {
    id: uuid(701),
    name: "Beirut Mobile Distribution",
    code: "BMD",
    phone: "+9611000001",
    email: "orders@bmd.example.test",
    notes: null,
    is_active: true,
  },
  {
    id: uuid(702),
    name: "Anker Levant",
    code: "ANK",
    phone: "+9611000002",
    email: null,
    notes: "Weekly delivery",
    is_active: true,
  },
];
const purchaseOrders = [
  {
    id: uuid(801),
    supplier_id: uuid(702),
    location_id: uuid(901),
    po_number: "PO-2026-0012",
    status: "ordered",
    currency: "USD",
    expected_at: iso(-3),
    ordered_at: iso(4),
    created_at: iso(5),
    updated_at: iso(4),
    discount_amount: 0,
    tax_amount: 0,
    shipping_amount: 0,
    subtotal: 420,
    total: 420,
  },
  {
    id: uuid(802),
    supplier_id: uuid(701),
    location_id: uuid(901),
    po_number: "PO-2026-0011",
    status: "received",
    currency: "USD",
    expected_at: iso(8),
    ordered_at: iso(14),
    created_at: iso(15),
    updated_at: iso(8),
    discount_amount: 10,
    tax_amount: 0,
    shipping_amount: 5,
    subtotal: 2300,
    total: 2295,
  },
];
const locations = [
  { id: uuid(901), name: "Main shop", code: "MAIN", address: "Hamra, Beirut", is_active: true },
];

const productName = (product) => product.title;
const brandName = (id) => brands.find((brand) => brand.id === id)?.name ?? "";
const categoryName = (id) => categories.find((category) => category.id === id)?.name ?? "";

const home = (args) => ({
  periodStart: args?.p_start ?? iso(29),
  periodEnd: args?.p_end ?? iso(0),
  totalSales: 2864.48,
  ordersLast30Days: orders.length,
  customerCount: customers.length,
  productCount: products.length,
  activeProductCount: products.filter((product) => product.status === "active").length,
  totalUnits: products.reduce((sum, product) => sum + product.stock_quantity, 0),
  lowStockVariants: 3,
  outOfStockVariants: 1,
  visibleBrandCount: 4,
  recentOrders: orders.slice(0, 5).map((order) => ({
    id: order.id,
    orderNumber: order.order_number,
    customer: order.customer_name,
    total: order.total,
    currency: "USD",
    status: order.status,
    paymentStatus: order.payment_status,
    createdAt: order.created_at,
  })),
  trend: Array.from({ length: 30 }, (_, index) => {
    const date = new Date(now - (29 - index) * day).toISOString().slice(0, 10);
    const revenue = Math.round((80 + 70 * Math.sin(index / 3) + (index % 7) * 25) * 100) / 100;
    return { date, label: date.slice(5), revenue, orders: Math.max(0, Math.round(revenue / 90)) };
  }),
  topProducts: products.slice(0, 4).map((product, index) => ({
    productId: product.id,
    title: product.title,
    quantity: 6 - index,
    revenue: product.base_price * (6 - index),
  })),
  topBrands: brands.slice(0, 4).map((brand, index) => ({
    brandId: brand.id,
    name: brand.name,
    revenue: [1840, 1099, 520, 329][index],
    share: [0.48, 0.29, 0.14, 0.09][index],
  })),
});

const inventoryPage = () =>
  products.map((product, index) => ({
    product_id: product.id,
    product_name: productName(product),
    brand: brandName(product.brand_id),
    category_id: product.category_id,
    category: categoryName(product.category_id),
    image: "",
    product_stock: product.stock_quantity,
    product_status: product.status,
    total_count: products.length,
    variants: [
      {
        variant_id: variants[index].id,
        variant_title: variants[index].title,
        sku: product.sku,
        barcode: product.barcode,
        image: "",
        stock: product.stock_quantity,
        track_inventory: true,
        variant_active: true,
        options: variants[index].options,
      },
    ],
  }));

const tables = {
  cms_brands: brands,
  store_categories: categories,
  store_products: products,
  store_product_variants: variants,
  store_customers: customers,
  store_orders: orders,
  store_suppliers: suppliers,
  store_purchase_orders: purchaseOrders,
  store_procurement_locations: locations,
};

const rpcs = {
  get_dashboard_home_snapshot: home,
  get_dashboard_order_stats: () => ({
    all_count: orders.length,
    new_count: 1,
    confirmed_count: 1,
    processing_count: 1,
    ready_count: 0,
    out_for_delivery_count: 1,
    delivered_count: 1,
    done_count: 0,
    cancelled_count: 1,
  }),
  dashboard_inventory_products_page: inventoryPage,
  dashboard_inventory_summary: () => ({
    total_units: 72,
    variant_count: variants.length,
    low_count: 3,
    out_count: 1,
  }),
};

const json = (body, total) => ({
  status: 200,
  contentType: "application/json",
  headers: {
    "content-range": total === undefined ? "*/*" : `0-${Math.max(0, total - 1)}/${total}`,
    "access-control-expose-headers": "content-range",
  },
  body: JSON.stringify(body),
});

export function dashboardSampleData(url, request) {
  const match = url.pathname.match(/\/rest\/v1\/(rpc\/)?([a-z0-9_]+)$/);
  if (!match) return undefined;
  const [, rpc, name] = match;
  if (rpc) {
    const answer = rpcs[name];
    if (!answer) return undefined;
    let args = {};
    try {
      args = request.postDataJSON() ?? {};
    } catch {
      args = {};
    }
    return json(answer(args));
  }
  const rows = tables[name];
  if (!rows || (request.method() !== "GET" && request.method() !== "HEAD")) return undefined;
  if (Number(url.searchParams.get("offset") || 0) > 0) return json([], rows.length);
  const single = (request.headers().accept || "").includes("application/vnd.pgrst.object");
  // Honour a plain id filter so detail pages open the right row.
  const idFilter = url.searchParams.get("id");
  const filtered = idFilter?.startsWith("eq.")
    ? rows.filter((row) => row.id === idFilter.slice(3))
    : rows;
  return json(single ? (filtered[0] ?? null) : filtered, filtered.length);
}
