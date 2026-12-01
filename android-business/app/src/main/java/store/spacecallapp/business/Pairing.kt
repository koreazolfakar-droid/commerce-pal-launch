package store.spacecallapp.business

import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.spec.MGF1ParameterSpec
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import javax.crypto.spec.SecretKeySpec

internal data class StaffSession(val token: String, val expiresAt: Long) {
    fun valid() = System.currentTimeMillis() < expiresAt
}
internal class Pairing private constructor(private val key: KeyPair, val state: String, private val deadline: Long) {
    fun valid() = System.currentTimeMillis() < deadline
    val url: Uri get() = Uri.parse("https://www.spacecallapp.store/dashboard/business-connect#state=" + state + "&key=" + encode(key.public.encoded))
    fun accept(uri: Uri): StaffSession {
        require(uri.scheme == "spacecallbusiness" && uri.host == "auth" && uri.toString().length < 16000)
        require(System.currentTimeMillis() < deadline && uri.getQueryParameter("state") == state)
        val wrapped = decode(uri.getQueryParameter("key") ?: error("Missing key"))
        val iv = decode(uri.getQueryParameter("iv") ?: error("Missing IV"))
        val data = decode(uri.getQueryParameter("data") ?: error("Missing data"))
        require(wrapped.size == 256 && iv.size == 12 && data.size in 32..10000)
        val rsa = Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding")
        rsa.init(Cipher.DECRYPT_MODE, key.private, OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT))
        val secret = rsa.doFinal(wrapped)
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(secret, "AES"), GCMParameterSpec(128, iv))
            cipher.updateAAD(state.toByteArray(Charsets.UTF_8))
            val payload = JSONObject(String(cipher.doFinal(data), Charsets.UTF_8))
            require(payload.getString("state") == state)
            val token = payload.getString("access_token")
            require(token.length in 100..10000 && token.count { it == '.' } == 2)
            // Memory-only session, never a refresh token. Limit local exposure even if JWT lasts longer.
            val expiry = minOf(Math.multiplyExact(payload.getLong("expires_at"), 1000L), System.currentTimeMillis() + 30 * 60 * 1000L)
            require(expiry > System.currentTimeMillis())
            return StaffSession(token, expiry)
        } finally { secret.fill(0) }
    }
    companion object {
        private fun encode(value: ByteArray) = Base64.encodeToString(value, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        private fun decode(value: String) = Base64.decode(value, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        fun create(): Pairing {
            val state = ByteArray(32).also { SecureRandom().nextBytes(it) }
            val key = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
            return Pairing(key, encode(state), System.currentTimeMillis() + 5 * 60 * 1000L)
        }
    }
}
