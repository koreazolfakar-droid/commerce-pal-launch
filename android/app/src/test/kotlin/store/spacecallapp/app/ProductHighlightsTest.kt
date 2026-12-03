package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ProductHighlightsTest {
    @Test fun extractsExplicitSpecAndTitleFactsWithSpecPrecedence() {
        val specs = linkedMapOf("Charging speed" to "45 W", "Screen" to "OLED", "Battery" to "unknown")
        val result = ProductHighlights.from(specs, "Acme GaN USB-C charger 30W with a cable", emptySet())
        assertEquals(listOf("power", "display", "technology", "port", "cable"), result.map { it.key })
        assertEquals(listOf("45 W", "OLED", "GaN", "USB-C", "Cable"), result.map { it.value })
    }

    @Test fun selectedOptionControlsDoNotRepeatRamOrStorage() {
        val specs = linkedMapOf("Memory" to "8 GB", "التخزين" to "256 GB", "المعالج" to "M4")
        val result = ProductHighlights.from(specs, "Tablet", setOf("RAM", "سعة التخزين"))
        assertEquals(listOf("processor"), result.map { it.key })
        assertEquals("المعالج", result.first().labelAr)
    }

    @Test fun absentMerchantFactsDoNotShowPlaceholdersOrInventFacts() {
        val specs = linkedMapOf("Screen" to "n/a", "الكاميرا" to "غير متوفر", "Battery" to "", "Brand" to "Sony")
        assertTrue(ProductHighlights.from(specs, "Sony PlayStation 5", emptySet()).isEmpty())
    }
}
