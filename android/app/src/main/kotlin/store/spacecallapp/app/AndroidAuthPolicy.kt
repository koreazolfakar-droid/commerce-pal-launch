package store.spacecallapp.app

import java.security.MessageDigest
import java.security.SecureRandom

internal object AndroidAuthPolicy {
    private val random = SecureRandom()
    private val google = Regex("[0-9]{6,24}-[A-Za-z0-9_-]{3,100}\\.apps\\.googleusercontent\\.com")
    private val jwt = Regex("[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+")
    private const val HEX = "0123456789abcdef"

    fun configured(id: String) = id.length <= 160 && google.matches(id)
    fun validBearer(value: String) = value.length in 5..16_384 && jwt.matches(value)
    fun phone(value: String): String? {
        val input = value.trim()
        val digits = asciiDigits(input)
        val number = when {
            input.startsWith("+") -> "+$digits"
            digits.startsWith("961") -> "+$digits"
            digits.isNotEmpty() -> "+961" + digits.removePrefix("0")
            else -> ""
        }
        return number.takeIf { it.matches(Regex("\\+[0-9]{8,15}")) }
    }

    fun asciiDigits(value: String): String = buildString {
        value.forEach { character ->
            val digit = Character.digit(character, 10)
            if (digit >= 0) append(digit)
        }
    }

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
