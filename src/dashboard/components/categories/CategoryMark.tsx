import { CategoryGlyph } from "@/components/CategoryGlyph";

/** A category's picture on its tile; the store's own artwork when it has none. */
export default function CategoryMark({
  category,
  size = 40,
}: {
  category: { image?: string; slug: string };
  size?: number;
}) {
  return (
    <span className="cb-mark" style={{ "--mark": `${size}px` } as React.CSSProperties}>
      {category.image ? (
        <img src={category.image} alt="" loading="lazy" decoding="async" />
      ) : (
        <CategoryGlyph slug={category.slug} className="cb-mark-art" />
      )}
    </span>
  );
}
