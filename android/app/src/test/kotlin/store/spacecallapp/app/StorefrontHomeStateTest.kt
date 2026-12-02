package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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

    @Test fun emptyCatalogueNeverInventsItems() {
        val sections = HomeSections.from(emptyList())
        assertTrue(sections.bestSellers.isEmpty())
        assertTrue(sections.newArrivals.isEmpty())
        assertTrue(sections.categories.isEmpty())
        assertTrue(sections.brands.isEmpty())
    }
}
