package store.spacecallapp.app

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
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
            val host = startActivitySync(Intent(targetContext, AndroidAccountActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as AndroidAccountActivity
            activity = host
            val received = AtomicReference<NativeAddressDraft?>(null)
            val successfulSaves = AtomicInteger(0)
            runOnMainSync {
                host.setContent {
                    SpaceCallTheme(arabic = false, dark = false) {
                        NativeAddressWizard(ar = false, onDismiss = {},
                            save = { _, draft -> received.set(draft) },
                            onSaved = { successfulSaves.incrementAndGet() },
                            onInvalidSession = { error("Unexpected session operation") })
                    }
                }
            }

            stage = "location validation"
            find("Confirm delivery location")
            check(!actionTarget(find("Confirm location"), AccessibilityNodeInfo.ACTION_CLICK).isEnabled)
            click("Enter coordinates manually")
            edit("Latitude", "33.89")
            edit("Longitude", "35.50")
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
        } finally {
            activity?.let { host -> runOnMainSync { host.finish() } }
            finish(status, result)
        }
    }

    private fun nodes(): List<AccessibilityNodeInfo> {
        val root = uiAutomation.rootInActiveWindow ?: return emptyList()
        val result = ArrayList<AccessibilityNodeInfo>()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.packageName == targetContext.packageName && node.isVisibleToUser) result.add(node)
            repeat(node.childCount) { idx -> node.getChild(idx)?.let(queue::add) }
        }
        return result
    }

    private fun find(label: String, type: String? = null): AccessibilityNodeInfo {
        val end = SystemClock.elapsedRealtime() + 8_000
        while (SystemClock.elapsedRealtime() < end) {
            val current = nodes()
            val node = current.firstOrNull { n ->
                (type == null || n.className?.toString() == type) &&
                    (n.text?.toString() == label || n.contentDescription?.toString() == label)
            }
            if (node != null) return node
            current.firstOrNull { it.isScrollable }?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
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
        val target = find(label, "android.widget.EditText")
        check(target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
        }))
        waitForIdleSync()
    }
}
