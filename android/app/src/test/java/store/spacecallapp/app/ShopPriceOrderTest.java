package store.spacecallapp.app;

import static org.junit.Assert.*;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.List;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.stream.Collectors;
import org.junit.Test;

public class ShopPriceOrderTest {
    private BigDecimal amount(String n) { return n == null ? null : new BigDecimal(n); }

    @Test public void cardSummaryComesFromTheSameAvailableVariantAsThePrice() {
        CatalogCardPrice.Quote quote = CatalogCardPrice.pick(amount("25"), null, Arrays.asList(
                new CatalogCardPrice.Variant(amount("8"), amount("15"), false, "Unavailable"),
                new CatalogCardPrice.Variant(amount("12"), amount("20"), true, "White • 10,000"),
                new CatalogCardPrice.Variant(amount("16"), amount("22"), true, "Black")));
        assertEquals(amount("12"), quote.price());
        assertEquals(amount("20"), quote.compareAt());
        assertEquals("White • 10,000", quote.summary());
    }

    private CatalogCardPrice.Variant variant(String n, String compare, boolean available) {
        return new CatalogCardPrice.Variant(amount(n), amount(compare), available);
    }

    private NativeProduct product(String name, String value, String currency) {
        return new NativeProduct(name, name, "", "", "", "", "", currency, amount(value),
                null, "", true, false, Collections.emptyList());
    }

    @Test public void cardChoosesLowestAvailableAndKeepsThatVariantsOwnCompareAt() {
        CatalogCardPrice.Quote quote = CatalogCardPrice.pick(amount("90"), amount("120"), Arrays.asList(
                variant("10", "30", false), variant("20", "40", true), variant("35", "50", true)));
        assertEquals(amount("20"), quote.price());
        assertEquals(amount("40"), quote.compareAt());
        assertNull(CatalogCardPrice.pick(amount("90"), amount("120"), Arrays.asList(
                variant("10", "30", false), variant("20", null, true))).compareAt());
    }

    @Test public void whenAllAreSoldOutUseLowestActiveOrBaseWhenThereAreNoVariants() {
        assertEquals(amount("10"), CatalogCardPrice.pick(amount("50"), null,
                Arrays.asList(variant("15", null, false), variant("10", "20", false))).price());
        assertEquals(amount("50"), CatalogCardPrice.pick(amount("50"), null, Collections.emptyList()).price());
        assertNull(CatalogCardPrice.pick(amount("50"), null,
                Arrays.asList(variant("10", null, false), variant(null, null, true))).price());
    }

    @Test public void priceOrderUsesEveryPageAndKeepsUnknownPricesLastInBothDirections() throws Exception {
        List<Integer> offsets = new ArrayList<Integer>();
        ShopPriceOrder.Reader pages = offset -> {
            offsets.add(offset);
            return offset == 0
                    ? new NativeCatalog.Page(Arrays.asList(product("mid", "15", "USD"), product("unknown", null, "USD")), true)
                    : new NativeCatalog.Page(Arrays.asList(product("low", "4", "USD"), product("high", "25", "USD")), false);
        };
        assertEquals(Arrays.asList("low", "mid", "high", "unknown"),
                ShopPriceOrder.collect(pages, 2, false).stream().map(x -> x.handle).collect(Collectors.toList()));
        assertEquals(Arrays.asList(0, 2), offsets);
        assertEquals(Arrays.asList("high", "mid", "low", "unknown"),
                ShopPriceOrder.collect(pages, 2, true).stream().map(x -> x.handle).collect(Collectors.toList()));
    }

    @Test public void doesNotPublishAnIncompleteOrMixedCurrencySort() {
        assertThrows(IOException.class, () -> ShopPriceOrder.collect(
                i -> new NativeCatalog.Page(Arrays.asList(product("p" + i, "5", "USD")), true), 1, false));
        assertThrows(IOException.class, () -> ShopPriceOrder.collect(i -> new NativeCatalog.Page(Arrays.asList(
                product("usd", "5", "USD"), product("lbp", "450000", "LBP")), false), 2, false));
        assertThrows(IOException.class, () -> ShopPriceOrder.collect(
                i -> new NativeCatalog.Page(Arrays.asList(product("duplicate", "5", "USD")), true), 1, false));
    }
}
