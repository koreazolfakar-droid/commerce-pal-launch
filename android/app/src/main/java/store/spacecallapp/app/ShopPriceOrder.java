package store.spacecallapp.app;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Prices depend on variant availability, not an orderable base-price column. */
final class ShopPriceOrder {
    static final int MAX_PAGES = 20;

    interface Reader { NativeCatalog.Page page(int offset) throws Exception; }

    private ShopPriceOrder() {}

    static List<NativeProduct> collect(Reader reader, int pageSize, boolean descending) throws Exception {
        return order(readComplete(reader, pageSize), descending);
    }

    static List<NativeProduct> readComplete(Reader reader, int pageSize) throws Exception {
        Map<String, NativeProduct> matched = new LinkedHashMap<>();
        for (int i = 0; i < MAX_PAGES; i++) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            NativeCatalog.Page page = reader.page(i * pageSize);
            for (NativeProduct product : page.items) {
                if (matched.putIfAbsent(product.handle, product) != null)
                    throw new IOException("Catalog changed while collecting results");
            }
            if (!page.hasMore) return new ArrayList<>(matched.values());
        }
        throw new IOException("Catalog exceeds its page limit");
    }

    static void orderByDiscount(List<NativeProduct> items) {
        items.sort((a, b) -> Integer.compare(saving(b), saving(a)));
    }

    private static int saving(NativeProduct item) {
        Integer discount = item.discountPercent();
        return discount == null ? 0 : discount;
    }

    static List<NativeProduct> order(List<NativeProduct> items, boolean descending) throws IOException {
        long currencyCount = items.stream().filter(p -> p.price != null).map(p -> p.currency).distinct().count();
        if (currencyCount > 1) throw new IOException("Cannot order prices in different currencies");
        items.sort((a, b) -> {
            if (a.price == null) return b.price == null ? 0 : 1;
            if (b.price == null) return -1;
            return descending ? b.price.compareTo(a.price) : a.price.compareTo(b.price);
        });
        return items;
    }
}
