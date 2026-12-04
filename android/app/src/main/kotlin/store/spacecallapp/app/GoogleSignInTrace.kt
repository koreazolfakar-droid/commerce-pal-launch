package store.spacecallapp.app

import java.util.Locale

/** One in-memory attempt. Accepts only fixed stage/outcome values, not provider diagnostics. */
internal class GoogleSignInTrace(private val startedUtcSeconds: Long, private val clock: () -> Long) {
    enum class Stage {
        STARTED, GOOGLE_REQUEST, GOOGLE_RETURNED, CREDENTIAL_PARSED, BROWSER_REQUEST, BROWSER_RETURNED,
        STORE_EXCHANGE, STORE_GRANT_RECEIVED, STORE_USER_VERIFY, STORE_VERIFIED, SESSION_ACCEPTED,
    }

    enum class Outcome(val code: String) {
        BUILD_CONFIG("SC-G01"), NO_CREDENTIAL("SC-G02"), PROVIDER_CONFIG("SC-G02"),
        PROVIDER_UNSUPPORTED("SC-G02"), DEVICE_FAILURE("SC-G02"), GOOGLE_FAILURE("SC-G03"),
        UNEXPECTED_CREDENTIAL("SC-G03"), CREDENTIAL_PARSE_FAILED("SC-G03"),
        STORE_VERIFICATION("SC-G04"), NETWORK("SC-G05"), RATE_LIMIT("SC-G06"),
        STORE_UNAVAILABLE("SC-G07"), SESSION_REJECTED("SC-G08"),
        PROVIDER_NOT_AUTHORIZED("SC-G09"), PROVIDER_INTERRUPTED("SC-G10"),
        APP_INTERRUPTED("SC-G11"), BROWSER_CANCELLED("SC-G12"),
        BROWSER_UNAVAILABLE("SC-G13"), SUCCESS("OK");

        companion object {
            fun fromIssue(issue: AndroidAuthPolicy.SignInIssue) = when (issue) {
                AndroidAuthPolicy.SignInIssue.CONFIGURATION -> BUILD_CONFIG
                AndroidAuthPolicy.SignInIssue.DEVICE -> DEVICE_FAILURE
                AndroidAuthPolicy.SignInIssue.GOOGLE_PROVIDER -> GOOGLE_FAILURE
                AndroidAuthPolicy.SignInIssue.STORE_VERIFICATION -> STORE_VERIFICATION
                AndroidAuthPolicy.SignInIssue.NETWORK -> NETWORK
                AndroidAuthPolicy.SignInIssue.RATE_LIMIT -> RATE_LIMIT
                AndroidAuthPolicy.SignInIssue.STORE_UNAVAILABLE -> STORE_UNAVAILABLE
                AndroidAuthPolicy.SignInIssue.SESSION_REJECTED -> SESSION_REJECTED
            }
        }
    }

    private data class Event(val stage: Stage, val elapsedMs: Long)
    private val startedMs = clock()
    private val events = mutableListOf(Event(Stage.STARTED, 0))
    private var outcome: Outcome? = null
    private var finishedMs = 0L
    private var exchangeHttp: Int? = null
    private var verificationHttp: Int? = null

    private fun elapsed() = (clock() - startedMs).coerceIn(0L, 3_600_000L)

    @Synchronized
    fun mark(stage: Stage) {
        if (outcome == null && stage.ordinal > events.last().stage.ordinal)
            events += Event(stage, elapsed())
    }

    @Synchronized
    fun recordHttpStatus(status: Int) {
        if (outcome != null || status !in 100..599) return
        when (events.last().stage) {
            Stage.STORE_EXCHANGE -> if (exchangeHttp == null) exchangeHttp = status
            Stage.STORE_USER_VERIFY -> if (verificationHttp == null) verificationHttp = status
            else -> Unit
        }
    }

    @Synchronized
    fun finish(value: Outcome) {
        if (outcome != null) return
        finishedMs = elapsed()
        outcome = value
    }

    @Synchronized
    fun report(sdk: Int, signingSha1: String?) = buildString {
        appendLine("Space Call Google sign-in (v1)")
        appendLine("app=${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
        appendLine("package=${BuildConfig.APPLICATION_ID}")
        appendLine("android_api=$sdk")
        signingSha1?.takeIf { HEX_SHA1.matches(it) }?.let {
            appendLine("signing_sha1=${it.uppercase(Locale.ROOT)}")
        }
        appendLine("attempt_utc_epoch_s=$startedUtcSeconds")
        outcome?.let { appendLine("outcome=${it.name} (${it.code})") } ?: appendLine("outcome=IN_PROGRESS")
        exchangeHttp?.let { appendLine("store_exchange_http=$it") }
        verificationHttp?.let { appendLine("store_user_verify_http=$it") }
        for (event in events) appendLine("${event.stage.name} +${event.elapsedMs}ms")
        if (outcome != null) append("finished +${finishedMs}ms")
    }.trimEnd()

    private companion object {
        val HEX_SHA1 = Regex("[A-Fa-f0-9]{40}")
    }
}
