package store.spacecallapp.app;

import android.annotation.TargetApi;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/** Optional launcher shortcuts; never blocks opening the storefront. */
final class SpaceCallShortcuts {
    private static final AtomicBoolean SCHEDULED = new AtomicBoolean(false);

    private SpaceCallShortcuts() {}

    static void schedule(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1
                || !SCHEDULED.compareAndSet(false, true)) {
            return;
        }
        Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                publish(app);
            } catch (RuntimeException failure) {
                // A launcher can disable or rate-limit dynamic shortcuts.
                SCHEDULED.set(false);
                Log.w("SpaceCallShortcuts", "Optional launcher shortcuts unavailable.", failure);
            }
        }, "space-call-shortcuts").start();
    }

    @TargetApi(Build.VERSION_CODES.N_MR1)
    private static void publish(Context context) {
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        if (manager == null || manager.isRateLimitingActive()) {
            SCHEDULED.set(false);
            return;
        }
        List<ShortcutInfo> desired = Arrays.asList(
                shortcut(context, "shop", "/shop", R.string.shortcut_shop, 0),
                shortcut(context, "cart", "/cart", R.string.shortcut_cart, 1),
                shortcut(context, "orders", "/my-orders", R.string.shortcut_orders, 2));
        int max = Math.min(desired.size(), manager.getMaxShortcutCountPerActivity());
        if (max > 0 && !manager.setDynamicShortcuts(desired.subList(0, max))) {
            SCHEDULED.set(false);
        }
    }

    @TargetApi(Build.VERSION_CODES.N_MR1)
    private static ShortcutInfo shortcut(Context context, String id, String path,
                                         int label, int rank) {
        String url = SpaceCallUrlPolicy.sanitize(
                "https://" + SpaceCallUrlPolicy.CANONICAL_HOST + path);
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url),
                context, SpaceCallLauncherActivity.class);
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        return new ShortcutInfo.Builder(context, id)
                .setShortLabel(context.getString(label))
                .setIcon(Icon.createWithResource(context, R.mipmap.ic_launcher))
                .setRank(rank)
                .setIntent(intent)
                .build();
    }
}
