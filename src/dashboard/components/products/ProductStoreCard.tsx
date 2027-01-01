import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";
import { Package } from "lucide-react";

/** "How it looks in the store": the photo, the name and the price, as typed. */
export default function ProductStoreCard({
  title,
  price,
  compareAt,
  imageUrl,
}: {
  title: string;
  price: string;
  compareAt: string;
  imageUrl: string;
}) {
  const { t, lang } = useLanguage();
  const amount = Number(price);
  const before = Number(compareAt);
  const priced = price.trim() !== "" && Number.isFinite(amount) && amount > 0;
  const safeImage = /^(https:\/\/|blob:https?:\/\/|\/(?![/\\]))/i.test(imageUrl.trim()) ? imageUrl.trim() : "";
  return (
    <div className="pf-card pf-store-card" data-testid="product-store-card">
      <p>{lang === "ar" ? "هيك بيبيّن بالمتجر" : "How it looks in the store"}</p>
      <div>
        <span className="pf-store-art">
          {safeImage ? (
            <img src={safeImage} alt="" loading="lazy" decoding="async" />
          ) : (
            <Package aria-hidden="true" />
          )}
        </span>
        <span className="pf-store-text">
          <span dir="auto" data-empty={!title.trim() || undefined}>
            {title.trim() || t("Product name")}
          </span>
          <bdi dir="ltr">
            <b>{priced ? formatMoney(amount) : "—"}</b>
            {priced && Number.isFinite(before) && before > amount ? (
              <s>{formatMoney(before, "USD", { minimumFractionDigits: 0 })}</s>
            ) : null}
          </bdi>
        </span>
      </div>
    </div>
  );
}
