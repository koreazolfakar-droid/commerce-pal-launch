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

    @Test fun mapsOnlyAllowlistedSupabaseAuthCodesAndHttpStatus() {
        val p = AndroidAuthPolicy
        assertEquals("rate_limited", p.authResponseCode(429, "provider_disabled", null))
        assertEquals("rate_limited", p.authResponseCode(400, null, "over_request_rate_limit"))
        assertEquals("auth_unavailable", p.authResponseCode(400, "provider_disabled", null))
        assertEquals("auth_unavailable", p.authResponseCode(400, null, "oauth_provider_not_supported"))
        assertEquals("auth_unavailable", p.authResponseCode(503, null, null))
        assertEquals("auth_timeout", p.authResponseCode(504, null, null))
        assertEquals("auth_timeout", p.authResponseCode(400, "request_timeout", null))
        assertEquals("invalid_session", p.authResponseCode(401, null, null))
        assertEquals("invalid_session", p.authResponseCode(403, "bad_jwt", null))
        assertEquals("auth_request_failed", p.authResponseCode(400, "name@example.test", "free-form diagnostic"))
        assertEquals("auth_request_failed", p.authResponseCode(302, null, null))
    }

    @Test fun sendsActionableSupportCodesWithoutDisclosingProviderMessages() {
        val p = AndroidAuthPolicy
        assertEquals("SC-G07", p.signInIssue(true, StoreApiError("auth_unavailable")).code)
        assertEquals("SC-G08", p.signInIssue(true, StoreApiError("customer_session_rejected")).code)
        assertEquals("SC-G05", p.signInIssue(true, StoreApiError("auth_timeout")).code)
        assertEquals("SC-G04", p.signInIssue(true, StoreApiError("unrecognized private response")).code)
    }

    @Test fun acceptsOnlyAMatchingAuthenticatedNonAnonymousUnexpiredCustomer() {
        val p = AndroidAuthPolicy
        val id = "2d03f02b-52d6-4a6d-9fdf-fdf1c898969e"
        val other = "87a0e495-1cd8-4d78-9d2f-16415713d647"
        assertTrue(p.confirmedCustomer(id, id, false, "authenticated", 120L, 119L))
        assertFalse(p.confirmedCustomer(id, other, false, "authenticated", 120L, 0L))
        assertFalse(p.confirmedCustomer(id, id, true, "authenticated", 120L, 0L))
        assertFalse(p.confirmedCustomer(id, id, false, "anon", 120L, 0L))
        assertFalse(p.confirmedCustomer("", "", false, "authenticated", 120L, 0L))
        assertFalse(p.confirmedCustomer(id, id, false, "authenticated", 120L, 120L))
    }
}
