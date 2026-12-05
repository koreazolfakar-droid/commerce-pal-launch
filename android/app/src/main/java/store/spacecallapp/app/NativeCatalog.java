package store.spacecallapp.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Log;
import android.util.LruCache;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

import javax.net.ssl.HttpsURLConnection;

/** Only requests storefront-safe fields with the existing public catalogue role. */
final class NativeCatalog {
    static final String HOST = "rtwyankpxtffqqrasyzw.supabase.co";
    private static final String ORIGIN = "https://" + HOST;
    // Same public, RLS-limited key shipped in the web storefront. No user or service credential.
    private static final String PUBLISHABLE_KEY = BuildConfig.STOREFRONT_PUBLIC_KEY;
    static final String HERO = ORIGIN + "/storage/v1/object/public/cms-media/hero/current-mobile";
    static final int PAGE_SIZE = 72;

    private static final LruCache<String, Bitmap> PHOTO_CACHE = new LruCache<String, Bitmap>(24 * 1024 * 1024) {
        @Override protected int sizeOf(String key, Bitmap bitmap) { return bitmap.getAllocationByteCount(); }
    };
    // Keep the same public image from being downloaded twice when screens overlap.
    private static final Object[] PHOTO_LOCKS = new Object[32];
    static {
        for (int i = 0; i < PHOTO_LOCKS.length; i++) PHOTO_LOCKS[i] = new Object();
    }

    private static final String FIELDS =
            "id,handle,title,title_ar,description,description_ar,product_type,currency,base_price,"
            + "compare_at_price,stock_quantity,track_inventory,allow_backorder,best_seller,created_at,"
            + "brand:cms_brands!store_products_brand_id_fkey(name),"
            + "images:store_product_images(url,thumbnail_url,is_primary,sort_order),"
            + "variants:store_product_variants(price,compare_at_price,is_active,stock_quantity,track_inventory,allow_backorder,sort_order,id,options)";

    static final class Page {
        final List<NativeProduct> items;
        final boolean hasMore;
        Page(List<NativeProduct> items, boolean hasMore) { this.items = items; this.hasMore = hasMore; }
    }

    static boolean validCategoryId(String input) {
        return input != null && input.matches("(?i)[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}");
    }

    JSONObject publicCms() throws Exception {
        byte[] data = fetch(ORIGIN + "/functions/v1/public-cms", "application/json", PUBLISHABLE_KEY, 1_500_000);
        return new JSONObject(new String(data, StandardCharsets.UTF_8));
    }

    JSONArray homeCategories(boolean featuredOnly) throws Exception {
        Uri.Builder url = Uri.parse(ORIGIN + "/rest/v1/store_categories").buildUpon()
                .appendQueryParameter("select", "id,name,name_ar,slug,image_url,sort_order")
                .appendQueryParameter("is_active", "eq.true")
                .appendQueryParameter("order", "sort_order.asc,name.asc")
                .appendQueryParameter("limit", "100");
        if (featuredOnly) url.appendQueryParameter("is_featured", "eq.true");
        byte[] data = fetch(url.build().toString(), "application/json", PUBLISHABLE_KEY, 300_000);
        return new JSONArray(new String(data, StandardCharsets.UTF_8));
    }

    static final class TaxonomyLink {
        final String id;
        final String title;
        final String arabic;

        TaxonomyLink(String id, String title, String arabic) {
            this.id = id;
            this.title = title;
            this.arabic = arabic;
        }
    }

    TaxonomyLink taxonomyLink(String group, String slug) throws Exception {
        if (!NativeProduct.safeHandle(slug)) return null;
        JSONArray rows;
        String slugField = "slug", titleField = "name";
        switch (group) {
            case "category":
                rows = homeCategories(false);
                break;
            case "brand":
                rows = publicCms().getJSONArray("brands");
                break;
            case "collections":
                if (!ShopCollectionFacets.visible(slug)) return null;
                rows = collections();
                slugField = "handle";
                titleField = "title";
                break;
            default:
                return null;
        }
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            String id = text(row, "id");
            String title = text(row, titleField);
            if (slug.equals(text(row, slugField)) && validCategoryId(id) && !title.isEmpty()) {
                return new TaxonomyLink(id, title, text(row, titleField + "_ar"));
            }
        }
        return null;
    }

    List<ShopCategoryFacets.Facet> shopCategories() throws Exception {
        Map<String, ShopCategoryFacets.Facet> facets = new LinkedHashMap<>();
        JSONArray rows = homeCategories(false);
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            String id = text(row, "id");
            String slug = text(row, "slug");
            String name = text(row, "name");
            if (validCategoryId(id) && NativeProduct.safeHandle(slug) && !name.isEmpty()) {
                facets.put(id, new ShopCategoryFacets.Facet(id, slug, name, text(row, "name_ar")));
            }
        }
        Map<String, Integer> counts = activeFacetCounts("category_id", facets.keySet());
        return ShopCategoryFacets.fullList(facets, counts);
    }

    List<ShopBrandFacets.Brand> shopBrands() throws Exception {
        JSONArray rows = publicCms().optJSONArray("brands");
        if (rows == null) throw new IOException("Missing storefront brands");
        Map<String, String> facets = new LinkedHashMap<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            String id = text(row, "id");
            String name = text(row, "name");
            if (validCategoryId(id) && !name.isEmpty()) facets.putIfAbsent(id, name);
        }
        return ShopBrandFacets.populated(facets, activeFacetCounts("brand_id", facets.keySet()));
    }

    private Map<String, Integer> activeFacetCounts(String column, Set<String> publishedIds) throws Exception {
        Map<String, Integer> counts = new LinkedHashMap<>();
        if (publishedIds.isEmpty()) return counts;
        // Compact active assignments only: don't infer facet options from the cards already on screen.
        final int pageSize = 500;
        for (int offset = 0; offset < 10_000; offset += pageSize) {
            Uri url = Uri.parse(ORIGIN + "/rest/v1/store_products").buildUpon()
                    .appendQueryParameter("select", column)
                    .appendQueryParameter("status", "eq.active")
                    .appendQueryParameter("order", "sort_order.asc,created_at.desc,id.asc")
                    .appendQueryParameter("limit", Integer.toString(pageSize))
                    .appendQueryParameter("offset", Integer.toString(offset)).build();
            JSONArray page = new JSONArray(new String(fetch(url.toString(), "application/json",
                    PUBLISHABLE_KEY, 150_000), StandardCharsets.UTF_8));
            for (int i = 0; i < page.length(); i++) {
                String id = text(page.getJSONObject(i), column);
                if (publishedIds.contains(id)) counts.merge(id, 1, Integer::sum);
            }
            if (page.length() < pageSize) return counts;
        }
        throw new IOException("Store facet index exceeded its page limit");
    }

    JSONArray collections() throws Exception {
        Uri url = Uri.parse(ORIGIN + "/rest/v1/store_collections").buildUpon()
                .appendQueryParameter("select", "id,handle,title,title_ar,description,image_url,sort_order")
                .appendQueryParameter("is_active", "eq.true")
                .appendQueryParameter("order", "sort_order.asc,title.asc").build();
        return new JSONArray(new String(fetch(url.toString(), "application/json", PUBLISHABLE_KEY, 300_000),
                StandardCharsets.UTF_8));
    }

    List<ShopCollectionFacets.Option> shopCollections() throws Exception {
        Map<String, ShopCollectionFacets.Option> options = new LinkedHashMap<>();
        Uri url = Uri.parse(ORIGIN + "/rest/v1/store_collections").buildUpon()
                .appendQueryParameter("select", "id,handle,title,title_ar")
                .appendQueryParameter("is_active", "eq.true")
                .appendQueryParameter("order", "sort_order.asc,title.asc")
                .appendQueryParameter("limit", "500").build();
        JSONArray rows = new JSONArray(new String(fetch(url.toString(), "application/json", PUBLISHABLE_KEY, 300_000),
                StandardCharsets.UTF_8));
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            String id = text(row, "id");
            String title = text(row, "title");
            if (validCategoryId(id) && !title.isEmpty() && ShopCollectionFacets.visible(text(row, "handle")))
                options.putIfAbsent(id, new ShopCollectionFacets.Option(id, title, text(row, "title_ar")));
        }
        return new ArrayList<>(options.values());
    }

    Page list(int offset) throws Exception { return list(offset, ""); }

    Page list(int offset, String categoryId) throws Exception {
        return list(offset, categoryId, "", "");
    }

    Page list(int offset, String categoryId, String brandId, String collectionId) throws Exception {
        return list(offset, categoryId == null || categoryId.isEmpty() ? Collections.emptyList() : Collections.singletonList(categoryId), brandId, collectionId);
    }

    Page list(int offset, List<String> categories, String brandId, String collectionId) throws Exception {
        return list(offset, categories, brandId.isEmpty() ? Collections.emptyList() : Collections.singletonList(brandId),
                ShopCollectionFacets.effective(Collections.emptyList(), collectionId), ShopSortMode.Featured);
    }

    Page list(int offset, List<String> categories, List<String> brands, List<String> collectionIds, ShopSortMode mode) throws Exception {
        if (mode.isPrice() || mode == ShopSortMode.Discount)
            throw new IllegalArgumentException("This sort needs all scoped pages");
        String categoryFilter = ShopCategoryFacets.filter(categories);
        String collectionFilter = ShopCollectionFacets.filter(collectionIds);
        String fields = FIELDS;
        if (!collectionFilter.isEmpty()) fields += ",membership:store_collection_products!inner(collection_id)";
        Uri.Builder url = Uri.parse(ORIGIN + "/rest/v1/store_products").buildUpon()
                .appendQueryParameter("select", fields)
                .appendQueryParameter("status", "eq.active")
                .appendQueryParameter("variants.is_active", "eq.true")
                .appendQueryParameter("variants.order", "sort_order.asc,id.asc")
                .appendQueryParameter("images.order", "is_primary.desc,sort_order.asc")
                .appendQueryParameter("order", mode.order)
                .appendQueryParameter("limit", Integer.toString(PAGE_SIZE))
                .appendQueryParameter("offset", Integer.toString(offset));
        if (!categoryFilter.isEmpty()) url.appendQueryParameter("category_id", categoryFilter);
        String brandFilter = ShopBrandFacets.filter(brands);
        if (!brandFilter.isEmpty()) url.appendQueryParameter("brand_id", brandFilter);
        if (!collectionFilter.isEmpty()) url.appendQueryParameter("membership.collection_id", collectionFilter);
        byte[] data = fetch(url.build().toString(), "application/json", PUBLISHABLE_KEY, 3_000_000);
        JSONArray rows = new JSONArray(new String(data, StandardCharsets.UTF_8));
        List<NativeProduct> products = new ArrayList<>();
        for (int i = 0; i < rows.length(); i++) {
            NativeProduct product = parse(rows.getJSONObject(i));
            if (product != null) products.add(product);
        }
        return new Page(products, rows.length() == PAGE_SIZE);
    }

    Page priceOrdered(List<String> categories, List<String> brands, List<String> collectionIds, ShopSortMode mode) throws Exception {
        if (!mode.isPrice()) throw new IllegalArgumentException("Expected price order");
        List<NativeProduct> items = ShopPriceOrder.collect(
                offset -> list(offset, categories, brands, collectionIds, ShopSortMode.Featured),
                PAGE_SIZE, mode == ShopSortMode.PriceHigh);
        return new Page(items, false);
    }

    Page filteredCatalog(List<String> categories, List<String> brands, List<String> collectionIds,
                         ShopSortMode mode, ShopFacets facets) throws Exception {
        ShopSortMode feedOrder = mode.isPrice() || mode == ShopSortMode.Discount ? ShopSortMode.Featured : mode;
        List<NativeProduct> items = ShopPriceOrder.readComplete(
                offset -> list(offset, categories, brands, collectionIds, feedOrder), PAGE_SIZE);
        items.removeIf(product -> !facets.matches(product));
        if (mode.isPrice()) ShopPriceOrder.order(items, mode == ShopSortMode.PriceHigh);
        else if (mode == ShopSortMode.Discount) ShopPriceOrder.orderByDiscount(items);
        return new Page(items, false);
    }

    List<NativeProduct> homeBestsellers(int count) throws Exception {
        JSONArray rows = homeProducts(count, false, true, "", "");
        return parseProducts(rows);
    }

    List<NativeProduct> homeNewest() throws Exception {
        return parseProducts(homeProducts(12, true, false, "", ""));
    }

    List<NativeProduct> homeMerchandise(List<String> ids) throws Exception {
        if (ids.isEmpty() || ids.size() > 10) return new ArrayList<>();
        for (String id : ids) if (!validCategoryId(id)) throw new IOException("Invalid product selection");
        JSONArray rows = homeProducts(ids.size(), false, false, String.join(",", ids), "");
        Map<String, NativeProduct> byId = new LinkedHashMap<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            NativeProduct item = parse(row);
            if (item != null) byId.put(text(row, "id"), item);
        }
        List<NativeProduct> result = new ArrayList<>();
        for (String id : ids) if (byId.containsKey(id)) result.add(byId.get(id));
        return result;
    }

    List<NativeProduct> homeBrandProducts(String brandId) throws Exception {
        if (!validCategoryId(brandId)) throw new IOException("Invalid storefront brand");
        return parseProducts(homeProducts(36, false, false, "", brandId));
    }

    private JSONArray homeProducts(int count, boolean newest, boolean best, String ids, String brandId) throws Exception {
        Uri.Builder builder = Uri.parse(ORIGIN + "/rest/v1/store_products").buildUpon()
                .appendQueryParameter("select", FIELDS)
                .appendQueryParameter("status", "eq.active")
                .appendQueryParameter("variants.is_active", "eq.true")
                .appendQueryParameter("variants.order", "sort_order.asc,id.asc")
                .appendQueryParameter("images.order", "is_primary.desc,sort_order.asc")
                .appendQueryParameter("order", newest ? "created_at.desc,sort_order.asc,id.asc" : "sort_order.asc,created_at.desc,id.asc")
                .appendQueryParameter("limit", Integer.toString(Math.max(1, Math.min(36, count))));
        if (best) builder.appendQueryParameter("best_seller", "eq.true");
        if (!brandId.isEmpty()) builder.appendQueryParameter("brand_id", "eq." + brandId);
        if (!ids.isEmpty()) builder.appendQueryParameter("id", "in.(" + ids + ")");
        return new JSONArray(new String(fetch(builder.build().toString(), "application/json", PUBLISHABLE_KEY, 800_000),
                StandardCharsets.UTF_8));
    }

    private static List<NativeProduct> parseProducts(JSONArray rows) throws Exception {
        List<NativeProduct> result = new ArrayList<>();
        for (int i = 0; i < rows.length(); i++) {
            NativeProduct item = parse(rows.getJSONObject(i));
            if (item != null) result.add(item);
        }
        return result;
    }

    JSONArray suggestionRows(String scope, String id, int offset, int count) throws Exception {
        if (!("category_id".equals(scope) || "brand_id".equals(scope)) || !validCategoryId(id)
                || offset < 0 || count < 1 || count > PAGE_SIZE) throw new IOException("Invalid suggestion scope");
        Uri url = Uri.parse(ORIGIN + "/rest/v1/store_products").buildUpon()
                .appendQueryParameter("select", FIELDS + ",specifications")
                .appendQueryParameter("status", "eq.active")
                .appendQueryParameter(scope, "eq." + id)
                .appendQueryParameter("variants.is_active", "eq.true")
                .appendQueryParameter("variants.order", "sort_order.asc,id.asc")
                .appendQueryParameter("images.order", "is_primary.desc,sort_order.asc")
                .appendQueryParameter("order", "sort_order.asc,created_at.desc,id.asc")
                .appendQueryParameter("limit", Integer.toString(count))
                .appendQueryParameter("offset", Integer.toString(offset)).build();
        return new JSONArray(new String(fetch(url.toString(), "application/json", PUBLISHABLE_KEY, 3_000_000),
                StandardCharsets.UTF_8));
    }

    JSONObject productDetail(String handle) throws Exception {
        if (!NativeProduct.safeHandle(handle)) throw new IOException("Invalid product handle");
        String detailFields = FIELDS.substring(0, FIELDS.lastIndexOf("variants:"))
                + "specifications,brand_meta:cms_brands!store_products_brand_id_fkey(id,is_visible),category:store_categories(id,name,name_ar,slug),"
                + "variants:store_product_variants(id,title,price,compare_at_price,is_active,"
                + "stock_quantity,track_inventory,allow_backorder,options,image_url,sort_order)";
        Uri url = Uri.parse(ORIGIN + "/rest/v1/store_products").buildUpon()
                .appendQueryParameter("select", detailFields)
                .appendQueryParameter("handle", "eq." + handle)
                .appendQueryParameter("status", "eq.active")
                .appendQueryParameter("variants.is_active", "eq.true")
                .appendQueryParameter("variants.order", "sort_order.asc,id.asc")
                .appendQueryParameter("images.order", "is_primary.desc,sort_order.asc")
                .appendQueryParameter("limit", "1").build();
        byte[] data = fetch(url.toString(), "application/json", PUBLISHABLE_KEY, 1_500_000);
        return new JSONArray(new String(data, StandardCharsets.UTF_8)).optJSONObject(0);
    }

    private static String text(JSONObject row, String key) {
        return row == null || row.isNull(key) ? "" : row.optString(key, "").trim();
    }

    static BigDecimal money(JSONObject row, String key) {
        try {
            BigDecimal answer = new BigDecimal(text(row, key));
            return answer.signum() < 0 || answer.precision() > 16 || Math.abs((long) answer.scale()) > 6
                    ? null : answer;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static boolean salable(JSONObject row) {
        return !row.optBoolean("track_inventory", true)
                || row.optBoolean("allow_backorder", false) || row.optInt("stock_quantity") > 0;
    }

    static String variantSummary(JSONObject options) {
        if (options == null) return "";
        List<String> values = new ArrayList<>();
        java.util.Iterator<String> keys = options.keys();
        for (int i = 0; i < 12 && keys.hasNext() && values.size() < 4; i++) {
            Object value = options.opt(keys.next());
            if (!(value instanceof String || value instanceof Number || value instanceof Boolean)) continue;
            String label = value.toString().trim();
            if (!label.isEmpty() && !"Default Title".equalsIgnoreCase(label)) {
                values.add(label.substring(0, Math.min(60, label.length())));
            }
        }
        return String.join(" • ", values);
    }

    static NativeProduct parse(JSONObject row) {
        String handle = text(row, "handle");
        String title = text(row, "title");
        if (!NativeProduct.safeHandle(handle) || title.isEmpty()) return null;
        List<CatalogCardPrice.Variant> variants = new ArrayList<>();
        boolean anyVariantAvailable = false;
        boolean hasVariant = false;
        JSONArray variantRows = row.optJSONArray("variants");
        for (int i = 0; variantRows != null && i < variantRows.length(); i++) {
            JSONObject item = variantRows.optJSONObject(i);
            if (item == null || !item.optBoolean("is_active")) continue;
            hasVariant = true;
            boolean available = salable(item);
            anyVariantAvailable |= available;
            variants.add(new CatalogCardPrice.Variant(money(item, "price"), money(item, "compare_at_price"), available,
                    variantSummary(item.optJSONObject("options"))));
        }
        List<String> photos = new ArrayList<>();
        JSONArray images = row.optJSONArray("images");
        for (int i = 0; images != null && i < images.length() && photos.size() < 8; i++) {
            JSONObject image = images.optJSONObject(i);
            String url = text(image, "thumbnail_url");
            if (!allowedPhoto(url)) url = text(image, "url");
            if (allowedPhoto(url) && !photos.contains(url)) photos.add(url);
        }
        CatalogCardPrice.Quote quote = CatalogCardPrice.pick(money(row, "base_price"), money(row, "compare_at_price"), variants);
        return new NativeProduct(handle, title, text(row, "title_ar"), text(row, "description"),
                text(row, "description_ar"), text(row, "product_type"), text(row.optJSONObject("brand"), "name"),
                text(row, "currency"), quote.price(), quote.compareAt(), text(row, "created_at"),
                hasVariant ? anyVariantAvailable : salable(row), row.optBoolean("best_seller"), photos, quote.summary());
    }

    static boolean allowedPhoto(String raw) {
        Uri uri = Uri.parse(raw);
        String host = uri.getHost();
        String path = uri.getPath();
        if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null || uri.getPort() != -1 || path == null) return false;
        if (HOST.equals(host)) return path.startsWith("/storage/v1/object/public/")
                || path.startsWith("/storage/v1/render/image/public/");
        return "cdn.shopify.com".equals(host) || "www.spacecallapp.store".equals(host);
    }

    static Bitmap cachedImage(String url) {
        return url == null ? null : PHOTO_CACHE.get(url);
    }

    Bitmap image(String url) throws IOException {
        if (!allowedPhoto(url)) return null;
        Bitmap cached = cachedImage(url);
        if (cached != null) return cached;
        Object lock = PHOTO_LOCKS[Math.floorMod(url.hashCode(), PHOTO_LOCKS.length)];
        synchronized (lock) {
            cached = cachedImage(url);
            if (cached != null) return cached;
            Bitmap downloaded = downloadImage(url);
            if (downloaded != null) PHOTO_CACHE.put(url, downloaded);
            return downloaded;
        }
    }

    private Bitmap downloadImage(String url) throws IOException {
        byte[] bytes = fetch(url, "image/*", null, 6_000_000);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (options.outWidth <= 0 || options.outHeight <= 0
                || options.outWidth > 12000 || options.outHeight > 12000) return null;
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 1100) options.inSampleSize *= 2;
        options.inJustDecodeBounds = false;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
    }

    private static byte[] fetch(String url, String accept, String key, int limit) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(10000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept", accept);
        if (key != null) connection.setRequestProperty("apikey", key);
        try {
            int status = connection.getResponseCode();
            if (status != 200) throw new CatalogHttpException(status);
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int len;
                while ((len = input.read(buffer)) != -1) {
                    if (output.size() + len > limit) throw new IOException("Resource exceeded its size limit");
                    output.write(buffer, 0, len);
                }
                return output.toByteArray();
            }
        } catch (IOException error) {
            if (BuildConfig.DEBUG && key != null) {
                String kind = error instanceof CatalogHttpException ? "HTTP " + ((CatalogHttpException) error).status
                        : error.getClass().getSimpleName();
                // Do not log full URLs, query strings, headers, response bodies or keys.
                String path = connection.getURL().getPath();
                if ("/rest/v1/store_products".equals(path)) Log.w("SpaceCallCatalog", "Product feed: " + kind);
                else Log.w("SpaceCallCatalog", "Store metadata: " + kind);
            }
            throw error;
        } finally {
            connection.disconnect();
        }
    }

    private static final class CatalogHttpException extends IOException {
        final int status;
        CatalogHttpException(int status) { super("Catalogue resource unavailable"); this.status = status; }
    }
}
