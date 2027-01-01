// Made-up content of the storefront pages (hero and section banners, ad cards,
// links, media, SEO) for dashboard screenshots. Nothing here is real.
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const day = 86_400_000;
const from = (days) => new Date(Date.now() + days * day).toISOString();

/** Wide campaign pictures: a dark, a blue and a warm one, with a product on them. */
const scenes = [
  ["#101a33", "#3b62d6", "phone"],
  ["#1c3a34", "#5fae92", "buds"],
  ["#5a3413", "#e6a659", "plug"],
  ["#2a2140", "#8a74d8", "phone"],
];
const shapes = {
  phone: `<rect x="1210" y="150" width="330" height="640" rx="54" fill="#0b0e14" stroke="#fff" stroke-opacity=".35" stroke-width="6"/><circle cx="1470" cy="220" r="30" fill="#fff" fill-opacity=".25"/>`,
  buds: `<rect x="1080" y="290" width="520" height="350" rx="170" fill="#eef4f2"/><rect x="1080" y="455" width="520" height="5" fill="#000" fill-opacity=".15"/>`,
  plug: `<rect x="1170" y="260" width="340" height="400" rx="60" fill="#fff6ea"/><rect x="1250" y="180" width="34" height="90" rx="10" fill="#cfd4da"/><rect x="1396" y="180" width="34" height="90" rx="10" fill="#cfd4da"/>`,
};
const scene = ([dark, light, shape]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${dark}"/><stop offset="1" stop-color="${light}"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#s)"/>${shapes[shape]}</svg>`;
export const storeScene = (index) => `/__sample-art/scene-${index}.svg`;

export function storeContentPicture(url) {
  const drawn = url.pathname.match(/scene-(\d+)\.(?:svg|webp|png)$/);
  if (!drawn) return undefined;
  if (!url.pathname.startsWith("/__sample-art/") && !url.pathname.includes("/storage/v1/object/"))
    return undefined;
  return {
    status: 200,
    contentType: "image/svg+xml",
    headers: { "access-control-allow-origin": "*" },
    body: scene(scenes[Number(drawn[1]) % scenes.length]),
  };
}

export function storeContentTables(products) {
  const slide = (n, values) => ({
    id: uuid(2100 + n),
    title: null,
    title_en: "",
    title_ar: "",
    subtitle: null,
    subtitle_en: "",
    subtitle_ar: "",
    eyebrow_en: "",
    eyebrow_ar: "",
    image_url: storeScene(n),
    mobile_image_url: null,
    image_alt_en: "",
    image_alt_ar: "",
    mobile_image_alt_en: "",
    mobile_image_alt_ar: "",
    button_label: null,
    button_label_en: "",
    button_label_ar: "",
    target_type: "none",
    target_value: null,
    secondary_button_label_en: "",
    secondary_button_label_ar: "",
    secondary_target_type: "none",
    secondary_target_value: null,
    sort_order: n,
    is_published: true,
    starts_at: null,
    ends_at: null,
    content_alignment: "start",
    overlay_opacity: 20,
    button_style: "primary",
    secondary_button_style: "secondary",
    content_theme: "light",
    open_in_new_tab: false,
    secondary_open_in_new_tab: false,
    visual_config: {
      vertical: "bottom",
      titleSize: "standard",
      contentWidth: "standard",
      buttonRadius: "rounded",
    },
    created_at: from(-40 + n),
    updated_at: from(-3 - n),
    ...values,
  });
  const banner = (n, section_type, section_slug, values = {}) => ({
    id: uuid(2200 + n),
    section_type,
    section_slug,
    image_url: storeScene(n),
    desktop_image_url: null,
    image_focal_x: 60,
    image_focal_y: 50,
    desktop_focal_x: 50,
    desktop_focal_y: 50,
    product_id: null,
    is_enabled: true,
    starts_at: null,
    ends_at: null,
    hide_when_out_of_stock: true,
    sort_order: n,
    created_at: from(-20),
    updated_at: from(-2),
    ...values,
  });
  const card = (n, link_type, link_slug, title_ar, title_en, values = {}) => ({
    id: uuid(2300 + n),
    link_type,
    link_slug,
    title_ar,
    title_en,
    logo_url: null,
    image_url: storeScene(n + 1),
    product_ids: [],
    is_enabled: true,
    starts_at: null,
    ends_at: null,
    placement: "after_deals",
    sort_order: n,
    created_at: from(-20),
    updated_at: from(-2),
    ...values,
  });
  const link = (n, area, label_en, label_ar, href, icon_value, sort_order, is_visible = true) => ({
    id: uuid(2400 + n),
    area,
    label: label_en,
    label_en,
    label_ar,
    icon_type: icon_value ? "lucide" : "none",
    icon_value,
    href,
    sort_order,
    is_visible,
    created_at: from(-60),
    updated_at: from(-5),
  });
  const media = (n, file_name, size_bytes, alt_text = "", folder = "library") => ({
    id: uuid(2500 + n),
    bucket_id: "cms-media",
    object_path: `${folder}/2026-12-1${n}/scene-${n}.webp`,
    file_name,
    mime_type: "image/webp",
    size_bytes,
    alt_text,
    uploaded_by: null,
    created_at: from(-n),
    updated_at: from(-n),
  });
  const seo = (
    page_slug,
    title_en,
    title_ar,
    description_en,
    description_ar,
    is_public = true,
  ) => ({
    page_slug,
    title: title_en,
    title_en,
    title_ar,
    description: description_en,
    description_en,
    description_ar,
    og_image_url: null,
    canonical_url: page_slug === "home" ? "https://shop.example/" : null,
    robots: is_public ? "index,follow" : "noindex,follow",
    json_ld: page_slug === "home" ? { "@type": "Store", name: "Space Call" } : {},
    is_public,
    created_at: from(-60),
    updated_at: from(-4),
  });
  return {
    cms_hero_slides: [
      slide(0, {
        title_en: "Galaxy S25 Ultra",
        title_ar: "Galaxy S25 Ultra",
        subtitle_en: "Now at Space Call, with official warranty",
        subtitle_ar: "متوفر هلق بـ Space Call مع كفالة رسمية",
        button_label_en: "Shop now",
        button_label_ar: "تسوّق هلق",
        target_type: "product",
        target_value: products[0].handle,
        mobile_image_url: storeScene(3),
        image_alt_en: "Galaxy S25 Ultra on a blue background",
      }),
      slide(1, {
        title_en: "Sound that stays with you",
        title_ar: "صوت بيضل معك",
        button_label_en: "See headphones",
        button_label_ar: "شوف السماعات",
        target_type: "url",
        target_value: "/category/headphones",
        starts_at: from(4),
        ends_at: from(20),
      }),
      slide(2, {
        title_en: "Fast charging week",
        title_ar: "أسبوع الشحن السريع",
        is_published: false,
      }),
    ],
    cms_section_banners: [
      banner(0, "deals", "deals"),
      banner(1, "brand", "samsung", {
        product_id: products[0].id,
        desktop_image_url: storeScene(3),
      }),
      banner(2, "category", "chargers", { starts_at: from(3) }),
      banner(3, "brand", "anker", { image_url: null, is_enabled: false }),
    ],
    cms_ad_cards: [
      card(0, "brand", "samsung", "كل جديد من Samsung", "New from Samsung"),
      card(1, "collection", "fast-charging", "اشحن أسرع", "Charge faster", {
        placement: "after_hero",
        product_ids: [products[3].id],
      }),
      card(2, "brand", "ugreen", "شواحن UGREEN", "UGREEN chargers", { placement: "after_brands" }),
      card(3, "brand", "apple", "", "", { image_url: null, is_enabled: false }),
    ],
    cms_navigation_items: [
      link(0, "bottom", "Home", "الرئيسية", "/", "House", 10),
      link(1, "bottom", "Categories", "التصنيفات", "/categories", "LayoutGrid", 20),
      link(2, "bottom", "Cart", "السلة", "/cart", "ShoppingBag", 30),
      link(3, "footer", "Warranty and returns", "الكفالة والإرجاع", "/warranty", "", 10),
      link(4, "footer", "Contact us", "تواصل معنا", "/contact", "", 20),
      link(5, "header", "Deals", "العروض", "/#deals", "BadgePercent", 10),
      link(6, "mobile_menu", "Track my order", "تتبّع طلبي", "/track", "Truck", 10, false),
      link(7, "trust", "Official warranty", "كفالة رسمية", "/warranty", "ShieldCheck", 10),
    ],
    cms_media_assets: [
      media(0, "galaxy-s25-hero.webp", 214_300, "هاتف Galaxy S25 Ultra على خلفية زرقاء", "hero"),
      media(1, "buds-campaign.webp", 148_900, "", "hero"),
      media(2, "charger-week-banner-final-version-2.webp", 96_400, "شاحن أبيض"),
      media(3, "violet-phone.webp", 1_248_000),
    ],
    cms_seo_pages: [
      seo(
        "brands",
        "Phone brands in Lebanon | Space Call",
        "ماركات الموبايلات بلبنان | Space Call",
        "Samsung, Apple, Xiaomi, Anker and more with official warranty.",
        "سامسونغ وآبل وشاومي وأنكر وغيرهم مع كفالة رسمية.",
      ),
      seo(
        "home",
        "Space Call | Phones and accessories in Lebanon",
        "Space Call | موبايلات وإكسسوارات بلبنان",
        "Original phones, chargers and headphones with delivery to all of Lebanon.",
        "موبايلات وشواحن وسماعات أصلية مع توصيل لكل لبنان.",
      ),
      seo("repairs", "Phone repair", "تصليح موبايلات", "", "", false),
    ],
  };
}

/** The lists of these pages ask for each product's options and each collection's products. */
export function storeContentRows(name, url, tables) {
  const select = url.searchParams.get("select") ?? "";
  if (name === "store_products" && select.includes("variants:store_product_variants("))
    return tables.store_products.map((product) => ({
      track_inventory: true,
      allow_backorder: false,
      title_ar: null,
      ...product,
      variants: [],
    }));
  if (
    name === "store_collections" &&
    select.includes("links:store_collection_products(") &&
    !select.includes("cover:")
  )
    return tables.store_collections.map((collection) => ({
      ...collection,
      links: tables.store_collection_products.filter((row) => row.collection_id === collection.id),
    }));
  return undefined;
}
