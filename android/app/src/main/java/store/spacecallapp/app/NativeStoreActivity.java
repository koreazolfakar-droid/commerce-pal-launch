package store.spacecallapp.app;

import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.LruCache;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.PopupMenu;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;

import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Currency;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class NativeStoreActivity extends ComponentActivity {
    private static final String HOME = "home", SHOP = "shop", SEARCH = "search", DETAIL = "detail";
    private static final String ORIGIN = "https://www.spacecallapp.store";
    private static final int VISIBLE_PAGE = 24;
    private final NativeCatalog catalog = new NativeCatalog();
    private final Map<String, NativeProduct> products = new LinkedHashMap<>();
    private final ExecutorService requestWorker = Executors.newSingleThreadExecutor();
    private final ExecutorService imageWorkers = Executors.newFixedThreadPool(3);
    private final LruCache<String, Bitmap> imageCache = new LruCache<String, Bitmap>(16 * 1024 * 1024) {
        @Override protected int sizeOf(String key, Bitmap value) { return value.getByteCount(); }
    };

    private boolean arabic, loading, failed, hasMore = true;
    private int nextOffset, visible = VISIBLE_PAGE;
    private int background, surface, text, muted, blue, border;
    private String screen = HOME, previous = HOME, query = "", category = "", detailHandle = "";
    private int photoIndex, catalogGeneration;
    private String cmsCategory = "", cmsCategoryName = "", cmsBrand = "", cmsCollection = "";
    private LinearLayout root, body, results;
    private EditText search;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        arabic = getSharedPreferences("space-call-language", MODE_PRIVATE).getBoolean("arabic",
                "ar".equals(getResources().getConfiguration().getLocales().get(0).getLanguage()));
        if (state != null) {
            screen = state.getString("screen", HOME);
            previous = state.getString("previous", HOME);
            query = state.getString("query", "");
            category = state.getString("category", "");
            cmsCategory = state.getString("cmsCategory", "");
            cmsCategoryName = state.getString("cmsCategoryName", "");
            cmsBrand = state.getString("cmsBrand", "");
            cmsCollection = state.getString("cmsCollection", "");
            detailHandle = state.getString("detailHandle", "");
        } else {
            String mode = getIntent().getStringExtra("nativeMode");
            String value = getIntent().getStringExtra("nativeQuery");
            if ("shop".equals(mode) || "category".equals(mode)) {
                screen = SHOP;
                category = value == null ? "" : value;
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
        boolean dark = preference == null ? (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES : "dark".equals(preference);
        background = dark ? 0xff0c1018 : 0xfff9fbfc;
        surface = dark ? 0xff141b27 : Color.WHITE;
        text = dark ? 0xfff0f4fa : 0xff101820;
        muted = dark ? 0xffaab7c8 : 0xff495970;
        border = dark ? 0xff2b3647 : 0xffe4eaf2;
        blue = dark ? 0xff7ca6ff : 0xff275adc;
        getWindow().setStatusBarColor(background);
        getWindow().setNavigationBarColor(background);
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { back(); }
        });
        render();
        fetchPage();
    }

    @Override protected void onSaveInstanceState(Bundle output) {
        output.putString("screen", screen);
        output.putString("previous", previous);
        output.putString("query", query);
        output.putString("category", category);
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
        boolean reload = !screen.equals(to) && clearCmsCategory();
        if (!screen.equals(to)) {
            query = "";
            category = "";
        }
        screen = to;
        visible = VISIBLE_PAGE;
        render();
        if (reload) fetchPage();
    }

    private boolean scopedCatalog() {
        return !cmsCategory.isEmpty() || !cmsBrand.isEmpty() || !cmsCollection.isEmpty();
    }

    private boolean clearCmsCategory() {
        if (!scopedCatalog()) return false;
        cmsCategory = "";
        cmsCategoryName = "";
        cmsBrand = "";
        cmsCollection = "";
        catalogGeneration++;
        products.clear();
        nextOffset = 0;
        loading = false;
        failed = false;
        hasMore = true;
        return true;
    }

    private void render() {
        search = null;
        results = null;
        root = column();
        root.setBackgroundColor(background);
        root.setLayoutDirection(arabic ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 35) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout());
                android.graphics.Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(Math.max(bars.left, keyboard.left), bars.top,
                        Math.max(bars.right, keyboard.right), Math.max(bars.bottom, keyboard.bottom));
            }
            return insets;
        });
        setContentView(root);
        root.requestApplyInsets();

        LinearLayout header = row();
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(16), dp(4), dp(16), dp(4));
        ImageView mark = new ImageView(this);
        mark.setImageResource(R.drawable.storefront_wordmark);
        mark.setScaleType(ImageView.ScaleType.CENTER_CROP);
        mark.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        header.addView(mark, new LinearLayout.LayoutParams(dp(36), dp(36)));

        TextView name = label("Space Call", 22, text, true);
        name.setPaddingRelative(dp(8), 0, 0, 0);
        header.addView(name, new LinearLayout.LayoutParams(0, dp(46), 1));
        header.addView(button(l("العربية", "English"), false, () -> {
            arabic = !arabic;
            getSharedPreferences("space-call-language", MODE_PRIVATE).edit().putBoolean("arabic", arabic).apply();
            render();
        }));
        Button menu = button("☰", false, () -> {});
        menu.setContentDescription(l("Store menu", "قائمة المتجر"));
        menu.setOnClickListener(view -> {
            PopupMenu popup = new PopupMenu(this, view);
            popup.getMenu().add(l("Shop", "المتجر")).setOnMenuItemClickListener(item -> {
                navigate(SHOP);
                return true;
            });
            popup.getMenu().add(l("Categories", "التصنيفات")).setOnMenuItemClickListener(item -> {
                directory("categories");
                return true;
            });
            popup.getMenu().add(l("Brands", "العلامات التجارية")).setOnMenuItemClickListener(item -> {
                directory("brands");
                return true;
            });
            popup.getMenu().add(l("Collections", "المجموعات")).setOnMenuItemClickListener(item -> {
                directory("collections");
                return true;
            });
            popup.getMenu().add(l("Wishlist", "المفضّلة")).setOnMenuItemClickListener(item -> {
                web("/wishlist");
                return true;
            });
            popup.getMenu().add(l("Compare", "المقارنة")).setOnMenuItemClickListener(item -> {
                web("/compare");
                return true;
            });
            popup.getMenu().add(l("Help & support", "المساعدة والدعم")).setOnMenuItemClickListener(item -> {
                web("/help");
                return true;
            });
            popup.show();
        });
        header.addView(menu);
        root.addView(header);
        root.addView(line());

        if (SEARCH.equals(screen)) addSearchField();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(false);
        body = column();
        body.setPadding(dp(16), dp(12), dp(16), dp(20));
        scroll.addView(body);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));

        if (HOME.equals(screen)) home();
        else if (DETAIL.equals(screen)) detail();
        else {
            if (SHOP.equals(screen)) {
                boolean allProducts = !scopedCatalog() && category.isEmpty();
                TextView heading = label(cmsCategoryName.isEmpty()
                        ? (allProducts ? l("Shop all products", "تصفّح كل المنتجات") : l("Shop", "المتجر"))
                        : cmsCategoryName, 28, text, true);
                if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
                body.addView(heading);
                if (allProducts) {
                    TextView subtitle = label(l(
                            "Browse Space Call phones, tablets, audio, wearables and accessories available for shoppers in Lebanon.",
                            "تصفّح الهواتف والأجهزة اللوحية والسماعات والساعات والإكسسوارات المتوفّرة في Space Call في لبنان."),
                            14, muted, false);
                    subtitle.setPadding(0, dp(4), 0, dp(12));
                    body.addView(subtitle);
                }
                if (scopedCatalog()) body.addView(button(l("All products", "كل المنتجات"), false, () -> {
                    clearCmsCategory();
                    visible = VISIBLE_PAGE;
                    render();
                    fetchPage();
                }));
                if (!category.isEmpty()) body.addView(button(category + "  ×", false, () -> {
                    category = "";
                    visible = VISIBLE_PAGE;
                    render();
                }));
            }
            results = column();
            body.addView(results);
            showResults();
        }
        root.addView(line());
        LinearLayout tabs = row();
        tabs.setBackgroundColor(surface);
        tab(tabs, R.drawable.ic_store_home, l("Home", "الرئيسية"), HOME.equals(screen), () -> navigate(HOME));
        tab(tabs, R.drawable.ic_store_search, l("Search", "بحث"), SEARCH.equals(screen), () -> navigate(SEARCH));
        tab(tabs, R.drawable.ic_store_bag, l("Cart", "السلّة"), false, () -> startActivity(new Intent(this, AndroidCartActivity.class)));
        tab(tabs, R.drawable.ic_store_orders, l("My orders", "طلباتي"), false, () -> startActivity(new Intent(this, AndroidOrdersActivity.class)));
        root.addView(tabs);
    }

    private void addSearchField() {
        search = new EditText(this);
        search.setSingleLine(true);
        search.setMaxLines(1);
        search.setTextColor(text);
        search.setHintTextColor(muted);
        search.setTextSize(16);
        search.setInputType(InputType.TYPE_CLASS_TEXT);
        search.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        search.setHint(l("Search products and brands", "ابحث عن المنتجات والماركات"));
        search.setPadding(dp(14), 0, dp(14), 0);
        search.setBackground(shape(surface, border, 14));
        search.setText(query);
        search.setSelection(query.length());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, dp(52));
        params.setMargins(dp(16), dp(10), dp(16), 0);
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
        results.removeAllViews();
        List<NativeProduct> found = new ArrayList<>();
        for (NativeProduct item : products.values()) {
            if ((category.isEmpty() || item.type.equals(category)) && item.matches(query)) found.add(item);
        }
        if (found.isEmpty()) {
            if (loading || failed) addLoadState();
            else results.addView(label(l("No products found", "ما لَقينا منتجات"), 17, muted, false));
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

    private void addLoadState() {
        if (failed) {
            results.addView(label(l("Could not load the catalogue.", "ما قدرنا نحمّل المنتجات."), 16, muted, false));
            results.addView(button(l("Try again", "جرّب من جديد"), true, this::fetchPage));
        } else if (loading || products.isEmpty() && hasMore) {
            ProgressBar progress = new ProgressBar(this);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(dp(28), dp(28));
            params.gravity = Gravity.CENTER_HORIZONTAL;
            params.topMargin = dp(20);
            results.addView(progress, params);
            TextView message = label(l("Loading products…", "عم نحمّل المنتجات…"), 14, muted, false);
            message.setGravity(Gravity.CENTER);
            results.addView(message);
        }
    }

    private void fetchPageIfSearching() {
        if (SEARCH.equals(screen) && !query.trim().isEmpty() && hasMore && !loading && !failed) fetchPage();
    }

    private void fetchPage() {
        if (loading || !hasMore || requestWorker.isShutdown()) return;
        loading = true;
        failed = false;
        updateContent(false);
        int offset = nextOffset;
        int generation = catalogGeneration;
        String requestedCategory = cmsCategory;
        String requestedBrand = cmsBrand;
        String requestedCollection = cmsCollection;
        requestWorker.execute(() -> {
            try {
                NativeCatalog.Page page = catalog.list(offset, requestedCategory, requestedBrand, requestedCollection);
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
        for (int i = 0; i < list.size(); i += 2) {
            LinearLayout pair = row();
            pair.setBaselineAligned(false);
            card(pair, list.get(i));
            if (i + 1 < list.size()) card(pair, list.get(i + 1));
            else pair.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1));
            into.addView(pair);
        }
    }

    private void card(LinearLayout pair, NativeProduct product) {
        LinearLayout tile = column();
        tile.setPadding(dp(8), dp(8), dp(8), dp(8));
        tile.setBackground(shape(surface, border, 16));
        tile.addView(image(product.photos.isEmpty() ? "" : product.photos.get(0), 130,
                ImageView.ScaleType.FIT_CENTER));
        if (!product.brand.isEmpty()) {
            TextView brand = label(product.brand, 11, muted, true);
            brand.setSingleLine();
            brand.setEllipsize(android.text.TextUtils.TruncateAt.END);
            brand.setPadding(0, dp(6), 0, 0);
            tile.addView(brand);
        }
        TextView name = label(product.displayTitle(arabic), 15, text, true);
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        tile.addView(name, new LinearLayout.LayoutParams(-1, dp(45)));
        tile.addView(label(price(product), 15, text, true));
        boolean discounted = product.price != null && product.compare != null
                && product.compare.compareTo(product.price) > 0;
        if (discounted) {
            TextView compare = label(formatPrice(product.compare, product.currency), 12, muted, false);
            compare.setPaintFlags(compare.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
            tile.addView(compare);
        }
        String stockText = product.available ? l("In stock", "متوفر") : l("Out of stock", "نفد المخزون");
        TextView stock = label(stockText, 11, text, true);
        stock.setPadding(dp(8), dp(3), dp(8), dp(3));
        stock.setBackground(shape(background, border, 20));
        LinearLayout.LayoutParams stockParams = new LinearLayout.LayoutParams(-2, -2);
        stockParams.topMargin = dp(5);
        tile.addView(stock, stockParams);
        tile.setFocusable(true);
        String description = (product.brand.isEmpty() ? "" : product.brand + ", ")
                + product.displayTitle(arabic) + ", " + price(product) + ", " + stockText;
        if (discounted) description += ", " + l("Was ", "السعر السابق ") + formatPrice(product.compare, product.currency);
        if (BuildConfig.DEBUG && product.available) description += ", catalog-product:" + product.handle;
        tile.setContentDescription(description);
        tile.setOnClickListener(v -> {
            startActivity(new Intent(this, AndroidProductActivity.class).putExtra("productHandle", product.handle));
        });
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
        params.setMargins(dp(3), dp(4), dp(3), dp(4));
        pair.addView(tile, params);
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
        try {
            NumberFormat format = NumberFormat.getCurrencyInstance(arabic ? Locale.forLanguageTag("ar-LB") : Locale.US);
            format.setCurrency(Currency.getInstance(currency));
            return format.format(price);
        } catch (IllegalArgumentException ignored) {
            return price.toPlainString() + " " + currency;
        }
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
        ImageView view = new ImageView(this);
        view.setLayoutParams(new LinearLayout.LayoutParams(-1, dp(height)));
        view.setScaleType(scale);
        view.setContentDescription(null);
        view.setBackground(shape(surface, border, 12));
        if (url.isEmpty()) return view;
        Bitmap cached = imageCache.get(url);
        if (cached != null) view.setImageBitmap(cached);
        else {
            view.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
                @Override public void onViewAttachedToWindow(View attached) {
                    if (imageWorkers.isShutdown()) return;
                    imageWorkers.execute(() -> {
                        if (!view.isAttachedToWindow()) return;
                        try {
                            Bitmap result = imageCache.get(url);
                            if (result == null) {
                                result = catalog.image(url);
                                if (result != null) imageCache.put(url, result);
                            }
                            Bitmap bitmap = result;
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

    private void tab(LinearLayout bar, int icon, String item, boolean active, Runnable action) {
        LinearLayout hit = column();
        hit.setGravity(Gravity.CENTER);
        ImageView iconView = new ImageView(this);
        iconView.setImageResource(icon);
        iconView.setColorFilter(active ? blue : muted);
        iconView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        TextView caption = label(item, 12, active ? blue : muted, active);
        caption.setGravity(Gravity.CENTER);
        hit.addView(iconView, new LinearLayout.LayoutParams(dp(23), dp(23)));
        hit.addView(caption);
        hit.setContentDescription(item);
        hit.setFocusable(true);
        hit.setSelected(active);
        hit.setOnClickListener(v -> action.run());
        bar.addView(hit, new LinearLayout.LayoutParams(0, dp(58), 1));
    }

    private void title(LinearLayout into, String value) {
        TextView heading = label(value, 21, text, true);
        heading.setPadding(0, dp(15), 0, dp(7));
        into.addView(heading);
    }

    private Button button(String value, boolean primary, Runnable onClick) {
        Button result = new Button(this);
        result.setText(value);
        result.setAllCaps(false);
        result.setMinHeight(dp(48));
        result.setTextColor(primary ? Color.WHITE : blue);
        result.setBackground(shape(primary ? 0xff275adc : surface, primary ? 0xff275adc : border, 13));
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
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        view.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        return view;
    }

    private View line() {
        View view = new View(this);
        view.setBackgroundColor(border);
        view.setLayoutParams(new LinearLayout.LayoutParams(-1, dp(1)));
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
