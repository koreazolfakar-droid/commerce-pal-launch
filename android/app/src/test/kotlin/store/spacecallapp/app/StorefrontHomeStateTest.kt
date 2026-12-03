package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test
import java.math.BigDecimal

class StorefrontHomeStateTest {
    private fun product(handle: String, date: String, best: Boolean) =
        NativeProduct(handle, handle, "", "", "", "Phones", "Apple", "USD",
            BigDecimal.ONE, null, date, true, best, emptyList())

    @Test fun derivesRealSectionsWithoutMutatingCatalog() {
        val old = product("old", "2026-01-01", true)
        val recent = product("recent", "2026-12-01", false)
        val input = listOf(old, recent)
        val sections = HomeSections.from(input)
        assertEquals(listOf(old), sections.bestSellers)
        assertEquals(listOf(recent, old), sections.newArrivals)
        assertEquals(listOf("Phones"), sections.categories)
        assertEquals(listOf("Apple"), sections.brands)
        assertEquals(listOf(old, recent), input)
    }

    @Test fun manualDealsAreReservedAndDeduplicatedAcrossHomeRails() {
        fun sale(handle: String, available: Boolean) = NativeProduct(handle, handle, "", "", "", "Phones", "",
            "USD", BigDecimal("70"), BigDecimal("100"), "2026-12-01", available, false, emptyList())
        val deal = sale("on-sale", true)
        val unavailable = sale("out-of-stock", false)
        val normal = product("normal", "2026-12-02", true)
        val newest = product("latest", "2026-12-03", false)
        val sections = HomeSections.merchandised(listOf(deal, normal), listOf(newest, normal),
            listOf(deal, deal, unavailable, normal), count = 10, manual = true)
        assertEquals(listOf(deal), sections.deals)
        assertEquals(listOf(normal), sections.bestSellers)
        assertEquals(listOf(newest), sections.newArrivals)
    }

    @Test fun dealDatesUseValidInclusiveUtcDays() {
        assertTrue(HomeMerchandising.activeOn(true, "2026-11-29", "2026-12-03", "2026-12-03"))
        assertFalse(HomeMerchandising.activeOn(true, "2026-11-29", "2026-12-03", "2026-12-04"))
        assertFalse(HomeMerchandising.activeOn(false, "", "", "2026-12-03"))
        assertEquals("", HomeMerchandising.validDate("2026-02-31"))
    }

    @Test fun emptyCatalogueNeverInventsItems() {
        val sections = HomeSections.from(emptyList())
        assertTrue(sections.bestSellers.isEmpty())
        assertTrue(sections.newArrivals.isEmpty())
        assertTrue(sections.categories.isEmpty())
        assertTrue(sections.brands.isEmpty())
    }
}
