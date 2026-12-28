import { useCollectionText } from "./useCollectionText";
import type { CollectionProduct } from "@/dashboard/data/collections";

/** The name, publication state and stock of a product, in the language of the page. */
export function useProductText() {
  const { t, tr, ar } = useCollectionText();
  return {
    name: (product: CollectionProduct) => (ar && product.titleAr) || product.title,
    status: (status: string) => t(status ? status[0].toUpperCase() + status.slice(1) : "—"),
    stock: (product: CollectionProduct) => {
      if (!product.trackInventory) return tr("Stock not tracked", "المخزون غير متابَع");
      if (product.stockQuantity <= 0) return t("Out of stock");
      return tr(`${product.stockQuantity} in stock`, `${product.stockQuantity} بالمخزون`);
    },
  };
}
