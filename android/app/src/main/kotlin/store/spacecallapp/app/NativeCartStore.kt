package store.spacecallapp.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Persists only product handle, exact variant ID and quantity; never prices or account details. */
internal class NativeCartStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences("space-call-native-cart", Context.MODE_PRIVATE)

    fun read(): List<CartLine> = synchronized(lock) {
        val payload = preferences.getString("lines", null) ?: return@synchronized emptyList()
        if (payload.length > 32_000) return@synchronized emptyList()
        val array = runCatching { JSONArray(payload) }.getOrNull() ?: return@synchronized emptyList()
        buildList {
            for (i in 0 until minOf(array.length(), CartRules.MAX_LINES)) {
                val item = array.optJSONObject(i) ?: continue
                val handle = item.optString("product")
                val variant = item.optString("variant")
                val quantity = item.optInt("quantity")
                if (CartRules.validHandle(handle) && CartRules.validId(variant) && quantity in 1..99
                    && none { it.variantId == variant }) add(CartLine(handle, variant, quantity))
            }
        }
    }

    fun add(handle: String, variant: ProductVariant, quantity: Int): Boolean = synchronized(lock) {
        val before = read()
        val next = CartRules.add(before, handle, variant.id, quantity, variant.maxQuantity)
        if (before == next) false else { write(next); true }
    }

    fun change(id: String, quantity: Int, max: Int): List<CartLine> = synchronized(lock) {
        val before = read()
        val next = CartRules.change(before, id, quantity, max)
        if (next != before) write(next)
        next
    }

    fun completePurchase(purchased: List<CartLine>): Boolean = synchronized(lock) {
        val quantities = purchased.associateBy { it.variantId }
        val before = read()
        val remaining = before.mapNotNull { line ->
            val bought = quantities[line.variantId]?.takeIf { it.handle == line.handle } ?: return@mapNotNull line
            val quantity = line.quantity - bought.quantity
            if (quantity > 0) line.copy(quantity = quantity) else null
        }
        write(remaining, synchronous = true)
    }

    private fun write(lines: List<CartLine>, synchronous: Boolean = false): Boolean {
        val array = JSONArray()
        lines.forEach { line -> array.put(JSONObject()
            .put("product", line.handle)
            .put("variant", line.variantId)
            .put("quantity", line.quantity)) }
        val editor = preferences.edit().putString("lines", array.toString())
        if (synchronous) return editor.commit()
        editor.apply()
        return true
    }

    private companion object { val lock = Any() }
}
