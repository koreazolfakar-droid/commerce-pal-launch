package store.spacecallapp.app;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class ShopColumnModeTest {
    @Test public void recognizesOnlyTheWebsiteGridModesAndDefaultsToTwoColumns() {
        assertEquals(3, ShopColumnMode.fromKey("dense").columns);
        assertEquals(2, ShopColumnMode.fromKey("grid").columns);
        assertEquals(2, ShopColumnMode.fromKey("list").columns);
        assertEquals(2, ShopColumnMode.fromKey("").columns);
        assertEquals(2, ShopColumnMode.fromKey(null).columns);
    }

    @Test public void reservesOneColumnWhenTheAvailableWidthCannotFitScaledPrices() {
        assertEquals(2, ShopColumnMode.Grid.columnsFor(320, 1f));
        assertEquals(1, ShopColumnMode.Grid.columnsFor(320, 1.3f));
        assertEquals(1, ShopColumnMode.Dense.columnsFor(411, 2f));
        assertEquals(2, ShopColumnMode.Grid.columnsFor(600, 2f));
    }

    @Test public void usesTheSavedDensePreferenceAgainWhenSpaceAllows() {
        ShopColumnMode saved = ShopColumnMode.fromKey("dense");
        assertEquals(3, saved.columnsFor(411, 1f));
        assertEquals(2, saved.columnsFor(360, 1.3f));
        assertEquals(3, saved.columnsFor(411, 1f));
    }
}
