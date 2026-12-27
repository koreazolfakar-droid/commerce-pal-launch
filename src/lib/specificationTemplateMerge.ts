import type {
  ProductSpecificationSection,
  ProductSpecificationTemplate,
} from "@/lib/productSpecifications";

/**
 * Non-destructive template expansion: preserve existing field definitions and
 * keys, append only missing fields, and respect current category shape limits.
 */
export type SpecificationTemplateMergeResult = {
  template: ProductSpecificationTemplate;
  added: number;
  alreadyPresent: number;
  skippedForLimit: number;
};

const MAX_SECTIONS = 16;
const MAX_FIELDS_PER_SECTION = 24;

function sectionIdentity(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function cloneSection(source: ProductSpecificationSection): ProductSpecificationSection {
  return { ...source, fields: source.fields.map((field) => ({ ...field })) };
}

export function mergeSpecificationTemplates(
  current: ProductSpecificationTemplate,
  incoming: ProductSpecificationTemplate,
): SpecificationTemplateMergeResult {
  const sections = current.sections.map(cloneSection);
  const used = new Set(sections.flatMap((section) => section.fields.map((field) => field.key)));
  let added = 0;
  let alreadyPresent = 0;
  let skippedForLimit = 0;

  for (const section of incoming.sections) {
    let index = sections.findIndex(
      (existing) => sectionIdentity(existing.title) === sectionIdentity(section.title),
    );
    let destination = index >= 0 ? sections[index] : null;

    // Do not create empty new sections when every field already exists.
    const missing = section.fields.filter((field) => {
      if (used.has(field.key)) {
        alreadyPresent += 1;
        return false;
      }
      return true;
    });
    if (!missing.length) continue;

    if (!destination) {
      if (sections.length >= MAX_SECTIONS) {
        skippedForLimit += missing.length;
        continue;
      }
      destination = { title: section.title, ...(section.titleAr ? { titleAr: section.titleAr } : {}), fields: [] };
      sections.push(destination);
      index = sections.length - 1;
    }

    for (const field of missing) {
      if (used.has(field.key)) {
        alreadyPresent += 1;
      } else if (sections[index].fields.length >= MAX_FIELDS_PER_SECTION) {
        skippedForLimit += 1;
      } else {
        sections[index].fields.push({ ...field });
        used.add(field.key);
        added += 1;
      }
    }
  }

  return { template: { sections }, added, alreadyPresent, skippedForLimit };
}

/**
 * Words that name the same specification in the live category templates and
 * in the ready-made ones: a category may call the screen "screen" while the
 * ready-made template calls it "display_size". Each group is one concept.
 */
const SAME_SPECIFICATION: readonly (readonly string[])[] = [
  ["screen", "displaysize", "screensize", "حجمالشاشة"],
  ["resolution", "displayresolution", "الدقة"],
  ["battery", "batterycapacity", "سعةالبطارية", "البطارية"],
  ["charging", "chargingpower", "wiredcharging", "charger", "الشحن", "قدرةالشحن", "قدرةالشحنالسلكي", "الشاحن"],
  ["chipset", "processor", "cpu", "المعالج"],
  ["os", "operatingsystem", "نظامالتشغيل"],
  ["bluetooth", "bluetoothversion", "البلوتوث", "بلوتوث", "اصداربلوتوث"],
  ["stylus", "stylussupport", "دعمالقلم"],
  ["rearcamera", "rearcameras", "الكاميراالخلفية", "الكاميراتالخلفية"],
  ["network", "mobilenetwork", "الشبكة", "شبكةالاتصال"],
  ["graphics", "graphicsgpu", "gpu", "الرسوميات", "بطاقةالرسوميات", "معالجالرسوميات"],
  ["storage", "builtinstorage", "ssdstorage", "التخزين", "سعةالتخزين"],
  ["displaytype", "paneltechnology", "displaytechnology", "تقنيةالشاشة", "نوعالشاشة"],
];

function specificationToken(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/\([^)]*\)/gu, "")
    .replace(/[إأآٱ]/gu, "ا")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const CONCEPT_BY_TOKEN = new Map<string, number>(
  SAME_SPECIFICATION.flatMap((group, index) => group.map((token) => [token, index] as const)),
);

function fieldTokens(field: { key: string; label: string; labelAr?: string }) {
  const tokens = new Set<string>();
  for (const raw of [field.key, field.label, field.labelAr ?? ""]) {
    const token = specificationToken(raw);
    if (!token) continue;
    tokens.add(token);
    const concept = CONCEPT_BY_TOKEN.get(token);
    if (concept !== undefined) tokens.add(`concept:${concept}`);
  }
  return tokens;
}

/**
 * Adds the ready-made fields a category does not have yet, without touching
 * the ones it has. A field counts as present when its key, its label or a word
 * for the same thing is already there, so "Screen size" is never added twice
 * under another key. A new field joins the existing section that holds one of
 * its ready-made neighbours ("Screen protection" goes where "Screen size" is),
 * then a section with the same title, and only then a new section.
 */
export function expandSpecificationTemplate(
  current: ProductSpecificationTemplate,
  incoming: ProductSpecificationTemplate,
): SpecificationTemplateMergeResult {
  const sections = current.sections.map(cloneSection);
  const usedKeys = new Set(sections.flatMap((section) => section.fields.map((field) => field.key)));
  const presentTokens = new Map<string, number>();
  sections.forEach((section, index) => {
    for (const field of section.fields) {
      for (const token of fieldTokens(field)) if (!presentTokens.has(token)) presentTokens.set(token, index);
    }
  });
  const sectionOf = (field: { key: string; label: string; labelAr?: string }) => {
    for (const token of fieldTokens(field)) {
      const index = presentTokens.get(token);
      if (index !== undefined) return index;
    }
    return -1;
  };

  let added = 0;
  let alreadyPresent = 0;
  let skippedForLimit = 0;

  for (const section of incoming.sections) {
    const missing = section.fields.filter((field) => {
      if (usedKeys.has(field.key) || sectionOf(field) >= 0) {
        alreadyPresent += 1;
        return false;
      }
      return true;
    });
    if (!missing.length) continue;

    let index = -1;
    for (const neighbour of section.fields) {
      index = sectionOf(neighbour);
      if (index >= 0) break;
    }
    if (index < 0) {
      index = sections.findIndex(
        (existing) =>
          sectionIdentity(existing.title) === sectionIdentity(section.title) ||
          (Boolean(existing.titleAr && section.titleAr) &&
            sectionIdentity(existing.titleAr!) === sectionIdentity(section.titleAr!)),
      );
    }
    if (index < 0) {
      if (sections.length >= MAX_SECTIONS) {
        skippedForLimit += missing.length;
        continue;
      }
      sections.push({ title: section.title, ...(section.titleAr ? { titleAr: section.titleAr } : {}), fields: [] });
      index = sections.length - 1;
    }

    for (const field of missing) {
      if (sections[index].fields.length >= MAX_FIELDS_PER_SECTION) {
        skippedForLimit += 1;
        continue;
      }
      sections[index].fields.push({ ...field });
      usedKeys.add(field.key);
      for (const token of fieldTokens(field)) if (!presentTokens.has(token)) presentTokens.set(token, index);
      added += 1;
    }
  }

  return { template: { sections }, added, alreadyPresent, skippedForLimit };
}
