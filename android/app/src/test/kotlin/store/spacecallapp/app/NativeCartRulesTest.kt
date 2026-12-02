package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test
import java.math.BigDecimal

class NativeCartRulesTest {
    private val first = "32ca5182-784e-4078-81b4-8598a595c744"
    private val second = "32ca5182-784e-4078-81b4-8598a595c745"

    @Test fun sameVariantMergesButDifferentOptionIsSeparate() {
        var lines = CartRules.add(emptyList(), "phone", first, 2, 3)
        lines = CartRules.add(lines, "phone", first, 2, 3)
        lines = CartRules.add(lines, "phone", second, 1, 4)
        assertEquals(listOf(CartLine("phone", first, 3), CartLine("phone", second, 1)), lines)
    }

    @Test fun refusesInvalidAndUnavailableButAllowsRemoval() {
        val one = listOf(CartLine("phone", first, 1))
        assertEquals(one, CartRules.add(one, "phone", second, 1, 0))
        assertEquals(one, CartRules.add(one, "other", first, 1, 2))
        assertEquals(one, CartRules.add(one, "../cart", second, 1, 4))
        assertEquals(one, CartRules.add(one, "phone", "wrong", 1, 4))
        assertEquals(one, CartRules.change(one, first, 3, 0))
        assertTrue(CartRules.change(one, first, 0, 0).isEmpty())
    }

    @Test fun priceUsesCheckedQuantitiesAndDoesNotMixCurrencies() {
        val usd = CartAmount(BigDecimal("15.35"), "USD", 2, 2)
        assertEquals(BigDecimal("30.70"), CartRules.subtotal(listOf(usd))?.amount)
        assertNull(CartRules.subtotal(listOf(usd.copy(quantity = 3))))
        assertNull(CartRules.subtotal(listOf(usd.copy(amount = BigDecimal("-1.00")))))
        assertNull(CartRules.subtotal(listOf(usd, usd.copy(currency = "LBP"))))
    }

    @Test fun protectsQuantityArithmeticAndMaximum() {
        var lines = listOf(CartLine("phone", first, 90))
        lines = CartRules.add(lines, "phone", first, Int.MAX_VALUE, 200)
        assertEquals(99, lines.single().quantity)
        assertEquals(3, CartRules.change(lines, first, 20, 3).single().quantity)
    }
}
