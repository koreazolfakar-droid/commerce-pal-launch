package store.spacecallapp.app

import org.json.JSONObject

internal data class SupportChatMessage(val id: String, val own: Boolean, val text: String)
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
            SupportChatMessage(id, own, body)
        }
        return SupportChatHistory(messages, json.optBoolean("has_older"))
    }
}
