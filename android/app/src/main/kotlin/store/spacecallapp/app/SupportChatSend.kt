package store.spacecallapp.app

import org.json.JSONObject
import java.util.UUID

/** An in-memory retry ticket. The same text and reply target retain their id after ambiguous failures. */
internal class SupportTextAttempt private constructor(val body: String, val requestId: String, val replyToId: String?, val productId: String?, val variantId: String?) {
    companion object {
        const val MAX_LENGTH = 2000
        private fun canonicalId(raw: String): Boolean = runCatching { UUID.fromString(raw).toString().equals(raw, ignoreCase = true) }.getOrDefault(false)

        fun prepare(text: String, previous: SupportTextAttempt? = null,
            replyToId: String? = null, productId: String? = null, variantId: String? = null): SupportTextAttempt? {
            val body = text.trim()
            if (body.isEmpty() || body.length > MAX_LENGTH || '\u0000' in body) return null
            val target = replyToId?.let { raw ->
                val canonical = runCatching { UUID.fromString(raw).toString() }.getOrNull() ?: return null
                if (!canonical.equals(raw, ignoreCase = true)) return null
                canonical
            }
            if (productId != null && !canonicalId(productId)) return null
            if (variantId != null && (productId == null || !canonicalId(variantId))) return null
            return previous?.takeIf { it.body == body && it.replyToId == target && it.productId == productId && it.variantId == variantId }
                ?: SupportTextAttempt(body, UUID.randomUUID().toString(), target, productId, variantId)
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
        attempt.replyToId?.let { payload.put("p_reply_to_id", it) }
        attempt.productId?.let { payload.put("p_product_id", it) }
        attempt.variantId?.let { payload.put("p_variant_id", it) }
        val ack = JSONObject(CustomerStoreApi.request(PATH, "POST", payload, bearer))
        if (!NativeCatalog.validCategoryId(ack.optString("id")) || ack.optString("created_at").isBlank()) {
            throw StoreApiError("invalid_support_response")
        }
    }
}
