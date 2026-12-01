package store.spacecallapp.business

import android.app.Activity
import android.content.ComponentName
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.browser.customtabs.CustomTabsCallback
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsService
import androidx.browser.customtabs.CustomTabsServiceConnection
import androidx.browser.customtabs.CustomTabsSession
import androidx.browser.trusted.TrustedWebActivityIntentBuilder

/** Launch only the shared, protected Messages surface as a verified full-screen TWA. */
class BusinessLauncherActivity : Activity() {
    private val origin = Uri.parse("https://www.spacecallapp.store")
    private val messages = Uri.parse("https://www.spacecallapp.store/dashboard/business-chat")
    private val handler = Handler(Looper.getMainLooper())
    private var connection: CustomTabsServiceConnection? = null
    private var session: CustomTabsSession? = null
    private var bound = false
    private var active = false
    private lateinit var status: TextView
    private lateinit var retry: Button
    private val timeout = Runnable { fail("App verification timed out. Check the browser and signed release.") }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        status = TextView(this).apply { textSize = 18f; gravity = Gravity.CENTER }
        retry = Button(this).apply { text = "Retry"; setOnClickListener { connect() } }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
            setPadding(32, 32, 32, 32)
            addView(TextView(this@BusinessLauncherActivity).apply { text = "Space Call Business"; textSize = 24f; gravity = Gravity.CENTER })
            addView(status); addView(retry)
        })
        connect()
    }

    private fun connect() {
        release()
        active = true
        retry.isEnabled = false
        status.text = "Opening secure messages…"
        val browser = CustomTabsClient.getPackageName(this, null)
        if (browser == null) { fail("A compatible browser is required."); return }
        val candidate = object : CustomTabsServiceConnection() {
            override fun onCustomTabsServiceConnected(name: ComponentName, client: CustomTabsClient) {
                if (!active || connection !== this) return
                val owner = this
                try {
                    if (!client.warmup(0L)) { fail("Browser verification unavailable."); return }
                    val callback = object : CustomTabsCallback() {
                        override fun onRelationshipValidationResult(relation: Int, requestedOrigin: Uri, result: Boolean, extras: Bundle?) {
                            if (!active || connection !== owner) return
                            if (relation != CustomTabsService.RELATION_HANDLE_ALL_URLS || requestedOrigin != origin) return
                            if (!result) { fail("App signing is not verified for Space Call."); return }
                            val verified = session ?: return
                            try {
                                active = false
                                handler.removeCallbacks(timeout)
                                TrustedWebActivityIntentBuilder(messages).build(verified).launchTrustedWebActivity(this@BusinessLauncherActivity)
                                finish()
                            } catch (_: Exception) { fail("Could not open verified messages.") }
                        }
                    }
                    val current = client.newSession(callback)
                    session = current
                    if (current == null || !current.validateRelationship(CustomTabsService.RELATION_HANDLE_ALL_URLS, origin, null)) {
                        fail("Browser could not verify app signing.")
                    }
                } catch (_: Exception) { fail("Unable to establish a verified browser session.") }
            }
            override fun onServiceDisconnected(name: ComponentName) {
                if (active && connection === this) fail("Browser connection interrupted.")
            }
        }
        connection = candidate
        try {
            bound = CustomTabsClient.bindCustomTabsService(this, browser, candidate)
            if (!bound) fail("Could not connect to the browser.")
            else handler.postDelayed(timeout, 15000)
        } catch (_: Exception) { fail("Browser connection unavailable.") }
    }
    private fun fail(message: String) { release(); status.text = message; retry.isEnabled = true }
    private fun release() {
        active = false
        handler.removeCallbacks(timeout)
        if (bound) connection?.let { unbindService(it) }
        bound = false; connection = null; session = null
    }
    override fun onDestroy() { release(); super.onDestroy() }
}
