package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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
    onWishlist: () -> Unit, onDeals: () -> Unit, onSupport: () -> Unit,
    menuOpen: Boolean, onMenu: (Boolean) -> Unit, onLocation: () -> Unit,
    onHome: () -> Unit, onDirectory: (Directory) -> Unit, showSearch: Boolean = true,
    onChat: (() -> Unit)? = null, onOrders: () -> Unit,
    drawerCategories: List<DrawerLink> = emptyList(), drawerBrands: List<DrawerLink> = emptyList(),
    drawerRefresh: (() -> Unit)? = null, categoryNav: (@Composable () -> Unit)? = null) {
    fun l(en: String, ar: String) = if (arabic) ar else en
    val colors = MaterialTheme.colorScheme
    if (menuOpen) StorefrontDrawer(brand, arabic, dark, { onMenu(false) }, onHome, onAccount,
        onOrders, onLocation, onWishlist, onBrowse, onDeals, onSupport, onTheme, onLocale,
        onChat, onDirectory, drawerCategories, drawerBrands, drawerRefresh)
    Column(Modifier.fillMaxWidth().background(colors.background).statusBarsPadding()) {
        BoxWithConstraints(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 14.dp)) {
            val stackedBrand = maxWidth <= 402.dp
            val brandModifier = Modifier.align(Alignment.Center).padding(horizontal = 96.dp)
                .clickable(role = Role.Button, onClick = onHome)
            val brandLogo: @Composable () -> Unit = {
                Image(painterResource(R.drawable.storefront_web_logo), null,
                    Modifier.height(if (stackedBrand) 24.dp else 36.dp).width(if (stackedBrand) 36.dp else 52.dp),
                    contentScale = ContentScale.Fit)
            }
            val brandName: @Composable () -> Unit = {
                val size = if (stackedBrand) 12.sp else 16.sp
                Text(brand, fontSize = size, lineHeight = size * 1.5f, fontWeight = FontWeight.ExtraBold,
                    letterSpacing = size * -.03f, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Box(Modifier.align(Alignment.CenterStart)) {
                IconButton(onClick = { onMenu(true) }, modifier = Modifier.size(48.dp)) {
                    Icon(painterResource(R.drawable.ic_store_menu), l("Open menu", "افتح القائمة"),
                        tint = colors.onBackground, modifier = Modifier.size(18.dp))
                }

            }
            if (stackedBrand) {
                Column(brandModifier, verticalArrangement = Arrangement.spacedBy(2.dp),
                    horizontalAlignment = Alignment.CenterHorizontally) {
                    brandLogo()
                    brandName()
                }
            } else {
                Row(brandModifier, horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    brandLogo()
                    brandName()
                }
            }
            Row(Modifier.align(Alignment.CenterEnd), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                IconButton(onClick = onTheme, modifier = Modifier.size(48.dp)) {
                    Icon(painterResource(if (dark) R.drawable.ic_store_moon else R.drawable.ic_store_sun),
                        if (dark) l("Light mode", "الوضع الفاتح") else l("Dark mode", "الوضع الداكن"),
                        tint = colors.onBackground, modifier = Modifier.size(18.dp))
                }
                IconButton(onClick = onAccount, modifier = Modifier.size(48.dp)) {
                    Icon(painterResource(R.drawable.ic_store_user), l("Account", "الحساب"),
                        tint = colors.onBackground, modifier = Modifier.size(18.dp))
                }
            }
        }
        HorizontalDivider(color = colors.outline.copy(alpha = .6f))
        if (showSearch) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(top = 6.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button, onClick = onLocation)
                    .padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(painterResource(R.drawable.ic_store_pin), null, Modifier.size(16.dp), tint = colors.primary)
                    Text(l("Choose delivery location", "اختر موقع التوصيل"), Modifier.weight(1f),
                        fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Icon(painterResource(R.drawable.ic_store_chevron), null, Modifier.size(14.dp), tint = colors.onSurfaceVariant)
                }
                val searchShape = RoundedCornerShape(12.dp)
                Row(Modifier.heightIn(min = 48.dp).fillMaxWidth().clip(searchShape)
                    .background(colors.surfaceVariant).border(1.dp, colors.outline, searchShape)
                    .clickable(role = Role.Button, onClick = onSearch).padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Icon(painterResource(R.drawable.ic_store_search), null, Modifier.size(17.dp), tint = colors.onSurfaceVariant)
                    Text(l("Search phones, tablets, audio, accessories…", "ابحث عن الهواتف والأجهزة اللوحية والصوتيات والإكسسوارات…"),
                        color = colors.onSurfaceVariant, fontSize = 12.5.sp, fontWeight = FontWeight.Medium,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        categoryNav?.invoke()
        if (showSearch || categoryNav != null) HorizontalDivider(color = colors.outline.copy(alpha = .68f))
    }
}

@Composable
internal fun StoreBottomNav(ar: Boolean, cartCount: Int, onHome: () -> Unit, onSearch: () -> Unit,
    onCart: () -> Unit, onOrders: () -> Unit, selectedTab: Int? = 0, prefetchCms: Boolean = false) {
    if (prefetchCms) LaunchedEffect(Unit) { StoreBottomNavState.prime() }
    val config by StoreBottomNavState.config.collectAsStateWithLifecycle()
    val scheme = MaterialTheme.colorScheme
    val items = config.resolve(ar)
    if (items.isEmpty()) return
    Column(Modifier.fillMaxWidth().background(scheme.background).navigationBarsPadding()) {
        HorizontalDivider(color = scheme.outline.copy(alpha = .65f))
        Row(Modifier.fillMaxWidth().selectableGroup().height(IntrinsicSize.Min).padding(horizontal = 4.dp)) {
            items.forEach { item ->
                val active = item.tab.ordinal == selectedTab
                val action = when (item.tab) {
                    StoreNavTab.Home -> onHome
                    StoreNavTab.Search -> onSearch
                    StoreNavTab.Bag -> onCart
                    StoreNavTab.Orders -> onOrders
                }
                val icon = when (item.icon) {
                    "House" -> R.drawable.ic_store_home
                    "Search" -> R.drawable.ic_store_search
                    "ShoppingBag" -> R.drawable.ic_store_bag
                    "ClipboardList" -> R.drawable.ic_store_orders
                    "User" -> R.drawable.ic_store_user
                    "Menu" -> R.drawable.ic_store_menu
                    else -> when (item.tab) {
                        StoreNavTab.Home -> R.drawable.ic_store_home
                        StoreNavTab.Search -> R.drawable.ic_store_search
                        StoreNavTab.Bag -> R.drawable.ic_store_bag
                        StoreNavTab.Orders -> R.drawable.ic_store_orders
                    }
                }
                val ink = if (active) scheme.primary else scheme.onSurfaceVariant
                Column(Modifier.weight(1f).fillMaxHeight().heightIn(min = 64.dp)
                    .selectable(active, role = Role.Tab, onClick = action).padding(vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically)) {
                    val iconShape = RoundedCornerShape(12.dp)
                    val activeStyle = if (active) Modifier.background(scheme.primary.copy(alpha = .10f))
                        else Modifier
                    Box(Modifier.size(40.dp, 32.dp).clip(iconShape).then(activeStyle),
                        contentAlignment = Alignment.Center) {
                        Icon(painterResource(icon), null, Modifier.size(22.dp), tint = ink)
                        if (item.tab == StoreNavTab.Bag && cartCount > 0) {
                            Text(if (cartCount > 99) "99+" else cartCount.toString(),
                                Modifier.align(Alignment.TopEnd).clip(CircleShape).background(scheme.primary)
                                    .padding(horizontal = 3.dp), color = scheme.onPrimary,
                                fontSize = 8.sp, lineHeight = 11.sp)
                        }
                    }
                    Text(item.title, style = MaterialTheme.typography.labelSmall, color = ink,
                        fontSize = 11.sp, lineHeight = 15.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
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
        val height = HomeHeroPolicy.fallbackHeight(LocalConfiguration.current.screenWidthDp)
        ShopPhoto(NativeCatalog.HERO, repository, Modifier.fillMaxWidth().height(height.dp)
            .border(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = .45f), radius),
            crop = true, shape = radius, stageColor = Color(0xff101b32))
        return
    }
    val pager = rememberPagerState { banners.size }
    val scope = rememberCoroutineScope()
    Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(radius)) {
        HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { index ->
            val campaign = banners[index]
            val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
            val artworkAction = campaign.artworkAction(arabic)
            val frame = if (artworkAction == null) Modifier else Modifier
                .semantics { contentDescription = if (arabic) "تصفّح المنتجات" else "Shop products" }
                .clickable(role = Role.Button,
                    onClickLabel = if (arabic) "تصفّح المنتجات" else "Shop products") { onAction(artworkAction) }
            Box(Modifier.fillMaxSize().then(frame).background(Color(0xff101b32))) {
                val h = if (rtl) 1 - campaign.focusX else campaign.focusX
                ShopPhoto(campaign.artwork, repository, Modifier.fillMaxSize(), crop = true,
                    alignment = BiasAlignment(2f * h - 1f, 2f * campaign.focusY - 1f),
                    stageColor = Color(0xff101b32),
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
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge,
                fontSize = 18.sp, fontWeight = FontWeight.Bold, letterSpacing = (-.36).sp)
            TextButton(onClick = onAll, contentPadding = PaddingValues(horizontal = 12.dp)) {
                Text(if (ar) "عرض الكل" else "View all", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.width(6.dp))
                Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(14.dp))
            }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            items(categories, key = { it.id }) { category ->
                val shape = RoundedCornerShape(12.dp)
                val label = category.title(ar)
                Column(Modifier.width(94.dp).clickable(role = Role.Button) { onCategory(category) },
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val frame = Modifier.size(84.dp).shadow(1.dp, shape).clip(shape)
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

@Composable
internal fun ManagedBrandRail(title: String, brands: List<HomeCategory>, repository: HomeRepository,
    ar: Boolean, onBrand: (HomeCategory) -> Unit, onAll: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, Modifier.weight(1f), fontSize = 18.sp, fontWeight = FontWeight.Bold)
            TextButton(onClick = onAll) {
                Text(if (ar) "عرض الكل" else "View all", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.width(6.dp))
                Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(14.dp))
            }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(brands, key = { it.id }) { brand ->
                val shape = RoundedCornerShape(14.dp)
                Surface(Modifier.width(112.dp).height(72.dp).clip(shape)
                    .clickable(role = Role.Button) { onBrand(brand) },
                    shape = shape, color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                    Column(Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center) {
                        if (brand.image.isNotEmpty()) {
                            ShopPhoto(brand.image, repository, Modifier.fillMaxWidth().height(32.dp))
                            Spacer(Modifier.height(4.dp))
                        }
                        Text(brand.title(ar), fontSize = 11.sp, fontWeight = FontWeight.SemiBold,
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

private data class HomeBenefit(val icon: Int, val title: String, val detail: String, val light: Long, val dark: Long)

@Composable
internal fun HomeBenefits(ar: Boolean, dark: Boolean) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val benefits = listOf(
        HomeBenefit(R.drawable.ic_store_bike, l("Fast delivery", "توصيل سريع"),
            l("Across Lebanon", "إلى مختلف المناطق اللبنانية"), 0xff2563eb, 0xff38bdf8),
        HomeBenefit(R.drawable.ic_store_warranty, l("Official warranty", "ضمان رسمي"),
            l("Authentic, sourced products", "منتجات أصلية معتمدة"), 0xff7c3aed, 0xffa78bfa),
        HomeBenefit(R.drawable.ic_store_returns, l("Easy returns", "إرجاع سهل"),
            l("Per our published policy", "وفق سياستنا المعلنة"), 0xff0e7490, 0xff22d3ee),
        HomeBenefit(R.drawable.ic_store_payment, l("Secure payment", "دفع آمن"),
            l("Protected direct checkout", "إتمام دفع مباشر ومحمي"), 0xff047857, 0xff34d399),
    )
    val colors = MaterialTheme.colorScheme
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val cardWidth = (maxWidth - 8.dp) / 2
        LazyRow(contentPadding = PaddingValues(vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(benefits, key = { it.icon }) { benefit ->
                val ink = Color(if (dark) benefit.dark else benefit.light)
                val iconShape = RoundedCornerShape(11.dp)
                Surface(Modifier.width(cardWidth).height(66.dp), shape = RoundedCornerShape(20.dp),
                    color = colors.surface, shadowElevation = 1.dp,
                    border = BorderStroke(1.dp, colors.outline.copy(alpha = .65f))) {
                    Row(Modifier.padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(34.dp).clip(iconShape).background(ink.copy(alpha = .1f))
                            .border(1.dp, ink.copy(alpha = .2f), iconShape), contentAlignment = Alignment.Center) {
                            Icon(painterResource(benefit.icon), null, Modifier.size(17.dp), tint = ink)
                        }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(benefit.title, fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.ExtraBold,
                                maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(benefit.detail, fontSize = 10.sp, lineHeight = 12.5.sp, color = colors.onSurfaceVariant,
                                maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}
