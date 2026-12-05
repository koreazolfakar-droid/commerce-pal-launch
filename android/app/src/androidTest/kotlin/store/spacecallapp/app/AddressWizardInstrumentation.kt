package store.spacecallapp.app

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.app.Instrumentation
import android.app.KeyguardManager
import android.content.Intent
import android.os.Bundle
import android.os.PowerManager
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
                flags = flags or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS or
                    AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS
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

            stage = "wake and dialog readiness"
            waitForIdleSync()
            val keyguard = checkNotNull(host.getSystemService(KeyguardManager::class.java))
            val power = checkNotNull(host.getSystemService(PowerManager::class.java))
            check(power.isInteractive && !keyguard.isKeyguardLocked)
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
            edit("address_latitude", "33.89")
            stage = "edit longitude"
            edit("address_longitude", "35.50")
            stage = "confirm valid coordinates"
            click("Confirm location")

            stage = "apartment and conditional fields"
            find("Choose your address type")
            click("Apartment")
            find("Complete your address details")
            find("Floor")
            stage = "house and back navigation"
            click("Change")
            find("Choose your address type")
            click("House/Villa")
            find("Complete your address details")
            check(nodes().none { it.text?.toString() == "Floor" || it.contentDescription?.toString() == "Floor" })
            click("Previous")
            click("Previous")
            find("Delivery coordinates set")
            click("Confirm location")
            stage = "other address details"
            click("Other")
            find("Complete your address details")
            check(received.get() == null)
            val unfilled = actionTarget(find("Save address"), AccessibilityNodeInfo.ACTION_CLICK)
            check(!unfilled.isEnabled || !unfilled.isClickable)
            stage = "enter address nickname"
            edit("address_nickname", "Fixture", verify = true)
            stage = "enter address street"
            edit("address_street", "Fixture street", verify = true)
            stage = "enter address phone"
            edit("address_phone", "70123456", verify = true)
            stage = "wait for enabled save"
            val saveAction = awaitNode { node ->
                matches(node, "Save address") && actionTarget(node, AccessibilityNodeInfo.ACTION_CLICK)
                    .let { it.isEnabled && it.isClickable && it.packageName?.toString() == targetContext.packageName }
            }
            stage = "tap save"
            check(actionTarget(saveAction, AccessibilityNodeInfo.ACTION_CLICK)
                .performAction(AccessibilityNodeInfo.ACTION_CLICK))
            stage = "wait for isolated callback"
            val end = SystemClock.elapsedRealtime() + 5_000
            while (successfulSaves.get() == 0 && SystemClock.elapsedRealtime() < end) SystemClock.sleep(75)
            val saved = checkNotNull(received.get())
            stage = "verify isolated callback values"
            check(saved.type == "other" && saved.point == DeliveryPoint(33.89, 35.5) && saved.valid())
            check(saved.nickname == "Fixture" && saved.street == "Fixture street" && saved.phone == "70123456")
            check(successfulSaves.get() == 1 && AppCustomerSession.state.value == null)
            status = Activity.RESULT_OK
            result.putString("address_wizard", "PASS: location, type, back, details and explicit isolated save")
        } catch (t: Throwable) {
            result.putString("address_wizard", "FAIL: $stage (${t.javaClass.simpleName})")
            runCatching {
                val host = activity
                val keyguard = targetContext.getSystemService(KeyguardManager::class.java)
                val power = targetContext.getSystemService(PowerManager::class.java)
                result.putString("address_wizard_device", "interactive=${power?.isInteractive},locked=${keyguard?.isKeyguardLocked}")
                if (host != null) runOnMainSync {
                    result.putString("address_wizard_host",
                        "hasFocus=${host.hasWindowFocus()},attached=${host.window.decorView.isAttachedToWindow},finishing=${host.isFinishing}")
                }
                // Boolean ownership and window types only: no titles, account text or form values.
                result.putString("address_wizard_windows", uiAutomation.windows.joinToString(";") { window ->
                    val root = window.root
                    "type=${window.type},active=${window.isActive},focused=${window.isFocused}," +
                        "root=${root != null},owned=${root?.packageName?.toString() == targetContext.packageName}"
                })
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
        val applicationRoots = uiAutomation.windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
            .mapNotNull { it.root }
        val roots = (applicationRoots + listOfNotNull(uiAutomation.rootInActiveWindow)).distinct()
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

    private fun find(label: String): AccessibilityNodeInfo =
        awaitNode { matches(it, label) }

    private fun awaitNode(scroll: Boolean = true, predicate: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo {
        val end = SystemClock.elapsedRealtime() + 8_000
        var attempts = 0
        while (SystemClock.elapsedRealtime() < end) {
            val current = nodes()
            current.firstOrNull(predicate)?.let { return it }
            if (scroll && ++attempts % 6 == 0) {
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

    private fun edit(id: String, value: String, verify: Boolean = false) {
        val target = awaitNode {
            it.viewIdResourceName == id && it.isEditable && it.isEnabled &&
                it.actionList.any { action -> action.id == AccessibilityNodeInfo.ACTION_SET_TEXT }
        }
        check(target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
        }))
        waitForIdleSync()
        if (verify) awaitNode(scroll = false) {
            it.viewIdResourceName == id && it.isEditable && it.text?.toString() == value
        }
    }
}
