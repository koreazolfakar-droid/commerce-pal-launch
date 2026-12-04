package store.spacecallapp.app

/** Storefront contact fields only: never used as a verified account identity. */
internal data class CustomerProfileFields(
    val fullName: String = "",
    val phone: String = "",
    val email: String = "",
) {
    fun changesFrom(previous: CustomerProfileFields): Map<String, String?> = buildMap {
        fun field(key: String, value: String, old: String, max: Int, valid: (String) -> Boolean) {
            val cleaned = value.trim()
            if (cleaned == old.trim()) return
            require(cleaned.length <= max && cleaned.none { it.isISOControl() })
            require(cleaned.isEmpty() || valid(cleaned))
            put(key, cleaned.ifEmpty { null })
        }
        field("full_name", fullName, previous.fullName, 120) { true }
        field("phone", phone, previous.phone, 32) { text ->
            text.any { it.isDigit() } && text.all { it.isDigit() || it in "+ ().-" }
        }
        field("email", email, previous.email, 200) {
            it.matches(Regex("[^@\\s]+@[^@\\s.]+(?:\\.[^@\\s.]+)+"))
        }
    }
}
