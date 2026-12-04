package store.spacecallapp.app

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.text.Collator
import java.text.Normalizer
import java.util.Locale
import kotlin.math.abs

internal data class SuggestionCandidate(val id: String, val item: NativeProduct,
    val specifications: Map<String, String> = emptyMap())

internal data class ProductSuggestions(val similar: List<NativeProduct>, val sameBrand: List<NativeProduct>) {
    companion object {
        private fun key(value: String) = Normalizer.normalize(value, Normalizer.Form.NFKC)
            .trim().lowercase(Locale.ROOT)

        private fun highlights(candidate: SuggestionCandidate) =
            ProductHighlights.from(candidate.specifications, candidate.item.title, emptySet())
                .associate { it.key to key(it.value).replace(Regex("\\s+"), "") }

        fun select(current: SuggestionCandidate, category: List<SuggestionCandidate>,
            brand: List<SuggestionCandidate>): ProductSuggestions {
            val seenIds = mutableSetOf(current.id)
            val seenHandles = mutableSetOf(current.item.handle)
            fun collect(source: List<SuggestionCandidate>, limit: Int) = buildList {
                for (entry in source) {
                    if (size == limit) break
                    if (entry.id in seenIds || entry.item.handle in seenHandles) continue
                    seenIds.add(entry.id)
                    seenHandles.add(entry.item.handle)
                    add(entry.item)
                }
            }
            val brandName = key(current.item.brand)
            val sameBrand = if (brandName.isEmpty()) emptyList()
                else collect(brand.filter { key(it.item.brand) == brandName }, 8)
            val currentPrice = current.item.price?.toDouble()?.takeIf { it > 0 }
            val currentSpecs = highlights(current)
            val titleOrder = Collator.getInstance(Locale.ENGLISH)
            data class Ranked(val candidate: SuggestionCandidate, val score: Double, val priceDistance: Double)
            val ordered = category.asSequence()
                .filter { it.id != current.id && it.item.handle != current.item.handle && it.item.available }
                .filter { currentPrice == null || it.item.currency == current.item.currency }
                .map { entry ->
                    val amount = entry.item.price?.toDouble()?.takeIf { it > 0 }
                    val priceDistance = if (currentPrice == null) 0.0
                        else if (amount == null) Double.POSITIVE_INFINITY else abs(amount - currentPrice) / currentPrice
                    val facts = highlights(entry)
                    val specificationDistance = if (currentSpecs.isEmpty()) 0.0 else currentSpecs.entries.sumOf { (k, v) ->
                        when (facts[k]) { v -> 0.0; null -> 0.5; else -> 1.0 }
                    } / currentSpecs.size
                    Ranked(entry, priceDistance + 0.2 * specificationDistance, priceDistance)
                }
                .sortedWith(compareBy<Ranked> { it.score }.thenBy { it.priceDistance }
                    .then { a, b -> titleOrder.compare(a.candidate.item.title, b.candidate.item.title) }
                    .thenBy { it.candidate.item.handle })
                .take(8).map { it.candidate }.toList()
            return ProductSuggestions(collect(ordered, 8), sameBrand)
        }
    }
}

internal object ProductSuggestionRepository {
    fun load(catalog: NativeCatalog, detail: AndroidProductDetail): ProductSuggestions {
        val brand = detail.brandId?.let { decode(catalog.suggestionRows("brand_id", it, 0, 9)) }.orEmpty()
        val category = detail.category?.let { category ->
            buildList {
                // Read only the current category. Never rank partial results after a bounded feed overrun.
                for (index in 0..4) {
                    val rows = catalog.suggestionRows("category_id", category.id, index * NativeCatalog.PAGE_SIZE, NativeCatalog.PAGE_SIZE)
                    if (index == 4 && rows.length() > 0) throw IOException("Suggestion scope too large")
                    addAll(decode(rows))
                    if (rows.length() < NativeCatalog.PAGE_SIZE) break
                }
            }
        }.orEmpty()
        return ProductSuggestions.select(SuggestionCandidate(detail.id, detail.product, detail.specifications), category, brand)
    }

    private fun decode(rows: JSONArray) = buildList {
        for (index in 0 until rows.length()) {
            val row = rows.optJSONObject(index) ?: continue
            val id = row.optString("id").takeIf(NativeCatalog::validCategoryId) ?: continue
            val item = NativeCatalog.parse(row) ?: continue
            add(SuggestionCandidate(id, item, readProductSpecifications(row)))
        }
    }
}

internal fun readProductSpecifications(row: JSONObject): Map<String, String> {
    val specs = row.optJSONObject("specifications")?.optJSONObject("values")
    return buildMap {
        specs?.keys()?.asSequence()?.take(48)?.forEach { raw ->
            val value = specs.opt(raw)
            val label = raw.trim().take(100)
            val display = if (value is String || value is Number || value is Boolean)
                value.toString().trim().take(240) else ""
            if (label.isNotBlank() && display.isNotBlank()) put(label, display)
        }
    }
}
