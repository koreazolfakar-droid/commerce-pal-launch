import type { CollectionTextField } from "@/dashboard/lib/collectionForm";

export type CollectionErrorCode =
  /** Someone else saved first: show the latest state, keep what staff typed. */
  | "conflict"
  /** The collection was deleted. */
  | "missing"
  | "field"
  | "forbidden"
  | "setup"
  /** No answer arrived: the change may or may not be stored. Look before trying again. */
  | "unconfirmed"
  | "other";

export class CollectionError extends Error {
  constructor(
    readonly code: CollectionErrorCode,
    message: string,
    readonly field?: CollectionTextField,
  ) {
    super(message);
    this.name = "CollectionError";
  }
}

type Known = [RegExp, CollectionErrorCode, string, CollectionTextField?];

// Database messages in words staff can act on. The page translates them.
const KNOWN: Known[] = [
  [
    /PGRST202|PGRST205|42P01/,
    "setup",
    "Collections need a database update first. Apply the collection management migration, then try again.",
  ],
  [
    /collection was changed by someone else/,
    "conflict",
    "Someone else saved this collection after you opened it. Your edits are still here.",
  ],
  [
    /collection products were changed by someone else/,
    "conflict",
    "Someone else changed this product list. The latest list is shown now.",
  ],
  [
    /product is not in this collection/,
    "conflict",
    "This product is no longer in the collection. The latest list is shown now.",
  ],
  [
    /collection list was changed by someone else|one or more collections do not exist/,
    "conflict",
    "Someone else changed the collections. The latest order is shown now.",
  ],
  [
    /one or more products do not exist/,
    "conflict",
    "One of these products was deleted. The latest list is shown now.",
  ],
  [/collection not found/, "missing", "This collection no longer exists."],
  [
    /collection handle already exists|store_collections_handle_key/,
    "field",
    "Another collection already uses this handle. Choose a different one.",
    "handle",
  ],
  [
    /valid collection handle required/,
    "field",
    "Enter a handle with English letters or numbers, such as summer-offers.",
    "handle",
  ],
  [
    /collection handle too long/,
    "field",
    "The handle is too long. Use up to 160 characters.",
    "handle",
  ],
  [/collection title required/, "field", "Enter a title with at least two characters.", "title"],
  [
    /collection title too long/,
    "field",
    "The title is too long. Use up to 160 characters.",
    "title",
  ],
  [
    /collection arabic title too long/,
    "field",
    "The Arabic title is too long. Use up to 160 characters.",
    "titleAr",
  ],
  [
    /collection description too long/,
    "field",
    "The description is too long. Use up to 5000 characters.",
    "description",
  ],
  [
    /collection seo title too long/,
    "field",
    "The SEO title is too long. Use up to 200 characters.",
    "seoTitle",
  ],
  [
    /collection seo description too long/,
    "field",
    "The SEO description is too long. Use up to 500 characters.",
    "seoDescription",
  ],
  [
    /collection image url too long/,
    "field",
    "The image address is too long. Use up to 2000 characters.",
    "imageUrl",
  ],
  [
    /collection image url invalid/,
    "field",
    "Enter an image address that starts with https:// or choose from the library.",
    "imageUrl",
  ],
  [
    /dashboard admin required to delete a collection/,
    "forbidden",
    "Only an administrator can delete a collection.",
  ],
  [
    /dashboard admin required to remove products/,
    "forbidden",
    "Only an administrator can remove products from a collection.",
  ],
  [
    /dashboard staff required|authentication required|PGRST30\d|42501/,
    "forbidden",
    "Your account cannot change collections. Sign in again, or ask an administrator.",
  ],
];

export type DatabaseAnswer = {
  data?: unknown;
  error: { message: string; code?: string } | null;
  status: number;
};

/**
 * The request left, but the server's own answer never came back: the connection
 * broke, or a gateway gave up waiting. The database may still have saved it.
 */
export function isUnanswered({ error, status }: DatabaseAnswer) {
  return Boolean(error) && (status === 0 || status >= 502);
}

export function collectionError(answer: DatabaseAnswer, action: string): CollectionError {
  if (isUnanswered(answer)) {
    return new CollectionError(
      "unconfirmed",
      "The connection was lost before the server answered, so this change is not confirmed.",
    );
  }
  const text = `${answer.error?.code ?? ""} ${answer.error?.message ?? ""}`;
  for (const [pattern, code, message, field] of KNOWN) {
    if (pattern.test(text)) return new CollectionError(code, message, field);
  }
  return new CollectionError("other", `${action}: ${answer.error?.message ?? ""}`);
}

export function collectionErrorCode(cause: unknown): CollectionErrorCode {
  return cause instanceof CollectionError ? cause.code : "other";
}
