package store.spacecallapp.app;

import java.math.BigDecimal;
import java.util.Objects;
import java.util.regex.Pattern;

final class ShopFacets {
    static final ShopFacets NONE = new ShopFacets(false, false, null, null);
    private static final Pattern AMOUNT = Pattern.compile("[0-9]{1,9}(?:\\.[0-9]{1,2})?");
    final boolean inStockOnly;
    final boolean onSaleOnly;
    final BigDecimal minimum;
    final BigDecimal maximum;

    private ShopFacets(boolean inStockOnly, boolean onSaleOnly, BigDecimal minimum, BigDecimal maximum) {
        this.inStockOnly = inStockOnly;
        this.onSaleOnly = onSaleOnly;
        this.minimum = minimum;
        this.maximum = maximum;
    }

    static ShopFacets parse(boolean inStockOnly, String minimum, String maximum) {
        return parse(inStockOnly, false, minimum, maximum);
    }

    static ShopFacets parse(boolean inStockOnly, boolean onSaleOnly, String minimum, String maximum) {
        if (inStockOnly && onSaleOnly) throw new IllegalArgumentException("Conflicting availability filters");
        BigDecimal from = parseAmount(minimum);
        BigDecimal to = parseAmount(maximum);
        if (from != null && to != null && from.compareTo(to) > 0)
            throw new IllegalArgumentException("Minimum price exceeds maximum");
        return new ShopFacets(inStockOnly, onSaleOnly, from, to);
    }

    private static BigDecimal parseAmount(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) return null;
        if (value.length() > 12) throw new IllegalArgumentException("Price is too long");
        StringBuilder normalized = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            int digit = Character.digit(c, 10);
            normalized.append(digit >= 0 ? (char) ('0' + digit) : c == '\u066b' ? '.' : c);
        }
        String canonical = normalized.toString();
        if (!AMOUNT.matcher(canonical).matches()) throw new IllegalArgumentException("Invalid USD amount");
        return new BigDecimal(canonical).stripTrailingZeros();
    }

    int count() {
        return (inStockOnly || onSaleOnly ? 1 : 0) + (minimum != null ? 1 : 0) + (maximum != null ? 1 : 0);
    }

    ShopFacets withoutAvailability() { return new ShopFacets(false, false, minimum, maximum); }
    ShopFacets withoutPrice() { return new ShopFacets(inStockOnly, onSaleOnly, null, null); }

    boolean active() { return count() != 0; }
    String minText() { return minimum == null ? "" : minimum.toPlainString(); }
    String maxText() { return maximum == null ? "" : maximum.toPlainString(); }

    boolean matches(NativeProduct product) {
        if (inStockOnly && !product.available) return false;
        if (onSaleOnly && product.discountPercent() == null) return false;
        if (minimum == null && maximum == null) return true;
        if (!"USD".equals(product.currency) || product.price == null) return false;
        return (minimum == null || product.price.compareTo(minimum) >= 0)
                && (maximum == null || product.price.compareTo(maximum) <= 0);
    }

    @Override public boolean equals(Object object) {
        if (!(object instanceof ShopFacets)) return false;
        ShopFacets other = (ShopFacets) object;
        return inStockOnly == other.inStockOnly && onSaleOnly == other.onSaleOnly
                && Objects.equals(minimum, other.minimum)
                && Objects.equals(maximum, other.maximum);
    }

    @Override public int hashCode() { return Objects.hash(inStockOnly, onSaleOnly, minimum, maximum); }
}
