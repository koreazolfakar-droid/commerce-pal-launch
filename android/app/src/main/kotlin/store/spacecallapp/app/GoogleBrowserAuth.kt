package store.spacecallapp.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection

internal object GoogleBrowserReply {
    const val Relay = "https://www.spacecallapp.store/auth/android"
    private val nonce = Regex("[0-9a-f]{64}")
    private val authCode = Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

    data class Result(val state: String, val code: String?)

    fun validState(value: String) = nonce.matches(value)
    fun validCode(value: String) = authCode.matches(value)

    fun parse(raw: String, scheme: String): Result? {
        if (raw.length > 512) return null
        val uri = runCatching { URI(raw) }.getOrNull() ?: return null
        if (uri.scheme != scheme || uri.rawAuthority != "auth" ||
            uri.rawPath != "/callback" || uri.rawFragment != null) return null
        val parts = uri.rawQuery?.split('&') ?: return null
        if (parts.size != 2) return null
        val params = parts.map { part ->
            val equals = part.indexOf('=')
            if (equals <= 0) return null
            part.substring(0, equals) to part.substring(equals + 1)
        }.toMap()
        val state = params["app_state"]?.takeIf(::validState) ?: return null
        if (params["error"] == "cancelled") return Result(state, null)
        return Result(state, params["code"]?.takeIf(::validCode) ?: return null)
    }
}

internal object GoogleBrowserAuth {
    sealed interface Status {
        data object Idle : Status
        data object Waiting : Status
        data object Verifying : Status
        data object Cancelled : Status
        data class Failed(val issue: AndroidAuthPolicy.SignInIssue) : Status
    }

    data class Pending(val verifier: String, val trace: GoogleSignInTrace?, val returnToSupport: Boolean)
    private const val Store = "space-call-pending-google-browser"
    private const val LifetimeMs = 10 * 60 * 1000L
    private val mutable = MutableStateFlow<Status>(Status.Idle)
    val status = mutable.asStateFlow()
    private var activeTrace: GoogleSignInTrace? = null

    fun relayAvailable(): Boolean {
        val connection = URL(GoogleBrowserReply.Relay + "?probe=1").openConnection() as HttpsURLConnection
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 3200
        connection.readTimeout = 3200
        return try {
            connection.responseCode == 204 && connection.getHeaderField("X-SpaceCall-Android-Auth") == "1"
        } catch (_: IOException) { false }
        finally { connection.disconnect() }
    }

    fun open(activity: ComponentActivity, arabic: Boolean, trace: GoogleSignInTrace) {
        val state = AndroidAuthPolicy.newNonce()
        val verifier = AndroidAuthPolicy.newNonce()
        val redirect = GoogleBrowserReply.Relay.toUri().buildUpon()
            .appendQueryParameter("app_state", state)
            .appendQueryParameter("build", if (BuildConfig.DEBUG) "debug" else "release")
            .appendQueryParameter("lang", if (arabic) "ar" else "en").build()
        val challenge = Base64.encodeToString(
            MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)),
            Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        val authorize = ("https://" + NativeCatalog.HOST + "/auth/v1/authorize").toUri().buildUpon()
            .appendQueryParameter("provider", "google")
            .appendQueryParameter("redirect_to", redirect.toString())
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("code_challenge_method", "s256").build()
        val pending = activity.getSharedPreferences(Store, Context.MODE_PRIVATE)
        pending.edit().putString("state", state).putString("verifier", verifier)
            .putLong("started", SystemClock.elapsedRealtime())
            .putBoolean("returnToSupport", activity.intent.getBooleanExtra("returnToSupportChat", false)).apply()
        activeTrace = trace
        trace.mark(GoogleSignInTrace.Stage.BROWSER_REQUEST)
        mutable.value = Status.Waiting
        try {
            CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(activity, authorize)
        } catch (error: RuntimeException) {
            clearPending(activity)
            throw error
        }
    }

    @Synchronized
    fun consume(context: Context, result: GoogleBrowserReply.Result): Pending? {
        val pending = context.getSharedPreferences(Store, Context.MODE_PRIVATE)
        val started = pending.getLong("started", -1L)
        val age = SystemClock.elapsedRealtime() - started
        if (started < 0 || age !in 0..LifetimeMs || pending.getString("state", null) != result.state) return null
        val verifier = pending.getString("verifier", "").orEmpty().takeIf(GoogleBrowserReply::validState) ?: return null
        val trace = activeTrace
        val target = pending.getBoolean("returnToSupport", false)
        // Consume the verifier locally before exchanging the one-time authorization code.
        pending.edit().clear().apply()
        activeTrace = null
        trace?.mark(GoogleSignInTrace.Stage.BROWSER_RETURNED)
        if (result.code == null) {
            trace?.finish(GoogleSignInTrace.Outcome.BROWSER_CANCELLED)
            mutable.value = Status.Cancelled
        } else {
            mutable.value = Status.Verifying
        }
        return Pending(verifier, trace, target)
    }

    fun clearPending(context: Context) {
        context.getSharedPreferences(Store, Context.MODE_PRIVATE).edit().clear().apply()
        activeTrace = null
        resetNotice()
    }

    fun resetNotice() { mutable.value = Status.Idle }
    fun fail(issue: AndroidAuthPolicy.SignInIssue) { mutable.value = Status.Failed(issue) }
}

class AndroidGoogleCallbackActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val reply = intent.takeIf { it.action == Intent.ACTION_VIEW }?.dataString
            ?.let { GoogleBrowserReply.parse(it, BuildConfig.APPLICATION_ID) }
        val pending = reply?.let { GoogleBrowserAuth.consume(this, it) }
        val code = reply?.code
        if (pending == null || code == null) {
            if (pending != null) openDestination(AndroidAccountActivity::class.java)
            finish()
            return
        }
        lifecycleScope.launch {
            try {
                val account = withContext(Dispatchers.IO) {
                    AndroidCustomerAuth().exchangeBrowserCode(code, pending.verifier, pending.trace)
                }
                if (account.accessToken() == null) throw StoreApiError("customer_session_rejected")
                AppCustomerSession.accept(account)
                pending.trace?.mark(GoogleSignInTrace.Stage.SESSION_ACCEPTED)
                pending.trace?.finish(GoogleSignInTrace.Outcome.SUCCESS)
                GoogleBrowserAuth.resetNotice()
                val destination = if (pending.returnToSupport) AndroidSupportChatActivity::class.java
                    else AndroidAccountActivity::class.java
                openDestination(destination)
            } catch (cancelled: CancellationException) {
                pending.trace?.finish(GoogleSignInTrace.Outcome.APP_INTERRUPTED)
                GoogleBrowserAuth.resetNotice()
                throw cancelled
            } catch (failure: Exception) {
                val issue = AndroidAuthPolicy.signInIssue(true, failure)
                pending.trace?.finish(GoogleSignInTrace.Outcome.fromIssue(issue))
                GoogleBrowserAuth.fail(issue)
                openDestination(AndroidAccountActivity::class.java)
            } finally {
                finish()
            }
        }
    }

    private fun openDestination(activity: Class<out ComponentActivity>) {
        // Custom Tabs and other browsers can return from a different Android task.
        // Reuse the app's existing screen and its product context when present.
        startActivity(Intent(this, activity).addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }
}
