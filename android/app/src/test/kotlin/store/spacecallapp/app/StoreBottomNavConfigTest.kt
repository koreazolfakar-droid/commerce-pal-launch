package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Test

class StoreBottomNavConfigTest {
    private fun row(route: String, en: String, ar: String, sort: Int, visible: Boolean = true, icon: String = "") =
        StoreNavRow(route, HomeCopy("", en, ar), visible, sort, icon)

    @Test fun fallbackDefinesFiveNativeDestinationsInBothLanguages() {
        val cfg = StoreBottomNavConfig()
        assertEquals(listOf("Home", "Shop", "Search", "Cart", "My account"), cfg.resolve(false).map { it.title })
        assertEquals(listOf("الرئيسية", "المتجر", "البحث", "السلة", "حسابي"), cfg.resolve(true).map { it.title })
    }

    @Test fun publishedLabelsVisibilityAndStableRouteOrderMatchBothLanguages() {
        val cfg = StoreBottomNavConfig(listOf(
            row("/cart", "Basket", "سلة الشراء", 0, icon = "ShoppingBag"),
            row("/categories", "Categories", "الفئات", 1),
            row("/", "Start here", "الرئيسية", 99),
            row("/search", "Find", "بحث", 3, visible = false),
        ))
        assertEquals(listOf("Start here", "Shop", "Basket", "My account"), cfg.resolve(false).map { it.title })
        assertEquals(listOf("الرئيسية", "المتجر", "سلة الشراء", "حسابي"), cfg.resolve(true).map { it.title })
        assertEquals(listOf(StoreNavTab.Home, StoreNavTab.Shop, StoreNavTab.Bag, StoreNavTab.Account), cfg.resolve(false).map { it.tab })
        assertEquals("ShoppingBag", cfg.resolve(false)[2].icon)
    }

    @Test fun legacyOrdersAndUnknownRoutesDoNotReplaceNativeTabs() {
        val cfg = StoreBottomNavConfig(listOf(
            row("/categories", "Categories", "الفئات", 0),
            row("/my-orders", "Order history", "طلباتي", 1),
            row("https://other.example/", "Other website", "موقع آخر", 2),
        ))
        assertEquals(StoreNavTab.entries, cfg.resolve(false).map { it.tab })
        val hiddenCart = StoreBottomNavConfig(listOf(row("/cart", "Cart", "السلة", 0, false)))
        assertEquals(listOf(StoreNavTab.Home, StoreNavTab.Shop, StoreNavTab.Search, StoreNavTab.Account),
            hiddenCart.resolve(false).map { it.tab })
    }
}
