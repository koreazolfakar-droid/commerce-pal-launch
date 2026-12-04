package store.spacecallapp.app

import org.json.JSONObject
import java.util.UUID

/** An in-memory retry ticket. The same text retains its id after ambiguous failures. */
internal class SupportTextAttempt private constructor(val body: String, val requestId: String) {
    companion object {
        const val MAX_LENGTH = 2000

        fun prepare(text: String, previous: SupportTextAttempt? = null): SupportTextAttempt? {
            val body = text.trim()
            if (body.isEmpty() || body.length > MAX_LENGTH || '\u0000' in body) return null
            return previous?.takeIf { it.body == body } ?: SupportTextAttempt(body, UUID.randomUUID().toString())
        }
    }
}

internal object SupportChatSendApi {
    private const val PATH = "/rest/v1/rpc/send_store_support_thread_message"

    fun send(session: CustomerAppSession, attempt: SupportTextAttempt) {
        val customerId = session.customerId
        val bearer = session.accessToken() ?: throw StoreApiError("invalid_session")
        if (AppCustomerSession.state.value !== session || !NativeCatalog.validCategoryId(customerId)) {
            throw StoreApiError("invalid_session")
        }
        val payload = JSONObject()
            .put("p_customer_id", customerId)
            .put("p_viewer_id", customerId)
            .put("p_sender", "customer")
            .put("p_request_id", attempt.requestId)
            .put("p_body", attempt.body)
        val ack = JSONObject(CustomerStoreApi.request(PATH, "POST", payload, bearer))
        if (!NativeCatalog.validCategoryId(ack.optString("id")) || ack.optString("created_at").isBlank()) {
            throw StoreApiError("invalid_support_response")
        }
    }
}
