package store.spacecallapp.app

import org.json.JSONObject

internal enum class SupportConversationAction(val wire: String) { CLOSE("close"), REOPEN("reopen"), RATE("rate") }

internal data class SupportConversationStatus(val blocked: Boolean, val closureId: String?, val closedBy: String?, val rating: Int?) {
    val canSend get() = !blocked && closureId == null
    fun allows(action: SupportConversationAction, stars: Int?): Boolean = !blocked && when (action) {
        SupportConversationAction.CLOSE -> closureId == null && stars == null
        SupportConversationAction.REOPEN -> closureId != null && stars == null
        SupportConversationAction.RATE -> closureId != null && rating == null && stars != null && stars in 1..5
    }
}

internal object SupportConversationApi {
    private const val PATH = "/rest/v1/rpc/support_conversation_lifecycle"
    fun read(session: CustomerAppSession) = request(session, "read", null, null)
    fun change(session: CustomerAppSession, previous: SupportConversationStatus, action: SupportConversationAction, stars: Int?): SupportConversationStatus {
        if (!previous.allows(action, stars)) throw StoreApiError("invalid_support_action")
        return request(session, action.wire, previous.closureId, stars)
    }
    private fun request(session: CustomerAppSession, action: String, closure: String?, stars: Int?): SupportConversationStatus {
        val id = session.customerId
        val token = session.accessToken() ?: throw StoreApiError("invalid_session")
        if (AppCustomerSession.state.value !== session || !NativeCatalog.validCategoryId(id)) throw StoreApiError("invalid_session")
        val payload = JSONObject().put("p_customer_id", id).put("p_action", action)
            .put("p_closure_id", closure ?: JSONObject.NULL).put("p_rating", stars ?: JSONObject.NULL)
        val result = JSONObject(CustomerStoreApi.request(PATH, "POST", payload, token))
        val blocked = result.opt("blocked") as? Boolean ?: throw StoreApiError("invalid_support_response")
        if (!result.has("closure_id") || !result.has("rating")) throw StoreApiError("invalid_support_response")
        val closureId = if (result.isNull("closure_id")) null else result.optString("closure_id")
        val by = if (result.isNull("closed_by")) null else result.optString("closed_by")
        val rating = if (result.isNull("rating")) null else result.optInt("rating", -1)
        if (closureId != null && (!NativeCatalog.validCategoryId(closureId) || by !in setOf("customer", "support")) ||
            closureId == null && (by != null || rating != null) || rating != null && rating !in 1..5) throw StoreApiError("invalid_support_response")
        return SupportConversationStatus(blocked, closureId, by, rating)
    }
}
