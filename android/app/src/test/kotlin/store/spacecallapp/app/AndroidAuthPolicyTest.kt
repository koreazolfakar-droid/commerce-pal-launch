package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class AndroidAuthPolicyTest {
    @Test fun validatesConfiguredPublicWebClientId() {
        assertTrue(AndroidAuthPolicy.configured("123456789012-abcdef123.apps.googleusercontent.com"))
        assertFalse(AndroidAuthPolicy.configured(""))
        assertFalse(AndroidAuthPolicy.configured("https://example.net"))
        assertFalse(AndroidAuthPolicy.configured("123-a.apps.googleusercontent.com\n"))
    }

    @Test fun reportsTheFailedStepWithoutExposingProviderErrorDetails() {
        assertEquals("SC-G01", AndroidAuthPolicy.SignInIssue.CONFIGURATION.code)
        assertEquals(AndroidAuthPolicy.SignInIssue.GOOGLE_PROVIDER,
            AndroidAuthPolicy.signInIssue(false, IllegalArgumentException("provider diagnostic")))
        assertEquals(AndroidAuthPolicy.SignInIssue.STORE_VERIFICATION,
            AndroidAuthPolicy.signInIssue(true, StoreApiError("invalid_session")))
        assertEquals(AndroidAuthPolicy.SignInIssue.RATE_LIMIT,
            AndroidAuthPolicy.signInIssue(true, StoreApiError("rate_limited")))
        assertEquals(AndroidAuthPolicy.SignInIssue.NETWORK,
            AndroidAuthPolicy.signInIssue(true, java.net.UnknownHostException("unknown host")))
    }

    @Test fun nonceIsRandomAndHashUsesLowercaseHex() {
        val raw = AndroidAuthPolicy.newNonce()
        assertTrue(raw.matches(Regex("[a-f0-9]{64}")))
        assertNotEquals(raw, AndroidAuthPolicy.newNonce())
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", AndroidAuthPolicy.hashNonce("abc"))
    }

    @Test fun validatesBearerAndBoundsExpiry() {
        assertTrue(AndroidAuthPolicy.validBearer("header.payload.signature"))
        assertFalse(AndroidAuthPolicy.validBearer("one.two.three\r\nInjection"))
        assertFalse(AndroidAuthPolicy.validBearer("one..three"))
        assertNull(AndroidAuthPolicy.expiry(50L, 0L))
        assertEquals(3_600_050L, AndroidAuthPolicy.expiry(50L, 3600L))
        assertEquals(86_400_050L, AndroidAuthPolicy.expiry(50L, Long.MAX_VALUE))
        assertNull(AndroidAuthPolicy.expiry(Long.MAX_VALUE - 3, 120L))
    }
}
