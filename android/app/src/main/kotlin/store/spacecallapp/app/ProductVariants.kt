package store.spacecallapp.app

import java.math.BigDecimal

internal data class ProductVariant(
    val id: String, val title: String, val price: BigDecimal, val compare: BigDecimal?,
    val stock: Int, val trackStock: Boolean, val backorder: Boolean,
    val options: Map<String, String>, val image: String,
) {
    val maxQuantity: Int
        get() = if (!trackStock || backorder) 99 else stock.coerceIn(0, 99)
    val available: Boolean get() = maxQuantity > 0
}

internal object VariantPicker {
    fun visibleOptions(variants: List<ProductVariant>): Map<String, Set<String>> {
        val options = linkedMapOf<String, MutableSet<String>>()
        variants.forEach { variant ->
            variant.options.forEach { (name, value) ->
                if (visibleOption(value)) options.getOrPut(name) { linkedSetOf() }.add(value)
            }
        }
        return options
    }

    fun visibleOption(value: String): Boolean =
        value.isNotBlank() && !value.trim().equals("Default Title", ignoreCase = true)

    fun primary(variants: List<ProductVariant>): ProductVariant? =
        variants.filter { it.available }.ifEmpty { variants }.minByOrNull { it.price }

    fun select(variants: List<ProductVariant>, current: ProductVariant?, name: String, value: String): ProductVariant? {
        val candidates = variants.filter { it.available && it.options[name] == value }
        return candidates.firstOrNull { v ->
            v.options.all { (k, option) -> k == name || current?.options?.get(k) == option }
        } ?: candidates.firstOrNull()
    }
}

/** A card may add one unambiguous variant, and only at the price shown to the customer. */
internal fun resolveHomeQuickAdd(card: NativeProduct, detail: AndroidProductDetail?): ProductVariant? {
    if (detail == null || !card.available || detail.product.handle != card.handle || detail.product.currency != card.currency) return null
    val shownPrice = card.price ?: return null
    val variant = detail.variants.singleOrNull() ?: return null
    return variant.takeIf { it.available && shownPrice.signum() > 0 && it.price.compareTo(shownPrice) == 0 }
}
