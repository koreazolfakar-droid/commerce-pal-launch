package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class GoogleBrowserReplyTest {
    private val scheme = "store.spacecallapp.app.debug"
    private val callback = "$scheme://auth/callback"
    private val state = "b".repeat(64)
    private val code = "7b17d94d-b073-454a-9a84-0f4a999ce4de"

    @Test fun acceptsTheExactAppCallbackAndCancellation() {
        assertEquals(GoogleBrowserReply.Result(state, code),
            GoogleBrowserReply.parse("$callback?app_state=$state&code=$code", scheme))
        assertEquals(GoogleBrowserReply.Result(state, null),
            GoogleBrowserReply.parse("$callback?error=cancelled&app_state=$state", scheme))
    }

    @Test fun rejectsCallbacksOutsideTheOneTimeContract() {
        for (invalid in listOf(
            "$scheme://not-auth/callback?app_state=$state&code=$code",
            "$scheme://auth:80/callback?app_state=$state&code=$code",
            "$callback/extra?app_state=$state&code=$code",
            "$callback?app_state=$state&code=$code&code=$code",
            "$callback?app_state=$state&code=$code#ignored",
            "$callback?app_state=invalid&code=$code",
            "$callback?app_state=$state&access_token=$code",
        )) assertNull(GoogleBrowserReply.parse(invalid, scheme))
    }
}
