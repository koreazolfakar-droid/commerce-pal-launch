package store.spacecallapp.app

import java.math.BigDecimal
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HomeQuickAddTest {
    private fun product(handle: String = "real-product", price: String = "20", currency: String = "USD",
        available: Boolean = true) = NativeProduct(handle, "Test", "", "", "", "", "", currency,
        BigDecimal(price), null, "", available, false, emptyList())
    private val card = product()
    private val variant = ProductVariant("variant", "Default Title", BigDecimal("20.00"), null,
        2, true, false, emptyMap(), "")
    private fun detail(item: NativeProduct = card, variants: List<ProductVariant> = listOf(variant)) =
        AndroidProductDetail("product", item, variants, null, emptyMap())

    @Test fun addsOnlyOneInStockVariantAtTheDisplayedPrice() {
        assertEquals(variant, resolveHomeQuickAdd(card, detail()))
        assertNull(resolveHomeQuickAdd(card, detail(variants = listOf(variant, variant.copy(id = "different")))))
        assertNull(resolveHomeQuickAdd(card, detail(variants = listOf(variant.copy(stock = 0)))))
        assertNull(resolveHomeQuickAdd(card, detail(variants = listOf(variant.copy(price = BigDecimal("21"))))))
    }

    @Test fun otherProductOrCurrencyNeverAdds() {
        assertNull(resolveHomeQuickAdd(card, detail(item = product(handle = "different"))))
        assertNull(resolveHomeQuickAdd(card, detail(item = product(currency = "EUR"))))
        assertNull(resolveHomeQuickAdd(product(available = false), detail()))
        assertNull(resolveHomeQuickAdd(card, null))
    }
}
