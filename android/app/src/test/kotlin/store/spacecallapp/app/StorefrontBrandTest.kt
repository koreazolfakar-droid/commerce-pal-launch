package store.spacecallapp.app

import androidx.compose.ui.graphics.Color
import org.junit.Assert.*
import org.junit.Test

class StorefrontBrandTest {
    @Test fun acceptsOnlyValidatedStorefrontRgb() {
        assertEquals("#2563eb", StorefrontBrand.normalize(" #2563EB "))
        for (bad in listOf(null, 123, "#123", "#123456ff", "rgb(37,99,235)", "#123456;")) {
            assertNull(StorefrontBrand.normalize(bad))
        }
    }

    @Test fun usesPublishedBlueOnLightAndRaisesContrastOnDark() {
        assertEquals(Color(0xff2563eb) to Color.White, StorefrontBrand.colors("#2563eb", false))
        val (darkFill, darkText) = requireNotNull(StorefrontBrand.colors("#2563eb", true))
        assertNotEquals(Color(0xff2563eb), darkFill)
        assertEquals(Color.Black, darkText)
        assertNull(StorefrontBrand.colors("invalid", false))
    }
}
