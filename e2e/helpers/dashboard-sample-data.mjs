import {
  storeContentPicture,
  storeContentRows,
  storeContentTables,
} from "./dashboard-store-content-data.mjs";

// Made-up store data for dashboard screenshots. Every name, phone and number
// here is invented; nothing is read from or sent to the real store.
const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 20, 10, 0, 0);
const iso = (daysAgo) => new Date(now - daysAgo * day).toISOString();
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Product pictures drawn here (an <img> needs a URL), served by dashboardSampleData.
const art = {
  phone: (a, b) =>
    `<rect x="26" y="10" width="38" height="70" rx="8" fill="url(#g)"/><rect x="26" y="10" width="38" height="70" rx="8" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/><circle cx="56" cy="20" r="5" fill="#000" fill-opacity=".45"/>`,
  plug: () =>
    `<rect x="34" y="17" width="5" height="12" rx="2" fill="#9aa3af"/><rect x="51" y="17" width="5" height="12" rx="2" fill="#9aa3af"/><rect x="25" y="28" width="40" height="42" rx="8" fill="url(#g)" stroke="#000" stroke-opacity=".08"/>`,
  cable: () =>
    `<circle cx="45" cy="45" r="21" fill="none" stroke="#fff" stroke-width="6"/><circle cx="45" cy="45" r="24" fill="none" stroke="#000" stroke-opacity=".1"/><circle cx="45" cy="45" r="18" fill="none" stroke="#000" stroke-opacity=".1"/>`,
  buds: () =>
    `<rect x="21" y="28" width="48" height="34" rx="16" fill="url(#g)" stroke="#000" stroke-opacity=".08"/>`,
};
const artwork = [
  ["phone", "#2b3442", "#8fa3c4"],
  ["phone", "#3b3a39", "#c9c3b8"],
  ["phone", "#173a63", "#55a7de"],
  ["plug", "#eef1f5", "#ffffff"],
  ["cable", "#e7ecf3", "#cfd8e6"],
  ["plug", "#2a2f37", "#59626f"],
  ["buds", "#dfe4ec", "#f7f9fc"],
  ["cable", "#e7ecf3", "#cfd8e6"],
].map(
  ([kind, a, b]) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><defs><linearGradient id="g" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="${b}"/><stop offset="1" stop-color="${a}"/></linearGradient></defs>${art[kind](a, b)}</svg>`,
);
const picture = (index) => `/__sample-art/${index}.svg`;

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
    is_visible: true,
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
  // The customers page: orders as in its approved picture, tags, a note, an address.
  total_orders: [2, 2, 1, 3, 0][index],
  tags: index === 3 ? ["جملة"] : [],
  internal_notes: index === 3 ? "بيفضّل التوصيل بعد الضهر" : null,
  default_address: index === 3 ? "Riad El Solh Street, Bldg 12" : null,
  is_vip: index === 0 || index === 3,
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
  payment_status: status === "delivered" ? "paid" : "unpaid",
  payment_method: index % 2 ? "cash_on_delivery" : "whish",
  customer_name: customers[index % 4].name,
  customer_phone: customers[index % 4].phone,
  customer_email: customers[index % 4].email,
  total: [1151, 24.99, 353.99, 329, 1099, 12][index],
  subtotal: [1149, 24.99, 351.99, 329, 1099, 12][index],
  shipping_total: index % 2 ? 0 : 2,
  delivery_type: index % 2 ? "free" : "paid",
  delivery_address: "Hamra, Main street",
  delivery_location: null,
  city: "Beirut",
  notes: index === 0 ? "Call before delivery" : null,
  source: "website",
  version: 1,
  customer_user_id: uuid(551 + (index % 4)),
  customer_reference: null,
  completed_at: null,
  discount_total: 0,
  currency: "USD",
  created_at: iso(index * 2 + 0.3),
  updated_at: iso(index * 2),
}));
// Which products each order holds, as in the approved pictures.
const orderLines = [[0, 3], [3], [2, 4], [2], [1], [4]];
const orderItems = orderLines.flatMap((lines, order) =>
  lines.map((product, line) => ({
    id: uuid(650 + order * 10 + line),
    order_id: orders[order].id,
    product_id: products[product].id,
    variant_id: variants[product].id,
    title: products[product].title,
    variant_title: product < 3 ? "Black" : null,
    sku: products[product].sku,
    unit_price: order === 0 && line === 1 ? 2 : products[product].base_price,
    quantity: 1,
    line_total: order === 0 && line === 1 ? 2 : products[product].base_price,
    options: {},
    created_at: orders[order].created_at,
  })),
);
const productImages = products.map((product, index) => ({
  id: uuid(1001 + index),
  product_id: product.id,
  url: picture(index),
  is_primary: true,
  sort_order: 0,
  alt: product.title,
  created_at: product.created_at,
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
  {
    id: uuid(703),
    name: "UGREEN ME",
    code: "UGR",
    phone: null,
    email: null,
    notes: null,
    is_active: true,
  },
  {
    id: uuid(704),
    name: "Old Port Trading",
    code: "OPT",
    phone: "+9611000004",
    email: null,
    notes: null,
    is_active: false,
  },
];
// number, supplier, status, lines [product, units, free, cost], expected and created days ago
const purchaseOrders = [
  [
    810,
    "PO-2026-0014",
    702,
    "draft",
    [
      [3, 40, 0, 16],
      [4, 80, 0, 6],
    ],
    null,
    0.2,
  ],
  [
    811,
    "PO-2026-0013",
    701,
    "pending_approval",
    [
      [0, 6, 0, 940],
      [2, 12, 2, 300],
    ],
    -19,
    1,
  ],
  [
    801,
    "PO-2026-0012",
    702,
    "ordered",
    [
      [3, 30, 2, 17.5],
      [4, 10, 0, 49],
    ],
    1.2,
    5,
  ],
  [
    812,
    "PO-2026-0011",
    701,
    "partially_received",
    [
      [1, 6, 0, 875],
      [6, 4, 0, 300],
    ],
    -12,
    7,
  ],
  [
    802,
    "PO-2026-0010",
    703,
    "received",
    [
      [0, 12, 0, 66],
      [6, 12, 0, 42],
    ],
    18,
    25,
  ],
].map(([id, number, supplier, status, lines, expected, created]) => ({
  id: uuid(id),
  supplier_id: uuid(supplier),
  location_id: uuid(901),
  po_number: number,
  status,
  currency: "USD",
  expected_at: expected === null ? null : iso(expected),
  ordered_at: ["draft", "pending_approval"].includes(status) ? null : iso(created - 1),
  approved_at: ["draft", "pending_approval"].includes(status) ? null : iso(created - 0.5),
  rejected_at: null,
  rejection_reason: null,
  cancelled_at: null,
  cancellation_reason: null,
  created_at: iso(created),
  updated_at: iso(created),
  notes: status === "partially_received" ? "Second box comes next week" : null,
  discount_amount: 0,
  tax_amount: 0,
  shipping_amount: 0,
  exchange_rate: 1,
  store_suppliers: { name: suppliers.find((row) => row.id === uuid(supplier)).name },
  lines,
}));
const purchaseOrderItems = purchaseOrders.flatMap((po, row) =>
  po.lines.map(([product, units, free, cost], line) => ({
    id: uuid(1201 + row * 4 + line),
    purchase_order_id: po.id,
    product_id: products[product].id,
    variant_id: variants[product].id,
    sku_snapshot: products[product].sku,
    title_snapshot: products[product].title,
    expected_quantity: units,
    foc_quantity: free,
    unit_cost: cost,
  })),
);
// receipt, order, status, received per line, days ago
const receivings = [
  [14, 812, "draft", [1, 1], 0.3],
  [13, 812, "approved", [4, 2], 2],
  [12, 802, "approved", [12, 12], 17],
].map(([number, po, status, received, days]) => ({
  id: uuid(1300 + number),
  receipt_number: number,
  purchase_order_id: uuid(po),
  invoice_number: `BMD-${2200 + number}`,
  status,
  receiving_employee_label: "Hadi",
  received_at: iso(days),
  approved_at: status === "approved" ? iso(days - 0.1) : null,
  updated_at: iso(days),
  notes: null,
  received,
}));
const receivingItems = receivings.flatMap((receipt, row) =>
  purchaseOrderItems
    .filter((item) => item.purchase_order_id === receipt.purchase_order_id)
    .map((item, line) => {
      const units = receipt.received[line];
      const before = receipt.receipt_number === 14 ? [2, 2][line] : item.expected_quantity;
      const damaged = receipt.receipt_number === 13 && line === 1 ? 1 : 0;
      return {
        id: uuid(1340 + row * 4 + line),
        receiving_id: receipt.id,
        purchase_order_item_id: item.id,
        expected_quantity_snapshot: item.expected_quantity,
        remaining_quantity_before: before,
        received_quantity: units,
        foc_quantity: 0,
        damaged_quantity: damaged,
        rejected_quantity: 0,
        rejection_reason: null,
        unit_cost: item.unit_cost,
        delivered_quantity: units + damaged,
        difference: units + damaged - before,
        missing_quantity: Math.max(0, before - units - damaged),
        overage_quantity: 0,
        overage_reason: null,
        store_purchase_order_items: item,
      };
    }),
);
const procurementEvents = [
  [812, 1314, "receiving_draft_created", 0.3],
  [812, 1313, "receiving_approved", 1.9],
  [812, 1313, "receiving_draft_created", 2],
  [812, null, "purchase_order_issued", 6],
  [812, null, "purchase_order_approved", 6.5],
  [812, null, "purchase_order_submitted_for_approval", 6.8],
  [812, null, "purchase_order_created", 7],
].map(([po, receiving, type, days], index) => ({
  id: uuid(1360 + index),
  purchase_order_id: uuid(po),
  receiving_id: receiving && uuid(receiving),
  event_type: type,
  details: {},
  actor_id: null,
  created_at: iso(days),
}));
/** What the scan page reads for one order: nothing counted yet in this visit. */
const scanState = (args) => {
  const po = purchaseOrders.find((row) => row.id === args?.p_po_id) ?? purchaseOrders[2];
  const draft = receivings.find((row) => row.purchase_order_id === po.id && row.status === "draft");
  return {
    poId: po.id,
    poNumber: po.po_number,
    status: po.status,
    currency: po.currency,
    supplierId: po.supplier_id,
    supplierName: po.store_suppliers.name,
    draftId: draft?.id ?? null,
    blockedReason: !["ordered", "partially_received"].includes(po.status)
      ? "not_open"
      : draft
        ? "draft_exists"
        : null,
    lines: purchaseOrderItems
      .filter((item) => item.purchase_order_id === po.id)
      .map((item, line) => {
        const product = products.find((row) => row.id === item.product_id);
        const before = po.po_number === "PO-2026-0011" ? [4, 2][line] : 0;
        return {
          poItemId: item.id,
          productId: item.product_id,
          variantId: item.variant_id,
          title: item.title_snapshot,
          sku: item.sku_snapshot,
          barcode: product.barcode,
          imageUrl: product.featured_image_url ?? null,
          ordered: item.expected_quantity,
          freeOrdered: item.foc_quantity,
          minStock: null,
          maxStock: null,
          previouslyReceived: before,
          remaining: item.expected_quantity - before,
          counted: 0,
          usable: 0,
          damaged: 0,
          unitCost: item.unit_cost,
          currentStock: product.stock_quantity,
          serialTracking: line === 0 && po.po_number === "PO-2026-0011",
        };
      }),
    recent: [],
  };
};
const locations = [
  { id: uuid(901), name: "Main shop", code: "MAIN", address: "Hamra, Beirut", is_active: true },
];

const productName = (product) => product.title;
const brandName = (id) => brands.find((brand) => brand.id === id)?.name ?? "";
const categoryName = (id) => categories.find((category) => category.id === id)?.name ?? "";

const home = (args) => {
  // The period before the current one, asked for by the comparison: other figures.
  const before = args?.p_end && Date.parse(args.p_end) < Date.now() - day / 2;
  return { ...homeNow(args), ...(before ? { totalSales: 2419.1, ordersLast30Days: 4 } : {}) };
};
const homeNow = (args) => ({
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
    const end = args?.p_end ? Date.parse(args.p_end) : now;
    const date = new Date(end - (29 - index) * day).toISOString().slice(0, 10);
    const wave = end < Date.now() - day / 2 ? 0.78 : 1;
    const shift = wave === 1 ? index : index + 5;
    const revenue =
      Math.round((150 + shift * 3 + 28 * Math.sin(shift / 1.9)) * wave * 100) / 100;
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
    share: [48, 29, 14, 9][index],
  })),
});

const inventoryRows = () =>
  products.map((product, index) => ({
    product_id: product.id,
    product_name: productName(product),
    brand: brandName(product.brand_id),
    category_id: product.category_id,
    category: categoryName(product.category_id),
    image: picture(index),
    product_stock: product.stock_quantity,
    product_status: product.status,
    total_count: products.length,
    variants: [
      {
        variant_id: variants[index].id,
        variant_title: variants[index].title,
        sku: product.sku,
        barcode: product.barcode,
        image: picture(index),
        stock: product.stock_quantity,
        track_inventory: true,
        variant_active: true,
        options: variants[index].options,
      },
    ],
  }));
/** The stock list with the filters it is asked for. */
const inventoryPage = (args) => {
  const search = (args.p_search ?? "").toLowerCase();
  const rows = inventoryRows().filter(
    (row) =>
      `${row.product_name} ${row.brand} ${row.variants[0].sku} ${row.variants[0].barcode}`
        .toLowerCase()
        .includes(search) &&
      (!args.p_category_id || row.category_id === args.p_category_id) &&
      !args.p_uncategorized &&
      (!args.p_only_low || row.variants[0].stock <= args.p_threshold),
  );
  const from = ((args.p_page ?? 1) - 1) * (args.p_page_size ?? 20);
  return rows
    .slice(from, from + (args.p_page_size ?? 20))
    .map((row) => ({ ...row, total_count: rows.length }));
};

// Collections, and the products in each (numbers of `products`).
const collectionMembers = [[0, 1, 2, 6], [3, 5, 4, 7], [6, 0, 3], [], [2]];
const collections = [
  ["New arrivals", "وصل حديثاً", "new-arrivals", true, true, "The latest phones and accessories."],
  ["Fast charging", "شحن سريع", "fast-charging", true, false, "Chargers and cables that charge fast."],
  ["Gifts under $250", "هدايا تحت 250$", "gifts-under-250", true, true, ""],
  ["Back to school", null, "back-to-school", false, false, ""],
  ["Xiaomi deals", "عروض شاومي", "xiaomi-deals", true, false, "Offers on Xiaomi phones."],
].map(([title, title_ar, handle, is_active, is_featured, description], index) => {
  const members = collectionMembers[index];
  return {
    id: uuid(1101 + index),
    title,
    title_ar,
    handle,
    description,
    image_url: index === 0 ? picture(0) : null,
    sort_order: index,
    version: 1,
    is_active,
    is_featured,
    seo_title: null,
    seo_description: null,
    created_at: iso(50 - index),
    updated_at: iso(index * 3 + 1),
    products: [{ count: members.length }],
    cover: members.length
      ? [{ product: { images: [{ url: picture(members[0]), thumbnail_url: null }] } }]
      : [],
  };
});
const collectionProducts = (args) => {
  const members =
    collectionMembers[collections.findIndex((row) => row.id === args.p_collection_id)] ?? [];
  const words = (args.p_search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const inside = args.p_membership === "in";
  const found = (inside ? members : products.map((_, index) => index)).filter((index) => {
    const product = products[index];
    const text = `${product.title} ${product.sku} ${product.barcode}`.toLowerCase();
    return (
      (args.p_membership !== "out" || !members.includes(index)) &&
      (!args.p_brand_id || product.brand_id === args.p_brand_id) &&
      (!args.p_category_id || product.category_id === args.p_category_id) &&
      (!args.p_status || product.status === args.p_status) &&
      words.every((word) => text.includes(word))
    );
  });
  const from = args.p_offset ?? 0;
  return {
    total: found.length,
    items: found.slice(from, from + (args.p_limit ?? 25)).map((index) => ({
      id: products[index].id,
      title: products[index].title,
      title_ar: null,
      status: products[index].status,
      published_at: products[index].created_at,
      sku: products[index].sku,
      price: products[index].base_price,
      currency: "USD",
      stock_quantity: products[index].stock_quantity,
      track_inventory: true,
      variant_count: index < 3 ? 3 : 1,
      image_url: picture(index),
      is_member: members.includes(index),
      position: members.includes(index) ? members.indexOf(index) + 1 : null,
    })),
  };
};
// The variant list of one product (Redmi Note 14 Pro). Only the manager in its
// editor asks for expected costs, so the other pages keep one version a product.
const managedVariants = [
  ["Black / 256GB", "Black", "256GB", 329, 359, 5, true],
  ["Blue / 256GB", "Blue", "256GB", 329, null, 14, true],
  ["Natural Titanium / 512GB", "Natural Titanium", "512GB", 389, 419, 0, true],
  ["White / 128GB", "White", "128GB", 299, null, 3, false],
].map(([title, color, storage, price, compare, stock, is_active], index) => ({
  ...variants[2],
  id: index ? uuid(420 + index) : variants[2].id,
  title,
  sku: `SC-1002-${index + 1}`,
  barcode: `62900000${1200 + index}`,
  price,
  compare_at_price: compare,
  stock_quantity: stock,
  is_active,
  allow_backorder: false,
  sort_order: index * 10,
  image_url: index === 3 ? null : picture(2 - index),
  options: { color, storage, ...(index === 2 ? { RAM: "12GB" } : {}) },
  created_at: iso(30 - index),
  updated_at: iso(index),
}));

/** Two linked products: one with two suppliers, one whose link is paused. */
const supplierLink = (n, supplier, product, cost, extra = {}) => ({
  id: uuid(1400 + n),
  supplier_id: suppliers[supplier].id,
  product_id: products[product].id,
  variant_id: null,
  supplier_sku: null,
  supplier_product_name: null,
  unit_cost: cost,
  currency: "USD",
  min_order_quantity: 1,
  lead_time_days: null,
  is_preferred: false,
  is_active: true,
  notes: null,
  updated_at: iso(40),
  ...extra,
});
const supplierLinks = [
  supplierLink(1, 1, 3, 14, {
    is_preferred: true,
    supplier_sku: "ANK-30W",
    min_order_quantity: 10,
    lead_time_days: 7,
  }),
  supplierLink(2, 0, 3, 15.5),
  supplierLink(3, 2, 5, 31, { is_active: false }),
];

const tables = {
  store_collections: collections,
  cms_brands: brands,
  store_categories: categories,
  store_products: products,
  store_product_variants: variants,
  store_customers: customers,
  store_orders: orders,
  store_order_items: orderItems,
  store_product_images: productImages,
  store_suppliers: suppliers,
  store_purchase_orders: purchaseOrders,
  store_procurement_locations: locations,
  store_purchase_order_items: purchaseOrderItems,
  store_receivings: receivings,
  store_receiving_items: receivingItems,
  store_procurement_events: procurementEvents,
  store_supplier_products: supplierLinks,
  store_stock_levels: [
    { variant_id: variants[1].id, min_quantity: 5, max_quantity: 12 },
    { variant_id: variants[4].id, min_quantity: 10, max_quantity: 40 },
  ],
};

// Categories and brands as their own pages read them.
const catalogText = [
  ["Phones, tablets and watches from the Galaxy line.", "samsung.png", true],
  ["iPhone and everything around it.", "apple.svg", true],
  ["", "anker.svg", false],
  ["", "xiaomi.svg", false],
  ["Chargers, cables and hubs.", null, false],
];
brands.forEach((brand, index) => {
  const [description, logo, featured] = catalogText[index];
  Object.assign(brand, {
    description,
    logo_url: logo && `/brand-logos/${logo}`,
    cover_image_url: null,
    is_visible: index !== 4,
    is_featured: featured,
    sort_order: index + 1,
    seo_title: index ? null : "Samsung in Lebanon | Space Call",
    seo_description: null,
    created_at: iso(90 - index),
    updated_at: iso(index * 3),
  });
});
categories.forEach((category, index) => {
  Object.assign(category, {
    description: index ? "" : "Phones with official warranty and delivery to all of Lebanon.",
    image_url: null,
    icon: ["Smartphone", "BatteryCharging", "Cable", "Headphones"][index],
    sort_order: index + 1,
    is_featured: index < 2,
    seo_title: null,
    seo_description: null,
    created_at: iso(90 - index),
    updated_at: iso(index * 3),
  });
});
categories[0].spec_template = {
  sections: [
    {
      title: "Display",
      titleAr: "الشاشة",
      fields: [
        { key: "display_size", label: "Screen size", labelAr: "حجم الشاشة", unit: "inches" },
        { key: "display_type", label: "Panel technology", labelAr: "نوع الشاشة" },
      ],
    },
    {
      title: "Performance",
      titleAr: "الأداء",
      fields: [{ key: "ram", label: "RAM", labelAr: "الرام", unit: "GB" }],
    },
  ],
};
tables.store_collection_products = collectionMembers.flatMap((members, index) =>
  members.map((member) => ({
    collection_id: collections[index].id,
    product_id: products[member].id,
  })),
);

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
  get_dashboard_order_serial_assignments: (args) => {
    const lines = orderItems.filter((item) => item.order_id === args.p_order_id);
    return orderSerials.filter((serial) => lines.some((line) => line.id === serial.lineId));
  },
  get_billing_settings: () => billingSettings,
  list_invoices: (args) => listInvoices(args),
  get_invoice: (args) => invoices.find((invoice) => invoice.id === args.p_invoice_id) ?? null,
  support_inbox_unread: () => 2,
  search_collection_products: collectionProducts,
  dashboard_inventory_products_page: inventoryPage,
  dashboard_inventory_summary: ({ p_threshold }) => ({
    total_units: 72,
    variant_count: variants.length,
    low_count: variants.filter((row) => row.stock_quantity > 0 && row.stock_quantity <= p_threshold)
      .length,
    out_count: variants.filter((row) => row.stock_quantity <= 0).length,
  }),
};

// Devices and warranty of two orders: one phone waits for its scan, one is sold.
Object.assign(orderItems.find((item) => item.order_id === orders[2].id), {
  warranty_snapshot: { type: "local", provider: "Space Call", duration: 12, unit: "months", start: "sale", terms: "" },
});
Object.assign(orderItems.find((item) => item.order_id === orders[4].id), {
  warranty_snapshot: { type: "international", provider: "Apple", duration: 12, unit: "months", start: "activation", terms: "Screen damage is not covered." },
  warranty_sale_date: orders[4].created_at.slice(0, 10),
});
const orderSerials = [
  [2, "RN14P-000212", "356789100000212", null],
  [4, "IP16P-000441", "356789100000441", iso(8)],
].map(([order, serialNumber, imei1, soldAt], index) => ({
  id: uuid(690 + index),
  lineId: orderItems.find((item) => item.order_id === orders[order].id).id,
  serialNumber,
  imei1,
  imei2: null,
  verifiedAt: soldAt,
  soldAt,
  releasedAt: null,
  cancellationReturnAt: null,
  releaseReason: null,
}));

const billingSettings = {
  businessName: "Space Call",
  taxNumber: "123456-601",
  businessAddress: "Hamra, Beirut",
  businessPhone: "+961 1 000 000",
  secondaryCurrency: "LBP",
  exchangeRate: 89500,
  secondaryRounding: 1000,
  taxEnabled: true,
  taxRate: 11,
  taxInclusive: true,
  taxLabel: "TVA",
  invoicePrefix: "INV",
  creditNotePrefix: "CN",
  maxCashierDiscountPercent: 20,
  maxCashierPayOutUsd: 50,
  requireOpenShift: true,
  footerEn: "Thank you for choosing Space Call",
  footerAr: "شكرًا لاختياركم Space Call",
  version: 1,
  updatedAt: iso(20),
  canEdit: true,
};
// kind, status, channel, customer, products, paid, days ago
const invoices = [
  ["invoice", "unpaid", "web", "Rami Haddad", [0, 3], 0, 0.4],
  ["invoice", "partial", "web", "Lea Khoury", [2, 4], 200, 1.2],
  ["credit_note", "refunded", "pos", "Omar Saleh", [6], 219, 2.1],
  ["invoice", "paid", "pos", "Walk-in customer", [6, 3], 243.99, 2.4],
  ["invoice", "refunded", "pos", "Nour Abi Nader", [2], 329, 5.3],
  ["invoice", "paid", "web", "Karim Jaber", [1], 1099, 8.2],
  ["invoice", "void", "web", "Lea Khoury", [5], 0, 11.6],
].map(([kind, status, channel, customerName, lines, paidTotal, days], index) => {
  const total = Math.round(lines.reduce((sum, line) => sum + products[line].base_price, 0) * 100) / 100;
  const note = kind === "credit_note";
  return {
    id: uuid(1101 + index),
    kind,
    number: note ? "CN-000009" : `INV-${String(148 - index).padStart(6, "0")}`,
    orderId: orders[index % orders.length].id,
    orderNumber: orders[index % orders.length].public_order_number,
    originalInvoiceId: note ? uuid(1104) : null,
    originalNumber: note ? "INV-000145" : null,
    channel,
    status,
    customerName,
    customerTaxNumber: null,
    currency: "USD",
    secondaryCurrency: "LBP",
    exchangeRate: 89500,
    subtotal: total,
    discountTotal: 0,
    shippingTotal: 0,
    taxLabel: "TVA",
    taxRate: 11,
    taxInclusive: true,
    taxTotal: Math.round((total - total / 1.11) * 100) / 100,
    total,
    paidTotal,
    creditedTotal: index === 3 ? 219 : status === "refunded" && !note ? total : 0,
    changeTotal: 0,
    notes: null,
    reason: note ? "Customer changed their mind" : status === "void" ? "Entered twice" : null,
    shiftId: null,
    issuedAt: iso(days),
    version: 1,
    lines: lines.map((line, position) => ({
      id: uuid(1120 + index * 5 + position),
      position,
      productId: products[line].id,
      variantId: variants[line].id,
      title: products[line].title,
      variantTitle: line < 3 ? "Black" : null,
      sku: products[line].sku,
      quantity: 1,
      unitPrice: products[line].base_price,
      discountTotal: 0,
      lineTotal: products[line].base_price,
      allocatedTotal: products[line].base_price,
      taxTotal: 0,
      returnedQuantity: (index === 3 && position === 0) || (status === "refunded" && !note) ? 1 : 0,
      serials: line === 1 ? ["356789100000441"] : [],
      refundedTotal: 0,
      refundedTax: 0,
      returnedSerials: [],
    })),
    payments: paidTotal
      ? [
          {
            id: uuid(1160 + index),
            kind: note ? "refund" : "payment",
            method: index === 1 ? "whish" : "cash",
            currency: "USD",
            amount: paidTotal,
            amountUsd: paidTotal,
            exchangeRate: 89500,
            reference: index === 1 ? "WH-88213" : null,
            createdAt: iso(days),
          },
        ]
      : [],
    creditNotes:
      index === 3 ? [{ id: uuid(1103), number: "CN-000009", total: 219, issuedAt: iso(2.1) }] : [],
  };
});
const listInvoices = (args) => {
  const search = (args.p_search ?? "").toLowerCase();
  const rows = invoices.filter(
    (row) =>
      (!args.p_kind || row.kind === args.p_kind) &&
      (!args.p_status || row.status === args.p_status) &&
      (!args.p_channel || row.channel === args.p_channel) &&
      (!args.p_from || row.issuedAt >= args.p_from) &&
      (!args.p_to || row.issuedAt < args.p_to) &&
      `${row.number} ${row.customerName} ${row.orderNumber}`.toLowerCase().includes(search),
  );
  const sum = (kept, value) =>
    Math.round(kept.reduce((all, row) => all + value(row), 0) * 100) / 100;
  const sold = rows.filter((row) => row.kind === "invoice" && row.status !== "void");
  return {
    total: rows.length,
    summary: {
      invoiced: sum(sold, (row) => row.total),
      credited: sum(rows.filter((row) => row.kind === "credit_note"), (row) => row.total),
      outstanding: sum(sold, (row) => row.total - row.paidTotal),
      tax: sum(sold, (row) => row.taxTotal),
    },
    rows: rows.slice(args.p_offset ?? 0, (args.p_offset ?? 0) + (args.p_limit ?? 25)),
  };
};

// The register: one open shift, and the same products to scan or search.
products.forEach((product, index) =>
  Object.assign(product, { currency: "USD", best_seller: index === 0 || index === 6 }),
);
const openedToday = new Date();
openedToday.setHours(9, 2, 0, 0);
let posShift = {
  id: uuid(1201),
  number: 7,
  registerLabel: "Main",
  status: "open",
  openedAt: openedToday.toISOString(),
  openingUsd: 100,
  openingSecondary: 2000000,
  secondaryCurrency: "LBP",
  closedAt: null,
  countedUsd: null,
  countedSecondary: null,
  expectedUsd: 120,
  expectedSecondary: 2000000,
  notes: null,
  salesCount: 3,
  returnsCount: 0,
  salesTotal: 372.99,
  returnsTotal: 0,
  byMethod: [
    { method: "cash", currency: "USD", kind: "payment", amount: 45, amountUsd: 45 },
    { method: "card", currency: "USD", kind: "payment", amount: 329, amountUsd: 329 },
    { method: "cash", currency: "USD", kind: "change", amount: 1.01, amountUsd: 1.01 },
  ],
  cashMovements: [
    {
      id: uuid(1211),
      kind: "pay_out",
      currency: "USD",
      amount: 25,
      reason: "توصيل",
      createdAt: openedToday.toISOString(),
    },
  ],
};
const posItem = (product, serial = null) => {
  const index = products.indexOf(product);
  const variant = variants.find((row) => row.product_id === product.id);
  return {
    productId: product.id,
    variantId: variant.id,
    title: product.title,
    titleAr: product.title_ar,
    variantTitle: variant.title,
    sku: variant.sku,
    barcode: variant.barcode,
    price: variant.price,
    currency: "USD",
    stock: variant.stock_quantity,
    trackInventory: true,
    allowBackorder: false,
    serialTracking: index < 3,
    imageUrl: picture(index),
    matchedSerial: serial,
  };
};
Object.assign(rpcs, {
  pos_current_shift: () => posShift,
  pos_shift_summary: () => posShift,
  pos_open_shift: (args) =>
    (posShift = {
      ...posShift,
      registerLabel: args.p_register_label,
      openingUsd: args.p_opening_usd,
      openingSecondary: args.p_opening_secondary,
    }),
  pos_catalog_search: (args) => {
    const words = (args.p_query ?? "").trim().toLowerCase();
    if (words === "356789100004821") return [posItem(products[0], words)];
    return products
      .filter(
        (product) =>
          product.status === "active" &&
          [product.title, product.sku, product.barcode].some((value) =>
            value.toLowerCase().includes(words),
          ),
      )
      .map((product) => posItem(product));
  },
});

const json = (body, total) => ({
  status: 200,
  contentType: "application/json",
  headers: {
    "content-range": total === undefined ? "*/*" : `0-${Math.max(0, total - 1)}/${total}`,
    "access-control-expose-headers": "content-range",
  },
  body: JSON.stringify(body),
});

/** One customer's orders by phone, newest first; Nour also has two older ones. */
const customerOrders = (args) => {
  const customer = customers.find((row) => row.id === args.p_customer_id);
  const own = orders.filter((order) => order.customer_phone === customer?.phone);
  const older =
    customer?.name === "Nour Abi Nader"
      ? [
          ["60336-23401", 1149, 44],
          ["60336-23377", 732, 71],
        ].map(([number, total, days], index) => ({
          ...own[0],
          id: uuid(611 + index),
          order_number: number,
          public_order_number: number,
          status: "delivered",
          payment_status: "paid",
          total,
          subtotal: total,
          created_at: iso(days),
          updated_at: iso(days),
        }))
      : [];
  return [...own, ...older].slice(args.p_offset, args.p_offset + args.p_limit);
};
rpcs.get_store_customer_orders_page = customerOrders;
rpcs.receiving_scan_state = scanState;
rpcs.receiving_scan_exceptions = () => [];
rpcs.dashboard_supplier_mapping_suggestions = () => [
  {
    supplier_id: suppliers[0].id,
    product_id: products[0].id,
    variant_id: null,
    last_unit_cost: 905,
    currency: "USD",
    last_ordered_at: iso(200),
    order_count: 2,
    total_quantity: 14,
  },
];

/** The customers list in the order it asks for, with its own filters. */
function customerRows(rows, params) {
  let kept = rows;
  const atLeast = params.get("total_orders")?.match(/^gte\.(\d+)$/);
  if (atLeast) kept = kept.filter((row) => row.total_orders >= Number(atLeast[1]));
  const words = params.get("or")?.match(/name\.ilike\.%(.*?)%/)?.[1]?.toLowerCase();
  if (words)
    kept = kept.filter((row) =>
      [row.name, row.phone, row.email, row.city].some((value) =>
        value?.toLowerCase().includes(words),
      ),
    );
  const [column, direction] = (params.get("order") ?? "").split(",")[0].split(".");
  if (!column || column === "id") return kept;
  return [...kept].sort((a, b) => {
    const [x, y] = direction === "desc" ? [b[column], a[column]] : [a[column], b[column]];
    return x === y ? 0 : (x ?? "") > (y ?? "") ? 1 : -1;
  });
}

/** Applies the plain eq., neq. and in.() filters of a request to made-up rows. */
function filterRows(rows, params) {
  let kept = rows;
  for (const [key, value] of params) {
    if (!rows.length || !(key in rows[0])) continue;
    const [, op, operand] = value.match(/^(eq|neq|in)\.(.*)$/) ?? [];
    if (op === "eq") kept = kept.filter((row) => String(row[key]) === operand);
    if (op === "neq") kept = kept.filter((row) => String(row[key]) !== operand);
    if (op === "in") {
      const wanted = new Set(operand.replace(/^\(|\)$/g, "").split(",").map((id) => id.replaceAll('"', "")));
      kept = kept.filter((row) => wanted.has(String(row[key])));
    }
  }
  return kept;
}

// The sales ledger and the analytics report: finished orders of the last month.
tables.store_sales ??= Array.from({ length: 14 }, (_, index) => ({
  id: uuid(2701 + index),
  order_id: orders[index % orders.length].id,
  order_number: 60336000 + index,
  customer_name: customers[index % 4].name,
  customer_phone: index === 3 ? null : customers[index % 4].phone,
  payment_method: ["whish", "cash_on_delivery", "cash", "card"][index % 4],
  payment_status: index === 5 ? "partially_refunded" : index === 7 ? "pending" : "paid",
  currency: "USD",
  subtotal: [1149, 24.99, 351.99, 329, 1099, 12, 54][index % 7],
  shipping_total: index % 2 ? 0 : 2,
  discount_total: 0,
  total: [1151, 24.99, 353.99, 329, 1101, 12, 56][index % 7],
  completed_at: iso(index * 2 + 0.3),
}));
const analyticsProduct = (index, units, previousUnits) => ({
  productId: products[index].id,
  title: products[index].title,
  sku: variants[index].sku,
  image: `/__sample-art/${index}.svg`,
  units,
  orders: Math.ceil(units * 0.8),
  revenue: units * products[index].base_price,
  stock: variants[index].stock_quantity,
  previousUnits,
});
rpcs.get_dashboard_analytics_snapshot ??= (args) => {
  const day = 86400000;
  const [start, end] = [Date.parse(args.p_start), Date.parse(args.p_end)];
  const days = Math.max(1, Math.ceil((end - start) / day));
  const at = (time) => new Date(time).toISOString();
  const trend = Array.from({ length: days }, (_, index) => ({
    date: at(start + index * day),
    previousDate: at(start - (end - start) + index * day),
    revenue: [420, 1180, 640, 0, 980, 1510, 730][index % 7] + (index % 5) * 40,
    orders: [2, 4, 3, 0, 3, 5, 2][index % 7],
    previousRevenue: args.p_compare ? [380, 900, 700, 120, 640, 1100, 690][index % 7] : null,
    previousOrders: args.p_compare ? [2, 3, 3, 1, 2, 4, 2][index % 7] : null,
  }));
  const sum = (key) => trend.reduce((total, point) => total + (point[key] ?? 0), 0);
  const metrics = (revenue, count) => ({
    grossSales: Math.round(revenue * 1.04),
    netSales: revenue,
    orders: count,
    paidOrders: Math.round(count * 0.9),
    aov: Math.round((revenue / Math.max(1, Math.round(count * 0.9))) * 100) / 100,
  });
  return {
    periodStart: args.p_start,
    periodEnd: args.p_end,
    previousStart: args.p_compare ? at(start - (end - start)) : null,
    previousEnd: args.p_compare ? args.p_start : null,
    currency: args.p_currency,
    currencies: ["USD", "LBP"],
    current: metrics(sum("revenue"), sum("orders")),
    previous: args.p_compare ? metrics(sum("previousRevenue"), sum("previousOrders")) : null,
    catalog: {
      customers: 156,
      products: products.length,
      totalUnits: 72,
      lowStock: 4,
      criticalStock: 2,
      outOfStock: 1,
      visibleBrands: 4,
    },
    trend,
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
    topBrands: [
      { brandId: "b1", name: "Samsung", revenue: 9800, share: 52.4 },
      { brandId: "b2", name: "Apple", revenue: 6200, share: 33.2 },
      { brandId: "b3", name: "Anker", revenue: 1430, share: 7.6 },
    ],
    products: {
      topSelling: [analyticsProduct(3, 24, 20), analyticsProduct(0, 9, 11), analyticsProduct(1, 6, 6)],
      lowestPerforming: [analyticsProduct(5, 0, 2), analyticsProduct(4, 1, 0)],
      highestRevenue: [analyticsProduct(0, 9, 11), analyticsProduct(1, 6, 6), analyticsProduct(2, 5, 3)],
      restock: [analyticsProduct(4, 1, 0), analyticsProduct(1, 6, 6), analyticsProduct(0, 9, 11)],
    },
  };
};
rpcs.get_dashboard_inventory_alerts ??= (args) => {
  const status = (stock) => (stock <= 0 ? "out" : stock <= 3 ? "critical" : "low");
  const rows = variants
    .map((variant, index) => ({
      productId: products[index].id,
      variantId: variant.id,
      title: products[index].title,
      sku: variant.sku,
      variant: "",
      stock: variant.stock_quantity,
      threshold: 10,
      status: status(variant.stock_quantity),
      image: `/__sample-art/${index}.svg`,
    }))
    .filter((row) => row.stock <= 10 && (args.p_status === "all" || row.status === args.p_status))
    .filter((row) => `${row.title} ${row.sku}`.toLowerCase().includes((args.p_search ?? "").toLowerCase()))
    .sort((a, b) => a.stock - b.stock);
  return { items: rows.slice(0, 8), total: rows.length, page: args.p_page, pageSize: 8 };
};

// What the inventory page reads around the stock: costs, movements and open purchase orders.
variants.forEach((variant, index) => {
  variant.average_cost = Math.round(products[index].base_price * 78) / 100;
});
tables.store_inventory_movements ??= [
  [0, "sale", -1, "order", "60336-23430", null, 0.4],
  [0, "purchase", 5, "receiving", "GRN-0031", "Box opened, all sealed", 8],
  [0, "adjustment", -2, "manual_dashboard", null, "Inventory dashboard decrease", 12],
  [1, "sale", -1, "order", "60336-23434", null, 8],
  [3, "adjustment", 5, "manual_dashboard", null, "Inventory dashboard increase", 1.2],
].map(([product, type, delta, source, reference, note, days], index) => ({
  id: uuid(1901 + index),
  product_id: products[product].id,
  variant_id: variants[product].id,
  movement_type: type,
  quantity_delta: delta,
  reference_type: source,
  reference_id: reference,
  note,
  created_by: index % 2 ? uuid(1) : null,
  created_at: iso(days),
}));
const openOrderItems = [
  [1, 4, 857],
  [4, 10, 9],
].map(([product, units, cost], index) => ({
  id: uuid(1931 + index),
  purchase_order_id: purchaseOrders.find((po) => po.status === "ordered").id,
  product_id: products[product].id,
  variant_id: variants[product].id,
  sku_snapshot: products[product].sku,
  title_snapshot: products[product].title,
  expected_quantity: units,
  foc_quantity: 0,
  unit_cost: cost,
}));
if (!tables.store_purchase_order_items?.some((item) => item.expected_quantity))
  (tables.store_purchase_order_items ??= []).push(...openOrderItems);
// Support chats, as in the approved picture. Only the Messages page gets them:
// elsewhere an unread chat would put the reply alert over every screenshot.
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const chatSeed = [
  { person: 0, minutes: 2, body: "طيب والفضي فيكن توصلولي ياه بكرا؟", unread: 2, product_inquiry: true },
  { person: 1, minutes: 65, body: "تمام وصل الطلب شكراً كتير", unread: 0, category: "delivery", sender: "support" },
  { person: 2, minutes: 185, body: "قديش التوصيل لجبيل؟", unread: 1 },
  { person: 3, minutes: 1500, body: "فيك تبعتلي فاتورة بإسم الشركة؟", unread: 0, category: "order" },
  { person: null, minutes: 1700, body: "هل عندكن تقسيط؟", unread: 0, closed: true },
];
const chatAccount = (chat, index) => uuid(chat.person === null ? 559 : 551 + index);
const chatProduct = (index) => ({
  product_id: products[index].id,
  variant_id: variants[index].id,
  handle: products[index].handle,
  title: products[index].title,
  title_ar: null,
  image: picture(index),
  variant: "Black",
  options: {},
  price: products[index].base_price,
  compare_at: products[index].compare_at_price,
  currency: "USD",
  available: true,
});
const chatMessage = (n, customer, sender, minutes, body, extra = {}) => ({
  id: uuid(n),
  customer_id: customer,
  sender,
  body,
  created_at: ago(minutes),
  delivered_at: ago(minutes - 1),
  read_at: ago(minutes - 1),
  ...extra,
});
Object.assign(rpcs, {
  support_inbox_v2: (args) => {
    if (args.p_offset) return [];
    const term = (args.p_search ?? "").toLowerCase();
    return chatSeed
      .map((chat, index) => ({
        customer_id: chatAccount(chat, index),
        sender: chat.sender ?? "customer",
        body: chat.body,
        created_at: ago(chat.minutes),
        unread_count: chat.unread,
        product_inquiry: Boolean(chat.product_inquiry),
        category: chat.category ?? "",
        closed: Boolean(chat.closed),
        blocked: false,
        pinned: false,
        archived: false,
      }))
      .filter((row, index) => {
        const name = customers[chatSeed[index].person]?.name ?? "";
        if (term && !(row.body + name).toLowerCase().includes(term)) return false;
        if (args.p_filter === "needs_reply") return row.sender === "customer" && !row.closed;
        if (args.p_filter === "unread") return row.unread_count > 0;
        if (args.p_filter === "open") return !row.closed;
        if (args.p_filter === "closed") return row.closed;
        return args.p_filter === "all";
      });
  },
  support_customer_profiles: (args) =>
    chatSeed
      .map((chat, index) => {
        const person = customers[chat.person];
        return {
          customer_id: chatAccount(chat, index),
          full_name: person?.name ?? "",
          phone: person?.phone ?? "",
          email: person?.email ?? "",
          phone_verified: index !== 2,
          google_account: index === 1,
          avatar_url: "",
          order_count: [2, 2, 1, 1, 0][index],
          account_created_at: iso(200 - index * 30),
        };
      })
      .filter((row) => args.p_customer_ids.includes(row.customer_id)),
  read_store_support_thread: (args) => {
    const index = chatSeed.findIndex((chat, n) => chatAccount(chat, n) === args.p_customer_id);
    const chat = chatSeed[index];
    const customer = args.p_customer_id;
    const messages = !chat
      ? []
      : index
        ? [chatMessage(1300 + index, customer, chat.sender ?? "customer", chat.minutes, chat.body)]
        : [
            chatMessage(1400, customer, "customer", 5, "مرحبا، بدي اعرف إذا الـ S25 Ultra متوفر بالأخضر؟", {
              product_context: chatProduct(0),
            }),
            chatMessage(1401, customer, "support", 3, "أهلين Rami، الأخضر خلص هلق، بس الأسود والفضي متوفرين بنفس السعر"),
            chatMessage(1402, customer, "customer", 2, chat.body),
          ];
    return { messages, has_older: false, has_newer: false, media_available: false };
  },
  support_conversation_lifecycle: (args) => {
    const closed = chatSeed.some((chat, index) => chat.closed && chatAccount(chat, index) === args.p_customer_id);
    return {
      blocked: false,
      closure_id: closed ? uuid(1500) : null,
      closed_at: closed ? ago(1600) : null,
      closed_by: closed ? "support" : null,
      rating: null,
    };
  },
  support_inbox_action: () => ({
    pinned: false,
    archived: false,
    category: "",
    note: "",
  }),
  support_security_log: () => ({
    alerts: 0,
    events: [
      { id: 1, kind: "turned_on", who: "reviewer@example.test", account: true, attempts: 1, at: iso(20), alert: false },
    ],
    renewals: [{ id: uuid(1701), chat: "Rami Haddad", version: 2, at: iso(3) }],
  }),
  support_access_log: () => [
    { who: "reviewer@example.test", purpose: "open", messages: 3, first_at: iso(1), last_at: ago(4) },
  ],
  support_quick_replies: () => [{ id: uuid(1600), body: "المحل فاتح من 10 لـ 8." }],
});
// The storefront's product lookup, for "the product they ask about": green has sold out.
function chatProductLookup(url) {
  const handle = url.searchParams.get("handle")?.replace(/^eq\./, "");
  const product = products.find((row) => row.handle === handle);
  if (!product || !(url.searchParams.get("select") ?? "").includes("variants:")) return undefined;
  const variant = variants.find((row) => row.product_id === product.id);
  const pictures = productImages.filter((row) => row.product_id === product.id);
  return {
    ...product,
    currency: "USD",
    variants: [
      { ...variant, title: "Black", is_active: true, track_inventory: true, allow_backorder: false, stock_quantity: product.stock_quantity },
      { ...variant, id: uuid(1700), title: "Green", is_active: true, track_inventory: true, allow_backorder: false, stock_quantity: 0 },
    ],
    images: pictures.map((row) => ({ ...row, alt_text: row.alt, thumbnail_url: null })),
    links: [],
    brand: brands.find((row) => row.id === product.brand_id) ?? null,
    category: categories.find((row) => row.id === product.category_id) ?? null,
  };
}
const chatSecurity = {
  enabled: true,
  master_id: "sample",
  worker_key: "sample",
  messages: 9,
  waiting: 0,
  old_keys: 0,
  missing_keys: 0,
  alerts: 0,
  slots: [],
};
// Reviews and questions waiting for the shop.
const feedbackRows = [
  ["review", 5, "التوصيل كان سريع والجهاز أصلي مع كفالة. شكراً Space Call!", "pending", null, null, 0, 0.1, 0],
  ["question", null, "هل الشاحن بيشحن آيفون 16 بسرعة؟", "pending", null, null, 0, 0.6, 3],
  ["review", 2, "الكابل وقف بعد أسبوعين، بدي بدّله.", "pending", null, null, 2, 1.4, 4],
  ["review", 4, "Great sound, the case is a little big.", "published", "Thank you! The case also holds a full extra charge.", null, 0, 6, 6],
  ["review", 1, "Buy cheaper at another-shop.example", "hidden", null, "Advertising for another shop", 1, 9, 2],
].map(([kind, rating, body, state, reply, reason, reports, days, product], index) => ({
  id: uuid(1801 + index),
  kind,
  rating,
  body,
  state,
  reply,
  moderation_reason: reason,
  updated_at: ago(days * 1440),
  product_title: products[product].title,
  reports,
}));
rpcs.list_product_feedback_admin = (args) =>
  args.p_offset ? [] : feedbackRows.filter((row) => !args.p_state || row.state === args.p_state);
// Settings: the store's own values, the team, and what happened lately.
Object.assign(tables, {
  cms_site_settings: [
    ["site_name", "Space Call"],
    ["brand_color", "#2563eb"],
    ["tagline_en", "Everything for your phone"],
    ["tagline_ar", "كل شي للتليفون"],
    ["whatsapp_number", "96170123456"],
    ["store_phone", "+961 1 234 567"],
    ["store_email", "hello@space-call.example"],
    ["support_email", "support@space-call.example"],
    ["address_line", "شارع الحمرا، بناية النجمة"],
    ["city", "بيروت"],
    ["country_code", "LB"],
    ["instagram_url", "https://instagram.com/spacecall.example"],
    ["facebook_url", "https://facebook.com/spacecall.example"],
    ["x_url", ""],
    ["youtube_url", ""],
    ["tiktok_url", ""],
    ["delivery_fee", "2.00"],
  ].map(([key, value_text]) => ({ key, value_text, value_json: null, is_public: true })),
  store_catalog_audit_log: [
    ["update", "product", 0, 0.1],
    ["insert", "product", 3, 0.6],
    ["update", "variant", 2, 1.2],
    ["category_merged", "store_category", null, 3],
    ["delete", "product", null, 6],
  ].map(([action, entity_type, product, days], index) => ({
    id: index + 1,
    action,
    entity_type,
    product_id: product === null ? null : products[product].id,
    created_at: iso(days),
  })),
  cms_audit_log: [
    ["publish", "hero_slide", 0.3],
    ["update", "site_setting", 2],
  ].map(([action, entity_type, days], index) => ({
    id: uuid(1901 + index),
    action,
    entity_type,
    created_at: iso(days),
  })),
});
tables.dashboard_security_events = [
  ["login_success", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36", 0.1],
  ["passkey_registered", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1", 3],
  ["signout_others", "Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/131.0 Safari/537.36", 9],
].map(([event_type, user_agent, days], index) => ({
  id: uuid(1950 + index),
  event_type,
  user_agent,
  metadata: {},
  created_at: iso(days),
}));
const passkeys = [
  ["MacBook Pro", 90, 0.1],
  ["iPhone 16", 3, null],
].map(([friendly_name, added, used], index) => ({
  id: uuid(1970 + index),
  friendly_name,
  created_at: iso(added),
  last_used_at: used === null ? null : iso(used),
}));
// Asked for one row (the signed-in person's role) the shared answer stands.
const staffRows = [
  ["admin", true, 210],
  ["editor", true, 96],
  ["staff", false, 12],
].map(([role, enrolled, days], index) => ({
  user_id: uuid(2001 + index),
  role,
  mfa_required: true,
  mfa_enrolled_at: enrolled ? iso(days - 1) : null,
  created_at: iso(days),
}));
// Repairs: a small workshop with its catalog, its team and eight devices.
const careId = (number) => uuid(3100 + number);
const careStatuses = [
  "received",
  "in_repair",
  "awaiting_approval",
  "requested",
  "ready_for_pickup",
  "waiting_parts",
  "delivered",
  "on_hold",
];
const careTypes = [
  ["smartphone", "Smartphone", "هاتف ذكي", "required", "optional"],
  ["laptop", "Laptop", "لابتوب", "hidden", "required"],
  ["smartwatch", "Smartwatch", "ساعة ذكية", "hidden", "optional"],
].map(([slug, name_en, name_ar, imei_policy, serial_policy], index) => ({
  id: careId(20 + index),
  category_id: careId(10 + Math.min(index, 1)),
  slug,
  name_en,
  name_ar,
  imei_policy,
  serial_policy,
  is_active: true,
  sort_order: index,
}));
tables.repair_device_types ??= careTypes;
tables.repair_device_categories ??= [
  ["phones", "Phones", "هواتف"],
  ["computers", "Computers and wearables", "كمبيوتر وأجهزة ذكية"],
  ["audio", "Audio", "صوتيات"],
].map(([slug, name_en, name_ar], index) => ({
  id: careId(10 + index),
  parent_id: null,
  slug,
  name_en,
  name_ar,
  description: null,
  is_active: index < 2,
  sort_order: index,
}));
tables.repair_device_brands ??= ["Apple", "Samsung", "Lenovo"].map((name, index) => ({
  id: careId(30 + index),
  slug: name.toLowerCase(),
  name,
  is_active: true,
}));
tables.repair_device_models ??= ["iPhone 14", "Galaxy S23", "ThinkPad T14"].map((name, index) => ({
  id: careId(40 + index),
  brand_id: careId(30 + index),
  device_type_id: careTypes[index === 2 ? 1 : 0].id,
  name,
  is_active: true,
}));
const careFields = [
  ["storage", "Storage", "التخزين", "select", ["128 GB", "256 GB"], true],
  ["under_warranty", "Under warranty", "تحت الكفالة", "boolean", [], false],
  ["damage", "Visible damage", "أضرار ظاهرة", "multiselect", ["Screen", "Back glass", "Frame"], false],
].map(([key, label_en, label_ar, data_type, options, is_required], index) => ({
  id: careId(50 + index),
  category_id: careId(10),
  device_type_id: null,
  key,
  label_en,
  label_ar,
  data_type,
  options,
  is_required,
  min_value: null,
  max_value: null,
  max_length: null,
  is_active: true,
  sort_order: index,
}));
tables.repair_field_definitions ??= careFields;
tables.repair_staff ??= [
  ["Karim Nassar", ["care.technician"], true],
  ["Maya Fares", ["care.manage", "care.reception", "care.reports"], true],
  ["Tony Saab", ["care.technician", "care.reception"], false],
].map(([display_name, capabilities, is_active], index) => ({
  user_id: careId(60 + index),
  display_name,
  capabilities,
  is_active,
  created_at: iso(90),
  updated_at: iso(3),
}));
tables.repair_settings ??= [
  {
    care_enabled: true,
    public_tracking_enabled: false,
    guest_submissions_enabled: false,
    customer_portal_enabled: false,
    pickup_enabled: false,
    reference_prefix: "SCR",
    tracking_secret_ttl_days: 180,
    terms_version: "2026-12",
    version: 4,
    updated_at: iso(5),
  },
];
tables.repair_status_transitions ??= [
  ["received", "inspection", false],
  ["received", "on_hold", true],
  ["received", "cancelled", true],
  ["in_repair", "quality_control", false],
  ["in_repair", "waiting_parts", false],
  ["in_repair", "on_hold", true],
  ["requested", "received", false],
  ["requested", "cancelled", true],
  ["ready_for_pickup", "delivered", false],
].map(([from_status, to_status, requires_reason]) => ({
  from_status,
  to_status,
  required_capability: "care.manage",
  requires_reason,
  customer_visible: true,
  is_active: true,
}));
const careLabel = (index) => ({
  category_en: index % 3 === 2 ? "Computers and wearables" : "Phones",
  category_ar: index % 3 === 2 ? "كمبيوتر وأجهزة ذكية" : "هواتف",
  type_en: index % 3 === 2 ? "Laptop" : "Smartphone",
  type_ar: index % 3 === 2 ? "لابتوب" : "هاتف ذكي",
  brand: ["Apple", "Samsung", "Lenovo"][index % 3],
  model: ["iPhone 14", "Galaxy S23", "ThinkPad T14"][index % 3],
  custom_name: null,
});
const careRepairs = careStatuses.map((status, index) => ({
  id: careId(70 + index),
  reference: `SCR-2026-00${41 - index}`,
  status,
  hold_from_status: status === "on_hold" ? "in_repair" : null,
  priority: ["high", "normal", "normal", "low", "normal", "urgent", "normal", "normal"][index],
  source: index === 3 ? "customer_portal" : "in_store",
  service_mode: "in_store",
  contact_name: customers[index % 4].name,
  contact_phone: customers[index % 4].phone,
  contact_email: customers[index % 4].email,
  preferred_channel: "whatsapp",
  device: careLabel(index),
  assigned_technician_id: index === 0 || index === 3 ? null : careId(60),
  expected_completion_at: iso(-3),
  created_at: iso(index * 1.4 + 0.2),
  updated_at: iso(index),
  version: 3,
}));
rpcs.care_my_access ??= () => ({ capabilities: ["care.admin"] });
rpcs.care_device_fields ??= (args) => (args.p_category_id === careId(10) ? careFields : []);
rpcs.care_list_repairs ??= (args) => {
  const { statuses, priority, search } = args.p_filters ?? {};
  const rows = careRepairs.filter(
    (row) =>
      (!statuses || statuses.includes(row.status)) &&
      (!priority || row.priority === priority) &&
      (!search || `${row.reference} ${row.contact_name}`.toLowerCase().includes(search.toLowerCase())),
  );
  return { total: rows.length, page: args.p_page, page_size: args.p_page_size, rows: rows.slice(0, args.p_page_size) };
};
rpcs.care_get_repair ??= (args) => {
  const row = careRepairs.find((item) => item.id === args.p_repair_id) ?? careRepairs[1];
  return {
    repair: {
      ...row,
      device_id: careId(90),
      customer_user_id: null,
      store_customer_id: customers[0].id ?? uuid(501),
      problem_category: "Screen",
      problem_description: "الشاشة عم تطفي لحالها بعد ما وقع التلفون، واللمس ما بيشتغل من فوق.",
      symptoms: "خطوط خضرا على الطرف",
      issue_started_on: "2026-12-10",
      intake_condition: { notes: "خدوش خفيفة على الظهر" },
      accessories: ["Charger", "غطاء"],
      customer_note: null,
      received_at: iso(1),
      completed_at: null,
      delivered_at: null,
      closed_at: null,
    },
    device: {
      id: careId(90),
      category_id: careId(10),
      device_type_id: careTypes[0].id,
      brand_id: careId(30),
      model_id: careId(40),
      custom_name: null,
      serial_number: "F2LX9K0PQ1",
      imei: "352099001761481",
      description: null,
      attributes: { storage: "128 GB", under_warranty: false },
      label: row.device,
    },
    history: [
      ["received", "staff", null, null, 1.2],
      ["inspection", "staff", null, "عم نفحص الشاشة واللمس.", 0.9],
      ["in_repair", "staff", "وصلت القطعة", "بلّشنا نبدّل الشاشة.", 0.3],
    ].map(([to_status, actor_kind, reason, customer_message, days], index) => ({
      id: careId(91 + index),
      from_status: null,
      to_status,
      actor_user_id: careId(61),
      actor_kind,
      reason,
      customer_message,
      customer_visible: index !== 2,
      created_at: iso(days),
    })),
    assignments: row.assigned_technician_id
      ? [
          { id: careId(95), assignee_user_id: careId(60), status: "active", assigned_by: careId(61), reason: null, assigned_at: iso(0.8), ended_at: null, end_reason: null },
          { id: careId(96), assignee_user_id: careId(62), status: "ended", assigned_by: careId(61), reason: null, assigned_at: iso(1.1), ended_at: iso(0.8), end_reason: "بإجازة" },
        ]
      : [],
    internal_notes: [
      { id: careId(97), author_user_id: careId(60), body: "القطعة الأصلية موجودة بالمخزن.", created_at: iso(0.5) },
    ],
    tracking: { active: true, issued_at: iso(1.2), expires_at: iso(-170), last_used_at: null },
  };
};
rpcs.care_rotate_tracking_credential ??= () => ({ reference: careRepairs[1].reference, tracking_secret: "K7QM-29XD-PL4T" });
rpcs.care_create_repair_request ??= () => ({ id: careId(70), reference: "SCR-2026-0042", status: "received", tracking_secret: "K7QM-29XD-PL4T", replayed: false });

const chatRpcs = new Set(["support_inbox_v2", "support_customer_profiles", "read_store_support_thread"]);

// The storefront home page: its sections, banners and ad cards.
products.forEach((product, index) => {
  // The draft preview reads the products with these names.
  product.store_product_images ??= [
    { url: `/__sample-art/${index}.svg`, is_primary: true, sort_order: 1 },
  ];
  product.store_product_variants ??= [
    { price: product.base_price, is_active: true, sort_order: 1 },
  ];
});
const homeSection = (index, key, dbType, type, name, builder = {}) => ({
  id: uuid(1901 + index),
  page_slug: "home",
  section_key: key,
  section_type: dbType,
  title: name,
  title_en: name,
  title_ar: null,
  subtitle: null,
  subtitle_en: null,
  subtitle_ar: null,
  content: { builderType: type, builder: { type, name, status: "published", ...builder } },
  content_en: null,
  content_ar: null,
  sort_order: (index + 1) * 10,
  is_visible: builder.status !== "draft" && builder.enabled !== false,
  created_at: iso(60),
  updated_at: iso(4),
});
tables.cms_sections = [
  homeSection(0, "hero", "hero", "hero", "Hero"),
  homeSection(1, "categories", "category_rail", "categories", "Categories", {
    settings: { categories: ["Smartphones", "Chargers"], columns: 4 },
  }),
  homeSection(2, "featured_products", "product_rail", "featured-products", "Featured Products", {
    settings: {
      source: "best_sellers",
      count: 5,
      dealsSource: "manual",
      dealsProductIds: [products[2].id, products[3].id, products[0].id],
      // The last visible day is today, so the list counts hours.
      dealsEndDate: new Date().toISOString().slice(0, 10),
    },
  }),
  homeSection(3, "brands", "brand_rail", "brands", "Brands"),
  homeSection(4, "trust", "trust_rail", "trust", "Trust / Benefits", {
    enabled: false,
    settings: {
      items: [
        { icon: "Truck", title: "Delivery all over Lebanon", description: "One to three days." },
        { icon: "ShieldCheck", title: "Official warranty", description: "On every phone." },
      ],
    },
  }),
  homeSection(5, "promo_december", "promo", "promo", "Holiday gifts", {
    status: "draft",
    enabled: true,
    background: "navy",
    description: "Wrapped and delivered before the holidays.",
    buttonText: "See the gifts",
    buttonLink: "/collections/gifts-under-250",
  }),
];
tables.cms_hero_slides ??= [0, 1, 2].map((index) => ({
  id: uuid(1921 + index),
  title: products[index].title,
  title_en: products[index].title,
  image_url: products[index].store_product_images?.[0]?.url ?? null,
  target_type: "none",
  secondary_target_type: "none",
  sort_order: index + 1,
  is_published: true,
  starts_at: null,
  ends_at: null,
  created_at: iso(30),
  updated_at: iso(3),
}));
tables.cms_ad_cards ??= [0, 1].map((index) => ({
  id: uuid(1931 + index),
  link_type: "brand",
  link_slug: brands[index].slug,
  title_en: `${brands[index].name} week`,
  title_ar: `أسبوع ${brands[index].name}`,
  logo_url: null,
  image_url: null,
  product_ids: [],
  is_enabled: index === 0,
  starts_at: null,
  ends_at: null,
  placement: "after_deals",
  sort_order: index + 1,
  created_at: iso(20),
  updated_at: iso(2),
}));
Object.assign(tables, storeContentTables(products));

export function dashboardSampleData(url, request) {
  const scene = request.method() === "GET" ? storeContentPicture(url) : undefined;
  if (scene) return scene;
  const drawing = url.pathname.match(/^\/__sample-art\/(\d+)\.svg$/);
  if (drawing)
    return { status: 200, contentType: "image/svg+xml", body: artwork[Number(drawing[1])] ?? "" };
  if (url.pathname === "/api/support-chat" && request.method() === "POST" && request.postDataJSON()?.action === "status")
    return json(chatSecurity);
  if (url.pathname.endsWith("/auth/v1/passkeys") && request.method() === "GET") return json(passkeys);
  const match = url.pathname.match(/\/rest\/v1\/(rpc\/)?([a-z0-9_]+)$/);
  if (!match) return undefined;
  const [, rpc, name] = match;
  if (name === "user_roles" && url.searchParams.get("order")?.includes("user_id"))
    return json(staffRows, staffRows.length);
  if (rpc) {
    const answer = rpcs[name];
    if (!answer) return undefined;
    // Repairs show in the menu only where a test opens them.
    if (name === "care_my_access" && !request.frame().url().includes("/dashboard/care")) return undefined;
    if (chatRpcs.has(name) && !request.frame().url().includes("/dashboard/messages")) return undefined;
    let args = {};
    try {
      args = request.postDataJSON() ?? {};
    } catch {
      args = {};
    }
    return json(answer(args));
  }
  const lookedUp = name === "store_products" && request.method() === "GET" ? chatProductLookup(url) : undefined;
  if (lookedUp) return json(lookedUp);
  const rows = storeContentRows(name, url, tables) ?? tables[name];
  // The accounts an administrator can add to the repairs team.
  if (name === "user_roles" && url.searchParams.get("select") === "user_id,role,created_at")
    return json(
      [careId(61), careId(62), careId(63)].map((user_id, index) => ({
        user_id,
        role: index ? "editor" : "admin",
        created_at: iso(80 - index),
      })),
    );
  const rows = tables[name];
  if (!rows || (request.method() !== "GET" && request.method() !== "HEAD")) return undefined;
  if (name === "store_sales") {
    const kept = filterRows(rows, url.searchParams);
    const [offset, limit] = ["offset", "limit"].map((key) => Number(url.searchParams.get(key) || 0));
    return json(kept.slice(offset, offset + (limit || kept.length)), kept.length);
  }
  if (Number(url.searchParams.get("offset") || 0) > 0) return json([], rows.length);
  const single = (request.headers().accept || "").includes("application/vnd.pgrst.object");
  // Honour plain filters so detail pages and filtered lists show the right rows.
  const managed =
    name === "store_product_variants" &&
    url.searchParams.get("product_id") === `eq.${products[2].id}` &&
    (url.searchParams.get("select") || "").includes("store_variant_expected_costs");
  const kept = managed ? managedVariants : filterRows(rows, url.searchParams);
  const filtered = name === "store_customers" ? customerRows(kept, url.searchParams) : kept;
  return json(single ? (filtered[0] ?? null) : filtered, filtered.length);
}
