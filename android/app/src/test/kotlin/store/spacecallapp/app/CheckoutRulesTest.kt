package store.spacecallapp.app

import java.math.BigDecimal
import org.junit.Assert.*
import org.junit.Test

class CheckoutRulesTest {
    @Test fun addsCmsFeeExactly() {
        val summary = CheckoutRules.summary(CartSubtotal(BigDecimal("219.90"), "USD"), "2.10")
        assertEquals(BigDecimal("222.00"), summary?.total)
        assertEquals(BigDecimal("2.10"), summary?.delivery)
        assertEquals("USD", summary?.currency)
    }
    @Test fun permitsExplicitFreeDeliveryAndDefaultForMissingKey() {
        val subtotal = CartSubtotal(BigDecimal("11.00"), "USD")
        assertEquals(BigDecimal("11.00"), CheckoutRules.summary(subtotal, "0")?.total)
        assertEquals(BigDecimal("13.00"), CheckoutRules.summary(subtotal, null)?.total)
    }
    @Test fun unknownStockOrInvalidDeliveryDoesNotShowPayableTotal() {
        val subtotal = CartSubtotal(BigDecimal("11.00"), "USD")
        assertNull(CheckoutRules.summary(null, "2"))
        listOf("", "NaN", "-1", "2.009", "1e250", "2,50").forEach {
            assertNull(it, CheckoutRules.summary(subtotal, it))
        }
    }
}

class CheckoutCustomerTest {
    @Test
    fun onlyServerValidDeliveryDetailsAreAccepted() {
        val valid = CheckoutCustomer("Sample Customer", "+961 70 100 001", "Saida", "Example address")
        assertTrue(valid.valid())
        assertFalse(valid.copy(name = " ").valid())
        assertFalse(valid.copy(phone = "").valid())
        assertFalse(valid.copy(city = "").valid())
        assertFalse(valid.copy(address = "").valid())
        assertFalse(valid.copy(phone = "+961 1").valid())
        assertFalse(valid.copy(phone = "١٢٣٤٥٦٧٨").valid())
        assertFalse(valid.copy(address = " x ").valid())
        assertFalse(valid.copy(address = "a".repeat(501)).valid())
    }

    @Test
    fun acceptsOnlyFiniteLocationsInServerRange() {
        assertTrue(DeliveryPoint(33.56, 35.37, 1.0).valid())
        assertTrue(DeliveryPoint(-90.0, 180.0).valid())
        assertFalse(DeliveryPoint(Double.NaN, 30.0).valid())
        assertFalse(DeliveryPoint(30.0, 181.0).valid())
        assertFalse(DeliveryPoint(30.0, 35.0, -1.0).valid())
    }
}
