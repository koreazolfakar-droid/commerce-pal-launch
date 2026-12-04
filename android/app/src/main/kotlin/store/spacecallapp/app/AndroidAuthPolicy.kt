package store.spacecallapp.app

import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.security.MessageDigest
import java.security.SecureRandom

internal object AndroidAuthPolicy {
    private val random = SecureRandom()
    private val google = Regex("[0-9]{6,24}-[A-Za-z0-9_-]{3,100}\\.apps\\.googleusercontent\\.com")
    private val jwt = Regex("[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+")
    private const val HEX = "0123456789abcdef"

    enum class SignInIssue(val code: String) {
        CONFIGURATION("SC-G01"), DEVICE("SC-G02"), GOOGLE_PROVIDER("SC-G03"),
        STORE_VERIFICATION("SC-G04"), NETWORK("SC-G05"), RATE_LIMIT("SC-G06"),
        STORE_UNAVAILABLE("SC-G07"), SESSION_REJECTED("SC-G08")
    }

    /** Never propagate the credential provider response, error body, identifier or token to UI. */
    fun signInIssue(storeVerificationStarted: Boolean, failure: Exception): SignInIssue = when {
        failure is UnknownHostException || failure is SocketTimeoutException || failure is ConnectException ->
            SignInIssue.NETWORK
        failure is StoreApiError && failure.code == "rate_limited" -> SignInIssue.RATE_LIMIT
        failure is StoreApiError && failure.code == "auth_timeout" -> SignInIssue.NETWORK
        failure is StoreApiError && failure.code == "auth_unavailable" -> SignInIssue.STORE_UNAVAILABLE
        failure is StoreApiError && failure.code == "customer_session_rejected" -> SignInIssue.SESSION_REJECTED
        storeVerificationStarted -> SignInIssue.STORE_VERIFICATION
        else -> SignInIssue.GOOGLE_PROVIDER
    }


    /** Interpret only documented machine codes and HTTP status. Never keep the provider's raw message. */
    fun authResponseCode(status: Int, bodyCode: String?, headerCode: String?): String {
        val codes = listOf(bodyCode, headerCode)
        return when {
            status == 429 || "over_request_rate_limit" in codes -> "rate_limited"
            status == 408 || status == 504 || "request_timeout" in codes -> "auth_timeout"
            status in 500..599 || "provider_disabled" in codes || "oauth_provider_not_supported" in codes -> "auth_unavailable"
            status == 401 || "bad_jwt" in codes || "session_not_found" in codes -> "invalid_session"
            else -> "auth_request_failed"
        }
    }

    /** Trust only the server-confirmed account, for the lifetime of the returned session. */
    fun confirmedCustomer(expected: String, actual: String, anonymous: Boolean, role: String,
                          deadline: Long, now: Long): Boolean =
        NativeCatalog.validCategoryId(expected) && expected == actual && !anonymous &&
            role == "authenticated" && now >= 0L && deadline > now

    fun configured(id: String) = id.length <= 160 && google.matches(id)
    fun validBearer(value: String) = value.length in 5..16_384 && jwt.matches(value)
    fun newNonce() = ByteArray(32).also(random::nextBytes).hex()
    fun hashNonce(raw: String) = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8)).hex()

    fun expiry(now: Long, ttlSeconds: Long): Long? {
        if (now < 0L || ttlSeconds < 1L) return null
        val ttlMillis = ttlSeconds.coerceAtMost(86_400L) * 1000L
        return if (now <= Long.MAX_VALUE - ttlMillis) now + ttlMillis else null
    }

    private fun ByteArray.hex() = buildString(size * 2) {
        for (b in this@hex) {
            val byte = b.toInt() and 255
            append(HEX[byte shr 4]); append(HEX[byte and 15])
        }
    }
}
