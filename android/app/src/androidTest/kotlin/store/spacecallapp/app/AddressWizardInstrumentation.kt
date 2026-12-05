package store.spacecallapp.app

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import androidx.compose.ui.platform.ComposeView
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/** Runs from a separate androidTest APK. No account, credentials or storefront writes are used. */
class AddressWizardInstrumentation : Instrumentation() {
    override fun onCreate(arguments: Bundle?) {
        super.onCreate(arguments)
        start()
    }

    override fun onStart() {
        var activity: AndroidAccountActivity? = null
        var stage = "signed-out setup"
        var status = Activity.RESULT_CANCELED
        val result = Bundle()
        try {
            check(AppCustomerSession.state.value == null)
            uiAutomation.serviceInfo = uiAutomation.serviceInfo.apply {
                flags = flags or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
            }
            val host = startActivitySync(Intent(targetContext, AndroidAccountActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as AndroidAccountActivity
            activity = host
            val received = AtomicReference<NativeAddressDraft?>(null)
            val successfulSaves = AtomicInteger(0)
            runOnMainSync {
                host.setContentView(ComposeView(host).apply {
                    setContent {
                        SpaceCallTheme(arabic = false, dark = false) {
                            NativeAddressWizard(ar = false, onDismiss = {},
                                save = { _, draft -> received.set(draft) },
                                onSaved = { successfulSaves.incrementAndGet() },
                                onInvalidSession = { error("Unexpected session operation") })
                        }
                    }
                })
            }

            stage = "initial location heading"
            find("Confirm delivery location")
            stage = "missing coordinates cannot advance"
            val initialConfirm = actionTarget(find("Confirm location"), AccessibilityNodeInfo.ACTION_CLICK)
            if (initialConfirm.isEnabled) initialConfirm.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            waitForIdleSync()
            find("Confirm delivery location")
            check(nodes().none { matches(it, "Choose your address type") })
            stage = "open manual coordinates"
            click("Enter coordinates manually")
            stage = "edit latitude"
            edit("Latitude", "33.89")
            stage = "edit longitude"
            edit("Longitude", "35.50")
            stage = "confirm valid coordinates"
            click("Confirm location")

            stage = "type and back navigation"
            find("Choose your address type")
            click("Apartment")
            find("Complete your address details")
            find("Floor")
            click("Change")
            find("Choose your address type")
            click("House/Villa")
            find("Complete your address details")
            check(nodes().none { it.text?.toString() == "Floor" || it.contentDescription?.toString() == "Floor" })
            click("Previous")
            click("Previous")
            find("Delivery coordinates set")
            click("Confirm location")
            click("Other")

            stage = "explicit save into test-only callback"
            check(received.get() == null)
            edit("Address nickname", "Fixture")
            edit("Area / street", "Fixture street")
            edit("Phone number", "70123456")
            click("Save address")
            val end = SystemClock.elapsedRealtime() + 5_000
            while (successfulSaves.get() == 0 && SystemClock.elapsedRealtime() < end) SystemClock.sleep(75)
            val saved = checkNotNull(received.get())
            check(saved.type == "other" && saved.point == DeliveryPoint(33.89, 35.5) && saved.valid())
            check(successfulSaves.get() == 1 && AppCustomerSession.state.value == null)
            status = Activity.RESULT_OK
            result.putString("address_wizard", "PASS: location, type, back, details and explicit isolated save")
        } catch (t: Throwable) {
            result.putString("address_wizard", "FAIL: $stage (${t.javaClass.simpleName})")
            runCatching {
                val appNodes = nodes()
                // Keep the evidence structural: never print form values or any account text.
                val summary = appNodes.groupingBy { it.className?.toString()?.substringAfterLast('.') ?: "unknown" }
                    .eachCount().entries.sortedBy { it.key }.joinToString(",") { "${it.key}:${it.value}" }
                result.putString("address_wizard_nodes", summary)
                result.putString("address_wizard_visible_controls", listOf("Confirm delivery location",
                    "Confirm location", "Enter coordinates manually", "Latitude", "Longitude",
                    "Choose your address type", "Complete your address details", "Save address")
                    .filter { label -> appNodes.any { matches(it, label) } }.joinToString(","))
            }
        } finally {
            activity?.let { host -> runOnMainSync { host.finish() } }
            finish(status, result)
        }
    }

    private fun nodes(): List<AccessibilityNodeInfo> {
        // A dialog or the IME may own focus. Use all application windows belonging to this app.
        val roots = uiAutomation.windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
            .mapNotNull { it.root }.ifEmpty { listOfNotNull(uiAutomation.rootInActiveWindow) }
        val result = ArrayList<AccessibilityNodeInfo>()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.addAll(roots)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.packageName?.toString() == targetContext.packageName && node.isVisibleToUser) result.add(node)
            repeat(node.childCount) { idx -> node.getChild(idx)?.let(queue::add) }
        }
        return result
    }

    private fun matches(node: AccessibilityNodeInfo, label: String) =
        node.text?.toString() == label || node.contentDescription?.toString() == label

    private fun find(label: String, predicate: (AccessibilityNodeInfo) -> Boolean = { true }): AccessibilityNodeInfo {
        val end = SystemClock.elapsedRealtime() + 8_000
        var attempts = 0
        while (SystemClock.elapsedRealtime() < end) {
            val current = nodes()
            current.firstOrNull { matches(it, label) && predicate(it) }?.let { return it }
            if (++attempts % 6 == 0) {
                current.firstOrNull { it.isScrollable }?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            }
            SystemClock.sleep(160)
        }
        error("Visible test control missing")
    }

    private fun actionTarget(node: AccessibilityNodeInfo, action: Int): AccessibilityNodeInfo {
        var current: AccessibilityNodeInfo? = node
        while (current != null) {
            if (current.actionList.any { it.id == action } || action == AccessibilityNodeInfo.ACTION_CLICK && current.isClickable)
                return current
            current = current.parent
        }
        return node
    }

    private fun click(label: String) {
        val target = actionTarget(find(label), AccessibilityNodeInfo.ACTION_CLICK)
        check(target.isEnabled && target.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        waitForIdleSync()
    }

    private fun edit(label: String, value: String) {
        val target = find(label) {
            it.isEnabled && it.actionList.any { action -> action.id == AccessibilityNodeInfo.ACTION_SET_TEXT }
        }
        check(target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
        }))
        waitForIdleSync()
    }
}
