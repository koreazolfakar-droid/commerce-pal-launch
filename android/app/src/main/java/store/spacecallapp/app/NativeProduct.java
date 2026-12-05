package store.spacecallapp.app;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

final class NativeProduct {
    private static final Pattern HANDLE = Pattern.compile("[a-z0-9][a-z0-9-]{0,199}");
    private static final Pattern ACCENTS = Pattern.compile("\\p{M}+");
    private static final Pattern WORDS = Pattern.compile("[^\\p{L}\\p{N}]+");

    final String handle, title, arabicTitle, description, arabicDescription, type, brand, currency, created;
    final BigDecimal price, compare;
    final String variantSummary;
    final boolean available, bestSeller;
    final List<String> photos;
    private final String searchText;

    NativeProduct(String handle, String title, String arabicTitle, String description,
                  String arabicDescription, String type, String brand, String currency,
                  BigDecimal price, BigDecimal compare, String created, boolean available,
                  boolean bestSeller, List<String> photos) {
        this(handle, title, arabicTitle, description, arabicDescription, type, brand, currency,
                price, compare, created, available, bestSeller, photos, "");
    }

    NativeProduct(String handle, String title, String arabicTitle, String description,
                  String arabicDescription, String type, String brand, String currency,
                  BigDecimal price, BigDecimal compare, String created, boolean available,
                  boolean bestSeller, List<String> photos, String variantSummary) {
        this.handle = handle;
        this.variantSummary = variantSummary;
        this.title = title;
        this.arabicTitle = arabicTitle;
        this.description = description;
        this.arabicDescription = arabicDescription;
        this.type = type;
        this.brand = brand;
        this.currency = currency;
        this.price = price;
        this.compare = compare;
        this.created = created;
        this.available = available;
        this.bestSeller = bestSeller;
        this.photos = Collections.unmodifiableList(new ArrayList<>(photos));
        searchText = normalize(title + " " + arabicTitle + " " + type + " " + brand);
    }

    static boolean safeHandle(String value) {
        return value != null && HANDLE.matcher(value).matches();
    }

    String displayTitle(boolean arabic) {
        return arabic && !arabicTitle.isEmpty() ? arabicTitle : title;
    }

    String displayDescription(boolean arabic) {
        return arabic && !arabicDescription.isEmpty() ? arabicDescription : description;
    }

    /** Mirrors productPricing.ts; null means no valid saving, not a rounded 0% saving. */
    Integer discountPercent() {
        if (price == null || compare == null) return null;
        double current = price.doubleValue(), was = compare.doubleValue();
        if (!Double.isFinite(current) || !Double.isFinite(was) || was <= current || was <= 0) return null;
        return (int) Math.round(((was - current) / was) * 100);
    }

    boolean matches(String query) {
        for (String word : normalize(query).split(" ")) {
            if (!searchText.contains(word)) return false;
        }
        return true;
    }

    private static String normalize(String value) {
        value = ACCENTS.matcher(Normalizer.normalize(value, Normalizer.Form.NFKD)).replaceAll("")
                .replace("ـ", "").replace('ى', 'ي').toLowerCase(Locale.ROOT);
        StringBuilder digits = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            int n = Character.digit(c, 10);
            digits.append(n < 0 ? c : (char) ('0' + n));
        }
        return WORDS.matcher(digits).replaceAll(" ").trim();
    }
}
