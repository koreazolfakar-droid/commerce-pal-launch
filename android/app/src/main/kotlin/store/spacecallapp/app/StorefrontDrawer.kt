package store.spacecallapp.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle

internal data class DrawerLink(val label: String, val icon: Int, val open: () -> Unit)

@Composable
internal fun StorefrontDrawer(brand: String, ar: Boolean, dark: Boolean, onDismiss: () -> Unit,
    onHome: () -> Unit, onAccount: () -> Unit, onOrders: () -> Unit, onLocation: () -> Unit,
    onWishlist: () -> Unit, onBrowse: () -> Unit, onDeals: () -> Unit, onSupport: () -> Unit,
    onTheme: () -> Unit, onLocale: () -> Unit, onChat: (() -> Unit)?,
    onDirectory: (Directory) -> Unit, categories: List<DrawerLink>, brands: List<DrawerLink>,
    onRefresh: (() -> Unit)? = null, onSettings: (() -> Unit)? = null) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    fun go(action: () -> Unit) { onDismiss(); action() }
    val colors = MaterialTheme.colorScheme
    val session by AppCustomerSession.state.collectAsStateWithLifecycle()
    val signedIn = session?.accessToken() != null
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false,
        dismissOnClickOutside = false, dismissOnBackPress = true, decorFitsSystemWindows = false)) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.38f))
                .clickable(role = Role.Button, onClickLabel = l("Close menu", "سكّر القائمة"), onClick = onDismiss))
            Surface(Modifier.align(Alignment.CenterStart).fillMaxHeight()
                .width(minOf(maxWidth * 0.88f, 368.dp)).semantics { paneTitle = l("Menu", "القائمة") },
                color = colors.background, shadowElevation = 2.dp) {
                Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
                    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(start = 14.dp, end = 4.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f).clickable(role = Role.Button, onClick = { go(onHome) }),
                            horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Image(painterResource(R.drawable.storefront_web_logo), null, Modifier.size(width = 42.dp, height = 36.dp))
                            Column {
                                Text(brand, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(l("Tech for a brighter you", "تقنية أقرب إليك"), fontSize = 10.sp, color = colors.onSurfaceVariant)
                            }
                        }
                        onRefresh?.let {
                            TextButton(onClick = { go(it) }) { Text(l("Refresh", "تحديث"), fontSize = 11.sp) }
                        }
                        IconButton(onClick = onDismiss) {
                            Text("×", fontSize = 25.sp, modifier = Modifier.semantics {
                                contentDescription = l("Close menu", "سكّر القائمة")
                            })
                        }
                    }
                    HorizontalDivider(color = colors.outlineVariant)
                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Surface(onClick = { go(onAccount) }, shape = RoundedCornerShape(16.dp),
                                color = colors.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
                                Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(11.dp),
                                    verticalAlignment = Alignment.CenterVertically) {
                                    Surface(shape = CircleShape, color = colors.primary.copy(alpha = .10f)) {
                                        Box(Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                                            Icon(painterResource(R.drawable.ic_store_user), null, tint = colors.primary,
                                                modifier = Modifier.size(22.dp))
                                        }
                                    }
                                    Column(Modifier.weight(1f)) {
                                        Text(if (signedIn) l("Your account", "حسابك") else l("Sign in", "تسجيل الدخول"),
                                            fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                        Text(if (signedIn) l("View profile", "عرض الحساب")
                                            else l("Save addresses and follow your orders", "احفظ عناوينك وتابع طلباتك بسهولة"),
                                            fontSize = 10.sp, color = colors.onSurfaceVariant)
                                    }
                                    Icon(painterResource(R.drawable.ic_store_chevron), null, Modifier.size(16.dp))
                                }
                            }
                            DrawerGroup(l("Account", "الحساب"), listOf(
                                DrawerLink(l("Profile", "الملف الشخصي"), R.drawable.ic_store_user, onAccount),
                                DrawerLink(l("My orders", "طلباتي"), R.drawable.ic_store_orders, onOrders),
                                DrawerLink(l("Wishlist", "المفضّلة"), R.drawable.ic_store_warranty, onWishlist),
                                DrawerLink(l("Saved addresses", "العناوين المحفوظة"), R.drawable.ic_store_pin, onLocation),
                            ), ::go)
                            DrawerGroup(l("Shop", "المتجر"), listOf(
                                DrawerLink(l("All products", "كل المنتجات"), R.drawable.ic_store_bag, onBrowse),
                                DrawerLink(l("Collections", "المجموعات"), R.drawable.ic_store_bag) { onDirectory(Directory.Collections) },
                                DrawerLink(l("Deals", "العروض"), R.drawable.ic_store_bolt, onDeals),
                            ), ::go)
                            DrawerGroup(l("Categories", "التصنيفات"), categories.take(5) + DrawerLink(
                                l("Browse all categories", "عرض كل التصنيفات"), R.drawable.ic_store_bag) { onDirectory(Directory.Categories) },
                                ::go)
                            DrawerGroup(l("Brands", "العلامات التجارية"), brands.take(5) + DrawerLink(
                                l("Browse all brands", "عرض كل العلامات التجارية"), R.drawable.ic_store_warranty) { onDirectory(Directory.Brands) },
                                ::go)
                            DrawerGroup(l("Support", "الدعم"), listOfNotNull(
                                onChat?.let { DrawerLink(l("Customer support chat", "محادثة دعم العملاء"), R.drawable.ic_store_user, it) },
                                DrawerLink(l("Help & Support", "المساعدة والدعم"), R.drawable.ic_store_receipt, onSupport),
                            ), ::go)
                        }
                    }
                    DrawerPreferences(ar, dark, onTheme = { go(onTheme) }, onLocale = { go(onLocale) })
                    onSettings?.let {
                        Surface(onClick = { go(it) }, color = colors.surfaceVariant,
                            shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()
                                .padding(start = 12.dp, end = 12.dp, bottom = 10.dp)) {
                            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 12.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Icon(painterResource(R.drawable.ic_store_settings), null, Modifier.size(19.dp), tint = colors.primary)
                                Text(l("Settings", "الإعدادات"), Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                                Icon(painterResource(R.drawable.ic_store_chevron), null, Modifier.size(15.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DrawerGroup(title: String, items: List<DrawerLink>, go: (() -> Unit) -> Unit) {
    val colors = MaterialTheme.colorScheme
    HorizontalDivider(color = colors.outlineVariant.copy(alpha = .65f))
    Text(title, Modifier.padding(start = 8.dp).semantics { heading() },
        fontSize = 12.sp, fontWeight = FontWeight.Bold)
    Column {
        items.forEach { link ->
            Row(Modifier.fillMaxWidth().heightIn(min = 42.dp)
                .clickable(role = Role.Button, onClick = { go(link.open) }).padding(horizontal = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(painterResource(link.icon), null, Modifier.size(16.dp), tint = colors.onSurfaceVariant)
                Text(link.label, Modifier.weight(1f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                Icon(painterResource(R.drawable.ic_store_chevron), null, Modifier.size(14.dp), tint = colors.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun DrawerPreferences(ar: Boolean, dark: Boolean, onTheme: () -> Unit, onLocale: () -> Unit) {
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(if (ar) "التفضيلات" else "Preferences", Modifier.weight(1f).semantics { heading() },
            fontSize = 12.sp, fontWeight = FontWeight.Bold)
        IconButton(onClick = onTheme) {
            Icon(painterResource(if (dark) R.drawable.ic_store_moon else R.drawable.ic_store_sun),
                if (dark) { if (ar) "الوضع الفاتح" else "Light mode" }
                else { if (ar) "الوضع الداكن" else "Dark mode" }, Modifier.size(18.dp))
        }
        OutlinedButton(onClick = onLocale, contentPadding = PaddingValues(horizontal = 13.dp)) {
            Text(if (ar) "EN" else "ع", modifier = Modifier.semantics {
                contentDescription = if (ar) "English" else "العربية"
            }, fontSize = 12.sp)
        }
    }
}
