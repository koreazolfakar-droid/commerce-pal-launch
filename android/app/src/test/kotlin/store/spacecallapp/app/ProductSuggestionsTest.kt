package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test
import java.math.BigDecimal

class ProductSuggestionsTest {
    private fun item(handle: String, brand: String = "Other", amount: Int = 100, available: Boolean = true,
        currency: String = "USD", id: String = handle, specs: Map<String, String> = emptyMap()) =
        SuggestionCandidate(id, NativeProduct(handle, handle, "", "", "", "Smart Watch", brand, currency,
            BigDecimal(amount), null, "", available, false, emptyList()), specs)

    @Test fun keepsRealBrandItemsSeparateAndNeverRepeatsCurrentProduct() {
        val current = item("watch", "HONOR")
        val same = item("brand-watch", " honor ", 105)
        val alternate = item("watch-other", amount = 115)
        val duplicateId = item("duplicate-handle", id = current.id)
        val result = ProductSuggestions.select(current, listOf(current, same, alternate, duplicateId),
            listOf(current, same, same, alternate))
        assertEquals(listOf("brand-watch"), result.sameBrand.map { it.handle })
        assertEquals(listOf("watch-other"), result.similar.map { it.handle })
    }

    @Test fun usesStorePricesAndSpecsAndNeverRecommendsUnavailableOrDifferentCurrency() {
        val current = item("watch", specs = mapOf("Bluetooth" to "5.2"))
        val result = ProductSuggestions.select(current, listOf(item("same", amount = 110, specs = mapOf("Bluetooth" to "5.2")),
            item("different", specs = mapOf("Bluetooth" to "4.0")), item("sold-out", available = false),
            item("currency", currency = "EUR")), emptyList())
        assertEquals(listOf("same", "different"), result.similar.map { it.handle })
    }

    @Test fun limitsBothSectionsAndPreventsRepeatedHandlesOrIds() {
        val current = item("watch", "HONOR")
        val brand = (1..12).map { item("honor-$it", "Honor", 100 + it) }
        val category = (1..12).map { item("other-$it", amount = 100 + it) }
        val result = ProductSuggestions.select(current, category, brand)
        assertEquals(8, result.sameBrand.size)
        assertEquals(8, result.similar.size)
        assertEquals(16, (result.sameBrand + result.similar).map { it.handle }.toSet().size)
    }
}
