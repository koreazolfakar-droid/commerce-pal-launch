package store.spacecallapp.app;

import static org.junit.Assert.*;
import java.math.BigDecimal;
import java.util.Collections;
import org.junit.Test;

public class ShopFacetsTest {
    private NativeProduct product(String price, String currency, boolean available) {
        return new NativeProduct("product", "Sample", "", "", "", "", "", currency,
                price == null ? null : new BigDecimal(price), null, "", available, false, Collections.emptyList());
    }

    @Test public void acceptsArabicDigitsAndDecimalAndRejectsInvalidOrInvertedRanges() {
        ShopFacets f = ShopFacets.parse(true, "٢٥٫٥٠", "٦٠");
        assertEquals("25.5", f.minText());
        assertEquals("60", f.maxText());
        assertEquals(3, f.count());
        assertEquals(ShopFacets.parse(true, "25.50", "60.00"), f);
        assertThrows(IllegalArgumentException.class, () -> ShopFacets.parse(false, "-2", ""));
        assertThrows(IllegalArgumentException.class, () -> ShopFacets.parse(false, "60", "25"));
        assertThrows(IllegalArgumentException.class, () -> ShopFacets.parse(false, "1e2", ""));
        assertThrows(IllegalArgumentException.class, () -> ShopFacets.parse(false, "", "1,300"));
        assertThrows(IllegalArgumentException.class, () -> ShopFacets.parse(false, "25.123", ""));
    }

    @Test public void dismissesOneFacetGroupWithoutClearingTheOther() {
        ShopFacets both = ShopFacets.parse(false, true, "20", "60");
        assertEquals(ShopFacets.parse(false, "20", "60"), both.withoutAvailability());
        assertEquals(ShopFacets.parse(false, true, "", ""), both.withoutPrice());
        assertEquals(ShopFacets.NONE, both.withoutAvailability().withoutPrice());
        assertTrue(ShopFacets.parse(true, "20", "").withoutPrice().inStockOnly);
    }

    @Test public void availabilityAndInclusiveQuoteBoundsApplyTogether() {
        ShopFacets f = ShopFacets.parse(true, "20", "60");
        assertTrue(f.matches(product("20", "USD", true)));
        assertTrue(f.matches(product("60", "USD", true)));
        assertFalse(f.matches(product("60.01", "USD", true)));
        assertFalse(f.matches(product("19.99", "USD", true)));
        assertFalse(f.matches(product("25", "USD", false)));
        assertFalse(f.matches(product("25", "EUR", true)));
        assertFalse(f.matches(product(null, "USD", true)));
        assertTrue(ShopFacets.parse(true, "", "").matches(product(null, "USD", true)));
        assertTrue(ShopFacets.NONE.matches(product("25", "USD", false)));
    }
}
