package store.spacecallapp.business

data class Product(val title: String, val price: String, val variant: String)
data class Message(val id: String, val text: String, val staff: Boolean, val time: String, val product: Product? = null)
data class Conversation(
    val id: String, val name: String, val phone: String, val email: String,
    val preview: String, val time: String, val needsReply: Boolean, val orderCount: Int = 0, val phoneVerified: Boolean = false
)
fun filterInbox(rows: List<Conversation>, query: String, needsReply: Boolean): List<Conversation> =
    rows.filter { row ->
        (!needsReply || row.needsReply) && listOf(row.name, row.phone, row.email, row.preview)
            .any { it.contains(query.trim(), ignoreCase = true) }
    }
fun validReply(text: String): Boolean = text.trim().let {
    it.isNotEmpty() && it.codePointCount(0, it.length) <= 2000 && it.toByteArray(Charsets.UTF_8).size <= 8000
}
