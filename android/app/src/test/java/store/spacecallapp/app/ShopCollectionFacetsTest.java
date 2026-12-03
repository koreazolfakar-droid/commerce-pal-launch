package store.spacecallapp.app;

import org.junit.Test;
import java.util.Arrays;
import java.util.Collections;
import static org.junit.Assert.*;

public class ShopCollectionFacetsTest {
    private static final String A = "53dc6c0c-553b-45e5-acd5-f0bbc2a3eceb";
    private static final String B = "51ad3a3d-c30b-46e7-b603-46f19b96c249";

    @Test public void hidesMerchandisingButKeepsNamedCollectionsAndLocaleFallback() {
        for (String handle : Arrays.asList("Frontpage", "all", "homepage-hero",
                "home-hero-apple", "hero-home-phones", "hero-brand-apple", "hero-category-phones",
                "logo-acme", "brand-logo-acme")) {
            assertFalse(handle, ShopCollectionFacets.visible(handle));
        }
        assertTrue(ShopCollectionFacets.visible("showcase-apple"));
        assertTrue(ShopCollectionFacets.visible("new-items"));
        assertTrue(ShopCollectionFacets.visible("الأجهزة-المستعملة"));
        assertEquals("عروض", new ShopCollectionFacets.Option(A, "Deals", "عروض").title(true));
        assertEquals("Deals", new ShopCollectionFacets.Option(A, "Deals", "").title(true));
    }

    @Test public void usesUnionForSelectionsAndRetainsExplicitDirectoryScope() {
        assertEquals("", ShopCollectionFacets.filter(Collections.emptyList()));
        assertEquals("eq." + A, ShopCollectionFacets.filter(ShopCollectionFacets.effective(Arrays.asList(A, B), A)));
        assertEquals("in.(" + A + "," + B + ")", ShopCollectionFacets.filter(
                ShopCollectionFacets.effective(Arrays.asList(A, B, A), "")));
    }

    @Test(expected = IllegalArgumentException.class) public void rejectsNonUuidFilterInput() {
        ShopCollectionFacets.filter(Collections.singletonList("in.(not-an-id)"));
    }
}
