package store.spacecallapp.app

import org.json.JSONObject
import org.json.JSONArray

internal data class NativeAddressDraft(
    val nickname: String, val type: String, val street: String, val building: String,
    val floor: String, val unit: String, val phone: String, val instructions: String, val point: DeliveryPoint?,
) {
    fun valid() = nickname.trim().length in 1..80 && type in TYPES && street.trim().length in 2..300 &&
        phone.count { it in '0'..'9' } in 7..15 && phone.length <= 30 && building.length <= 120 &&
        floor.length <= 40 && unit.length <= 40 && instructions.length <= 500 && point?.valid() == true
    companion object { val TYPES = listOf("apartment", "house_villa", "compound", "office", "hotel", "other") }
}

internal data class AddressSaveRecord(val ownerId: String, val id: String, val draft: Boolean?, val editing: Boolean)

internal fun saveNewAddressDraft(ownerId: String, id: String, draft: NativeAddressDraft,
    find: () -> AddressSaveRecord?, create: (DeliveryPoint) -> AddressSaveRecord, finalize: () -> AddressSaveRecord) {
    if (!NativeCatalog.validCategoryId(ownerId) || !NativeCatalog.validCategoryId(id) || !draft.valid())
        throw StoreApiError("invalid_address")
    fun verify(row: AddressSaveRecord, expectedDraft: Boolean? = null) {
        if (row.ownerId != ownerId || row.id != id || row.draft == null ||
            expectedDraft != null && row.draft != expectedDraft)
            throw StoreApiError("invalid_address_response")
        if (row.editing) throw StoreApiError("invalid_address")
    }
    val old = find()
    if (old != null) {
        verify(old)
        if (old.draft == false) return
    } else {
        // A distinct website draft must never be replaced. The backend handles the owner/draft constraint.
        verify(create(requireNotNull(draft.point)), expectedDraft = true)
    }
    verify(finalize(), expectedDraft = false)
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
    private fun saveRecord(row: JSONObject) = AddressSaveRecord(row.optString("user_id"), row.optString("id"),
        row.opt("is_draft") as? Boolean, !row.isNull("editing_address_id"))

    fun saveNew(session: CustomerAppSession, id: String, draft: NativeAddressDraft) {
        bearer(session)
        saveNewAddressDraft(session.customerId, id, draft,
            find = {
                val existing = CustomerStoreApi.rows("store_customer_addresses", session, mapOf(
                    "select" to "id,user_id,is_draft,editing_address_id", "id" to "eq.$id",
                    "user_id" to "eq.${session.customerId}"))
                when (existing.length()) {
                    0 -> null
                    1 -> saveRecord(existing.getJSONObject(0))
                    else -> throw StoreApiError("invalid_address_response")
                }
            },
            create = { point ->
                val body = JSONObject().put("id", id).put("user_id", session.customerId)
                    .put("nickname", draft.nickname.trim()).put("address_type", draft.type)
                    .put("area_street", draft.street.trim()).put("building_name", draft.building.trim())
                    .put("floor", draft.floor.trim()).put("unit", draft.unit.trim()).put("phone", draft.phone.trim())
                    .put("delivery_instructions", draft.instructions.trim()).put("latitude", point.latitude)
                    .put("longitude", point.longitude).put("is_draft", true).put("draft_step", 3)
                val rows = JSONArray(CustomerStoreApi.request("/rest/v1/store_customer_addresses", "POST", body,
                    bearer(session), prefer = "return=representation"))
                if (rows.length() != 1) throw StoreApiError("invalid_address_response")
                saveRecord(rows.getJSONObject(0))
            },
            finalize = {
                saveRecord(JSONObject(CustomerStoreApi.request("/rest/v1/rpc/finalize_customer_address", "POST",
                    JSONObject().put("p_address_id", id), bearer(session))))
            })
    }
}
