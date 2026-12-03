package store.spacecallapp.app

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope

@Composable
internal fun StorefrontMenu(
    ar: Boolean, dark: Boolean, links: StorefrontScreenLinks, onHome: () -> Unit = links::home,
    onShop: () -> Unit = links::shop, onTheme: () -> Unit = { links.theme(dark) },
    onLanguage: () -> Unit = { links.language(ar) }, onRefresh: () -> Unit = links::refresh,
    content: @Composable (openMenu: () -> Unit) -> Unit,
) {
    LifecycleResumeEffect(links, ar, dark) {
        links.syncAppearance(ar, dark)
        onPauseOrDispose { }
    }
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val menuVisible = drawer.isOpen || drawer.targetValue == DrawerValue.Open
    val account by AppCustomerSession.state.collectAsStateWithLifecycle()
    val customer = account?.takeIf { it.accessToken() != null }
    val catalog by produceState(MenuCatalog(), menuVisible) {
        if (menuVisible) value = loadMenuCatalog()
    }
    fun l(en: String, arabic: String) = if (ar) arabic else en
    fun dismiss() { scope.launch { drawer.close() } }
    fun follow(action: () -> Unit): () -> Unit = {
        scope.launch {
            drawer.close()
            action()
        }
    }
    val colors = MaterialTheme.colorScheme
    BackHandler(menuVisible, ::dismiss)
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val sheetWidth = (maxWidth * .88f).coerceAtMost(368.dp)
        ModalNavigationDrawer(drawerState = drawer, gesturesEnabled = menuVisible,
            scrimColor = androidx.compose.ui.graphics.Color.Black.copy(alpha = .8f),
            drawerContent = {
                ModalDrawerSheet(drawerState = drawer, modifier = Modifier.width(sheetWidth),
                    drawerShape = RoundedCornerShape(0.dp), drawerContainerColor = colors.background,
                    drawerTonalElevation = 0.dp) {
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 12.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            Row(Modifier.weight(1f).clickable(role = Role.Button, onClick = follow(onHome)),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Image(painterResource(R.drawable.storefront_web_logo), null, Modifier.size(48.dp, 40.dp))
                                Column {
                                    Text(catalog.storeName, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                                    Text(l("Tech for a brighter you", "تقنية أقرب إليك"), fontSize = 10.sp,
                                        color = colors.onSurfaceVariant, maxLines = 1)
                                }
                            }
                            IconButton(onClick = follow(onRefresh), modifier = Modifier.size(40.dp)) {
                                Icon(painterResource(R.drawable.ic_store_refresh), l("Refresh page", "تحديث الصفحة"), Modifier.size(16.dp))
                            }
                            IconButton(onClick = ::dismiss, modifier = Modifier.size(40.dp)) {
                                Icon(painterResource(R.drawable.ic_store_close), l("Close menu", "أغلق القائمة"), Modifier.size(16.dp))
                            }
                        }
                        HorizontalDivider(color = colors.outline.copy(alpha = .45f))
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            val cardShape = RoundedCornerShape(16.dp)
                            Row(Modifier.fillMaxWidth().clip(cardShape).background(colors.surfaceVariant.copy(alpha = .6f))
                                .clickable(role = Role.Button, onClick = follow(links::account)).padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Box(Modifier.size(44.dp).background(colors.primary.copy(alpha = .10f), CircleShape),
                                    contentAlignment = Alignment.Center) {
                                    Icon(painterResource(R.drawable.ic_store_user), null, Modifier.size(24.dp), tint = colors.primary)
                                }
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(customer?.displayIdentity?.ifBlank { l("My Account", "حسابي") }
                                        ?: l("Sign in or create account", "تسجيل الدخول أو إنشاء حساب"),
                                        fontSize = 14.sp, fontWeight = FontWeight.Bold, overflow = TextOverflow.Ellipsis, maxLines = 2)
                                    Text(if (customer == null) l("Save addresses and follow your orders", "احفظ عناوينك وتابع طلباتك بسهولة")
                                        else l("View profile", "عرض الملف الشخصي"), color = colors.onSurfaceVariant, fontSize = 10.sp)
                                }
                                MenuChevron(16)
                            }

                            MenuSection(l("My Account", "حسابي"), divider = false) {
                                MenuRow(l("My Profile", "ملفي الشخصي"), R.drawable.ic_store_user, follow(links::account))
                                MenuRow(l("My Orders", "طلباتي"), R.drawable.ic_store_orders, follow(links::orders))
                                MenuRow(l("Wishlist", "المفضلة"), R.drawable.ic_store_heart, follow(links::wishlist))
                            }
                            MenuSection(l("Shop", "التسوق")) {
                                MenuRow(l("All Products", "كل المنتجات"), R.drawable.ic_store_bag, follow(onShop))
                                MenuRow(l("New Arrivals", "وصل حديثًا"), R.drawable.ic_store_sparkles,
                                    follow { links.shopShelf("newest") })
                                MenuRow(l("Best Sellers", "الأكثر مبيعًا"), R.drawable.ic_store_bolt,
                                    follow { links.shopShelf("featured") })
                                MenuRow(l("Offers", "العروض"), R.drawable.ic_store_tags, follow { links.shopShelf("discount") })
                            }
                            MenuSection(l("Categories", "التصنيفات"), l("See all", "عرض الكل"),
                                follow { links.directory(Directory.Categories) }) {
                                catalog.categories.take(5).forEach { item ->
                                    MenuRow(item.title(ar), R.drawable.ic_store_orders,
                                        follow { links.category(item.id, item.title(ar)) })
                                }
                                if (catalog.categories.isEmpty()) {
                                    MenuRow(l("Browse products", "تصفّح المنتجات"), R.drawable.ic_store_bag, follow(onShop))
                                }
                            }
                            MenuSection(l("Brands", "العلامات التجارية"), l("See all", "عرض الكل"),
                                follow { links.directory(Directory.Brands) }) {
                                if (catalog.brands.isEmpty()) {
                                    MenuRow(l("Brands", "العلامات التجارية"), R.drawable.ic_store_tags,
                                        follow { links.directory(Directory.Brands) })
                                } else {
                                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        catalog.brands.take(5).forEach { item ->
                                            val shape = RoundedCornerShape(12.dp)
                                            Row(Modifier.heightIn(min = 36.dp).clip(shape).border(1.dp, colors.outline, shape)
                                                .clickable(role = Role.Button, onClick = follow { links.brand(item.id, item.title(ar)) })
                                                .padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                Icon(painterResource(R.drawable.ic_store_tags), null, Modifier.size(14.dp),
                                                    tint = colors.onSurfaceVariant)
                                                Text(item.title(ar), fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                                            }
                                        }
                                    }
                                }
                            }
                            MenuSection(l("Support", "الدعم")) {
                                MenuRow(l("Help Center", "مركز المساعدة"), R.drawable.ic_store_help, follow { links.info("/help") })
                                MenuRow(l("Contact Us", "تواصل معنا"), R.drawable.ic_store_mail, follow { links.info("/contact") })
                                MenuRow(l("Delivery", "التوصيل"), R.drawable.ic_store_bike, follow { links.info("/shipping") })
                                MenuRow(l("Returns", "الإرجاع والاستبدال"), R.drawable.ic_store_returns, follow { links.info("/returns") })
                            }
                            MenuSection(l("Preferences", "التفضيلات")) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                                    IconButton(onClick = follow(onTheme)) {
                                        Icon(painterResource(if (dark) R.drawable.ic_store_sun else R.drawable.ic_store_moon),
                                            if (dark) l("Light mode", "الوضع الفاتح") else l("Dark mode", "الوضع الداكن"))
                                    }
                                    TextButton(onClick = follow(onLanguage)) { Text(l("العربية", "English")) }
                                }
                                if (customer != null) {
                                    MenuRow(l("Sign out", "تسجيل الخروج"), R.drawable.ic_store_exit, follow(links::signOut))
                                }
                            }
                        }
                    }
                }
            }) {
            content { scope.launch { drawer.open() } }
        }
    }
}

@Composable
private fun MenuSection(title: String, action: String? = null, onAction: () -> Unit = {},
    divider: Boolean = true, content: @Composable () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        if (divider) HorizontalDivider(Modifier.padding(bottom = 8.dp), color = colors.outline.copy(alpha = .45f))
        Row(Modifier.fillMaxWidth().heightIn(min = 28.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(title, Modifier.weight(1f), color = colors.onSurfaceVariant, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            if (action != null) Text(action, Modifier.clickable(role = Role.Button, onClick = onAction).padding(6.dp),
                color = colors.primary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
        }
        content()
    }
}

@Composable
private fun MenuRow(label: String, @DrawableRes icon: Int, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp))
        .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(painterResource(icon), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(label, Modifier.weight(1f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
            maxLines = 2, overflow = TextOverflow.Ellipsis)
        MenuChevron(14)
    }
}

@Composable
private fun MenuChevron(size: Int) {
    Icon(painterResource(R.drawable.ic_store_chevron), null,
        Modifier.size(size.dp),
        tint = MaterialTheme.colorScheme.onSurfaceVariant)
}

internal data class MenuCatalog(
    val storeName: String = "Space Call",
    val categories: List<HomeCategory> = emptyList(),
    val brands: List<HomeCategory> = emptyList(),
)

internal suspend fun loadMenuCatalog(): MenuCatalog = supervisorScope {
    val repository = PublicHomeRepository()
    val chrome = async { repository.chrome() }
    val categories = async { repository.categories().orEmpty() }
    val data = chrome.await()
    MenuCatalog(data.storeName, categories.await(), data.brands)
}
