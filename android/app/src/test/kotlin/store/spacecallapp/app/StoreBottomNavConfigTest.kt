package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StoreBottomNavConfigTest {
    private fun row(route: String, en: String, ar: String, sort: Int, visible: Boolean = true, icon: String = "") =
        StoreNavRow(route, HomeCopy("", en, ar), visible, sort, icon)

    @Test fun fallbackMatchesWebsiteEnglishAndArabic() {
        val cfg = StoreBottomNavConfig()
        assertEquals(listOf("Home", "Search", "Bag", "My orders"), cfg.resolve(false).map { it.title })
        assertEquals(listOf("الرئيسية", "البحث", "السلة", "طلباتي"), cfg.resolve(true).map { it.title })
    }

    @Test fun publishedLabelsVisibilityAndStableRouteOrderMatchBothLanguages() {
        val cfg = StoreBottomNavConfig(listOf(
            row("/cart", "Basket", "سلة الشراء", 0, icon = "ShoppingBag"),
            row("/categories", "Categories", "الفئات", 1),
            row("/", "Start here", "الرئيسية", 99),
            row("/search", "Find", "بحث", 3, visible = false),
        ))
        assertEquals(listOf("Start here", "Basket", "My orders"), cfg.resolve(false).map { it.title })
        assertEquals(listOf("الرئيسية", "سلة الشراء", "طلباتي"), cfg.resolve(true).map { it.title })
        assertEquals(listOf(StoreNavTab.Home, StoreNavTab.Bag, StoreNavTab.Orders), cfg.resolve(false).map { it.tab })
        assertEquals("ShoppingBag", cfg.resolve(false)[1].icon)
    }

    @Test fun anExplicitOrdersTabWinsAndUnrecognizedRoutesDoNotOpen() {
        val cfg = StoreBottomNavConfig(listOf(
            row("/categories", "Categories", "الفئات", 0),
            row("/my-orders", "Order history", "طلباتي", 1),
            row("https://other.example/", "Other website", "موقع آخر", 2),
        ))
        assertEquals(listOf("Order history"), cfg.resolve(false).map { it.title })
        assertTrue(StoreBottomNavConfig(listOf(row("/cart", "Cart", "السلة", 0, false))).resolve(false).isEmpty())
    }
}
