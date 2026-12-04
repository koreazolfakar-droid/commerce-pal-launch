package store.spacecallapp.app;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;

final class ShopBrandFacets {
    static final class Brand {
        final String id, name;
        final int count;
        Brand(String id, String name, int count) {
            this.id = id;
            this.name = name;
            this.count = count;
        }
    }

    static List<Brand> populated(Map<String, String> published, Map<String, Integer> counts) {
        List<Brand> options = new ArrayList<>();
        published.forEach((id, name) -> {
            int count = counts.getOrDefault(id, 0);
            if (NativeCatalog.validCategoryId(id) && !name.isEmpty() && count > 0)
                options.add(new Brand(id, name, count));
        });
        options.sort((a, b) -> {
            int byName = a.name.toLowerCase(Locale.ROOT).compareTo(b.name.toLowerCase(Locale.ROOT));
            return byName != 0 ? byName : a.id.compareTo(b.id);
        });
        return Collections.unmodifiableList(options);
    }

    // Both facets use strict UUIDs with the same equality/OR expression and bounded size.
    static String filter(Collection<String> ids) { return ShopCategoryFacets.filter(ids); }

    private ShopBrandFacets() {}
}
