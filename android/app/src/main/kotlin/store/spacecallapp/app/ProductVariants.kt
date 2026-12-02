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
    fun primary(variants: List<ProductVariant>): ProductVariant? =
        variants.filter { it.available }.ifEmpty { variants }.minByOrNull { it.price }

    fun select(variants: List<ProductVariant>, current: ProductVariant?, name: String, value: String): ProductVariant? {
        val candidates = variants.filter { it.available && it.options[name] == value }
        return candidates.firstOrNull { v ->
            v.options.all { (k, option) -> k == name || current?.options?.get(k) == option }
        } ?: candidates.firstOrNull()
    }
}
