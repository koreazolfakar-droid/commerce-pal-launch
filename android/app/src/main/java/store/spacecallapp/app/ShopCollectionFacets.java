package store.spacecallapp.app;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;

final class ShopCollectionFacets {
    private static final Pattern INTERNAL = Pattern.compile(
            "^(homepage-hero$|home-hero-|hero-home-|hero-|logo-|brand-logo-)");
    static final class Option {
        final String id;
        private final String title, titleAr;
        Option(String id, String title, String titleAr) {
            this.id = id;
            this.title = title;
            this.titleAr = titleAr;
        }
        String title(boolean ar) { return ar && !titleAr.isEmpty() ? titleAr : title; }
    }

    static boolean visible(String handle) {
        return !handle.isEmpty() && !"frontpage".equalsIgnoreCase(handle) &&
                !"all".equalsIgnoreCase(handle) && !INTERNAL.matcher(handle).find();
    }

    static List<String> effective(Collection<String> selected, String directoryId) {
        return directoryId.isEmpty() ? new ArrayList<>(selected) : Collections.singletonList(directoryId);
    }

    static String filter(Collection<String> ids) { return ShopCategoryFacets.filter(ids); }

    private ShopCollectionFacets() {}
}
