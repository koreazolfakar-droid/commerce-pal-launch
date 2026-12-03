package store.spacecallapp.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;

import javax.net.ssl.HttpsURLConnection;

/** Only requests storefront-safe fields with the existing public catalogue role. */
final class NativeCatalog {
    static final String HOST = "rtwyankpxtffqqrasyzw.supabase.co";
    private static final String ORIGIN = "https://" + HOST;
    // Same public, RLS-limited key shipped in the web storefront. No user or service credential.
    private static final String PUBLISHABLE_KEY = BuildConfig.STOREFRONT_PUBLIC_KEY;
    static final String HERO = ORIGIN + "/storage/v1/object/public/cms-media/hero/current-mobile";
    static final int PAGE_SIZE = 72;

    private static final String FIELDS =
            "id,handle,title,title_ar,description,description_ar,product_type,currency,base_price,"
            + "compare_at_price,stock_quantity,track_inventory,allow_backorder,best_seller,created_at,"
            + "brand:cms_brands!store_products_brand_id_fkey(name),"
            + "images:store_product_images(url,thumbnail_url,is_primary,sort_order),"
            + "variants:store_product_variants(price,compare_at_price,is_active,stock_quantity,track_inventory,allow_backorder)";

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
        Map<String, Integer> counts = new LinkedHashMap<>();
        // Fetch compact category assignments, not card images or full product rows.
        final int pageSize = 500;
        for (int offset = 0; offset < 10_000; offset += pageSize) {
            Uri url = Uri.parse(ORIGIN + "/rest/v1/store_products").buildUpon()
                    .appendQueryParameter("select", "category_id")
                    .appendQueryParameter("status", "eq.active")
                    .appendQueryParameter("order", "sort_order.asc,created_at.desc,id.asc")
                    .appendQueryParameter("limit", Integer.toString(pageSize))
                    .appendQueryParameter("offset", Integer.toString(offset)).build();
            JSONArray page = new JSONArray(new String(fetch(url.toString(), "application/json",
                    PUBLISHABLE_KEY, 150_000), StandardCharsets.UTF_8));
            for (int i = 0; i < page.length(); i++) {
                String id = text(page.getJSONObject(i), "category_id");
                if (facets.containsKey(id)) counts.merge(id, 1, Integer::sum);
            }
            if (page.length() < pageSize) return ShopCategoryFacets.quickList(facets, counts);
        }
        throw new IOException("Store category index exceeded its page limit");
    }

    JSONArray collections() throws Exception {
        Uri url = Uri.parse(ORIGIN + "/rest/v1/store_collections").buildUpon()
                .appendQueryParameter("select", "id,handle,title,title_ar,description,image_url,sort_order")
                .appendQueryParameter("is_active", "eq.true")
                .appendQueryParameter("order", "sort_order.asc,title.asc").build();
        return new JSONArray(new String(fetch(url.toString(), "application/json", PUBLISHABLE_KEY, 300_000),
                StandardCharsets.UTF_8));
    }

    Page list(int offset) throws Exception { return list(offset, ""); }

    Page list(int offset, String categoryId) throws Exception {
        return list(offset, categoryId, "", "");
    }

    Page list(int offset, String categoryId, String brandId, String collectionId) throws Exception {
        return list(offset, categoryId == null || categoryId.isEmpty() ? Collections.emptyList() : Collections.singletonList(categoryId), brandId, collectionId);
    }

    Page list(int offset, List<String> categories, String brandId, String collectionId) throws Exception {
        return list(offset, categories, brandId, collectionId, "");
    }

    Page list(int offset, List<String> categories, String brandId, String collectionId, String sort) throws Exception {
        if ("discount".equals(sort)) {
            List<NativeProduct> offers = new ArrayList<>();
            final int scanSize = 100;
            for (int scanOffset = 0; scanOffset < 10_000; scanOffset += scanSize) {
                Page page = listPage(scanOffset, scanSize, categories, brandId, collectionId, "");
                for (NativeProduct product : page.items) {
                    if (discountPercent(product) >= 0) offers.add(product);
                }
                if (!page.hasMore) {
                    offers.sort(Comparator.comparingInt(NativeCatalog::discountPercent).reversed());
                    return new Page(offers, false);
                }
            }
            throw new IOException("Store offers exceeded their catalogue limit");
        }
        return listPage(offset, PAGE_SIZE, categories, brandId, collectionId, sort);
    }

    private static int discountPercent(NativeProduct product) {
        if (product.compare == null || product.price == null || product.compare.signum() <= 0
                || product.compare.compareTo(product.price) <= 0) return -1;
        return product.compare.subtract(product.price).multiply(BigDecimal.valueOf(100))
                .divide(product.compare, 0, RoundingMode.HALF_UP).intValue();
    }

    private Page listPage(int offset, int limit, List<String> categories, String brandId, String collectionId,
                          String sort) throws Exception {
        String categoryFilter = ShopCategoryFacets.filter(categories);
        String fields = FIELDS;
        if (!collectionId.isEmpty()) fields += ",membership:store_collection_products!inner(collection_id)";
        Uri.Builder url = Uri.parse(ORIGIN + "/rest/v1/store_products").buildUpon()
                .appendQueryParameter("select", fields)
                .appendQueryParameter("status", "eq.active")
                .appendQueryParameter("variants.is_active", "eq.true")
                .appendQueryParameter("images.order", "is_primary.desc,sort_order.asc")
                .appendQueryParameter("order", "newest".equals(sort)
                        ? "created_at.desc,sort_order.asc,id.asc" : "sort_order.asc,created_at.desc,id.asc")
                .appendQueryParameter("limit", Integer.toString(limit))
                .appendQueryParameter("offset", Integer.toString(offset));
        if (!categoryFilter.isEmpty()) url.appendQueryParameter("category_id", categoryFilter);
        if (!brandId.isEmpty()) {
            if (!validCategoryId(brandId)) throw new IOException("Invalid brand");
            url.appendQueryParameter("brand_id", "eq." + brandId);
        }
        if (!collectionId.isEmpty()) {
            if (!validCategoryId(collectionId)) throw new IOException("Invalid collection");
            url.appendQueryParameter("membership.collection_id", "eq." + collectionId);
        }
        byte[] data = fetch(url.build().toString(), "application/json", PUBLISHABLE_KEY, 3_000_000);
        JSONArray rows = new JSONArray(new String(data, StandardCharsets.UTF_8));
        List<NativeProduct> products = new ArrayList<>();
        for (int i = 0; i < rows.length(); i++) {
            NativeProduct product = parse(rows.getJSONObject(i));
            if (product != null) products.add(product);
        }
        return new Page(products, rows.length() == limit);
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

    JSONObject productDetail(String handle) throws Exception {
        if (!NativeProduct.safeHandle(handle)) throw new IOException("Invalid product handle");
        String detailFields = FIELDS.substring(0, FIELDS.lastIndexOf("variants:"))
                + "specifications,category:store_categories(id,name,name_ar,slug),"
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

    static NativeProduct parse(JSONObject row) {
        String handle = text(row, "handle");
        String title = text(row, "title");
        if (!NativeProduct.safeHandle(handle) || title.isEmpty()) return null;
        JSONObject primary = null;
        BigDecimal primaryPrice = null;
        boolean primaryAvailable = false;
        boolean anyVariantAvailable = false;
        boolean hasVariant = false;
        JSONArray variants = row.optJSONArray("variants");
        for (int i = 0; variants != null && i < variants.length(); i++) {
            JSONObject item = variants.optJSONObject(i);
            if (item == null || !item.optBoolean("is_active")) continue;
            hasVariant = true;
            boolean inStock = salable(item);
            anyVariantAvailable |= inStock;
            BigDecimal itemPrice = money(item, "price");
            if (itemPrice != null && (primaryPrice == null || (inStock && !primaryAvailable)
                    || (inStock == primaryAvailable && itemPrice.compareTo(primaryPrice) < 0))) {
                primary = item;
                primaryPrice = itemPrice;
                primaryAvailable = inStock;
            }
        }
        List<String> photos = new ArrayList<>();
        JSONArray images = row.optJSONArray("images");
        for (int i = 0; images != null && i < images.length() && photos.size() < 8; i++) {
            JSONObject image = images.optJSONObject(i);
            String url = text(image, "thumbnail_url");
            if (!allowedPhoto(url)) url = text(image, "url");
            if (allowedPhoto(url) && !photos.contains(url)) photos.add(url);
        }
        return new NativeProduct(handle, title, text(row, "title_ar"), text(row, "description"),
                text(row, "description_ar"), text(row, "product_type"), text(row.optJSONObject("brand"), "name"),
                text(row, "currency"), primaryPrice == null ? money(row, "base_price") : primaryPrice,
                money(primary == null ? row : primary, "compare_at_price"), text(row, "created_at"),
                hasVariant ? anyVariantAvailable : salable(row), row.optBoolean("best_seller"), photos);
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

    Bitmap image(String url) throws IOException {
        if (!allowedPhoto(url)) return null;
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
