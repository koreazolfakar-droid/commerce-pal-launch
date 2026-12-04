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
}
