package store.spacecallapp.app

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
internal fun StoreHeader(brand: String, arabic: Boolean, dark: Boolean, onTheme: () -> Unit,
    onAccount: () -> Unit, onSearch: () -> Unit, onLocale: () -> Unit, onBrowse: () -> Unit,
    onWishlist: () -> Unit, onCompare: () -> Unit, onSupport: () -> Unit,
    menuOpen: Boolean, onMenu: (Boolean) -> Unit) {
    fun l(en: String, ar: String) = if (arabic) ar else en
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().background(colors.background).statusBarsPadding()) {
        Box(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 16.dp)) {
            Box(Modifier.align(Alignment.CenterStart)) {
                IconButton(onClick = { onMenu(true) }) {
                    Icon(painterResource(R.drawable.ic_store_menu), l("Open menu", "افتح القائمة"),
                        tint = colors.onBackground, modifier = Modifier.size(22.dp))
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { onMenu(false) }) {
                    listOf(l("Shop", "المتجر") to onBrowse, l("Wishlist", "المفضّلة") to onWishlist,
                        l("Compare", "قارن المنتجات") to onCompare, l("Help & support", "المساعدة والدعم") to onSupport,
                        l("العربية", "English") to onLocale).forEach { (label, action) ->
                        DropdownMenuItem(text = { Text(label) }, onClick = { onMenu(false); action() })
                    }
                }
            }
            Row(Modifier.align(Alignment.Center).padding(horizontal = 92.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Image(painterResource(R.drawable.storefront_web_logo), null, Modifier.height(36.dp).width(44.dp),
                    contentScale = ContentScale.Fit)
                Text(brand, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = (-.54).sp,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Row(Modifier.align(Alignment.CenterEnd)) {
                IconButton(onClick = onTheme, modifier = Modifier.size(44.dp)) {
                    Icon(painterResource(if (dark) R.drawable.ic_store_sun else R.drawable.ic_store_moon),
                        if (dark) l("Light mode", "الوضع الفاتح") else l("Dark mode", "الوضع الداكن"),
                        tint = colors.onBackground, modifier = Modifier.size(22.dp))
                }
                IconButton(onClick = onAccount, modifier = Modifier.size(44.dp)) {
                    Icon(painterResource(R.drawable.ic_store_user), l("Account", "الحساب"),
                        tint = colors.onBackground, modifier = Modifier.size(22.dp))
                }
            }
        }
        HorizontalDivider(color = colors.outline.copy(alpha = .6f))
        Row(Modifier.padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 12.dp)
            .height(44.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp))
            .background(colors.surface).border(1.dp, colors.outline, RoundedCornerShape(12.dp))
            .clickable(role = Role.Button, onClick = onSearch).padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(painterResource(R.drawable.ic_store_search), null, Modifier.size(17.dp), tint = colors.onSurfaceVariant)
            Text(l("Search products…", "ابحث عن المنتجات…"), color = colors.onSurfaceVariant,
                fontSize = 12.5.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        HorizontalDivider(color = colors.outline.copy(alpha = .6f))
    }
}

@Composable
internal fun StoreBottomNav(ar: Boolean, cartCount: Int, onHome: () -> Unit, onSearch: () -> Unit,
    onCart: () -> Unit, onOrders: () -> Unit) {
    fun name(en: String, arabic: String) = if (ar) arabic else en
    val scheme = MaterialTheme.colorScheme
    val items = listOf(Triple(R.drawable.ic_store_home, name("Home", "الرئيسية"), onHome),
        Triple(R.drawable.ic_store_search, name("Search", "البحث"), onSearch),
        Triple(R.drawable.ic_store_bag, name("Cart", "السلة"), onCart),
        Triple(R.drawable.ic_store_orders, name("My orders", "طلباتي"), onOrders))
    Column(Modifier.fillMaxWidth().background(scheme.background).navigationBarsPadding()) {
        HorizontalDivider(color = scheme.outline.copy(alpha = .65f))
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp)) {
            items.forEachIndexed { i, (icon, title, action) ->
                val active = i == 0
                val ink = if (active) scheme.primary else scheme.onSurfaceVariant
                Column(Modifier.weight(1f).fillMaxHeight().selectable(active, role = Role.Tab, onClick = action),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically)) {
                    Box(Modifier.size(40.dp, 32.dp).clip(RoundedCornerShape(12.dp))
                        .background(if (active) scheme.primary.copy(alpha = .12f) else Color.Transparent),
                        contentAlignment = Alignment.Center) {
                        Icon(painterResource(icon), null, Modifier.size(22.dp), tint = ink)
                        if (icon == R.drawable.ic_store_bag && cartCount > 0) {
                            Text(if (cartCount > 99) "99+" else cartCount.toString(),
                                Modifier.align(Alignment.TopEnd).clip(CircleShape).background(scheme.primary)
                                    .padding(horizontal = 3.dp), color = scheme.onPrimary,
                                fontSize = 8.sp, lineHeight = 11.sp)
                        }
                    }
                    Text(title, style = MaterialTheme.typography.labelSmall, color = ink,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@Composable
internal fun CampaignRail(banners: List<HomeCampaign>, repository: HomeRepository, arabic: Boolean,
    onAction: (HomeAction) -> Unit) {
    val radius = RoundedCornerShape(18.dp)
    if (banners.isEmpty()) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            ShopPhoto(NativeCatalog.HERO, repository, Modifier.fillMaxWidth()
                .height((maxWidth * .62f).coerceIn(240.dp, 320.dp)).clip(radius),
                crop = true, shape = radius)
        }
        return
    }
    val pager = rememberPagerState { banners.size }
    val scope = rememberCoroutineScope()
    Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(radius)) {
        HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { index ->
            val campaign = banners[index]
            val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
            Box(Modifier.fillMaxSize().background(Color(0xff101b32))) {
                val h = if (rtl) 1 - campaign.focusX else campaign.focusX
                ShopPhoto(campaign.artwork, repository, Modifier.fillMaxSize(), crop = true,
                    alignment = BiasAlignment(2f * h - 1f, 2f * campaign.focusY - 1f),
                    artwork = Modifier.graphicsLayer {
                        scaleX = 1.06f; scaleY = 1.06f
                        transformOrigin = TransformOrigin(campaign.focusX, campaign.focusY)
                    })
                if (campaign.shade > 0f) Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = campaign.shade)))
                val horizontal = when (campaign.alignment) {
                    "end" -> Alignment.End
                    "center" -> Alignment.CenterHorizontally
                    else -> Alignment.Start
                }
                val vertical = when (campaign.vertical) {
                    "top" -> Alignment.Top
                    "center" -> Alignment.CenterVertically
                    else -> Alignment.Bottom
                }
                val ink = if (campaign.darkText) Color(0xff020617) else Color.White
                val title = campaign.title.locale(arabic)
                val summary = campaign.summary.locale(arabic)
                val eyebrow = campaign.eyebrow.locale(arabic)
                val buttons = listOf(campaign.primary, campaign.secondary).mapNotNull { (text, action) ->
                    text.locale(arabic).takeIf { it.isNotBlank() && action != null }?.let { it to action!! }
                }
                Column(Modifier.fillMaxSize().padding(start = 16.dp, top = 16.dp, end = 16.dp,
                    bottom = if (banners.size > 1) 48.dp else 16.dp),
                    horizontalAlignment = horizontal, verticalArrangement = Arrangement.spacedBy(4.dp, vertical)) {
                    if (eyebrow.isNotBlank()) Text(eyebrow, color = ink, fontSize = 11.sp)
                    if (title.isNotBlank()) Text(title, color = ink, fontSize = 30.sp, lineHeight = 33.sp,
                        fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (summary.isNotBlank()) Text(summary, color = ink, fontSize = 13.sp,
                        maxLines = 2, overflow = TextOverflow.Ellipsis)
                    for ((label, action) in buttons) {
                        Button(onClick = { onAction(action) }, contentPadding = PaddingValues(horizontal = 14.dp)) {
                            Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
        if (banners.size > 1) {
            Row(Modifier.align(Alignment.BottomCenter).padding(8.dp)
                .clip(CircleShape).background(Color(0x73020617)), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { scope.launch { pager.animateScrollToPage((pager.currentPage - 1 + banners.size) % banners.size) } }) {
                    Text(if (arabic) "السابق" else "Previous", color = Color.White, fontSize = 10.sp)
                }
                Text("${pager.currentPage + 1} / ${banners.size}", color = Color.White, fontSize = 10.sp)
                TextButton(onClick = { scope.launch { pager.animateScrollToPage((pager.currentPage + 1) % banners.size) } }) {
                    Text(if (arabic) "التالي" else "Next", color = Color.White, fontSize = 10.sp)
                }
            }
        }
    }
}

@Composable
internal fun ManagedCategoryRail(title: String, categories: List<HomeCategory>, repository: HomeRepository,
    ar: Boolean, onCategory: (HomeCategory) -> Unit, onAll: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            TextButton(onClick = onAll) { Text(if (ar) "عرض الكل" else "View all", fontSize = 12.sp) }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            items(categories, key = { it.id }) { category ->
                val shape = RoundedCornerShape(12.dp)
                val label = category.title(ar)
                Column(Modifier.width(94.dp).clickable(role = Role.Button) { onCategory(category) },
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val frame = Modifier.size(84.dp).clip(shape)
                        .background(MaterialTheme.colorScheme.surface)
                        .border(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = .65f), shape)
                    if (category.image.isNotBlank()) ShopPhoto(category.image, repository, frame.padding(4.dp), shape = shape)
                    else Box(frame, contentAlignment = Alignment.Center) {
                        Icon(painterResource(R.drawable.ic_store_bag), null)
                    }
                    Text(label, Modifier.heightIn(min = 34.dp), textAlign = TextAlign.Center,
                        style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold,
                        letterSpacing = (-.115).sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}
