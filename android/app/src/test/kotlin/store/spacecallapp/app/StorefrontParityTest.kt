package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StorefrontParityTest {
    @Test fun campaignTargetsOpenSupportedNativeRoutesOnly() {
        assertEquals(HomeAction("product", "pixel-10"), HomeAction.from("product", "pixel-10"))
        assertEquals(HomeAction("shop", ""), HomeAction.from("url", "https://www.spacecallapp.store/shop"))
        assertEquals(HomeAction("categorySlug", "smartphone"),
            HomeAction.from("url", "/category/smartphone"))
        assertNull(HomeAction.from("url", "https://example.com/shop"))
        assertNull(HomeAction.from("url", "https://www.spacecallapp.store:8443/shop"))
        assertNull(HomeAction.from("url", "//www.spacecallapp.store/shop"))
        assertNull(HomeAction.from("url", "/shop?sort=newest"))
        assertNull(HomeAction.from("product", "../cart"))
    }

    @Test fun sectionConfigPreservesSiteOrderAndHiddenSections() {
        val data = HomeChrome(sections = mapOf(
            "brands" to HomeSection(true, 11, "", ""),
            "categories" to HomeSection(false, 15, "", ""),
            "trust" to HomeSection(true, 1, "", ""),
        ))
        assertEquals(listOf("trust", "hero", "brands", "featured_products"), data.orderedSections())
    }

    @Test fun localeFallsBackOnlyToMatchingLegacyText() {
        val value = HomeCopy("عرض خاص", "", "")
        assertEquals("عرض خاص", value.locale(true))
        assertEquals("", value.locale(false))
        assertEquals("New banner", HomeCopy("عرض خاص", "New banner", "").locale(false))
    }
}
