package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class HeaderCategoryNavTest {
    @Test fun keepsPublicOrderRejectsInvalidIdsAndDoesNotGuessMissingTranslations() {
        val first = HeaderCategory("53dc6c0c-553b-45e5-acd5-f0bbc2a3eceb", "smartphone", "Smartphone", "هواتف ذكية")
        val second = HeaderCategory("51ad3a3d-c30b-46e7-b603-46f19b96c249", "tablet", "Tablet", "")
        val rows = listOf(first, second, first.copy(title = "Duplicate"), second.copy(id = "not-an-id"),
            first.copy(id = "85d57fdd-950a-4741-9fac-e5c4485d73fd", title = " "))
        assertEquals(listOf(first, second), headerCategoryOptions(rows))
        assertEquals("هواتف ذكية", first.title(true))
        assertEquals("Smartphone", first.title(false))
        assertEquals("Tablet", second.title(true))
    }
}
