import type { CatalogBrand } from "@/dashboard/data/brands";

export function getBrandHealth(brand: CatalogBrand, productCount: number) {
  return [
    { key: "logo", complete: Boolean(brand.logo?.trim()), en: "Logo", ar: "الشعار" },
    { key: "cover", complete: Boolean(brand.coverImage?.trim()), en: "Cover image", ar: "صورة الغلاف" },
    { key: "description", complete: Boolean(brand.description?.trim()), en: "Description", ar: "الوصف" },
    { key: "seoTitle", complete: Boolean(brand.seoTitle?.trim()), en: "SEO title", ar: "عنوان SEO" },
    { key: "seoDescription", complete: Boolean(brand.seoDescription?.trim()), en: "SEO description", ar: "وصف SEO" },
    { key: "products", complete: productCount > 0, en: "Assigned products", ar: "المنتجات المرتبطة" },
  ];
}

export function csvCell(value: unknown) {
  let str = String(value ?? "");
  if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(str)) str = "'" + str;
  return '"' + str.replaceAll('"', '""') + '"';
}

export function moveBrand<T extends { id: string }>(items: T[], sourceId: string, destinationId: string) {
  const source = items.findIndex((item) => item.id === sourceId);
  const destination = items.findIndex((item) => item.id === destinationId);
  if (source < 0 || destination < 0 || source === destination) return items;
  const next = [...items];
  const [moved] = next.splice(source, 1);
  next.splice(destination, 0, moved);
  return next;
}

export function parseBrandCsv(input: string): string[][] {
  const source = input.replace(/^\uFEFF/, "");
  if (source.length > 250_000) throw new Error("CSV is too large.");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closed = false;
  const finishCell = () => { row.push(cell); cell = ""; closed = false; };
  const finishRow = () => { finishCell(); if (row.some((value) => value.trim())) rows.push(row); row = []; };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else cell += ch;
    } else if (ch === ",") finishCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      finishRow();
    } else if (closed) throw new Error("Invalid characters after a quoted CSV field.");
    else if (ch === '"' && !cell.length) quoted = true;
    else if (ch === '"') throw new Error("Unexpected quote in CSV field.");
    else cell += ch;
  }
  if (quoted) throw new Error("Unclosed quoted CSV field.");
  if (cell.length || row.length || closed) finishRow();
  return rows;
}

export function prepareBrandImport(input: string, existing: CatalogBrand[]): CatalogBrand[] {
  const [header, ...rows] = parseBrandCsv(input);
  if (!header || !rows.length) throw new Error("CSV must contain a header and at least one brand.");
  if (rows.length > 100) throw new Error("Import up to 100 brands at a time.");
  const keys = header.map((value) => value.trim().toLowerCase());
  if (new Set(keys).size !== keys.length) throw new Error("Duplicate CSV column names.");
  if (!keys.includes("name") || !keys.includes("slug")) throw new Error("CSV requires Name and Slug columns.");
  const normalized = (value: string) => value.normalize("NFKC").trim().toLowerCase();
  const slugs = new Set(existing.map((brand) => normalized(brand.slug)));
  const names = new Set(existing.map((brand) => normalized(brand.name)));
  const order = existing.reduce((max, brand) => Math.max(max, brand.order), 0);
  return rows.map((row, index) => {
    if (row.length !== keys.length) throw new Error("Row " + (index + 2) + ": incorrect number of columns.");
    const get = (key: string) => (row[keys.indexOf(key)] ?? "").trim();
    const name = get("name"), slug = get("slug").toLowerCase(), description = get("description");
    const seoTitle = get("seo title"), seoDescription = get("seo description");
    if (!name || name.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) throw new Error("Row " + (index + 2) + ": invalid name or slug.");
    if (description.length > 5000 || seoTitle.length > 160 || seoDescription.length > 500) throw new Error("Row " + (index + 2) + ": metadata is too long.");
    if (slugs.has(slug) || names.has(normalized(name))) throw new Error("Row " + (index + 2) + ": duplicate brand name or slug.");
    slugs.add(slug); names.add(normalized(name));
    return { id: "", name, slug, description, seoTitle, seoDescription, active: false, featured: false, order: order + index + 1 };
  });
}

export function summarizeBrandInventoryCosts(rows: { stock_quantity: number; average_cost: number }[]) {
  const stocked = rows.filter((row) => Number.isFinite(row.stock_quantity) && row.stock_quantity > 0);
  const costed = stocked.filter((row) => Number.isFinite(row.average_cost) && row.average_cost > 0);
  return {
    stocked: stocked.length,
    costed: costed.length,
    value: costed.reduce((sum, row) => sum + row.stock_quantity * row.average_cost, 0),
  };
}

type BrandProductSearchFields = {
  brandId?: string | null;
  name: string;
  sku: string;
  category: string;
};

type BrandProductIndex = Map<string, { count: number; terms: string[] }>;

export function buildBrandProductIndex(products: readonly BrandProductSearchFields[]): BrandProductIndex {
  const index: BrandProductIndex = new Map();
  for (const product of products) {
    if (!product.brandId) continue;
    const entry = index.get(product.brandId) ?? { count: 0, terms: [] };
    entry.count += 1;
    entry.terms.push(
      [product.name, product.sku, product.category].filter(Boolean).join(" ").toLowerCase(),
    );
    index.set(product.brandId, entry);
  }
  return index;
}

export function filterAndSortBrands(
  brands: readonly CatalogBrand[],
  productIndex: BrandProductIndex,
  query: string,
  statusFilter: string,
  homepageFilter: string,
  sortMode: string,
): CatalogBrand[] {
  const needle = query.trim().toLowerCase();
  const next = brands.filter((brand) => {
    const matchesSearch =
      !needle ||
      (brand.name + " " + brand.slug + " " + brand.description).toLowerCase().includes(needle) ||
      (productIndex.get(brand.id)?.terms.some((term) => term.includes(needle)) ?? false);
    const matchesStatus =
      statusFilter === "all" || (statusFilter === "active" ? brand.active : !brand.active);
    const matchesHomepage =
      homepageFilter === "all" ||
      (homepageFilter === "featured" ? brand.featured : !brand.featured);
    return matchesSearch && matchesStatus && matchesHomepage;
  });

  return next.sort((a, b) => {
    if (sortMode === "name") return a.name.localeCompare(b.name);
    if (sortMode === "products") {
      return (productIndex.get(b.id)?.count ?? 0) - (productIndex.get(a.id)?.count ?? 0);
    }
    if (sortMode === "updated") {
      return (
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
    }
    return a.order - b.order;
  });
}
