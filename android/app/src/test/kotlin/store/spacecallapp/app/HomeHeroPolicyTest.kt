package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HomeHeroPolicyTest {
    @Test fun fallbackTracksMobileViewportAndCapsExtremes() {
        assertEquals(240f, HomeHeroPolicy.fallbackHeight(320), .01f)
        assertEquals(254.82f, HomeHeroPolicy.fallbackHeight(411), .01f)
        assertEquals(320f, HomeHeroPolicy.fallbackHeight(630), .01f)
    }

    @Test fun artworkWithoutAnotherConfiguredDestinationOffersShop() {
        val shop = HomeAction("shop", "")
        assertEquals(shop, HomeHeroPolicy.artworkAction(false, false, "", "", null))
        assertEquals(shop, HomeHeroPolicy.artworkAction(false, false, "none", " ", null))
        assertNull(HomeHeroPolicy.artworkAction(false, true, "none", "", null))
        assertNull(HomeHeroPolicy.artworkAction(true, false, "none", "", null))
    }

    @Test fun onlySupportedTargetsArePreservedAndInvalidDestinationsNeverFallBack() {
        val product = HomeAction.from("product", "sample-phone")
        assertEquals(product, HomeHeroPolicy.artworkAction(false, false, "product", "sample-phone", product))
        assertNull(HomeHeroPolicy.artworkAction(false, false, "product", "../checkout", null))
        assertNull(HomeHeroPolicy.artworkAction(false, false, "url", "https://example.com/shop", null))
        assertNull(HomeHeroPolicy.artworkAction(false, false, "collection", "phones", null))
    }
}
