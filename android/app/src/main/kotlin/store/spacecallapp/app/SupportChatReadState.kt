package store.spacecallapp.app

internal data class SupportChatReadState(
    val history: SupportChatHistory? = null,
    private val failure: Failure? = null,
) {
    internal enum class Failure { TEMPORARY, RATE_LIMITED, INVALID_SESSION }

    val failed: Boolean get() = failure != null
    val rateLimited: Boolean get() = failure == Failure.RATE_LIMITED
    val nextDelayMs: Long? get() = when (failure) {
        null -> 5_000L
        Failure.TEMPORARY -> 15_000L
        Failure.RATE_LIMITED -> 60_000L
        Failure.INVALID_SESSION -> null
    }

    fun loaded(history: SupportChatHistory) = SupportChatReadState(history)
    fun failed(code: String?): SupportChatReadState = when (code) {
        "invalid_session" -> SupportChatReadState(failure = Failure.INVALID_SESSION)
        "invalid_support_response" -> SupportChatReadState(failure = Failure.TEMPORARY)
        "rate_limited" -> copy(failure = Failure.RATE_LIMITED)
        else -> copy(failure = Failure.TEMPORARY)
    }
}
