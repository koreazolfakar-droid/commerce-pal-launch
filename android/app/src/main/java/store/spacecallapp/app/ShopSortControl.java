package store.spacecallapp.app;

import android.view.Gravity;
import android.view.View;
import android.widget.PopupMenu;

import java.util.function.Consumer;
import java.util.function.Function;

/** Only the Shop sort selector; the storefront header stays in Compose. */
final class ShopSortControl {
    private ShopSortControl() {}

    static void show(View anchor, ShopSortMode selected, Function<ShopSortMode, String> label,
                     Consumer<ShopSortMode> onSelect) {
        PopupMenu options = new PopupMenu(anchor.getContext(), anchor, Gravity.END);
        for (ShopSortMode mode : ShopSortMode.values()) {
            options.getMenu().add(1, mode.ordinal(), mode.ordinal(), label.apply(mode))
                    .setCheckable(true).setChecked(mode == selected);
        }
        options.getMenu().setGroupCheckable(1, true, true);
        options.setOnMenuItemClickListener(item -> {
            onSelect.accept(ShopSortMode.values()[item.getItemId()]);
            return true;
        });
        options.show();
    }
}
