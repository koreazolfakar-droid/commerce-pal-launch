package store.spacecallapp.app

import android.content.Intent
import android.content.SharedPreferences
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.core.content.edit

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
    fun searchResults(query: String) = activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
        .putExtra("nativeMode", "search").putExtra("nativeQuery", query))
    fun collection(id: String, label: String) {
        if (!NativeCatalog.validCategoryId(id)) return
        activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
            .putExtra("nativeMode", "cmsCollection").putExtra("nativeQuery", id).putExtra("nativeCaption", label))
    }
    fun category(id: String, label: String) {
        if (!NativeCatalog.validCategoryId(id)) return
        activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
            .putExtra("nativeMode", "cmsCategory").putExtra("nativeQuery", id).putExtra("nativeCaption", label))
    }
    fun product(handle: String) {
        if (!NativeProduct.safeHandle(handle)) return
        activity.startActivity(Intent(activity, AndroidProductActivity::class.java)
            .putExtra("productHandle", handle))
    }
    fun brand(id: String, label: String) {
        if (!NativeCatalog.validCategoryId(id)) return
        activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
            .putExtra("nativeMode", "cmsBrand").putExtra("nativeQuery", id).putExtra("nativeCaption", label))
    }
    fun directory(type: Directory) = activity.startActivity(
        Intent(activity, StoreDirectoryActivity::class.java).putExtra("directory", type.path),
    )
    fun wishlist() = start(AndroidWishlistActivity::class.java, existing = true)
    fun deals() = activity.startActivity(Intent(activity, NativeStoreActivity::class.java)
        .putExtra("nativeMode", "shop").putExtra("nativeAvailability", "on-sale"))
    fun settings() = start(StoreSettingsActivity::class.java, existing = true)
    fun support() = info(InfoPage.Help)
    fun info(page: InfoPage) = activity.startActivity(
        Intent(activity, StoreInfoActivity::class.java).putExtra("infoPage", page.path),
    )
    fun chat() = start(AndroidSupportChatActivity::class.java)
    fun theme(dark: Boolean) {
        prefs.edit { putString("theme", if (dark) "light" else "dark") }
        activity.recreate()
    }

    fun language(ar: Boolean) {
        prefs.edit { putBoolean("arabic", !ar) }
        activity.recreate()
    }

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
    onBrowse: () -> Unit = links::shop,
    showChat: Boolean = false, chatLift: Dp = 0.dp,
    showCategoryNav: Boolean = false, activeCategoryId: String = "",
    content: @Composable (PaddingValues) -> Unit,
) {
    var menu by rememberSaveable { mutableStateOf(false) }
    var searchOpen by rememberSaveable { mutableStateOf(false) }
    val onSearch = { searchOpen = true }
    Scaffold(containerColor = MaterialTheme.colorScheme.background, contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            StoreHeader(brand = "Space Call", arabic = ar, dark = dark, onTheme = { links.theme(dark) },
                onAccount = links::account, onSearch = onSearch, onLocale = { links.language(ar) },
                onBrowse = onBrowse, onWishlist = links::wishlist, onDeals = links::deals,
                onSupport = links::support, menuOpen = menu, onMenu = { menu = it }, onLocation = links::location,
                showSearch = showSearch, onHome = links::home,
                onDirectory = links::directory, onChat = links::chat, onOrders = links::orders,
                onSettings = links::settings,
                categoryNav = if (showCategoryNav) {{
                    HeaderCategoryNav(ar, dark, activeCategoryId, onBrowse, links::category)
                }} else null)
        },
        floatingActionButton = {
            if (showChat) SupportChatLauncher(ar, links::chat, Modifier.padding(bottom = chatLift))
        },
        bottomBar = {
            StoreBottomNav(ar, cartCount, links::home, onSearch, onCart, links::orders, selectedTab = tab, prefetchCms = true)
        },
        content = content)
    if (searchOpen) StoreSearchOverlay(ar, links, { searchOpen = false })
}
