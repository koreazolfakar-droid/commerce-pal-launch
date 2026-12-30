import { Package } from "lucide-react";

/** A product picture on its grey tile; a box icon when there is none. */
export default function Thumb({
  src,
  size = 40,
  alt = "",
}: {
  src?: string | null;
  size?: number;
  alt?: string;
}) {
  return (
    <span className="sc-thumb" style={{ "--thumb": `${size}px` } as React.CSSProperties}>
      {src ? (
        <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      ) : (
        <Package aria-hidden="true" />
      )}
    </span>
  );
}
