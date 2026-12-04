package store.spacecallapp.app

import org.json.JSONObject
import org.json.JSONArray
import java.util.UUID

internal data class NativeAddressDraft(
    val nickname: String, val type: String, val street: String, val building: String,
    val floor: String, val unit: String, val phone: String, val instructions: String, val point: DeliveryPoint?,
) {
    fun valid() = nickname.trim().length in 1..80 && type in TYPES && street.trim().length in 2..300 &&
        phone.count { it in '0'..'9' } in 7..15 && phone.length <= 30 && building.length <= 120 &&
        floor.length <= 40 && unit.length <= 40 && instructions.length <= 500 && point?.valid() == true
    companion object { val TYPES = listOf("apartment", "house_villa", "compound", "office", "hotel", "other") }
}

internal object NativeAddressApi {
    private fun bearer(session: CustomerAppSession): String {
        if (AppCustomerSession.state.value !== session || !NativeCatalog.validCategoryId(session.customerId))
            throw StoreApiError("invalid_session")
        return session.accessToken() ?: throw StoreApiError("invalid_session")
    }
    private fun verify(row: JSONObject, session: CustomerAppSession, id: String) {
        if (row.optString("user_id") != session.customerId || row.optString("id") != id)
            throw StoreApiError("invalid_address_response")
    }
    fun setDefault(session: CustomerAppSession, id: String) {
        if (!NativeCatalog.validCategoryId(id)) throw StoreApiError("invalid_address")
        val row = JSONObject(CustomerStoreApi.request("/rest/v1/rpc/set_customer_default_address", "POST",
            JSONObject().put("p_address_id", id), bearer(session)))
        verify(row, session, id)
        if (!row.optBoolean("is_default") || row.optBoolean("is_draft", true)) throw StoreApiError("invalid_address_response")
    }
    fun saveNew(session: CustomerAppSession, id: String, draft: NativeAddressDraft) {
        if (!NativeCatalog.validCategoryId(id) || !draft.valid()) throw StoreApiError("invalid_address")
        bearer(session)
        val existing = CustomerStoreApi.rows("store_customer_addresses", session, mapOf(
            "select" to "id,user_id,is_draft,editing_address_id", "id" to "eq.$id", "user_id" to "eq.${session.customerId}"))
        if (existing.length() > 1) throw StoreApiError("invalid_address_response")
        val old = existing.optJSONObject(0)
        if (old != null) {
            verify(old, session, id)
            if (!old.optBoolean("is_draft", true)) return
            if (!old.isNull("editing_address_id")) throw StoreApiError("invalid_address")
        } else {
            // Never replace or delete a website draft. The unique owner/draft constraint rejects concurrent creation.
            val point = draft.point ?: throw StoreApiError("invalid_address")
            val body = JSONObject().put("id", id).put("user_id", session.customerId)
                .put("nickname", draft.nickname.trim()).put("address_type", draft.type)
                .put("area_street", draft.street.trim()).put("building_name", draft.building.trim())
                .put("floor", draft.floor.trim()).put("unit", draft.unit.trim()).put("phone", draft.phone.trim())
                .put("delivery_instructions", draft.instructions.trim()).put("latitude", point.latitude)
                .put("longitude", point.longitude).put("is_draft", true).put("draft_step", 3)
            val created = JSONArray(CustomerStoreApi.request("/rest/v1/store_customer_addresses", "POST", body,
                bearer(session), prefer = "return=representation"))
            if (created.length() != 1) throw StoreApiError("invalid_address_response")
            verify(created.getJSONObject(0), session, id)
        }
        val saved = JSONObject(CustomerStoreApi.request("/rest/v1/rpc/finalize_customer_address", "POST",
            JSONObject().put("p_address_id", id), bearer(session)))
        verify(saved, session, id)
        if (saved.optBoolean("is_draft", true)) throw StoreApiError("invalid_address_response")
    }
}
