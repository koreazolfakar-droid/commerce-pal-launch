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
        STORE_VERIFICATION("SC-G04"), NETWORK("SC-G05"), RATE_LIMIT("SC-G06")
    }

    /** Never propagate the credential provider response, error body, identifier or token to UI. */
    fun signInIssue(storeVerificationStarted: Boolean, failure: Exception): SignInIssue = when {
        failure is UnknownHostException || failure is SocketTimeoutException || failure is ConnectException ->
            SignInIssue.NETWORK
        failure is StoreApiError && failure.code == "rate_limited" -> SignInIssue.RATE_LIMIT
        storeVerificationStarted -> SignInIssue.STORE_VERIFICATION
        else -> SignInIssue.GOOGLE_PROVIDER
    }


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
