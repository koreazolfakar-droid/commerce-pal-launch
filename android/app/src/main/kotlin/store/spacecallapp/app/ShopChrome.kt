package store.spacecallapp.app

import android.content.Context
import android.view.View
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.LifecycleResumeEffect

/** Shares the customer storefront frame without changing how the native list loads or paginates. */
internal object ShopChrome {
    @JvmStatic
    fun mount(activity: ComponentActivity, nativeContent: View, ar: Boolean, dark: Boolean,
        searching: Boolean, showCategoryNav: Boolean, activeCategoryId: String,
        openSearch: Runnable, browseAll: Runnable) {
        activity.enableEdgeToEdge()
        val prefs = activity.getSharedPreferences("space-call-language", Context.MODE_PRIVATE)
        val links = StorefrontScreenLinks(activity, prefs)
        val cart = NativeCartStore(activity)
        activity.setContent {
            var cartCount by remember { mutableIntStateOf(cart.read().sumOf(CartLine::quantity)) }
            LifecycleResumeEffect(cart) {
                cartCount = cart.read().sumOf(CartLine::quantity)
                onPauseOrDispose { }
            }
            SideEffect {
                WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    StorefrontScreenChrome(ar, dark, links, if (searching) 1 else null, cartCount,
                        showSearch = !searching, showChat = !searching,
                        showCategoryNav = showCategoryNav, activeCategoryId = activeCategoryId, onSearch = { openSearch.run() },
                        onBrowse = { browseAll.run() }) { insets ->
                        key(nativeContent) {
                            AndroidView(factory = { nativeContent }, modifier = Modifier.fillMaxSize()
                                .padding(insets).imePadding())
                        }
                    }
                }
            }
        }
    }
}
