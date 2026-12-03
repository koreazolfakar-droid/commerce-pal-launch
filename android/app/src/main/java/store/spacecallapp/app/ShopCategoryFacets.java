package store.spacecallapp.app;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Arrays;
import java.util.Collections;
import java.util.StringJoiner;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Native quick categories are managed UUIDs, never guessed from titles or the current page. */
final class ShopCategoryFacets {
    private static final List<String> SITE_CATEGORY_ORDER = Arrays.asList(
            "smartphones", "tablets", "laptops", "smartwatches", "headphones", "audio",
            "chargers", "cables", "power-banks", "cases", "wearables", "cameras",
            "tv-displays", "monitors", "gaming", "computer-accessories", "accessories");
    static final int QUICK_LIMIT = 6;
    static final int MAX_SELECTED = 100;

    static final class Facet {
        final String id, slug, label, arabic;
        final int count;
        Facet(String id, String slug, String label, String arabic) {
            this(id, slug, label, arabic, 0);
        }
        private Facet(String id, String slug, String label, String arabic, int count) {
            this.count = count;
            this.id = id;
            this.slug = slug;
            this.label = label;
            this.arabic = arabic;
        }
        String id() { return id; }
        String slug() { return slug; }
        String title(boolean ar) { return ar && !arabic.isEmpty() ? arabic : label; }
    }

    static List<Facet> quickList(Map<String, Facet> categories, Map<String, Integer> counts) {
        List<Facet> all = fullList(categories, counts);
        return Collections.unmodifiableList(all.subList(0, Math.min(QUICK_LIMIT, all.size())));
    }

    static List<Facet> fullList(Map<String, Facet> categories, Map<String, Integer> counts) {
        List<Facet> result = new ArrayList<>();
        for (String id : counts.keySet()) {
            Facet facet = categories.get(id);
            if (counts.get(id) > 0 && facet != null)
                result.add(new Facet(facet.id, facet.slug, facet.label, facet.arabic, counts.get(id)));
        }
        result.sort((a, b) -> {
            int priority = Integer.compare(sitePriority(a.slug()), sitePriority(b.slug()));
            return priority != 0 ? priority : Integer.compare(counts.get(b.id()), counts.get(a.id()));
        });
        return Collections.unmodifiableList(result);
    }

    private static int sitePriority(String slug) {
        int rank = SITE_CATEGORY_ORDER.indexOf(slug);
        return rank < 0 ? SITE_CATEGORY_ORDER.size() : rank;
    }

    static String filter(Collection<String> ids) {
        Set<String> unique = new LinkedHashSet<>();
        for (String id : ids) {
            if (!NativeCatalog.validCategoryId(id)) throw new IllegalArgumentException("Invalid category");
            unique.add(id.toLowerCase(Locale.ROOT));
            if (unique.size() > MAX_SELECTED) throw new IllegalArgumentException("Too many categories");
        }
        if (unique.isEmpty()) return "";
        if (unique.size() == 1) return "eq." + unique.iterator().next();
        StringJoiner expression = new StringJoiner(",", "in.(", ")");
        unique.forEach(expression::add);
        return expression.toString();
    }

    private ShopCategoryFacets() {}
}
