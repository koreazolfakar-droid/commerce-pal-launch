package store.spacecallapp.app;

import org.junit.Test;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import static org.junit.Assert.assertEquals;

public class ShopBrandFacetsTest {
    private static final String APPLE = "53dc6c0c-553b-45e5-acd5-f0bbc2a3eceb";
    private static final String SAMSUNG = "51ad3a3d-c30b-46e7-b603-46f19b96c249";
    private static final String INACTIVE = "85d57fdd-950a-4741-9fac-e5c4485d73fd";

    @Test public void onlyPublishedPopulatedBrandsAreOffered() {
        Map<String, String> names = new HashMap<>();
        names.put(SAMSUNG, "Samsung");
        names.put(APPLE, "Apple");
        names.put(INACTIVE, "No products");
        Map<String, Integer> counts = new HashMap<>();
        counts.put(SAMSUNG, 5);
        counts.put(APPLE, 9);
        counts.put("d2482a35-ba24-45b0-ac80-2228dfec6d14", 12);
        assertEquals(2, ShopBrandFacets.populated(names, counts).size());
        assertEquals("Apple", ShopBrandFacets.populated(names, counts).get(0).name);
        assertEquals(9, ShopBrandFacets.populated(names, counts).get(0).count);
    }

    @Test public void filtersAsOneOrSeveralServerSideIDs() {
        assertEquals("", ShopBrandFacets.filter(Collections.emptyList()));
        assertEquals("eq." + APPLE, ShopBrandFacets.filter(Arrays.asList(APPLE, APPLE)));
        assertEquals("in.(" + APPLE + "," + SAMSUNG + ")", ShopBrandFacets.filter(Arrays.asList(APPLE, SAMSUNG)));
    }

    @Test(expected = IllegalArgumentException.class)
    public void doesNotAcceptArbitraryFilterSyntax() {
        ShopBrandFacets.filter(Collections.singletonList("in.(fake)"));
    }
}
