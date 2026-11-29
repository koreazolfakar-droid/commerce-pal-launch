import { productCondition } from "@/lib/advancedProduct";

export const PRODUCT_CSV_FIELDS = [
  "title",
  "slug",
  "description",
  "category",
  "sku",
  "barcode",
  "price",
  "compare_at",
  "condition",
  "variant_options",
  "specifications",
] as const;
export const PRODUCT_CSV_LIMIT = 100;
export const PRODUCT_CSV_MAX_BYTES = 512 * 1024;

export type ProductCsvField = (typeof PRODUCT_CSV_FIELDS)[number];
export type ProductCsvMapping = Record<ProductCsvField, number>;
export type ProductCsvError = { row: number; message: string };
type CsvLine = { row: number; values: string[] };

export function readProductCsv(source: string) {
  const rows: CsvLine[] = [];
  const text = source.replace(/^\uFEFF/, "");
  let line = 1;
  let row = 1;
  let field = "";
  let fields: string[] = [];
  let quoted = false;
  let closedQuote = false;

  const pushField = () => {
    if (fields.length >= 64 || field.length > 16000)
      throw new Error(`Row ${row}: column limit exceeded.`);
    fields.push(field);
    field = "";
    closedQuote = false;
  };
  const pushRow = () => {
    pushField();
    if (fields.some((value) => value.trim())) {
      rows.push({ row, values: fields });
      if (rows.length > PRODUCT_CSV_LIMIT + 1)
        throw new Error(`Import up to ${PRODUCT_CSV_LIMIT} data rows.`);
    }
    fields = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\u0000") throw new Error(`Row ${row}: invalid control character.`);
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += char;
        if (char === "\n") line += 1;
      }
      continue;
    }
    if (char === ",") pushField();
    else if (char === "\n" || char === "\r") {
      pushRow();
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      line += 1;
      row = line;
    } else if (char === '"' && !field && !closedQuote) quoted = true;
    else if (char === '"' || closedQuote) throw new Error(`Row ${row}: invalid quoted field.`);
    else field += char;
  }
  if (quoted) throw new Error(`Row ${row}: unterminated quoted field.`);
  pushRow();
  if (rows.length < 2) throw new Error("CSV needs a header and at least one data row.");
  const [header, ...body] = rows;
  return { header: header.values, body };
}

export type ProductCsvRow = {
  row: number;
  title: string;
  slug: string;
  description: string;
  categoryId: string | null;
  sku: string;
  barcode: string;
  price: number;
  compareAt: number | null;
  condition: string;
  options: Record<string, string>;
  customSpecs: Array<{ name: string; value: string }>;
};

function stringMap(
  value: string,
  field: string,
  count: number,
  keyLength: number,
  valueLength: number,
) {
  if (!value) return {};
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error(`${field} must be a JSON object.`);
  const entries = Object.entries(parsed);
  if (
    entries.length > count ||
    entries.some(
      ([key, option]) =>
        !key.trim() ||
        key.length > keyLength ||
        /^(?:__proto__|prototype|constructor)$/i.test(key.trim()) ||
        typeof option !== "string" ||
        !option.trim() ||
        option.length > valueLength,
    )
  )
    throw new Error(`Invalid ${field} entries.`);
  return Object.fromEntries(entries) as Record<string, string>;
}

export function validateProductCsv(
  body: CsvLine[],
  mapping: ProductCsvMapping,
  categories: Array<{ id: string; slug: string; name: string }>,
) {
  const rows: ProductCsvRow[] = [];
  const errors: ProductCsvError[] = [];
  const skus = new Set<string>();
  const barcodes = new Set<string>();
  const products = new Map<
    string,
    { title: string; description: string; categoryId: string | null; variants: Set<string> }
  >();
  if (mapping.title < 0) return { rows, errors: [{ row: 1, message: "Map the title column." }] };
  for (const { row, values } of body) {
    try {
      const get = (field: ProductCsvField) => values[mapping[field]]?.trim() ?? "";
      const title = get("title");
      const slug =
        get("slug").toLowerCase() ||
        title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      const description = get("description");
      const sku = get("sku");
      const barcode = get("barcode");
      if (
        !title ||
        title.length > 180 ||
        !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
        slug.length > 180
      ) {
        throw new Error("A title and a valid product slug are required.");
      }
      if (description.length > 5000 || sku.length > 120 || barcode.length > 120)
        throw new Error("A text field exceeds its limit.");
      const parseMoney = (field: ProductCsvField) => {
        const value = get(field);
        if (!value) return null;
        if (!/^\d{1,10}(\.\d{1,2})?$/.test(value))
          throw new Error(`${field} must be an amount with up to two decimal places.`);
        return Number(value);
      };
      const price = parseMoney("price") ?? 0;
      const compareAt = parseMoney("compare_at");
      if (compareAt !== null && compareAt < price)
        throw new Error("Compare-at price is below selling price.");
      const condition = get("condition").toLowerCase();
      if (condition && !productCondition(condition)) throw new Error("Invalid product condition.");
      const category = get("category").toLowerCase();
      const categoryId =
        categories.find(
          (item) => item.slug.toLowerCase() === category || item.name.toLowerCase() === category,
        )?.id ?? null;
      if (category && !categoryId) throw new Error("Category does not exist.");
      const options = stringMap(get("variant_options"), "variant_options", 23, 64, 160);
      if (Object.keys(options).some((key) => key.trim().toLowerCase() === "condition"))
        throw new Error("Use the condition column for product condition.");
      const customSpecs = Object.entries(
        stringMap(get("specifications"), "specifications", 24, 100, 500),
      ).map(([name, value]) => ({ name, value }));
      const signature = JSON.stringify(
        Object.entries({ ...options, ...(condition ? { condition } : {}) })
          .map(([key, value]) => [key.trim().toLowerCase(), value.trim().toLowerCase()])
          .sort(),
      );
      const product = products.get(slug);
      if (
        product &&
        (!get("slug") ||
          product.title !== title ||
          product.description !== description ||
          product.categoryId !== categoryId ||
          signature === "[]" ||
          product.variants.has(signature))
      ) {
        throw new Error(
          "Duplicate product or variant. Variants require the same explicit slug and distinct options.",
        );
      }
      if (sku && skus.has(sku.toLowerCase())) throw new Error("Duplicate SKU in the file.");
      if (barcode && barcodes.has(barcode.toLowerCase()))
        throw new Error("Duplicate barcode in the file.");
      if (sku) skus.add(sku.toLowerCase());
      if (barcode) barcodes.add(barcode.toLowerCase());
      const variants = product?.variants ?? new Set<string>();
      variants.add(signature);
      products.set(slug, { title, description, categoryId, variants });
      rows.push({
        row,
        title,
        slug,
        description,
        categoryId,
        sku,
        barcode,
        price,
        compareAt,
        condition,
        options,
        customSpecs,
      });
    } catch (cause) {
      errors.push({ row, message: cause instanceof Error ? cause.message : "Invalid row." });
    }
  }
  return { rows, errors };
}
