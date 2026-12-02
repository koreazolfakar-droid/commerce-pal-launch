package store.spacecallapp.app

import java.math.BigDecimal

internal data class CartLine(val handle: String, val variantId: String, val quantity: Int)
internal data class CartAmount(val amount: BigDecimal, val currency: String, val quantity: Int, val maxQuantity: Int)
internal data class CartSubtotal(val amount: BigDecimal, val currency: String)

internal object CartRules {
    const val MAX_LINES = 40
    fun validHandle(handle: String) = NativeProduct.safeHandle(handle)
    fun validId(id: String) = id.matches(Regex("[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}"))

    fun add(lines: List<CartLine>, handle: String, id: String, quantity: Int, max: Int): List<CartLine> {
        val limit = max.coerceIn(0, 99)
        if (limit == 0 || quantity < 1 || !validHandle(handle) || !validId(id)) return lines
        val previous = lines.firstOrNull { it.variantId == id }
        if (previous == null) {
            return if (lines.size < MAX_LINES) lines + CartLine(handle, id, quantity.coerceAtMost(limit)) else lines
        }
        if (previous.handle != handle) return lines
        val wanted = (quantity.toLong() + previous.quantity).coerceAtMost(limit.toLong()).toInt()
        return change(lines, id, wanted, limit)
    }

    fun change(lines: List<CartLine>, id: String, quantity: Int, max: Int): List<CartLine> {
        if (quantity == 0) return lines.filterNot { it.variantId == id }
        if (quantity < 0 || max < 1) return lines
        return lines.map { if (it.variantId == id) it.copy(quantity = quantity.coerceAtMost(max.coerceAtMost(99))) else it }
    }

    fun subtotal(lines: List<CartAmount>): CartSubtotal? {
        val currency = lines.firstOrNull()?.currency ?: return null
        if (!currency.matches(Regex("[A-Z]{3}")) || lines.any {
            it.currency != currency || it.quantity !in 1..it.maxQuantity.coerceAtMost(99) || it.amount.signum() < 0
        }) return null
        return CartSubtotal(lines.fold(BigDecimal.ZERO) { total, line ->
            total + line.amount.multiply(BigDecimal.valueOf(line.quantity.toLong()))
        }, currency)
    }
}
