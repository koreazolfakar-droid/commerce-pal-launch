package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class GoogleSignInTraceTest {
    @Test fun providerCancellationDoesNotClaimUserIntentOrBackendContact() {
        var elapsed = 200L
        val trace = GoogleSignInTrace(1_797_000_000L) { elapsed }
        trace.mark(GoogleSignInTrace.Stage.GOOGLE_REQUEST)
        elapsed += 935
        trace.finish(GoogleSignInTrace.Outcome.PROVIDER_NOT_AUTHORIZED)
        trace.mark(GoogleSignInTrace.Stage.STORE_EXCHANGE)
        trace.finish(GoogleSignInTrace.Outcome.SUCCESS)
        val report = trace.report(35, "untrusted\nemail=person@example.test")
        assertTrue(report.contains("outcome=PROVIDER_NOT_AUTHORIZED (SC-G09)"))
        assertTrue(report.contains("GOOGLE_REQUEST +0ms"))
        assertTrue(report.contains("finished +935ms"))
        assertTrue(report.contains("attempt_utc_epoch_s=1797000000"))
        assertFalse(report.contains("STORE_EXCHANGE"))
        assertFalse(report.contains("example.test"))
    }

    @Test fun backendExchangeAndUserVerificationAreDistinctAndTraceIsBounded() {
        var elapsed = 0L
        val trace = GoogleSignInTrace(1L) { elapsed++ }
        repeat(10_000) { trace.mark(GoogleSignInTrace.Stage.STORE_EXCHANGE) }
        trace.mark(GoogleSignInTrace.Stage.GOOGLE_REQUEST)
        trace.recordHttpStatus(200)
        trace.recordHttpStatus(9999)
        trace.mark(GoogleSignInTrace.Stage.STORE_GRANT_RECEIVED)
        trace.mark(GoogleSignInTrace.Stage.STORE_USER_VERIFY)
        trace.recordHttpStatus(401)
        trace.finish(GoogleSignInTrace.Outcome.SESSION_REJECTED)
        val report = trace.report(35, "A1".repeat(20))
        assertEquals(1, report.lineSequence().count { it.startsWith("STORE_EXCHANGE ") })
        assertFalse(report.contains("GOOGLE_REQUEST"))
        assertTrue(report.contains("STORE_GRANT_RECEIVED"))
        assertTrue(report.contains("store_exchange_http=200"))
        assertTrue(report.contains("store_user_verify_http=401"))
        assertFalse(report.contains("9999"))
        assertTrue(report.contains("STORE_USER_VERIFY"))
        assertTrue(report.contains("outcome=SESSION_REJECTED (SC-G08)"))
        assertTrue(report.contains("signing_sha1=" + "A1".repeat(20)))
        assertTrue(report.length < 1024)
    }

    @Test fun errorCodesStayFixedAcrossNetworkAndVerificationStages() {
        assertEquals("SC-G05", GoogleSignInTrace.Outcome.fromIssue(AndroidAuthPolicy.SignInIssue.NETWORK).code)
        assertEquals("SC-G06", GoogleSignInTrace.Outcome.fromIssue(AndroidAuthPolicy.SignInIssue.RATE_LIMIT).code)
        assertEquals("SC-G03", GoogleSignInTrace.Outcome.CREDENTIAL_PARSE_FAILED.code)
        assertEquals("SC-G10", GoogleSignInTrace.Outcome.PROVIDER_INTERRUPTED.code)
    }
}
