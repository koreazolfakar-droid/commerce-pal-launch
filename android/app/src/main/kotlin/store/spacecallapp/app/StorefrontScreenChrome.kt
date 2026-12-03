package store.spacecallapp.app

import android.content.Intent
import android.content.SharedPreferences
import android.content.res.Configuration
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.core.content.edit
import androidx.core.net.toUri

internal class StorefrontScreenLinks(private val activity: ComponentActivity, private val prefs: SharedPreferences) {
    fun home() = start(ComposeStoreHomeActivity::class.java, existing = true)
    fun account() = start(AndroidAccountActivity::class.java)
    fun cart() = start(AndroidCartActivity::class.java, existing = true)
    fun checkout() = activity.startActivity(
        Intent(activity, AndroidCartActivity::class.java).putExtra("openCheckout", true),
    )
    fun orders() = start(AndroidOrdersActivity::class.java, existing = true)
    fun location() = activity.startActivity(
        Intent(activity, AndroidAccountActivity::class.java).putExtra("showAddresses", true),
    )

    fun shop() = browse("shop")
    fun shopShelf(sort: String) = activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
        .putExtra("nativeMode", "shop").putExtra("nativeSort", sort))
    fun refresh() = activity.recreate()
    fun syncAppearance(ar: Boolean, dark: Boolean) {
        val configuration = activity.resources.configuration
        val latestArabic = prefs.getBoolean("arabic", configuration.locales[0].language == "ar")
        val systemDark = (configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val latestDark = prefs.getString("theme", null)?.let { it == "dark" } ?: systemDark
        if (latestArabic != ar || latestDark != dark) activity.recreate()
    }
    fun signOut() = activity.startActivity(
        Intent(activity, AndroidAccountActivity::class.java).putExtra("confirmSignOut", true),
    )
    fun search() = browse("search")
    fun category(id: String, label: String) = filtered("cmsCategory", id, label)
    fun brand(id: String, label: String) = filtered("cmsBrand", id, label)
    private fun filtered(mode: String, id: String, label: String) {
        if (!NativeCatalog.validCategoryId(id)) return
        activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
            .putExtra("nativeMode", mode).putExtra("nativeQuery", id).putExtra("nativeCaption", label))
    }
    fun directory(type: Directory) = activity.startActivity(
        Intent(activity, StoreDirectoryActivity::class.java).putExtra("directory", type.path),
    )
    fun wishlist() = start(AndroidWishlistActivity::class.java, existing = true)
    fun info(path: String) = web(path)
    fun theme(dark: Boolean) {
        prefs.edit { putString("theme", if (dark) "light" else "dark") }
        activity.recreate()
    }

    fun language(ar: Boolean) {
        prefs.edit { putBoolean("arabic", !ar) }
        activity.recreate()
    }

    private fun web(path: String) = activity.startActivity(Intent(activity, SpaceCallLauncherActivity::class.java)
        .setAction(Intent.ACTION_VIEW).setData(("https://www.spacecallapp.store" + path).toUri()))

    private fun browse(mode: String) = activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
        .putExtra("nativeMode", mode))

    private fun start(target: Class<*>, existing: Boolean = false) {
        if (activity.javaClass == target) return
        val intent = Intent(activity, target)
        if (existing) intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        activity.startActivity(intent)
    }
}

@Composable
internal fun StorefrontScreenChrome(
    ar: Boolean, dark: Boolean, links: StorefrontScreenLinks, tab: Int?, cartCount: Int,
    showSearch: Boolean = true, onCart: () -> Unit = links::cart,
    onSearch: () -> Unit = links::search, onBrowse: () -> Unit = links::shop,
    content: @Composable (PaddingValues) -> Unit,
) {
    StorefrontMenu(ar, dark, links, onShop = onBrowse) { openMenu ->
        Scaffold(containerColor = MaterialTheme.colorScheme.background, contentWindowInsets = WindowInsets(0, 0, 0, 0),
            topBar = {
                StoreHeader(brand = "Space Call", arabic = ar, dark = dark, onTheme = { links.theme(dark) },
                    onAccount = links::account, onSearch = onSearch, onMenu = openMenu, onLocation = links::location,
                    showSearch = showSearch, onHome = links::home)
            },
            bottomBar = {
                StoreBottomNav(ar, cartCount, links::home, onSearch, onCart, links::orders, selectedTab = tab)
            },
            content = content)
    }
}
