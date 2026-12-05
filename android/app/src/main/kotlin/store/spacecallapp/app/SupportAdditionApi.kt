package store.spacecallapp.app

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.util.UUID

internal data class AdditionOrder(val id: String, val number: String, val currency: String, val total: BigDecimal, val status: String)
internal data class AdditionQuote(val variantId: String, val currency: String, val price: BigDecimal, val maxQuantity: Int)
internal data class AdditionAttempt(val order: AdditionOrder, val quote: AdditionQuote, val quantity: Int, val id: String = UUID.randomUUID().toString()) {
    val estimatedTotal: BigDecimal get() = order.total.add(quote.price.multiply(BigDecimal(quantity)))
}
internal data class SupportAdditionStatus(val id: String, val number: String, val title: String, val quantity: Int,
    val currency: String, val price: BigDecimal, val status: String, val newTotal: BigDecimal?,
    val requestMessageId: String?, val decisionMessageId: String?)

internal data class AdditionAcknowledgement(val requestId: String, val status: String)

internal fun submitAdditionRequest(attempt: AdditionAttempt, request: (Map<String, Any>) -> AdditionAcknowledgement) {
    if (attempt.quantity !in 1..minOf(attempt.quote.maxQuantity, 20) || attempt.order.currency != attempt.quote.currency ||
        attempt.order.status !in setOf("new", "confirmed") ||
        !NativeCatalog.validCategoryId(attempt.order.id) || !NativeCatalog.validCategoryId(attempt.quote.variantId) ||
        !NativeCatalog.validCategoryId(attempt.id)) throw StoreApiError("invalid_addition")
    val ack = request(mapOf("p_id" to attempt.id, "p_order_id" to attempt.order.id,
        "p_variant_id" to attempt.quote.variantId, "p_quantity" to attempt.quantity,
        "p_expected_price" to attempt.quote.price, "p_expected_total" to attempt.order.total))
    if (ack.requestId != attempt.id || ack.status !in setOf("pending", "approved", "rejected"))
        throw StoreApiError("invalid_support_response")
}

internal object SupportAdditionApi {
    private const val PATH = "/rest/v1/rpc/support_order_additions"
    private fun request(session: CustomerAppSession, action: String, extra: JSONObject = JSONObject()): String {
        val id = session.customerId
        val token = session.accessToken() ?: throw StoreApiError("invalid_session")
        if (AppCustomerSession.state.value !== session || !NativeCatalog.validCategoryId(id)) throw StoreApiError("invalid_session")
        extra.put("p_customer_id", id).put("p_action", action)
        return CustomerStoreApi.request(PATH, "POST", extra, token)
    }
    private fun money(row: JSONObject, key: String): BigDecimal? =
        row.opt(key)?.toString()?.toBigDecimalOrNull()?.takeIf { it.signum() >= 0 && it.scale() in -9..8 && it <= BigDecimal("1000000000") }
    private fun currency(row: JSONObject) = row.optString("currency").takeIf { it.matches(Regex("[A-Z]{3}")) }
    private fun rows(raw: String, limit: Int): List<JSONObject> {
        val data = JSONArray(raw)
        if (data.length() > limit) throw StoreApiError("invalid_support_response")
        return (0 until data.length()).map { data.getJSONObject(it) }
    }
    fun orders(session: CustomerAppSession): List<AdditionOrder> = rows(request(session, "orders"), 100).mapNotNull { row ->
        val id = row.optString("order_id").takeIf(NativeCatalog::validCategoryId) ?: return@mapNotNull null
        val total = money(row, "total") ?: return@mapNotNull null
        val currency = currency(row) ?: return@mapNotNull null
        val status = row.optString("status").takeIf { it in setOf("new", "confirmed") } ?: return@mapNotNull null
        AdditionOrder(id, row.optString("public_order_number").take(80), currency, total, status)
    }
    fun liveQuote(snapshot: SupportProductSnapshot): AdditionQuote {
        val product = AndroidProductDetail.load(NativeCatalog(), snapshot.handle) ?: throw StoreApiError("product_unavailable")
        if (product.id != snapshot.productId) throw StoreApiError("product_unavailable")
        val variant = product.variants.firstOrNull { it.id == snapshot.variantId } ?: throw StoreApiError("product_unavailable")
        if (variant.maxQuantity <= 0 || product.product.currency != snapshot.currency) throw StoreApiError("product_unavailable")
        return AdditionQuote(variant.id, product.product.currency, variant.price, variant.maxQuantity.coerceAtMost(20))
    }
    fun submit(session: CustomerAppSession, attempt: AdditionAttempt) = submitAdditionRequest(attempt) { fields ->
        val payload = JSONObject()
        fields.forEach { (key, value) -> payload.put(key, value) }
        val ack = JSONObject(request(session, "request", payload))
        AdditionAcknowledgement(ack.optString("id"), ack.optString("status"))
    }
    fun list(session: CustomerAppSession): List<SupportAdditionStatus> = rows(request(session, "list"), 30).mapNotNull { row ->
        val id = row.optString("id").takeIf(NativeCatalog::validCategoryId) ?: return@mapNotNull null
        val currency = currency(row) ?: return@mapNotNull null
        val price = money(row, "unit_price") ?: return@mapNotNull null
        val status = row.optString("status").takeIf { it in setOf("pending","approved","rejected") } ?: return@mapNotNull null
        val qty = row.optInt("quantity").takeIf { it in 1..20 } ?: return@mapNotNull null
        SupportAdditionStatus(id, row.optString("public_order_number").take(80), row.optString("title").take(240), qty, currency, price, status,
            money(row,"new_total"), row.optString("request_message_id").takeIf(NativeCatalog::validCategoryId),
            row.optString("decision_message_id").takeIf(NativeCatalog::validCategoryId))
    }
}
