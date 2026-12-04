package store.spacecallapp.app;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class ShopSortModeTest {
    @Test public void acceptsOnlyKnownSavedSortKeys() {
        assertEquals(ShopSortMode.Newest, ShopSortMode.fromKey("newest"));
        assertEquals(ShopSortMode.Featured, ShopSortMode.fromKey("featured"));
        assertEquals(ShopSortMode.Featured, ShopSortMode.fromKey(null));
        assertEquals(ShopSortMode.PriceLow, ShopSortMode.fromKey("price-asc"));
        assertEquals(ShopSortMode.PriceHigh, ShopSortMode.fromKey("price-desc"));
        assertEquals(ShopSortMode.Featured, ShopSortMode.fromKey("created_at.desc"));
    }

    @Test public void ordersUseUniqueServerSideTieBreakers() {
        assertEquals("sort_order.asc,created_at.desc,id.asc", ShopSortMode.Featured.order);
        assertEquals("created_at.desc,sort_order.asc,id.asc", ShopSortMode.Newest.order);
    }
}
