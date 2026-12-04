package store.spacecallapp.app;

import static org.junit.Assert.*;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

public class ShopDiscountTest {
    private NativeProduct product(String handle, String current, String previous, boolean available) {
        return new NativeProduct(handle, handle, "", "", "", "", "", "USD",
                current == null ? null : new BigDecimal(current),
                previous == null ? null : new BigDecimal(previous), "", available, false, Collections.emptyList());
    }

    @Test public void discountMatchesWebsiteRoundingAndRequiresAGenuineCompareAt() {
        assertEquals(Integer.valueOf(13), product("12-5", "87.50", "100", true).discountPercent());
        assertEquals(Integer.valueOf(0), product("tiny", "99.99", "100", true).discountPercent());
        assertNull(product("equal", "100", "100", true).discountPercent());
        assertNull(product("higher", "101", "100", true).discountPercent());
        assertNull(product("missing-previous", "100", null, true).discountPercent());
        assertNull(product("missing-current", null, "100", true).discountPercent());
        assertNull(product("zero-previous", "0", "0", true).discountPercent());
    }

    @Test public void saleFacetRespectsPriceButDoesNotFilterOutSoldOutDiscounts() {
        ShopFacets sale = ShopFacets.parse(false, true, "50", "90");
        assertTrue(sale.matches(product("sold-out", "50", "100", false)));
        assertFalse(sale.matches(product("out-of-range", "45", "100", true)));
        assertFalse(sale.matches(product("no-sale", "50", "50", true)));
        assertEquals(3, sale.count());
        assertThrows(IllegalArgumentException.class, () -> ShopFacets.parse(true, true, "", ""));
    }

    @Test public void discountOrderPreservesFeaturedTiesAndTreatsNoSavingAsZeroForSorting() {
        NativeProduct a = product("a", "55", null, true);
        NativeProduct b = product("b", "80", "100", true);
        NativeProduct c = product("c", "40", "50", true);
        NativeProduct d = product("d", "60", "100", true);
        NativeProduct e = product("e", "99.99", "100", true);
        List<NativeProduct> items = new ArrayList<>(Arrays.asList(a, b, c, d, e));
        ShopPriceOrder.orderByDiscount(items);
        assertEquals(Arrays.asList(d, b, c, a, e), items);
    }
}
