package store.spacecallapp.app

internal data class CustomerProfileSummary(val fullName: String, val contactPhone: String, val contactEmail: String) {
    companion object {
        fun load(session: CustomerAppSession): CustomerProfileSummary? {
            val id = session.customerId
            if (AppCustomerSession.state.value !== session || !NativeCatalog.validCategoryId(id)) {
                throw StoreApiError("invalid_session")
            }
            val rows = CustomerStoreApi.rows("store_customer_profiles", session, mapOf(
                "select" to "user_id,full_name,phone,email",
                "user_id" to "eq.$id",
                "limit" to "2",
            ))
            if (rows.length() == 0) return null
            val row = rows.optJSONObject(0)
            if (rows.length() != 1 || row == null || row.optString("user_id") != id) {
                throw StoreApiError("invalid_profile_response")
            }
            fun read(key: String, max: Int) = (row.opt(key) as? String)?.trim()?.take(max).orEmpty()
            return CustomerProfileSummary(read("full_name", 120), read("phone", 48), read("email", 254))
        }
    }
}
