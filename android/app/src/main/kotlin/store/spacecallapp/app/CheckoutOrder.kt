package store.spacecallapp.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.security.KeyStore
import java.util.UUID
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey

internal data class CheckoutItem(val productId: String, val variantId: String, val quantity: Int)

internal data class DeliveryPoint(val latitude: Double, val longitude: Double, val accuracy: Double? = null) {
    fun valid() = latitude in -90.0..90.0 && longitude in -180.0..180.0 &&
        (accuracy == null || accuracy in 0.0..100_000.0)

    fun json(): JSONObject = JSONObject().put("latitude", latitude).put("longitude", longitude)
        .put("accuracy", accuracy)
}

internal data class CheckoutCustomer(val name: String, val phone: String, val city: String, val address: String) {
    fun valid() = name.trim().length in 2..120 && city.trim().length in 2..120 &&
        address.trim().length in 2..500 && phone.count { it in '0'..'9' } >= 7 && phone.length <= 32
}

internal enum class CheckoutPayment(val apiValue: String) {
    Cash("cash"), Whish("whish")
}

internal data class CreatedOrder(val id: String, val publicNumber: String, val amount: BigDecimal, val currency: String) {
    companion object {
        fun parse(order: JSONObject): CreatedOrder {
            val id = order.optString("order_id")
            val number = order.optString("public_order_number")
            val currency = order.optString("currency")
            val amount = NativeCatalog.money(order, "total")
            if (!CartRules.validId(id) || !number.matches(Regex("[0-9]{5}-[0-9]{5}")) ||
                !currency.matches(Regex("[A-Z]{3}")) || amount == null) throw StoreApiError("invalid_order_response")
            return CreatedOrder(id, number, amount, currency)
        }
    }
}

internal data class CheckoutReceipt(val order: CreatedOrder, val retryFingerprint: String)

internal class CheckoutOrders(context: Context) {
    private val attempts = CheckoutAttemptStore(context)

    fun submit(session: CustomerAppSession, customer: CheckoutCustomer, items: List<CheckoutItem>,
        payment: CheckoutPayment, quote: CheckoutSummary, notes: String, location: DeliveryPoint?): CheckoutReceipt {
        require(customer.valid() && notes.length <= 1000 && (location == null || location.valid()))
        require(items.isNotEmpty() && items.size <= CartRules.MAX_LINES &&
            items.distinctBy(CheckoutItem::variantId).size == items.size &&
            items.all { CartRules.validId(it.productId) && CartRules.validId(it.variantId) && it.quantity in 1..99 })

        val body = JSONObject()
            .put("customer", JSONObject().put("name", customer.name.trim()).put("phone", customer.phone.trim())
                .put("city", customer.city.trim()).put("address", customer.address.trim()))
            .put("items", JSONArray(items.sortedBy(CheckoutItem::variantId).map {
                JSONObject().put("product_id", it.productId).put("variant_id", it.variantId).put("quantity", it.quantity)
            }))
            .put("payment_method", payment.apiValue)
            .put("expected_subtotal", quote.subtotal)
            .put("expected_delivery_fee", quote.delivery)
            .put("notes", notes.trim())
            .put("delivery_location", location?.json())
        val (fingerprint, key) = attempts.keyFor(session.customerId, body)
        body.put("idempotency_key", key)
        val response = CustomerStoreApi.function("create-order", session, body)
        val order = CreatedOrder.parse(response.optJSONObject("order") ?: throw StoreApiError("invalid_order_response"))
        return CheckoutReceipt(order, fingerprint)
    }

    fun clearAttempt(receipt: CheckoutReceipt) = attempts.clear(receipt.retryFingerprint)
}

/** Keeps a stable retry key after a dropped response without storing delivery details or a plain hash of them. */
private class CheckoutAttemptStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences("space-call-checkout-attempts", Context.MODE_PRIVATE)

    fun keyFor(customerId: String, body: JSONObject): Pair<String, String> = synchronized(lock) {
        val mac = Mac.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256).apply { init(deviceKey()) }
        val fingerprint = android.util.Base64.encodeToString(
            mac.doFinal("$customerId\n$body".toByteArray(Charsets.UTF_8)),
            android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING,
        )
        val now = System.currentTimeMillis()
        val stored = preferences.getString(fingerprint, null)?.split(':', limit = 2)
        val age = stored?.firstOrNull()?.toLongOrNull()?.let { now - it }
        if (age != null && age in 0 until MAX_AGE && stored.size == 2) {
            return@synchronized fingerprint to stored[1]
        }

        val key = UUID.randomUUID().toString()
        val editor = preferences.edit()
        preferences.all.forEach { (oldFingerprint, raw) ->
            val stamp = (raw as? String)?.substringBefore(':')?.toLongOrNull()
            if (stamp == null || now - stamp !in 0 until MAX_AGE) editor.remove(oldFingerprint)
        }
        if (!editor.putString(fingerprint, "$now:$key").commit()) throw StoreApiError("checkout_retry_unavailable")
        fingerprint to key
    }

    fun clear(fingerprint: String) = synchronized(lock) {
        preferences.edit().remove(fingerprint).commit()
    }

    private fun deviceKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_SIGN)
                .setDigests(KeyProperties.DIGEST_SHA256).build())
        }.generateKey()
    }

    private companion object {
        val lock = Any()
        const val KEY_ALIAS = "space-call-checkout-retry-v1"
        const val MAX_AGE = 24 * 60 * 60 * 1000L
    }
}
