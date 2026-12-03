package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class ShopCategoryFacetsTest {
    private val first = "8ca44152-4f92-48af-8ecb-a0114778445f"
    private val second = "e8bacef6-f1fc-410b-9bd5-78e6e537257f"

    @Test fun buildsExactOrMultipleCategoryQueryAndClearsToAll() {
        assertEquals("", ShopCategoryFacets.filter(emptyList()))
        assertEquals("eq.$first", ShopCategoryFacets.filter(listOf(first, first.uppercase())))
        assertEquals("in.($first,$second)", ShopCategoryFacets.filter(listOf(first, second)))
        assertThrows(IllegalArgumentException::class.java) { ShopCategoryFacets.filter(listOf("not-a-category")) }
    }

    @Test fun ranksSiteCategoriesFirstThenCountAndNeverShowsEmptyCategories() {
        val categories = linkedMapOf(
            "a" to ShopCategoryFacets.Facet("a", "backpack", "Backpack", "حقيبة"),
            "b" to ShopCategoryFacets.Facet("b", "laptops", "Laptops", "لابتوب"),
            "c" to ShopCategoryFacets.Facet("c", "smartphone", "Smartphone", "هاتف"),
            "d" to ShopCategoryFacets.Facet("d", "accessories", "Accessories", "إكسسوارات")
        )
        val facets = ShopCategoryFacets.quickList(categories, linkedMapOf("a" to 12, "b" to 2, "c" to 40, "d" to 0))
        assertEquals(listOf("laptops", "smartphone", "backpack"), facets.map { it.slug() })
        assertEquals("حقيبة", facets.last().title(true))
    }
}
