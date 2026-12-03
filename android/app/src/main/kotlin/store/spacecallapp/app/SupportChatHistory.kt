package store.spacecallapp.app

import org.json.JSONObject

internal data class SupportChatMessage(val id: String, val own: Boolean, val text: String,
    val requestId: String? = null)
internal data class SupportChatProduct(val id: String, val variantId: String?, val title: String)
internal data class SupportChatHistory(val messages: List<SupportChatMessage>, val hasOlder: Boolean)

internal object SupportChatHistoryApi {
    internal const val PATH = "/rest/v1/rpc/read_store_support_thread"
    fun latest(session: CustomerAppSession): SupportChatHistory {
        val customerId = session.customerId
        val bearer = session.accessToken() ?: throw StoreApiError("invalid_session")
        if (!NativeCatalog.validCategoryId(customerId)) throw StoreApiError("invalid_session")
        val payload = JSONObject().put("p_customer_id", customerId).put("p_direction", "latest")
        return parse(JSONObject(CustomerStoreApi.request(PATH, "POST", payload, bearer)), customerId)
    }

    fun send(session: CustomerAppSession, requestId: String, text: String, product: SupportChatProduct?) {
        val bearer = session.accessToken() ?: throw StoreApiError("invalid_session")
        val customer = session.customerId
        val body = text.trim()
        require(body.isNotBlank() && body.length <= 2000 &&
            NativeCatalog.validCategoryId(customer) && NativeCatalog.validCategoryId(requestId))
        val payload = JSONObject()
            .put("p_customer_id", customer).put("p_viewer_id", customer)
            .put("p_sender", "customer").put("p_request_id", requestId).put("p_body", body)
            .put("p_reply_to_id", JSONObject.NULL)
            .put("p_product_id", product?.id ?: JSONObject.NULL)
            .put("p_variant_id", product?.variantId ?: JSONObject.NULL)
        val response = JSONObject(CustomerStoreApi.request(
            "/rest/v1/rpc/send_store_support_thread_message", "POST", payload, bearer))
        if (!NativeCatalog.validCategoryId(response.optString("id"))) throw StoreApiError("invalid_support_response")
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
            val requestId = item.optString("client_request_id").takeIf(NativeCatalog::validCategoryId)
            SupportChatMessage(id, own, body, requestId)
        }
        return SupportChatHistory(messages, json.optBoolean("has_older"))
    }
}
