package store.spacecallapp.business

data class Message(val id: String, val text: String, val staff: Boolean, val time: String)
data class Conversation(
    val id: String, val name: String, val phone: String, val email: String,
    val product: String?, val price: String?, val messages: List<Message>
) {
    val needsReply get() = messages.lastOrNull()?.staff == false
}
fun filterInbox(rows: List<Conversation>, query: String, needsReply: Boolean): List<Conversation> =
    rows.filter { row ->
        (!needsReply || row.needsReply) && listOf(row.name, row.phone, row.email,
            row.product.orEmpty(), row.messages.lastOrNull()?.text.orEmpty())
            .any { it.contains(query.trim(), ignoreCase = true) }
    }

fun addReply(row: Conversation, text: String): Conversation {
    val body = text.trim()
    require(body.isNotEmpty() && body.length <= 2000 && body.toByteArray(Charsets.UTF_8).size <= 8000)
    return row.copy(messages = row.messages + Message("local-" + java.util.UUID.randomUUID(), body, true, "Now"))
}

fun demoInbox() = listOf(
    Conversation("demo-1", "Demo Customer 01", "+000 000 001", "demo1@example.invalid", "Galaxy A56 · 256 GB", "$299",
        listOf(Message("1", "Is this phone available in black?", false, "10:42"))),
    Conversation("demo-2", "Demo Customer 02", "+000 000 002", "demo2@example.invalid", "Wireless headphones", "$49",
        listOf(Message("2", "Do you offer delivery?", false, "10:20"), Message("3", "Yes, delivery is available.", true, "10:22"))),
    Conversation("demo-3", "Demo Customer 03", "+000 000 003", "demo3@example.invalid", null, null,
        listOf(Message("4", "I have a question about my order.", false, "09:18")))
)
