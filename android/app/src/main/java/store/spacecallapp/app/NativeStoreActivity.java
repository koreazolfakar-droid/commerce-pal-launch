package store.spacecallapp.app;

import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.widget.AppCompatImageView;
import androidx.core.content.res.ResourcesCompat;
import androidx.compose.ui.platform.ComposeView;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public final class NativeStoreActivity extends ComponentActivity {
    private static final String HOME = "home", SHOP = "shop", SEARCH = "search", DETAIL = "detail";
    private static final String ORIGIN = "https://www.spacecallapp.store";
    private static final String SHOP_COLUMNS = "shop-catalog-columns";
    private static final int VISIBLE_PAGE = 24;
    private final NativeCatalog catalog = new NativeCatalog();
    private final Map<String, NativeProduct> products = new LinkedHashMap<>();
    private final Map<ImageButton, NativeProduct> wishlistButtons = new LinkedHashMap<>();
    private NativeWishlist wishlist;
    private final ExecutorService requestWorker = Executors.newSingleThreadExecutor();
    private final ExecutorService imageWorkers = Executors.newFixedThreadPool(3);

    private boolean arabic, dark, loading, failed, hasMore = true;
    private Future<?> catalogTask;
    private int nextOffset, visible = VISIBLE_PAGE;
    private ShopColumnMode shopColumns = ShopColumnMode.Grid;
    private ImageButton twoColumnButton, threeColumnButton;
    private ShopSortMode sortMode = ShopSortMode.Featured;
    private ShopFacets shopFacets = ShopFacets.NONE;
    private int background, surface, text, muted, blue, border, onPrimary;
    private Typeface catalogueFont;
    private String screen = HOME, previous = HOME, query = "", category = "", detailHandle = "";
    private int photoIndex, catalogGeneration;
    private String catalogLink = "";
    private String cmsCategory = "", cmsCategoryName = "", cmsBrand = "", cmsCollection = "";
    private LinearLayout root, body, results;
    private ComposeView shopChips;
    private EditText search;
    private final Set<String> shopCategoryIds = new LinkedHashSet<>();
    private final Set<String> shopBrandIds = new LinkedHashSet<>();
    private final Set<String> shopCollectionIds = new LinkedHashSet<>();
    private List<ShopCollectionFacets.Option> shopCollections;
    private boolean loadingShopCollections, shopCollectionError;
    private List<ShopBrandFacets.Brand> shopBrands;
    private boolean loadingShopBrands, shopBrandError;
    private List<ShopCategoryFacets.Facet> shopCategories;
    private boolean loadingShopCategories, shopCategoryError;
    private LinearLayout shopCategoryRail;
    private HorizontalScrollView shopCategoryScroller;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        wishlist = new NativeWishlist(this);
        shopColumns = ShopColumnMode.fromKey(getSharedPreferences("space-call-shop-view", MODE_PRIVATE)
                .getString(SHOP_COLUMNS, ""));
        arabic = getSharedPreferences("space-call-language", MODE_PRIVATE).getBoolean("arabic",
                "ar".equals(getResources().getConfiguration().getLocales().get(0).getLanguage()));
        if (state != null) {
            screen = state.getString("screen", HOME);
            sortMode = ShopSortMode.fromKey(state.getString("shopSort"));
            try {
                shopFacets = ShopFacets.parse(state.getBoolean("shopInStock"), state.getBoolean("shopOnSale"),
                        state.getString("minShopPrice"), state.getString("maxShopPrice"));
            } catch (IllegalArgumentException ignored) { shopFacets = ShopFacets.NONE; }
            previous = state.getString("previous", HOME);
            query = state.getString("query", "");
            category = state.getString("category", "");
            cmsCategory = state.getString("cmsCategory", "");
            cmsCategoryName = state.getString("cmsCategoryName", "");
            cmsBrand = state.getString("cmsBrand", "");
            cmsCollection = state.getString("cmsCollection", "");
            catalogLink = state.getString("catalogLink", "");
            detailHandle = state.getString("detailHandle", "");
            List<String> savedCollections = state.getStringArrayList("shopCollectionIds");
            if (savedCollections != null) for (String id : savedCollections) {
                if (NativeCatalog.validCategoryId(id) && shopCollectionIds.size() < ShopCategoryFacets.MAX_SELECTED)
                    shopCollectionIds.add(id);
            }
            List<String> savedBrands = state.getStringArrayList("shopBrandIds");
            if (savedBrands != null) for (String id : savedBrands) {
                if (NativeCatalog.validCategoryId(id) && shopBrandIds.size() < ShopCategoryFacets.MAX_SELECTED)
                    shopBrandIds.add(id);
            }
            List<String> savedCategories = state.getStringArrayList("shopCategoryIds");
            if (savedCategories != null) for (String id : savedCategories) {
                if (NativeCatalog.validCategoryId(id) && shopCategoryIds.size() < ShopCategoryFacets.MAX_SELECTED) {
                    shopCategoryIds.add(id);
                }
            }
        } else {
            String mode = getIntent().getStringExtra("nativeMode");
            String value = getIntent().getStringExtra("nativeQuery");
            if ("shop".equals(mode) || "category".equals(mode)) {
                screen = SHOP;
                category = value == null ? "" : value;
                applyLinkFilters();
            } else if ("catalogLink".equals(mode) && value != null) {
                screen = SHOP;
                catalogLink = value;
                applyLinkFilters();
            } else if (("cmsCategory".equals(mode) || "cmsBrand".equals(mode) || "cmsCollection".equals(mode))
                    && NativeCatalog.validCategoryId(value)) {
                screen = SHOP;
                if ("cmsCategory".equals(mode)) cmsCategory = value;
                if ("cmsBrand".equals(mode)) cmsBrand = value;
                if ("cmsCollection".equals(mode)) cmsCollection = value;
                String caption = getIntent().getStringExtra("nativeCaption");
                cmsCategoryName = caption == null ? "" : caption;
            } else if ("search".equals(mode)) {
                screen = SEARCH;
                query = value == null ? "" : value;
            } else if ("product".equals(mode) && NativeProduct.safeHandle(value)) {
                screen = DETAIL;
                detailHandle = value;
            }
        }
        String preference = getSharedPreferences("space-call-language", MODE_PRIVATE).getString("theme", null);
        dark = preference == null ? (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES : "dark".equals(preference);
        background = (int) (dark ? StorefrontColors.darkBackground : StorefrontColors.lightBackground);
        surface = (int) (dark ? StorefrontColors.darkSurface : StorefrontColors.lightSurface);
        text = (int) (dark ? StorefrontColors.darkText : StorefrontColors.lightText);
        muted = (int) (dark ? StorefrontColors.darkMuted : StorefrontColors.lightMuted);
        border = (int) (dark ? StorefrontColors.darkBorder : StorefrontColors.lightBorder);
        blue = (int) (dark ? StorefrontColors.darkPrimary : StorefrontColors.lightPrimary);
        onPrimary = (int) (dark ? StorefrontColors.darkOnPrimary : StorefrontColors.lightOnPrimary);
        catalogueFont = ResourcesCompat.getFont(this, arabic ? R.font.cairo_storefront : R.font.plus_jakarta_storefront);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { back(); }
        });
        render();
        fetchPage();
        loadShopCategories();
        loadShopBrands();
        loadShopCollections();
    }

    @Override protected void onSaveInstanceState(Bundle output) {
        output.putString("screen", screen);
        output.putString("catalogLink", catalogLink);
        output.putString("shopSort", sortMode.key);
        output.putBoolean("shopInStock", shopFacets.inStockOnly);
        output.putBoolean("shopOnSale", shopFacets.onSaleOnly);
        output.putString("minShopPrice", shopFacets.minText());
        output.putString("maxShopPrice", shopFacets.maxText());
        output.putString("previous", previous);
        output.putString("query", query);
        output.putString("category", category);
        output.putStringArrayList("shopCollectionIds", new ArrayList<>(shopCollectionIds));
        output.putStringArrayList("shopBrandIds", new ArrayList<>(shopBrandIds));
        output.putStringArrayList("shopCategoryIds", new ArrayList<>(shopCategoryIds));
        output.putString("cmsCategory", cmsCategory);
        output.putString("cmsCategoryName", cmsCategoryName);
        output.putString("cmsBrand", cmsBrand);
        output.putString("cmsCollection", cmsCollection);
        output.putString("detailHandle", detailHandle);
        super.onSaveInstanceState(output);
    }

    @Override protected void onDestroy() {
        requestWorker.shutdownNow();
        imageWorkers.shutdownNow();
        super.onDestroy();
    }

    private void back() {
        if (DETAIL.equals(screen)) {
            if (HOME.equals(previous) && getIntent().hasExtra("nativeMode")) {
                finish();
                return;
            }
            screen = previous;
            render();
        } else if (!HOME.equals(screen) && !getIntent().hasExtra("nativeMode")) {
            navigate(HOME);
        } else {
            finish();
        }
    }

    private String l(String en, String ar) { return arabic ? ar : en; }
    private int dp(float value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void navigate(String to) {
        if (HOME.equals(to) && getIntent().hasExtra("nativeMode")) {
            finish();
            return;
        }
        if (search != null) getSystemService(InputMethodManager.class)
                .hideSoftInputFromWindow(search.getWindowToken(), 0);
        boolean reload = !screen.equals(to) && clearCatalogFilters();
        if (!screen.equals(to) && sortMode != ShopSortMode.Featured && (SHOP.equals(screen) || SHOP.equals(to))) {
            if (!reload) resetFeed();
            reload = true;
        }
        if (!screen.equals(to)) {
            query = "";
            category = "";
        }
        screen = to;
        visible = VISIBLE_PAGE;
        render();
        if (reload) fetchPage();
        loadShopCategories();
    }

    private boolean scopedCatalog() {
        return !cmsCategory.isEmpty() || !cmsBrand.isEmpty() || !cmsCollection.isEmpty();
    }

    private boolean clearCmsCategory() {
        if (!scopedCatalog()) return false;
        catalogLink = "";
        cmsCategory = "";
        cmsCategoryName = "";
        cmsBrand = "";
        cmsCollection = "";
        resetFeed();
        return true;
    }

    private boolean clearCatalogFilters() {
        boolean reload = clearCmsCategory();
        if (shopCategoryIds.isEmpty() && shopBrandIds.isEmpty() && shopCollectionIds.isEmpty() && !shopFacets.active()) return reload;
        shopCategoryIds.clear();
        shopBrandIds.clear();
        shopCollectionIds.clear();
        shopFacets = ShopFacets.NONE;
        resetFeed();
        return true;
    }

    private void resetFeed() {
        catalogGeneration++;
        if (catalogTask != null) catalogTask.cancel(true);
        products.clear();
        nextOffset = 0;
        visible = VISIBLE_PAGE;
        loading = false;
        failed = false;
        hasMore = true;
    }

    @Override protected void onResume() {
        super.onResume();
        if (!wishlistButtons.isEmpty()) refreshWishlistButtons(wishlist.handles());
    }

    private void render() {
        wishlistButtons.clear();
        search = null;
        results = null;
        shopChips = null;
        shopCategoryRail = null;
        shopCategoryScroller = null;
        root = column();
        root.setBackgroundColor(background);
        root.setLayoutDirection(arabic ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        if (SEARCH.equals(screen)) addSearchField();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(false);
        body = column();
        body.setPadding(dp(StorefrontLayout.GUTTER_DP), dp(12), dp(StorefrontLayout.GUTTER_DP), dp(20));
        scroll.addView(body);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));

        if (HOME.equals(screen)) home();
        else if (DETAIL.equals(screen)) detail();
        else {
            if (SHOP.equals(screen)) {
                boolean allProducts = !scopedCatalog() && category.isEmpty();
                TextView heading = label(cmsCategoryName.isEmpty()
                        ? (allProducts ? l("Shop all products", "تصفّح كل المنتجات") : l("Shop", "المتجر"))
                        : cmsCategoryName, StorefrontTypography.SCREEN_TITLE_SP, text, true);
                if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
                body.addView(heading);
                if (allProducts) {
                    TextView subtitle = label(l(
                            "Browse Space Call phones, tablets, audio, wearables and accessories available for shoppers in Lebanon.",
                            "تصفّح الهواتف والأجهزة اللوحية والسماعات والساعات والإكسسوارات المتوفّرة في Space Call في لبنان."),
                            StorefrontTypography.BODY_SP, muted, false);
                    subtitle.setPadding(0, dp(4), 0, dp(12));
                    body.addView(subtitle);
                    shopCategoryRail = column();
                    body.addView(shopCategoryRail);
                    showShopCategories();
                }
                addShopSort();
                addShopChips();
                if (scopedCatalog()) body.addView(button(l("All products", "كل المنتجات"), false, () -> {
                    clearCmsCategory();
                    visible = VISIBLE_PAGE;
                    render();
                    fetchPage();
                    loadShopCategories();
                }));
                if (!category.isEmpty()) body.addView(button(category + "  ×", false, () -> {
                    category = "";
                    visible = VISIBLE_PAGE;
                    render();
                    loadShopCategories();
                }));
            }
            results = column();
            body.addView(results);
            showResults();
        }
        ShopChrome.mount(this, root, arabic, dark, SEARCH.equals(screen),
                SHOP.equals(screen) && scopedCatalog(), cmsCategory,
                this::browseAll);
    }

    private void browseAll() {
        boolean reload = clearCatalogFilters();
        if (!SHOP.equals(screen) && sortMode != ShopSortMode.Featured && !reload) {
            resetFeed();
            reload = true;
        }
        query = "";
        category = "";
        screen = SHOP;
        visible = VISIBLE_PAGE;
        render();
        if (reload) fetchPage();
        loadShopCategories();
    }

    private String sortTitle(ShopSortMode mode) {
        switch (mode) {
            case Newest: return l("Newest", "الأحدث");
            case PriceLow: return l("Price: low to high", "السعر: من الأقل إلى الأعلى");
            case PriceHigh: return l("Price: high to low", "السعر: من الأعلى إلى الأقل");
            case Discount: return l("Biggest discount", "أكبر خصم");
            default: return l("Featured", "مميزة");
        }
    }

    private void addShopSort() {
        LinearLayout controls = row();
        controls.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        controls.setPadding(0, 0, 0, dp(10));
        String filterLabel = l("Filters", "الفلاتر");
        int filterCount = shopFacets.count() + shopCategoryIds.size() + shopBrandIds.size() + shopCollectionIds.size();
        Button filter = button(filterLabel + (filterCount > 0 ? " (" + filterCount + ")" : ""),
                false, () -> {
                    boolean showBrands = cmsBrand.isEmpty();
                    String brandStatus = !showBrands || shopBrands != null ? ""
                            : l(shopBrandError ? "Brands unavailable. Reopen filters to retry." : "Loading brands. Reopen filters to view.",
                                shopBrandError ? "تعذّر تحميل الماركات. أعد فتح الفلاتر للمحاولة." : "جارٍ تحميل الماركات. أعد فتح الفلاتر لعرضها.");
                    boolean showCollections = cmsCollection.isEmpty();
                    String collectionStatus = !showCollections || shopCollections != null ? ""
                            : l(shopCollectionError ? "Collections unavailable. Reopen filters to retry." : "Loading collections. Reopen filters to view.",
                                shopCollectionError ? "تعذّر تحميل المجموعات. أعد فتح الفلاتر للمحاولة." : "جارٍ تحميل المجموعات. أعد فتح الفلاتر لعرضها.");
                    loadShopBrands();
                    loadShopCollections();
                    ShopFacetControl.show(this, arabic, dark, catalogueFont, shopFacets,
                        cmsCategory.isEmpty() && shopCategories != null ? shopCategories : Collections.emptyList(),
                        shopCategoryIds, showBrands && shopBrands != null ? shopBrands : Collections.emptyList(),
                        shopBrandIds, brandStatus, showCollections && shopCollections != null ? shopCollections : Collections.emptyList(),
                        shopCollectionIds, collectionStatus, (chosen, chosenCategories, chosenBrands, chosenCollections) -> {
                        if (shopFacets.equals(chosen) && shopCategoryIds.equals(chosenCategories) &&
                                shopBrandIds.equals(chosenBrands) && shopCollectionIds.equals(chosenCollections)) return;
                        shopCollectionIds.clear();
                        shopCollectionIds.addAll(chosenCollections);
                        shopBrandIds.clear();
                        shopBrandIds.addAll(chosenBrands);
                        shopCategoryIds.clear();
                        shopCategoryIds.addAll(chosenCategories);
                        shopFacets = chosen;
                        reloadShopSelection();
                    });
                });
        LinearLayout.LayoutParams filterSize = new LinearLayout.LayoutParams(-2, -2);
        filterSize.setMarginEnd(dp(StorefrontLayout.INLINE_GAP_DP));
        controls.addView(filter, filterSize);
        Button sort = button(sortTitle(sortMode) + "  ▾", false, () -> {});
        sort.setContentDescription(l("Sort: ", "ترتيب: ") + sortTitle(sortMode));
        sort.setSingleLine(false);
        sort.setOnClickListener(anchor -> ShopSortControl.show(anchor, sortMode, this::sortTitle, chosen -> {
            if (chosen == sortMode) return;
            sortMode = chosen;
            resetFeed();
            sort.setText(sortTitle(sortMode) + "  ▾");
            sort.setContentDescription(l("Sort: ", "ترتيب: ") + sortTitle(sortMode));
            fetchPage();
        }));
        controls.addView(sort, new LinearLayout.LayoutParams(0, -2, 1f));
        LinearLayout chooser = row();
        chooser.setGravity(Gravity.CENTER_VERTICAL);
        chooser.setBackground(shape(surface, border, 26));
        threeColumnButton = columnButton(ShopColumnMode.Dense, R.drawable.ic_shop_three_columns,
                l("3-column view", "عرض 3 أعمدة"));
        twoColumnButton = columnButton(ShopColumnMode.Grid, R.drawable.ic_shop_two_columns,
                l("2-column view", "عرض عمودين"));
        int touchSize = dp(StorefrontLayout.MIN_TOUCH_DP);
        chooser.addView(threeColumnButton, new LinearLayout.LayoutParams(touchSize, touchSize));
        chooser.addView(twoColumnButton, new LinearLayout.LayoutParams(touchSize, touchSize));
        chooser.setVisibility(canShowDenseGrid() ? View.VISIBLE : View.GONE);
        LinearLayout.LayoutParams chooserSize = new LinearLayout.LayoutParams(-2, -2);
        chooserSize.setMarginStart(dp(StorefrontLayout.INLINE_GAP_DP));
        controls.addView(chooser, chooserSize);
        updateShopColumnControls();
        body.addView(controls);
    }

    private void addShopChips() {
        if (shopCategoryIds.isEmpty() && shopBrandIds.isEmpty() &&
                shopCollectionIds.isEmpty() && !shopFacets.active()) return;
        shopChips = new ComposeView(this);
        body.addView(shopChips, new LinearLayout.LayoutParams(-1, -2));
        showShopChips();
    }

    private void showShopChips() {
        if (shopChips == null) return;
        List<ActiveShopChips.Chip> chips = new ArrayList<>();
        for (String id : shopCategoryIds) {
            String title = l("Category", "تصنيف");
            if (shopCategories != null) for (ShopCategoryFacets.Facet item : shopCategories)
                if (item.id().equals(id)) { title = item.title(arabic); break; }
            chips.add(new ActiveShopChips.Chip(title, () -> {
                if (shopCategoryIds.remove(id)) reloadShopSelection();
            }));
        }
        for (String id : shopBrandIds) {
            String title = l("Brand", "ماركة");
            if (shopBrands != null) for (ShopBrandFacets.Brand item : shopBrands)
                if (item.id.equals(id)) { title = item.name; break; }
            chips.add(new ActiveShopChips.Chip(title, () -> {
                if (shopBrandIds.remove(id)) reloadShopSelection();
            }));
        }
        for (String id : shopCollectionIds) {
            String title = l("Collection", "مجموعة");
            if (shopCollections != null) for (ShopCollectionFacets.Option item : shopCollections)
                if (item.id.equals(id)) { title = item.title(arabic); break; }
            chips.add(new ActiveShopChips.Chip(title, () -> {
                if (shopCollectionIds.remove(id)) reloadShopSelection();
            }));
        }
        if (shopFacets.inStockOnly || shopFacets.onSaleOnly) {
            chips.add(new ActiveShopChips.Chip(shopFacets.inStockOnly ? l("In stock", "متوفر") : l("On sale", "عليه عرض"),
                    () -> {
                        shopFacets = shopFacets.withoutAvailability();
                        reloadShopSelection();
                    }));
        }
        if (shopFacets.minimum != null || shopFacets.maximum != null) {
            String from = shopFacets.minimum == null ? "" : formatPrice(shopFacets.minimum, "USD");
            String to = shopFacets.maximum == null ? "" : formatPrice(shopFacets.maximum, "USD");
            String title = from.isEmpty() ? l("Up to ", "حتى ") + to
                    : to.isEmpty() ? l("From ", "من ") + from : from + " – " + to;
            chips.add(new ActiveShopChips.Chip(title, () -> {
                shopFacets = shopFacets.withoutPrice();
                reloadShopSelection();
            }));
        }
        ActiveShopChips.render(shopChips, arabic, dark, chips);
    }

    private void reloadShopSelection() {
        resetFeed();
        render();
        fetchPage();
        loadShopCategories();
    }

    private ImageButton columnButton(ShopColumnMode mode, int icon, String description) {
        ImageButton view = new ImageButton(this);
        view.setImageResource(icon);
        view.setScaleType(ImageView.ScaleType.CENTER);
        view.setContentDescription(description);
        view.setOnClickListener(v -> selectShopColumns(mode));
        return view;
    }

    private boolean canShowDenseGrid() {
        Configuration config = getResources().getConfiguration();
        return ShopColumnMode.supportsDenseGrid(config.screenWidthDp, config.fontScale);
    }

    private void selectShopColumns(ShopColumnMode mode) {
        if ((mode == ShopColumnMode.Dense && !canShowDenseGrid()) || shopColumns == mode) return;
        shopColumns = mode;
        getSharedPreferences("space-call-shop-view", MODE_PRIVATE).edit().putString(SHOP_COLUMNS, mode.key).apply();
        updateShopColumnControls();
        showResults();
    }

    private void updateShopColumnControls() {
        boolean dense = canShowDenseGrid();
        updateShopColumnButton(twoColumnButton, !dense || shopColumns == ShopColumnMode.Grid);
        updateShopColumnButton(threeColumnButton, dense && shopColumns == ShopColumnMode.Dense);
    }

    private void updateShopColumnButton(ImageButton button, boolean active) {
        button.setSelected(active);
        button.setColorFilter(active ? blue : muted);
        int activeSurface = (int) (dark ? StorefrontColors.darkAccent : StorefrontColors.lightAccent);
        button.setBackground(shape(active ? activeSurface : surface, active ? blue : surface, 24));
    }

    private void loadShopCollections() {
        if (!SHOP.equals(screen) || !cmsCollection.isEmpty() || shopCollections != null ||
                loadingShopCollections || requestWorker.isShutdown()) return;
        loadingShopCollections = true;
        requestWorker.execute(() -> {
            List<ShopCollectionFacets.Option> loaded;
            try { loaded = catalog.shopCollections(); }
            catch (Exception ignored) { loaded = null; }
            final List<ShopCollectionFacets.Option> result = loaded;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                shopCollections = result;
                loadingShopCollections = false;
                shopCollectionError = result == null;
                showShopChips();
            });
        });
    }

    private void loadShopBrands() {
        if (!SHOP.equals(screen) || !cmsBrand.isEmpty() || shopBrands != null ||
                loadingShopBrands || requestWorker.isShutdown()) return;
        loadingShopBrands = true;
        requestWorker.execute(() -> {
            List<ShopBrandFacets.Brand> loaded;
            try { loaded = catalog.shopBrands(); }
            catch (Exception ignored) { loaded = null; }
            final List<ShopBrandFacets.Brand> result = loaded;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                shopBrands = result;
                loadingShopBrands = false;
                shopBrandError = result == null;
                showShopChips();
            });
        });
    }

    private void loadShopCategories() {
        if (shopCategoryRail == null || shopCategories != null || loadingShopCategories || requestWorker.isShutdown()) return;
        loadingShopCategories = true;
        shopCategoryError = false;
        showShopCategories();
        requestWorker.execute(() -> {
            try {
                List<ShopCategoryFacets.Facet> loaded = catalog.shopCategories();
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    shopCategories = loaded;
                    loadingShopCategories = false;
                    showShopCategories();
                    showShopChips();
                });
            } catch (Exception ignored) {
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    loadingShopCategories = false;
                    shopCategoryError = true;
                    showShopCategories();
                });
            }
        });
    }

    private void showShopCategories() {
        if (shopCategoryRail == null) return;
        int previousScroll = shopCategoryScroller == null ? 0 : shopCategoryScroller.getScrollX();
        boolean restoreScroll = shopCategoryScroller != null;
        shopCategoryRail.removeAllViews();
        if (shopCategoryError) {
            shopCategoryRail.addView(button(l("Retry categories", "أعد تحميل التصنيفات"), false, this::loadShopCategories));
            return;
        }
        if (shopCategories == null || shopCategories.isEmpty()) return;
        HorizontalScrollView scroll = new HorizontalScrollView(this);
        shopCategoryScroller = scroll;
        scroll.setHorizontalScrollBarEnabled(false);
        LinearLayout chips = row();
        chips.setGravity(Gravity.CENTER_VERTICAL);
        chips.setPadding(0, 0, 0, dp(10));
        scroll.addView(chips);
        shopCategoryRail.addView(scroll);
        chips.addView(categoryChip(l("All", "الكل"), shopCategoryIds.isEmpty(), true, () -> applyShopCategory("")));
        for (ShopCategoryFacets.Facet facet : shopCategories.subList(0, Math.min(ShopCategoryFacets.QUICK_LIMIT, shopCategories.size()))) {
            chips.addView(categoryChip(facet.title(arabic), shopCategoryIds.contains(facet.id()), false,
                    () -> applyShopCategory(facet.id())));
        }
        if (restoreScroll) scroll.post(() -> scroll.scrollTo(previousScroll, 0));
    }

    private Button categoryChip(String label, boolean selected, boolean all, Runnable click) {
        Button chip = button(label, selected && all, click);
        chip.setMinHeight(dp(StorefrontLayout.MIN_TOUCH_DP));
        chip.setTextSize(StorefrontTypography.DETAIL_SP);
        chip.setTypeface(catalogueFont, Typeface.BOLD);
        chip.setSingleLine(true);
        chip.setSelected(selected);
        chip.setTextColor(selected && all ? onPrimary : text);
        chip.setBackground(shape(selected ? (all ? blue : background) : surface, selected ? blue : border, 32));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-2, -2);
        params.setMarginEnd(dp(8));
        chip.setLayoutParams(params);
        return chip;
    }

    private void applyShopCategory(String id) {
        if (id.isEmpty()) {
            if (shopCategoryIds.isEmpty()) return;
            shopCategoryIds.clear();
        } else if (!shopCategoryIds.remove(id)) {
            if (shopCategoryIds.size() >= ShopCategoryFacets.MAX_SELECTED) return;
            shopCategoryIds.add(id);
        }
        resetFeed();
        showShopCategories();
        fetchPage();
    }

    private void addSearchField() {
        search = new EditText(this);
        search.setSingleLine(true);
        search.setMaxLines(1);
        search.setTextColor(text);
        search.setHintTextColor(muted);
        search.setTextSize(StorefrontTypography.BODY_SP);
        search.setTypeface(catalogueFont);
        search.setInputType(InputType.TYPE_CLASS_TEXT);
        search.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        search.setHint(l("Search products and brands", "ابحث عن المنتجات والماركات"));
        search.setPadding(dp(StorefrontLayout.GUTTER_DP), dp(StorefrontLayout.INLINE_GAP_DP),
                dp(StorefrontLayout.GUTTER_DP), dp(StorefrontLayout.INLINE_GAP_DP));
        search.setBackground(shape(surface, border, 14));
        search.setText(query);
        search.setSelection(query.length());
        search.setMinHeight(dp(StorefrontLayout.MIN_TOUCH_DP));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(dp(StorefrontLayout.GUTTER_DP), dp(StorefrontLayout.INLINE_GAP_DP),
                dp(StorefrontLayout.GUTTER_DP), 0);
        root.addView(search, params);
        search.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                query = s.toString();
                visible = VISIBLE_PAGE;
                showResults();
                if (!query.trim().isEmpty() && !failed) fetchPageIfSearching();
            }
            @Override public void afterTextChanged(Editable e) {}
        });
        search.setOnEditorActionListener((view, action, event) -> {
            if (action != EditorInfo.IME_ACTION_SEARCH) return false;
            getSystemService(InputMethodManager.class).hideSoftInputFromWindow(search.getWindowToken(), 0);
            return true;
        });
    }

    private void home() {
        LinearLayout hero = column();
        hero.setPadding(dp(12), dp(12), dp(12), dp(12));
        hero.setBackground(shape(surface, border, 22));
        hero.addView(image(NativeCatalog.HERO, 196, ImageView.ScaleType.FIT_CENTER));
        TextView heading = label(l("Shop the latest tech", "تسوّق أحدث التكنولوجيا"), 26, text, true);
        heading.setPadding(dp(4), dp(7), dp(4), dp(8));
        hero.addView(heading);
        hero.addView(button(l("Shop now", "تسوّق الآن"), true, () -> navigate(SHOP)));
        body.addView(hero);
        results = column();
        body.addView(results);
        showHomeContent();
    }

    private void showHomeContent() {
        if (results == null) return;
        results.removeAllViews();
        if (products.isEmpty()) {
            addLoadState();
            return;
        }
        Map<String, Integer> types = new LinkedHashMap<>();
        for (NativeProduct item : products.values()) {
            if (!item.type.isEmpty()) types.put(item.type, types.getOrDefault(item.type, 0) + 1);
        }
        if (!types.isEmpty()) {
            title(results, l("Shop by category", "تسوّق حسب الفئة"));
            LinearLayout chips = row();
            types.entrySet().stream().sorted((a, b) -> Integer.compare(b.getValue(), a.getValue()))
                    .limit(3).forEach(entry -> {
                        Button chip = button(entry.getKey(), false, () -> {
                            screen = SHOP;
                            category = entry.getKey();
                            visible = VISIBLE_PAGE;
                            render();
                        });
                        chip.setSingleLine(true);
                        chips.addView(chip, new LinearLayout.LayoutParams(0, dp(50), 1));
                    });
            results.addView(chips);
        }
        Map<String, Integer> brands = new LinkedHashMap<>();
        for (NativeProduct item : products.values()) {
            if (!item.brand.isEmpty()) brands.put(item.brand, brands.getOrDefault(item.brand, 0) + 1);
        }
        if (!brands.isEmpty()) {
            title(results, l("Top brands", "أبرز الماركات"));
            LinearLayout brandRow = row();
            brands.entrySet().stream().sorted((a, b) -> Integer.compare(b.getValue(), a.getValue()))
                    .limit(3).forEach(entry -> {
                        Button brand = button(entry.getKey(), false, () -> {
                            screen = SEARCH;
                            query = entry.getKey();
                            category = "";
                            visible = VISIBLE_PAGE;
                            render();
                            fetchPageIfSearching();
                        });
                        brand.setSingleLine(true);
                        brandRow.addView(brand, new LinearLayout.LayoutParams(0, dp(50), 1));
                    });
            results.addView(brandRow);
        }
        List<NativeProduct> best = new ArrayList<>();
        List<NativeProduct> fresh = new ArrayList<>(products.values());
        for (NativeProduct item : fresh) if (item.bestSeller) best.add(item);
        if (!best.isEmpty()) {
            title(results, l("Best sellers", "الأكثر مبيعًا"));
            cards(results, best.subList(0, Math.min(best.size(), 4)));
        }
        fresh.sort(Comparator.comparing((NativeProduct p) -> p.created).reversed());
        title(results, l("New arrivals", "وصل حديثًا"));
        cards(results, fresh.subList(0, Math.min(fresh.size(), 4)));
        results.addView(button(l("View all products", "شوف كل المنتجات"), false, () -> navigate(SHOP)));
        results.addView(button(l("Help & support", "المساعدة والدعم"), false, () -> web("/help")));
    }

    private void showResults() {
        if (results == null) return;
        wishlistButtons.clear();
        results.removeAllViews();
        List<NativeProduct> found = new ArrayList<>();
        for (NativeProduct item : products.values()) {
            if ((category.isEmpty() || item.type.equals(category)) && item.matches(query)) found.add(item);
        }
        if (found.isEmpty()) {
            if (loading || failed) addLoadState();
            else catalogueFeedback(l("No products found", "ما لَقينا منتجات"), null);
        } else {
            cards(results, found.subList(0, Math.min(visible, found.size())));
        }
        if (loading && !found.isEmpty()) addLoadState();
        if (failed && !found.isEmpty()) addLoadState();
        if (!loading && !failed && (found.size() > visible || hasMore)) {
            results.addView(button(l("Show more", "عرض المزيد"), false, () -> {
                visible += VISIBLE_PAGE;
                if (visible > found.size() && hasMore) fetchPage();
                showResults();
            }));
        }
    }

    private void catalogueFeedback(String message, Runnable retry) {
        LinearLayout panel = column();
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setBackground(shape(surface, border, 16));
        panel.setPadding(dp(16), dp(18), dp(16), dp(18));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(12);
        results.addView(panel, params);

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.ic_store_search);
        icon.setColorFilter(blue);
        panel.addView(icon, new LinearLayout.LayoutParams(dp(22), dp(22)));
        TextView status = label(message, 15, text, true);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, dp(8), 0, dp(4));
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        panel.addView(status);
        if (retry != null) panel.addView(button(l("Try again", "جرّب من جديد"), false, retry));
    }

    private void addLoadState() {
        if (failed) {
            catalogueFeedback(l("Could not load the catalogue.", "ما قدرنا نحمّل المنتجات."), this::fetchPage);
        } else if (loading || products.isEmpty() && hasMore) {
            LinearLayout pending = row();
            pending.setGravity(Gravity.CENTER);
            pending.setPadding(dp(12), dp(16), dp(12), dp(16));
            ProgressBar progress = new ProgressBar(this);
            LinearLayout.LayoutParams indicator = new LinearLayout.LayoutParams(dp(20), dp(20));
            indicator.setMarginEnd(dp(10));
            pending.addView(progress, indicator);
            pending.addView(label(l("Loading products…", "عم نحمّل المنتجات…"), 14, muted, false),
                    new LinearLayout.LayoutParams(-2, -2));
            results.addView(pending, new LinearLayout.LayoutParams(-1, -2));
        }
    }

    private void fetchPageIfSearching() {
        if (SEARCH.equals(screen) && !query.trim().isEmpty() && hasMore && !loading && !failed) fetchPage();
    }

    private void applyLinkFilters() {
        String availability = getIntent().getStringExtra("nativeAvailability");
        shopFacets = ShopFacets.parse("in-stock".equals(availability), "on-sale".equals(availability), "", "");
        sortMode = ShopSortMode.fromKey(getIntent().getStringExtra("nativeSort"));
    }

    private void resolveCatalogLink() {
        String[] parts = catalogLink.split("/", -1);
        int generation = catalogGeneration;
        loading = true;
        failed = false;
        updateContent(false);
        catalogTask = requestWorker.submit(() -> {
            try {
                NativeCatalog.TaxonomyLink link = catalog.taxonomyLink(parts[1], parts[2]);
                runOnUiThread(() -> {
                    if (isDestroyed() || generation != catalogGeneration) return;
                    loading = false;
                    if (link == null) {
                        hasMore = false;
                        updateContent(true);
                        return;
                    }
                    catalogLink = "";
                    switch (parts[1]) {
                        case "category": cmsCategory = link.id; break;
                        case "brand": cmsBrand = link.id; break;
                        case "collections": cmsCollection = link.id; break;
                        default: return;
                    }
                    cmsCategoryName = arabic && !link.arabic.isEmpty() ? link.arabic : link.title;
                    render();
                    fetchPage();
                });
            } catch (Exception ignored) {
                runOnUiThread(() -> {
                    if (isDestroyed() || generation != catalogGeneration) return;
                    loading = false;
                    failed = true;
                    updateContent(true);
                });
            }
        });
    }

    private void fetchPage() {
        if (loading || !hasMore || requestWorker.isShutdown()) return;
        if (!catalogLink.isEmpty()) {
            resolveCatalogLink();
            return;
        }
        loading = true;
        failed = false;
        updateContent(false);
        int offset = nextOffset;
        int generation = catalogGeneration;
        List<String> requestedCategories = cmsCategory.isEmpty()
                ? new ArrayList<>(shopCategoryIds) : Collections.singletonList(cmsCategory);
        List<String> requestedBrands = cmsBrand.isEmpty()
                ? (SHOP.equals(screen) ? new ArrayList<>(shopBrandIds) : Collections.emptyList())
                : Collections.singletonList(cmsBrand);
        List<String> requestedCollection = ShopCollectionFacets.effective(shopCollectionIds, cmsCollection);
        ShopSortMode requestedSort = SHOP.equals(screen) ? sortMode : ShopSortMode.Featured;
        ShopFacets requestedFacets = SHOP.equals(screen) ? shopFacets : ShopFacets.NONE;
        catalogTask = requestWorker.submit(() -> {
            try {
                NativeCatalog.Page page;
                if (requestedFacets.active() || requestedSort == ShopSortMode.Discount) {
                    page = catalog.filteredCatalog(requestedCategories, requestedBrands, requestedCollection, requestedSort, requestedFacets);
                } else page = requestedSort.isPrice()
                        ? catalog.priceOrdered(requestedCategories, requestedBrands, requestedCollection, requestedSort)
                        : catalog.list(offset, requestedCategories, requestedBrands, requestedCollection, requestedSort);
                runOnUiThread(() -> {
                    if (isDestroyed() || generation != catalogGeneration) return;
                    for (NativeProduct item : page.items) products.put(item.handle, item);
                    nextOffset += NativeCatalog.PAGE_SIZE;
                    hasMore = page.hasMore;
                    loading = false;
                    updateContent(true);
                    fetchPageIfSearching();
                });
            } catch (Exception ignored) {
                runOnUiThread(() -> {
                    if (isDestroyed() || generation != catalogGeneration) return;
                    loading = false;
                    failed = true;
                    updateContent(true);
                });
            }
        });
    }

    private void updateContent(boolean finished) {
        if (HOME.equals(screen)) showHomeContent();
        else if (DETAIL.equals(screen)) {
            if (finished) render();
        } else showResults();
    }

    private void cards(LinearLayout into, List<NativeProduct> list) {
        Configuration config = getResources().getConfiguration();
        int columns = (SHOP.equals(screen) ? shopColumns : ShopColumnMode.Grid)
                .columnsFor(config.screenWidthDp, config.fontScale);
        Set<String> saved = SHOP.equals(screen) || SEARCH.equals(screen) ? wishlist.handles() : Collections.emptySet();
        for (int i = 0; i < list.size(); i += columns) {
            LinearLayout pair = row();
            pair.setBaselineAligned(false);
            for (int j = 0; j < columns; j++) {
                if (i + j < list.size()) card(pair, list.get(i + j), columns == 3, saved);
                else pair.addView(new View(this), cardCell());
            }
            into.addView(pair);
        }
    }

    private void card(LinearLayout pair, NativeProduct product, boolean dense, Set<String> saved) {
        LinearLayout tile = column();
        boolean listing = SHOP.equals(screen) || SEARCH.equals(screen);
        if (!listing) {
            int inset = dp(dense ? 5 : 8);
            tile.setPadding(inset, inset, inset, inset);
            tile.setBackground(shape(surface, border, 20));
        }
        ImageView artwork = image(product.photos.isEmpty() ? "" : product.photos.get(0),
                SHOP.equals(screen) || SEARCH.equals(screen) ? -1 : 130, ImageView.ScaleType.FIT_CENTER);
        if ((SHOP.equals(screen) || SEARCH.equals(screen)) && NativeProduct.safeHandle(product.handle)) {
            FrameLayout stage = new FrameLayout(this);
            stage.addView(artwork, new FrameLayout.LayoutParams(-1, artwork.getLayoutParams().height));
            ImageButton save = new ImageButton(this);
            save.setScaleType(ImageView.ScaleType.FIT_CENTER);
            save.setPadding(dp(12), dp(12), dp(12), dp(12));
            save.setBackground(shape(background, border, 24));
            save.setFocusable(true);
            int touchSize = dp(StorefrontLayout.MIN_TOUCH_DP);
            FrameLayout.LayoutParams position = new FrameLayout.LayoutParams(touchSize, touchSize, Gravity.TOP | Gravity.END);
            position.topMargin = dp(4);
            position.setMarginEnd(dp(4));
            stage.addView(save, position);
            bindWishlistButton(save, product, saved.contains(product.handle));
            save.setOnClickListener(view -> {
                boolean shouldSave = !wishlist.handles().contains(product.handle);
                refreshWishlistButtons(wishlist.set(product.handle, shouldSave));
            });
            wishlistButtons.put(save, product);
            tile.addView(stage, new LinearLayout.LayoutParams(-1, -2));
        } else tile.addView(artwork);
        TextView brand = cardLine(product.brand, StorefrontTypography.DETAIL_SP, muted, false);
        brand.setPadding(0, dp(6), 0, 0);
        if (product.brand.isEmpty()) brand.setVisibility(View.INVISIBLE);
        tile.addView(brand);

        LinearLayout prices = column();
        TextView currentPrice = label(price(product), dense ? StorefrontTypography.CARD_TITLE_SP : StorefrontTypography.PRICE_SP,
                product.price == null ? muted : text, true);
        currentPrice.setTextDirection(View.TEXT_DIRECTION_LTR);
        prices.addView(currentPrice, new LinearLayout.LayoutParams(-1, -2));
        boolean discounted = product.discountPercent() != null;
        if (discounted) {
            TextView compare = label(formatPrice(product.compare, product.currency),
                    StorefrontTypography.DETAIL_SP, muted, false);
            compare.setTextDirection(View.TEXT_DIRECTION_LTR);
            compare.setPaintFlags(compare.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
            prices.addView(compare, new LinearLayout.LayoutParams(-1, -2));
        }
        tile.addView(prices, new LinearLayout.LayoutParams(-1, -2));

        TextView name = label(product.displayTitle(arabic), StorefrontTypography.CARD_TITLE_SP, text, false);
        name.setMinLines(2);
        name.setMaxLines(dense ? 2 : 3);
        name.setIncludeFontPadding(true);
        name.setPadding(0, dp(4), 0, 0);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        tile.addView(name, new LinearLayout.LayoutParams(-1, -2));
        TextView summary = label(product.variantSummary, StorefrontTypography.DETAIL_SP, muted, false);
        summary.setMaxLines(2);
        summary.setEllipsize(android.text.TextUtils.TruncateAt.END);
        if (product.variantSummary.isBlank()) summary.setVisibility(View.INVISIBLE);
        tile.addView(summary, new LinearLayout.LayoutParams(-1, -2));

        String stockText = product.available ? l("In stock", "متوفر") : l("Out of stock", "نفد المخزون");
        int statusColor = (int) (product.available
                ? (dark ? StorefrontColors.darkSuccess : 0xff087844L)
                : (dark ? StorefrontColors.darkError : StorefrontColors.lightError));
        LinearLayout availability = row();
        availability.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        View dot = new View(this);
        dot.setBackground(shape(statusColor, statusColor, 3));
        LinearLayout.LayoutParams dotParams = new LinearLayout.LayoutParams(dp(6), dp(6));
        dotParams.setMarginEnd(dp(5));
        availability.addView(dot, dotParams);
        availability.addView(label(stockText, StorefrontTypography.DETAIL_SP, statusColor, false),
                new LinearLayout.LayoutParams(0, -2, 1));
        availability.setPadding(0, dp(5), 0, 0);
        tile.addView(availability, new LinearLayout.LayoutParams(-1, -2));
        tile.setFocusable(true);
        String description = (product.brand.isEmpty() ? "" : product.brand + ", ")
                + product.displayTitle(arabic) + ", " + price(product) + ", " + stockText;
        if (discounted) description += ", " + l("Was ", "السعر السابق ") + formatPrice(product.compare, product.currency);
        if (!product.variantSummary.isBlank()) description += ", " + product.variantSummary;
        if (BuildConfig.DEBUG && product.available) description += ", catalog-product:" + product.handle;
        tile.setContentDescription(description);
        tile.setOnClickListener(v -> {
            startActivity(new Intent(this, AndroidProductActivity.class).putExtra("productHandle", product.handle));
        });
        pair.addView(tile, cardCell());
    }

    private TextView cardLine(String value, int size, int color, boolean bold) {
        TextView line = label(value, size, color, bold);
        line.setSingleLine();
        line.setEllipsize(android.text.TextUtils.TruncateAt.END);
        return line;
    }

    private void refreshWishlistButtons(Set<String> handles) {
        wishlistButtons.forEach((button, product) ->
                bindWishlistButton(button, product, handles.contains(product.handle)));
    }

    private void bindWishlistButton(ImageButton button, NativeProduct product, boolean saved) {
        button.setSelected(saved);
        button.setImageResource(saved ? R.drawable.ic_store_heart_filled : R.drawable.ic_store_heart);
        button.setColorFilter(saved ? blue : muted);
        button.setContentDescription((saved ? l("Remove from wishlist", "إزالة من المفضلة")
                : l("Save to wishlist", "حفظ في المفضلة")) + ": " + product.displayTitle(arabic));
    }

    private LinearLayout.LayoutParams cardCell() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
        params.setMargins(dp(3), dp(4), dp(3), dp(4));
        return params;
    }

    private void detail() {
        body.addView(button(l("Back", "رجوع"), false, this::back));
        NativeProduct item = products.get(detailHandle);
        if (item == null) {
            results = column();
            body.addView(results);
            if (loading || failed || hasMore) addLoadState();
            if (hasMore && !loading && !failed && nextOffset > 0) fetchPage();
            if (!hasMore && !loading && !failed) {
                results.addView(label(l("This product is no longer available.",
                        "هيدا المنتج ما بقى متوفّر."), 16, muted, false));
            }
            return;
        }
        if (photoIndex >= item.photos.size()) photoIndex = 0;
        ImageView large = image(item.photos.isEmpty() ? "" : item.photos.get(photoIndex), 275,
                ImageView.ScaleType.FIT_CENTER);
        large.setContentDescription(item.displayTitle(arabic));
        body.addView(large);
        if (item.photos.size() > 1) body.addView(button(l("Next photo", "الصورة التالية"), false, () -> {
            photoIndex = (photoIndex + 1) % item.photos.size();
            render();
        }));
        if (!item.brand.isEmpty()) body.addView(label(item.brand, 14, muted, true));
        title(body, item.displayTitle(arabic));
        body.addView(label(price(item), 22, blue, true));
        if (item.compare != null && item.price != null && item.compare.compareTo(item.price) > 0) {
            TextView was = label(formatPrice(item.compare, item.currency), 15, muted, false);
            was.setPaintFlags(was.getPaintFlags() | android.graphics.Paint.STRIKE_THRU_TEXT_FLAG);
            body.addView(was);
        }
        body.addView(label(item.available ? l("In stock", "متوفر") : l("Out of stock", "نفد المخزون"),
                14, muted, false));
        body.addView(button(l("Open product on Space Call", "افتح المنتج على Space Call"), true,
                () -> web("/product/" + item.handle)));
        body.addView(button(l("Share product", "شارك المنتج"), false, () -> {
            Intent send = new Intent(Intent.ACTION_SEND)
                    .setType("text/plain").putExtra(Intent.EXTRA_TEXT, ORIGIN + "/product/" + item.handle);
            startActivity(Intent.createChooser(send, l("Share product", "شارك المنتج")));
        }));
        String description = item.displayDescription(arabic);
        if (!description.isEmpty()) {
            title(body, l("Product details", "تفاصيل المنتج"));
            body.addView(label(description, 15, text, false));
        }
    }

    private String price(NativeProduct product) {
        return product.price == null ? l("See price on site", "شوف السعر عالموقع")
                : formatPrice(product.price, product.currency);
    }

    private String formatPrice(java.math.BigDecimal price, String currency) {
        return StorePriceFormat.display(price, currency, arabic);
    }

    private void directory(String name) {
        startActivity(new Intent(this, StoreDirectoryActivity.class).putExtra("directory", name));
    }

    private void web(String path) {
        Intent route = new Intent(this, SpaceCallLauncherActivity.class);
        Uri.Builder url = Uri.parse(ORIGIN + path).buildUpon();
        route.setAction(Intent.ACTION_VIEW).setData(url.build());
        startActivity(route);
    }

    private ImageView image(String url, int height, ImageView.ScaleType scale) {
        boolean square = height < 0;
        ImageView view = square ? new AppCompatImageView(this) {
            @Override protected void onMeasure(int widthSpec, int heightSpec) {
                int side = View.MeasureSpec.getSize(widthSpec);
                super.onMeasure(widthSpec, View.MeasureSpec.makeMeasureSpec(side, View.MeasureSpec.EXACTLY));
            }
        } : new ImageView(this);
        view.setLayoutParams(new LinearLayout.LayoutParams(-1, square ? -2 : dp(height)));
        view.setScaleType(scale);
        view.setContentDescription(null);
        if (square) {
            int stage = (int) (dark ? StorefrontColors.darkImageStage : StorefrontColors.lightImageStage);
            view.setBackground(shape(stage, stage, 9));
            view.setClipToOutline(true);
            int pad = dp(5);
            view.setPadding(pad, pad, pad, pad);
        } else view.setBackground(shape(surface, border, 12));
        if (url.isEmpty()) return view;
        Bitmap cached = NativeCatalog.cachedImage(url);
        if (cached != null) view.setImageBitmap(cached);
        else {
            view.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
                @Override public void onViewAttachedToWindow(View attached) {
                    if (imageWorkers.isShutdown()) return;
                    imageWorkers.execute(() -> {
                        if (!view.isAttachedToWindow()) return;
                        try {
                            Bitmap bitmap = catalog.image(url);
                            runOnUiThread(() -> {
                                if (!isDestroyed() && view.isAttachedToWindow() && bitmap != null) {
                                    view.setImageBitmap(bitmap);
                                }
                            });
                        } catch (Exception ignored) { /* Leave the image placeholder in place. */ }
                    });
                }
                @Override public void onViewDetachedFromWindow(View detached) {}
            });
        }
        return view;
    }

    private void title(LinearLayout into, String value) {
        TextView heading = label(value, StorefrontTypography.SECTION_TITLE_SP, text, true);
        heading.setPadding(0, dp(15), 0, dp(7));
        into.addView(heading);
    }

    private Button button(String value, boolean primary, Runnable onClick) {
        Button result = new Button(this);
        result.setText(value);
        result.setAllCaps(false);
        result.setMinHeight(dp(StorefrontLayout.MIN_TOUCH_DP));
        result.setTextSize(StorefrontTypography.CARD_TITLE_SP);
        result.setTextColor(primary ? onPrimary : blue);
        result.setBackground(shape(primary ? blue : surface, primary ? blue : border, 13));
        result.setPadding(dp(12), dp(6), dp(12), dp(6));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-2, -2);
        params.setMargins(dp(2), dp(3), dp(2), dp(3));
        result.setLayoutParams(params);
        result.setOnClickListener(v -> onClick.run());
        return result;
    }

    private TextView label(String value, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(catalogueFont != null ? catalogueFont : Typeface.DEFAULT, bold ? Typeface.BOLD : Typeface.NORMAL);
        view.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        return view;
    }

    private LinearLayout column() { LinearLayout view = new LinearLayout(this); view.setOrientation(LinearLayout.VERTICAL); return view; }
    private LinearLayout row() { LinearLayout view = new LinearLayout(this); view.setOrientation(LinearLayout.HORIZONTAL); return view; }

    private GradientDrawable shape(int fill, int stroke, int corner) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setStroke(dp(1), stroke);
        shape.setCornerRadius(dp(corner));
        return shape;
    }
}
