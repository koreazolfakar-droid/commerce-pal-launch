package store.spacecallapp.app;

import java.math.BigDecimal;
import java.util.List;

final class CatalogCardPrice {
    static final class Variant {
        final BigDecimal price, compareAt;
        final boolean available;
        Variant(BigDecimal price, BigDecimal compareAt, boolean available) {
            this.price = price;
            this.compareAt = compareAt;
            this.available = available;
        }
    }

    static final class Quote {
        private final BigDecimal price, compareAt;
        Quote(BigDecimal price, BigDecimal compareAt) {
            this.price = price;
            this.compareAt = compareAt;
        }
        BigDecimal price() { return price; }
        BigDecimal compareAt() { return compareAt; }
    }

    private CatalogCardPrice() {}

    static Quote pick(BigDecimal base, BigDecimal compareAt, List<Variant> activeVariants) {
        if (activeVariants.isEmpty()) return new Quote(base, compareAt);
        boolean hasAvailable = activeVariants.stream().anyMatch(variant -> variant.available);
        Variant selected = null;
        for (Variant candidate : activeVariants) {
            if (hasAvailable && !candidate.available) continue;
            if (candidate.price == null || candidate.price.signum() < 0) continue;
            if (selected == null || candidate.price.compareTo(selected.price) < 0) selected = candidate;
        }
        return selected == null ? new Quote(null, null) : new Quote(selected.price, selected.compareAt);
    }
}
