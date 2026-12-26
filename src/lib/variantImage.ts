import {
  PRODUCT_COLOR_PRESETS,
  findProductColor,
  productColorName,
} from "@/lib/productColorPalette";
import { productOptionKind } from "@/lib/productOptionDisplay";

/**
 * Which product picture shows the variant a shopper picked. Presentation only:
 * stored images, options and variants never change.
 */

type SelectedOption = { name: string; value: string };
export type VariantImageCandidate = {
  url: string;
  altText?: string | null;
  thumbnailUrl?: string | null;
};

function normalize(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      // "on a white background" describes the studio, not the product's colour.
      .replace(
        /\b(?:on\s+)?(?:a\s+)?(?:clean\s+)?(?:white|black|grey|gray)\s+(?:background|backdrop)\b/g,
        " ",
      )
      .replace(/[_\-./]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function imageText(image: VariantImageCandidate) {
  let file = "";
  try {
    file = decodeURIComponent(
      new URL(image.url, "https://x.invalid").pathname.split("/").pop() ?? "",
    );
  } catch {
    file = image.url.split("/").pop() ?? "";
  }
  return normalize(`${image.altText ?? ""} ${file.replace(/\.[a-z0-9]+$/i, "")}`);
}

function mentions(text: string, word: string) {
  const key = normalize(word);
  if (!key) return false;
  if (/[\u0600-\u06ff]/.test(key)) return text.includes(key);
  return new RegExp(`(?:^|[^a-z])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z]|$)`).test(
    text,
  );
}

/** The words a picture of this colour may carry in its description or file name. */
function colourWords(value: string) {
  const preset = findProductColor(value);
  return [
    ...new Set(
      [
        value,
        preset?.name,
        preset?.ar,
        productColorName(value, "en"),
        productColorName(value, "ar"),
      ]
        .map((word) => word?.trim())
        .filter((word): word is string => Boolean(word && word.length > 1)),
    ),
  ];
}

function selectedColour(options: SelectedOption[] | undefined) {
  return options?.find((option) => productOptionKind(option.name) === "color")?.value?.trim();
}

/** A picture whose description or file name names the selected colour, if one does. */
export function imageForSelectedColour<T extends VariantImageCandidate>(
  images: T[],
  options: SelectedOption[] | undefined,
): T | undefined {
  const colour = selectedColour(options);
  if (!colour) return undefined;
  const words = colourWords(colour);
  return images.find((image) => {
    const text = imageText(image);
    return words.some((word) => mentions(text, word));
  });
}

/**
 * True when a picture plainly names another colour than the selected one
 * ("white cable" while Black is picked), so the page can say so.
 */
export function imageShowsOtherColour(
  image: VariantImageCandidate | undefined,
  options: SelectedOption[] | undefined,
) {
  const colour = selectedColour(options);
  if (!image || !colour) return false;
  const text = imageText(image);
  const picked = colourWords(colour);
  if (picked.some((word) => mentions(text, word))) return false;
  const pickedPreset = findProductColor(productColorName(colour, "en"));
  return PRODUCT_COLOR_PRESETS.some(
    (preset) =>
      preset.name !== pickedPreset?.name &&
      preset.name !== "Clear" &&
      (mentions(text, preset.name) || mentions(text, preset.ar)),
  );
}

type CartLikeProduct = {
  node: {
    images: { edges: Array<{ node: VariantImageCandidate }> };
    variants: { edges: Array<{ node: { id: string; image?: VariantImageCandidate | null } }> };
  };
};

/**
 * The picture for a cart line: the variant's own picture, else a product picture
 * that names the chosen colour, else the product's first picture.
 */
export function cartLineImage(
  product: CartLikeProduct,
  variantId: string,
  options: SelectedOption[] | undefined,
): VariantImageCandidate | undefined {
  const images = product.node.images?.edges?.map((edge) => edge.node) ?? [];
  const variant = product.node.variants?.edges?.find((edge) => edge.node.id === variantId)?.node;
  if (variant?.image?.url) return variant.image;
  return imageForSelectedColour(images, options) ?? images[0];
}
