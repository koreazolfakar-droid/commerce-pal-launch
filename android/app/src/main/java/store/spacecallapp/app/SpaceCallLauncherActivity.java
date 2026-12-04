package store.spacecallapp.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.widget.Toast;

import androidx.annotation.Nullable;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;

import com.google.androidbrowserhelper.trusted.LauncherActivity;


/**
 * Hardened Space Call entry point.
 *
 * It accepts navigation only for Space Call HTTPS origins and adds a browser-only
 * fallback if a TWA provider fails to launch. The fallback deliberately avoids a
 * WebView and excludes this package so a failed launch cannot recurse into itself.
 */
public final class SpaceCallLauncherActivity extends LauncherActivity {
    private static final String TAG = "SpaceCallLauncher";

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SpaceCallShortcuts.schedule(this);
        Intent incoming = getIntent();
        if (incoming != null && incoming.getData() == null
                && Intent.ACTION_MAIN.equals(incoming.getAction())) {
            startActivity(new Intent(this, ComposeStoreHomeActivity.class));
            finish();
            return;
        }

        Uri canonical = getUrlForIntent(incoming);
        if (openNativeRoute(canonical)) {
            finish();
            return;
        }
        try {
            launchTwa();
        } catch (RuntimeException launchFailure) {
            Log.e(TAG, "Trusted Web Activity launch failed; using safe browser fallback.", launchFailure);
            openSafeBrowserFallback();
        }
    }

    private boolean openNativeRoute(Uri canonical) {
        String path = canonical.getEncodedPath();
        if (path == null || path.isEmpty() || path.equals("/")) {
            startActivity(new Intent(this, ComposeStoreHomeActivity.class));
            return true;
        }
        Intent nativeIntent;
        if (path.equals("/cart") || path.equals("/checkout")) {
            nativeIntent = new Intent(this, AndroidCartActivity.class).putExtra("openCheckout", path.equals("/checkout"));
        } else if (path.equals("/my-orders")) {
            nativeIntent = new Intent(this, AndroidOrdersActivity.class);
        } else if (path.equals("/wishlist")) {
            nativeIntent = new Intent(this, AndroidWishlistActivity.class);
        } else if (path.equals("/categories") || path.equals("/brands") || path.equals("/collections")) {
            nativeIntent = new Intent(this, StoreDirectoryActivity.class).putExtra("directory", path.substring(1));
        } else if (InfoPage.matches(path)) {
            nativeIntent = new Intent(this, StoreInfoActivity.class).putExtra("infoPage", path.substring(1));
        } else if (path.equals("/shop") || path.equals("/search")) {
            nativeIntent = new Intent(this, NativeStoreActivity.class)
                    .putExtra("nativeMode", path.substring(1));
            if (path.equals("/shop")) {
                nativeIntent.putExtra("nativeAvailability", canonical.getQueryParameter("availability"));
                nativeIntent.putExtra("nativeSort", canonical.getQueryParameter("sort"));
            }
            String query = canonical.getQueryParameter("q");
            if (query != null) nativeIntent.putExtra("nativeQuery", query.substring(0, Math.min(200, query.length())));
        } else if (catalogSlugRoute(path)) {
            nativeIntent = new Intent(this, NativeStoreActivity.class)
                    .putExtra("nativeMode", "catalogLink").putExtra("nativeQuery", path);
            nativeIntent.putExtra("nativeAvailability", canonical.getQueryParameter("availability"));
            nativeIntent.putExtra("nativeSort", canonical.getQueryParameter("sort"));
        } else if (path.startsWith("/product/") && NativeProduct.safeHandle(path.substring(9))) {
            nativeIntent = new Intent(this, AndroidProductActivity.class).putExtra("productHandle", path.substring(9));
        } else {
            return false;
        }
        startActivity(nativeIntent);
        return true;
    }

    private static boolean catalogSlugRoute(String path) {
        String[] segments = path.split("/", -1);
        return segments.length == 3 && NativeProduct.safeHandle(segments[2])
                && (segments[1].equals("category") || segments[1].equals("brand") || segments[1].equals("collections"));
    }

    @Override
    protected boolean shouldLaunchImmediately() {
        return false;
    }

    @Override
    protected Uri getUrlForIntent(Intent intent) {
        Uri requested = intent == null ? null : intent.getData();
        return sanitizeSpaceCallUrl(requested);
    }

    @Override
    protected Uri getLaunchingUrl() {
        return getUrlForIntent(getIntent());
    }

    private Uri sanitizeSpaceCallUrl(@Nullable Uri requested) {
        String rawUrl = requested == null ? null : requested.toString();
        String safeUrl = SpaceCallUrlPolicy.sanitize(rawUrl);
        if (rawUrl != null && !safeUrl.equals(rawUrl)) {
            Log.d(TAG, "Normalized Android launch URL to the canonical Space Call origin.");
        }
        return Uri.parse(safeUrl);
    }


    private void openSafeBrowserFallback() {
        Uri url = sanitizeSpaceCallUrl(getIntent() == null ? null : getIntent().getData());
        String providerPackage = CustomTabsClient.getPackageName(this, null);

        if (providerPackage != null && !getPackageName().equals(providerPackage)) {
            try {
                CustomTabsIntent customTab = new CustomTabsIntent.Builder().build();
                customTab.intent.setPackage(providerPackage);
                customTab.launchUrl(this, url);
                finish();
                return;
            } catch (ActivityNotFoundException | SecurityException fallbackFailure) {
                Log.w(TAG, "Custom Tabs fallback failed; trying the default HTTPS browser.", fallbackFailure);
            }
        }

        Intent browserProbe = new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/"));
        browserProbe.addCategory(Intent.CATEGORY_BROWSABLE);
        ResolveInfo resolvedBrowser =
                getPackageManager().resolveActivity(browserProbe, PackageManager.MATCH_DEFAULT_ONLY);

        if (resolvedBrowser != null
                && resolvedBrowser.activityInfo != null
                && !getPackageName().equals(resolvedBrowser.activityInfo.packageName)) {
            try {
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, url);
                browserIntent.addCategory(Intent.CATEGORY_BROWSABLE);
                browserIntent.setPackage(resolvedBrowser.activityInfo.packageName);
                startActivity(browserIntent);
                finish();
                return;
            } catch (ActivityNotFoundException | SecurityException fallbackFailure) {
                Log.e(TAG, "Default HTTPS browser fallback failed.", fallbackFailure);
            }
        }

        Log.e(TAG, "No external HTTPS browser is available for the fallback.");
        Toast.makeText(this, R.string.browser_required, Toast.LENGTH_LONG).show();
        finish();
    }
}
