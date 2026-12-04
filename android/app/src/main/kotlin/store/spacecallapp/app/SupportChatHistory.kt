package store.spacecallapp.app

import org.json.JSONObject

internal data class SupportChatQuote(val own: Boolean, val text: String)
internal data class SupportChatMessage(val id: String, val own: Boolean, val text: String, val quote: SupportChatQuote? = null,
    val delivery: SupportDelivery? = null,
    val product: SupportProductSnapshot? = null,
)
internal data class SupportChatHistory(val messages: List<SupportChatMessage>, val hasOlder: Boolean, val hasNewer: Boolean = false)

internal data class SupportHistoryCursor(val direction: String, val id: String)

internal object SupportChatHistoryApi {
    internal const val PATH = "/rest/v1/rpc/read_store_support_thread"
    fun latest(session: CustomerAppSession): SupportChatHistory = page(session, null)

    fun page(session: CustomerAppSession, cursor: SupportHistoryCursor?): SupportChatHistory {
        val customerId = session.customerId
        val bearer = session.accessToken() ?: throw StoreApiError("invalid_session")
        if (AppCustomerSession.state.value !== session || !NativeCatalog.validCategoryId(customerId)) throw StoreApiError("invalid_session")
        if (cursor != null && (cursor.direction !in setOf("older", "newer") || !NativeCatalog.validCategoryId(cursor.id))) throw StoreApiError("invalid_support_cursor")
        val payload = JSONObject().put("p_customer_id", customerId).put("p_direction", cursor?.direction ?: "latest")
        cursor?.let { payload.put("p_anchor_id", it.id) }
        return parse(JSONObject(CustomerStoreApi.request(PATH, "POST", payload, bearer)), customerId)
    }

    internal fun parse(json: JSONObject, customerId: String): SupportChatHistory {
        fun rejected(): Nothing = throw StoreApiError("invalid_support_response")
        val rows = json.optJSONArray("messages") ?: rejected()
        if (rows.length() > 50) rejected()
        val ids = hashSetOf<String>()
        val messages = (0 until rows.length()).map { index ->
            val item = rows.optJSONObject(index) ?: rejected()
            if (item.optString("customer_id") != customerId) rejected()
            val id = item.optString("id")
            if (!NativeCatalog.validCategoryId(id) || !ids.add(id)) rejected()
            val own = when (item.optString("sender")) {
                "customer" -> true
                "support" -> false
                else -> rejected()
            }
            val body = item.opt("body") as? String ?: rejected()
            if (body.length > 4000) rejected()
            val quote = item.optJSONObject("reply_preview")?.takeIf {
                NativeCatalog.validCategoryId(item.optString("reply_to_message_id"))
            }?.let {
                val quoteOwn = when (it.optString("sender")) {
                    "customer" -> true
                    "support" -> false
                    else -> return@let null
                }
                val text = sequenceOf("body", "product_title", "product_title_ar").mapNotNull { key ->
                    (it.opt(key) as? String)?.takeIf(String::isNotBlank)
                }.firstOrNull().orEmpty().take(161)
                SupportChatQuote(quoteOwn, text)
            }
            val delivery = SupportDelivery.fromServer(own, item.opt("delivered_at") as? String, item.opt("read_at") as? String)
            SupportChatMessage(id, own, body, quote, delivery, SupportProductSnapshot.parse(item.optJSONObject("product_context")))
        }
        return SupportChatHistory(messages, json.optBoolean("has_older"), json.optBoolean("has_newer"))
    }
}
