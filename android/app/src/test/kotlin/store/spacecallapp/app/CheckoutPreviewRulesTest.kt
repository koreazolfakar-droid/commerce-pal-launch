package store.spacecallapp.app

import java.math.BigDecimal
import org.junit.Assert.*
import org.junit.Test

class CheckoutPreviewRulesTest {
    @Test fun addsCmsFeeExactly() {
        val summary = CheckoutPreviewRules.summary(CartSubtotal(BigDecimal("219.90"), "USD"), "2.10")
        assertEquals(BigDecimal("222.00"), summary?.total)
        assertEquals(BigDecimal("2.10"), summary?.delivery)
        assertEquals("USD", summary?.currency)
    }
    @Test fun permitsExplicitFreeDeliveryAndDefaultForMissingKey() {
        val subtotal = CartSubtotal(BigDecimal("11.00"), "USD")
        assertEquals(BigDecimal("11.00"), CheckoutPreviewRules.summary(subtotal, "0")?.total)
        assertEquals(BigDecimal("13.00"), CheckoutPreviewRules.summary(subtotal, null)?.total)
    }
    @Test fun unknownStockOrInvalidDeliveryDoesNotShowPayableTotal() {
        val subtotal = CartSubtotal(BigDecimal("11.00"), "USD")
        assertNull(CheckoutPreviewRules.summary(null, "2"))
        listOf("", "NaN", "-1", "2.009", "1e250", "2,50").forEach {
            assertNull(it, CheckoutPreviewRules.summary(subtotal, it))
        }
    }
}
