import { slugify } from "@/dashboard/lib/collectionWorkspace";

/** Everything staff write in a collection. Its products and place are saved on their own. */
export type CollectionInput = {
  title: string;
  handle: string;
  titleAr: string;
  description: string;
  imageUrl: string;
  isActive: boolean;
  isFeatured: boolean;
  seoTitle: string;
  seoDescription: string;
};
export type CollectionTextField = Exclude<keyof CollectionInput, "isActive" | "isFeatured">;

export const EMPTY_COLLECTION: CollectionInput = {
  title: "",
  handle: "",
  titleAr: "",
  description: "",
  imageUrl: "",
  isActive: true,
  isFeatured: false,
  seoTitle: "",
  seoDescription: "",
};

/** The database refuses longer text: 20261228110000_collection_management_integrity.sql. */
export const COLLECTION_LIMITS: Record<CollectionTextField, number> = {
  title: 160,
  titleAr: 160,
  handle: 160,
  description: 5000,
  imageUrl: 2000,
  seoTitle: 200,
  seoDescription: 500,
};

/** What a search result usually shows before it cuts the text. Advice, not a rule. */
export const SEO_VISIBLE_LENGTH = { seoTitle: 60, seoDescription: 160 } as const;

/** Letters as PostgreSQL counts them: an emoji is one, not two. */
export function textLength(value: string) {
  return [...value].length;
}

const IMAGE_ADDRESS = /^(https?:\/\/[^\s/]|\/[^/\s])\S*$/i;

/** A web address or a path of this site, as the database accepts it. */
export function isImageAddress(value: string) {
  return IMAGE_ADDRESS.test(value.trim());
}

/** The picked fields only, so a list row or a server answer can become a form. */
export function collectionInput(source: CollectionInput): CollectionInput {
  return {
    title: source.title,
    handle: source.handle,
    titleAr: source.titleAr,
    description: source.description,
    imageUrl: source.imageUrl,
    isActive: source.isActive,
    isFeatured: source.isFeatured,
    seoTitle: source.seoTitle,
    seoDescription: source.seoDescription,
  };
}

/** The form as the database will store it. An unchanged handle stays exactly as it is. */
export function storedCollectionInput(input: CollectionInput, saved?: CollectionInput) {
  const handle = input.handle.trim();
  return {
    ...input,
    title: input.title.trim(),
    titleAr: input.titleAr.trim(),
    imageUrl: input.imageUrl.trim(),
    seoTitle: input.seoTitle.trim(),
    seoDescription: input.seoDescription.trim(),
    handle: saved && handle === saved.handle ? handle : slugify(handle),
  };
}

export function changedCollectionFields(a: CollectionInput, b: CollectionInput) {
  return (Object.keys(EMPTY_COLLECTION) as (keyof CollectionInput)[]).filter(
    (key) => a[key] !== b[key],
  );
}

const TOO_LONG: Record<CollectionTextField, string> = {
  title: "The title is too long. Use up to 160 characters.",
  titleAr: "The Arabic title is too long. Use up to 160 characters.",
  handle: "The handle is too long. Use up to 160 characters.",
  description: "The description is too long. Use up to 5000 characters.",
  imageUrl: "The image address is too long. Use up to 2000 characters.",
  seoTitle: "The SEO title is too long. Use up to 200 characters.",
  seoDescription: "The SEO description is too long. Use up to 500 characters.",
};
export type CollectionFieldErrors = Partial<Record<CollectionTextField, string>>;

/**
 * Problems by field, in English; the page translates them. `saved` is the stored
 * collection: an old handle or picture that staff did not touch is never an error.
 */
export function collectionFieldErrors(
  input: CollectionInput,
  saved?: CollectionInput,
): CollectionFieldErrors {
  const stored = storedCollectionInput(input, saved);
  const errors: CollectionFieldErrors = {};
  for (const key of Object.keys(COLLECTION_LIMITS) as CollectionTextField[]) {
    if (textLength(stored[key]) > COLLECTION_LIMITS[key]) errors[key] = TOO_LONG[key];
  }
  if (textLength(stored.title) < 2) errors.title = "Enter a title with at least two characters.";
  if (!stored.handle) {
    errors.handle = "Enter a handle with English letters or numbers, such as summer-offers.";
  }
  if (
    stored.imageUrl &&
    !errors.imageUrl &&
    stored.imageUrl !== saved?.imageUrl &&
    !isImageAddress(stored.imageUrl)
  ) {
    errors.imageUrl =
      "Enter an image address that starts with https:// or choose from the library.";
  }
  return errors;
}
