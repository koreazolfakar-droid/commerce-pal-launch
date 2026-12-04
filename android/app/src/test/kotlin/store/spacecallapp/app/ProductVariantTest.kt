package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test
import java.math.BigDecimal

class ProductVariantTest {
    private fun v(id: String, color: String, size: String, price: String, stock: Int) =
        ProductVariant(id, id, BigDecimal(price), null, stock, true, false,
            mapOf("Color" to color, "Capacity" to size), "")
    private val a = v("a", "Blue", "128GB", "400", 3)
    private val b = v("b", "Red", "128GB", "405", 0)
    private val c = v("c", "Red", "256GB", "500", 6)
    private val d = v("d", "Blue", "256GB", "480", 1)

    @Test fun unavailableBargainIsNotDefault() {
        assertEquals(a, VariantPicker.primary(listOf(b.copy(price = BigDecimal.ONE), a, c)))
        assertEquals(b, VariantPicker.primary(listOf(b)))
    }

    @Test fun defaultTitleIsHiddenButItsRealVariantIsStillPurchasable() {
        val default = a.copy(options = mapOf("Title" to "Default Title"))
        assertTrue(VariantPicker.visibleOptions(listOf(default)).isEmpty())
        assertEquals(default, VariantPicker.primary(listOf(default)))
        assertEquals(linkedMapOf("Color" to setOf("Blue", "Red"), "Capacity" to setOf("128GB", "256GB")),
            VariantPicker.visibleOptions(listOf(default, a, c)))
    }

    @Test fun preservesOtherOptionsWhenAvailable() {
        assertEquals(c, VariantPicker.select(listOf(a, b, c, d), d, "Color", "Red"))
        assertEquals(c, VariantPicker.select(listOf(a, b, c, d), a, "Color", "Red"))
        assertNull(VariantPicker.select(listOf(a, b, d), a, "Color", "Red"))
        assertNull(VariantPicker.select(listOf(a, b, d), a, "Capacity", "512GB"))
    }

    @Test fun maximumQuantityMatchesStockPolicy() {
        assertEquals(3, a.maxQuantity)
        assertEquals(0, b.maxQuantity)
        assertEquals(99, a.copy(stock = 200).maxQuantity)
        assertEquals(99, b.copy(backorder = true).maxQuantity)
        assertEquals(99, b.copy(trackStock = false).maxQuantity)
    }
}
