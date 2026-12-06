package store.spacecallapp.app;

import android.app.Dialog;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

final class ShopFacetControl {
    private ShopFacetControl() {}

    interface Apply {
        void accept(ShopFacets filters, Set<String> categoryIds, Set<String> brandIds, Set<String> collectionIds);
    }

    static void show(Context context, boolean ar, boolean dark, Typeface font, ShopFacets current,
                     List<ShopCategoryFacets.Facet> categories, Set<String> currentCategories,
                     List<ShopBrandFacets.Brand> brands, Set<String> currentBrands,
                     String brandStatus, List<ShopCollectionFacets.Option> collections,
                     Set<String> currentCollections, String collectionStatus, Apply apply) {
        Dialog dialog = new Dialog(context, dark ? android.R.style.Theme_Material_Dialog_NoActionBar
                : android.R.style.Theme_Material_Light_Dialog_NoActionBar);
        Context themed = dialog.getContext();
        int background = (int) (dark ? StorefrontColors.darkBackground : StorefrontColors.lightBackground);
        int foreground = (int) (dark ? StorefrontColors.darkText : StorefrontColors.lightText);
        int muted = (int) (dark ? StorefrontColors.darkMuted : StorefrontColors.lightMuted);
        int primary = (int) (dark ? StorefrontColors.darkPrimary : StorefrontColors.lightPrimary);
        int onPrimary = (int) (dark ? StorefrontColors.darkOnPrimary : StorefrontColors.lightOnPrimary);
        int border = (int) (dark ? StorefrontColors.darkBorder : StorefrontColors.lightBorder);
        int error = (int) (dark ? StorefrontColors.darkError : StorefrontColors.lightError);
        FrameLayout surface = new FrameLayout(themed);
        int direction = ar ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR;
        surface.setLayoutDirection(direction);
        surface.setBackgroundColor((foreground & 0x00ffffff) | 0xcc000000);
        // Tapping the scrim closes without applying any changes.
        surface.setOnClickListener(ignored -> dialog.dismiss());
        surface.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);

        LinearLayout panel = column(themed);
        panel.setClickable(true);
        panel.setFocusableInTouchMode(true);
        panel.setBackgroundColor(background);
        FrameLayout.LayoutParams size = new FrameLayout.LayoutParams(0, MATCH_PARENT, Gravity.START | Gravity.TOP);
        surface.addView(panel, size);
        surface.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> {
            int width = Math.min(Math.round((r - l) * 0.88f), dp(themed, 384));
            if (width > 0 && size.width != width) {
                size.width = width;
                panel.setLayoutParams(size);
            }
        });

        FrameLayout header = new FrameLayout(themed);
        String title = ar ? "الفلاتر" : "Filters";
        TextView heading = label(themed, font, title, 17, foreground);
        heading.setGravity(Gravity.CENTER);
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            panel.setAccessibilityPaneTitle(title);
            heading.setAccessibilityHeading(true);
        }
        FrameLayout.LayoutParams titleSize = new FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT);
        titleSize.setMarginStart(dp(themed, 56));
        titleSize.setMarginEnd(dp(themed, 56));
        header.addView(heading, titleSize);
        Button close = action(themed, font, "×", muted, Color.TRANSPARENT);
        close.setTextSize(23);
        close.setContentDescription(ar ? "إغلاق الفلاتر" : "Close filters");
        FrameLayout.LayoutParams closeSize = new FrameLayout.LayoutParams(dp(themed, 48), dp(themed, 48),
                Gravity.END | Gravity.CENTER_VERTICAL);
        closeSize.setMarginEnd(dp(themed, 8));
        header.addView(close, closeSize);
        close.setOnClickListener(v -> dialog.dismiss());
        panel.addView(header, new LinearLayout.LayoutParams(MATCH_PARENT, dp(themed, 60)));

        ScrollView scroller = new ScrollView(themed);
        scroller.setFillViewport(false);
        LinearLayout fields = column(themed);
        fields.setPadding(dp(themed, 24), dp(themed, 12), dp(themed, 24), dp(themed, 20));
        scroller.addView(fields, new ScrollView.LayoutParams(MATCH_PARENT, WRAP_CONTENT));
        panel.addView(scroller, new LinearLayout.LayoutParams(MATCH_PARENT, 0, 1));
        fields.addView(label(themed, font, ar ? "التوفّر" : "Availability", 12, muted));
        CheckBox inStock = option(themed, font, ar ? "متوفر فقط" : "In stock only", foreground, primary);
        CheckBox onSale = option(themed, font, ar ? "عليه عرض" : "On sale", foreground, primary);
        inStock.setChecked(current.inStockOnly);
        onSale.setChecked(current.onSaleOnly);
        fields.addView(inStock);
        fields.addView(onSale);
        inStock.setOnCheckedChangeListener((view, checked) -> { if (checked) onSale.setChecked(false); });
        onSale.setOnCheckedChangeListener((view, checked) -> { if (checked) inStock.setChecked(false); });
        line(themed, fields, border);

        Set<String> chosenCategories = new LinkedHashSet<>(currentCategories);
        if (!categories.isEmpty()) {
            fields.addView(label(themed, font, ar ? "كل التصنيفات" : "All categories", 12, muted));
            for (ShopCategoryFacets.Facet category : categories) {
                LinearLayout row = new LinearLayout(themed);
                row.setGravity(Gravity.CENTER_VERTICAL);
                CheckBox choice = option(themed, font, category.title(ar), foreground, primary);
                choice.setChecked(chosenCategories.contains(category.id()));
                choice.setOnCheckedChangeListener((v, checked) -> {
                    if (!checked) chosenCategories.remove(category.id());
                    else if (chosenCategories.size() < ShopCategoryFacets.MAX_SELECTED) chosenCategories.add(category.id());
                    else choice.setChecked(false);
                });
                row.addView(choice, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
                TextView count = label(themed, font, Integer.toString(category.count), 12, muted);
                count.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                row.addView(count);
                fields.addView(row);
            }
            line(themed, fields, border);
        }

        Set<String> chosenBrands = new LinkedHashSet<>(currentBrands);
        if (!brands.isEmpty()) {
            Button brandToggle = action(themed, font, ar ? "الماركات" : "Brands", foreground, Color.TRANSPARENT);
            brandToggle.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            LinearLayout brandItems = column(themed);
            brandItems.setVisibility(View.GONE);
            brandToggle.setOnClickListener(v -> {
                boolean expand = brandItems.getVisibility() != View.VISIBLE;
                brandItems.setVisibility(expand ? View.VISIBLE : View.GONE);
                if (android.os.Build.VERSION.SDK_INT >= 30)
                    brandToggle.setStateDescription(expand ? (ar ? "موسّعة" : "Expanded") : (ar ? "مطويّة" : "Collapsed"));
            });
            fields.addView(brandToggle);
            fields.addView(brandItems);
            for (ShopBrandFacets.Brand brand : brands) {
                CheckBox choice = option(themed, font, brand.name + " (" + brand.count + ")", foreground, primary);
                choice.setChecked(chosenBrands.contains(brand.id));
                choice.setOnCheckedChangeListener((v, checked) -> {
                    if (!checked) chosenBrands.remove(brand.id);
                    else if (chosenBrands.size() < ShopCategoryFacets.MAX_SELECTED) chosenBrands.add(brand.id);
                    else choice.setChecked(false);
                });
                brandItems.addView(choice);
            }
            line(themed, fields, border);
        } else if (!brandStatus.isEmpty()) {
            fields.addView(label(themed, font, brandStatus, 12, muted));
        }

        Set<String> chosenCollections = new LinkedHashSet<>(currentCollections);
        if (!collections.isEmpty()) {
            Button collectionToggle = action(themed, font, ar ? "المجموعات" : "Collections", foreground, Color.TRANSPARENT);
            collectionToggle.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            LinearLayout collectionItems = column(themed);
            collectionItems.setVisibility(View.GONE);
            if (android.os.Build.VERSION.SDK_INT >= 30)
                collectionToggle.setStateDescription(ar ? "مطويّة" : "Collapsed");
            collectionToggle.setOnClickListener(v -> {
                boolean expand = collectionItems.getVisibility() != View.VISIBLE;
                collectionItems.setVisibility(expand ? View.VISIBLE : View.GONE);
                if (android.os.Build.VERSION.SDK_INT >= 30)
                    collectionToggle.setStateDescription(expand ? (ar ? "موسّعة" : "Expanded") : (ar ? "مطويّة" : "Collapsed"));
            });
            fields.addView(collectionToggle);
            fields.addView(collectionItems);
            for (ShopCollectionFacets.Option item : collections) {
                CheckBox choice = option(themed, font, item.title(ar), foreground, primary);
                choice.setChecked(chosenCollections.contains(item.id));
                choice.setOnCheckedChangeListener((v, checked) -> {
                    if (!checked) chosenCollections.remove(item.id);
                    else if (chosenCollections.size() < ShopCategoryFacets.MAX_SELECTED) chosenCollections.add(item.id);
                    else choice.setChecked(false);
                });
                collectionItems.addView(choice);
            }
            line(themed, fields, border);
        } else if (!collectionStatus.isEmpty()) {
            fields.addView(label(themed, font, collectionStatus, 12, muted));
        }

        fields.addView(label(themed, font, ar ? "السعر (USD)" : "Price (USD)", 12, muted));
        LinearLayout range = new LinearLayout(themed);
        Configuration config = themed.getResources().getConfiguration();
        boolean stackPrices = config.screenWidthDp < 360 || config.fontScale >= 1.25f;
        if (stackPrices) range.setOrientation(LinearLayout.VERTICAL);
        String minimumLabel = ar ? "الحد الأدنى" : "Minimum";
        String maximumLabel = ar ? "الحد الأقصى" : "Maximum";
        EditText low = field(themed, font, current.minText(), foreground, border);
        EditText high = field(themed, font, current.maxText(), foreground, border);
        LinearLayout.LayoutParams lowSize = new LinearLayout.LayoutParams(
                stackPrices ? MATCH_PARENT : 0, WRAP_CONTENT, stackPrices ? 0 : 1);
        if (stackPrices) lowSize.bottomMargin = dp(themed, 8);
        else lowSize.setMarginEnd(dp(themed, 8));
        range.addView(priceField(themed, font, minimumLabel, low, foreground), lowSize);
        range.addView(priceField(themed, font, maximumLabel, high, foreground),
                new LinearLayout.LayoutParams(stackPrices ? MATCH_PARENT : 0, WRAP_CONTENT, stackPrices ? 0 : 1));
        fields.addView(range);
        TextView priceError = label(themed, font, ar ? "أدخل نطاق أسعار صالح. الحد الأدنى لا يمكن أن يتجاوز الحد الأقصى."
                : "Enter a valid range. The minimum cannot exceed the maximum.", 12, error);
        priceError.setVisibility(View.GONE);
        priceError.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        fields.addView(priceError);

        line(themed, panel, border);
        LinearLayout footer = new LinearLayout(themed);
        footer.setGravity(Gravity.CENTER_VERTICAL);
        footer.setPadding(dp(themed, 14), 0, dp(themed, 14), dp(themed, 10));
        Button clear = action(themed, font, ar ? "مسح الكل" : "Clear all", primary, Color.TRANSPARENT);
        Button confirm = action(themed, font, ar ? "تطبيق" : "Apply filters", onPrimary, primary);
        LinearLayout.LayoutParams clearSize = new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1);
        clearSize.setMarginEnd(dp(themed, 8));
        footer.addView(clear, clearSize);
        footer.addView(confirm, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
        panel.addView(footer);
        clear.setOnClickListener(v -> {
            dialog.dismiss();
            apply.accept(ShopFacets.NONE, Collections.emptySet(), Collections.emptySet(), Collections.emptySet());
        });
        confirm.setOnClickListener(v -> {
            try {
                ShopFacets chosen = ShopFacets.parse(inStock.isChecked(), onSale.isChecked(),
                        low.getText().toString(), high.getText().toString());
                dialog.dismiss();
                apply.accept(chosen, new LinkedHashSet<>(chosenCategories), new LinkedHashSet<>(chosenBrands),
                        new LinkedHashSet<>(chosenCollections));
            } catch (IllegalArgumentException invalid) {
                priceError.setVisibility(View.VISIBLE);
                priceError.post(() -> scroller.smoothScrollTo(0, scroller.getChildAt(0).getHeight()));
            }
        });

        dialog.setContentView(surface);
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN |
                    WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        panel.requestFocus();
        dialog.show();
        if (window != null) window.setLayout(MATCH_PARENT, MATCH_PARENT);
    }

    private static LinearLayout column(Context context) {
        LinearLayout view = new LinearLayout(context);
        view.setOrientation(LinearLayout.VERTICAL);
        return view;
    }

    private static TextView label(Context context, Typeface font, String label, int sp, int color) {
        TextView view = new TextView(context);
        view.setTypeface(font);
        view.setText(label);
        view.setTextSize(sp);
        view.setTextColor(color);
        return view;
    }

    private static void line(Context context, LinearLayout parent, int color) {
        View line = new View(context);
        line.setBackgroundColor(color);
        LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(MATCH_PARENT, dp(context, 1));
        size.topMargin = dp(context, 8);
        size.bottomMargin = dp(context, 10);
        parent.addView(line, size);
    }

    private static CheckBox option(Context context, Typeface font, String label, int text, int primary) {
        CheckBox view = new CheckBox(context);
        view.setText(label);
        view.setTextColor(text);
        view.setTextSize(14);
        view.setTypeface(font);
        view.setMinimumHeight(dp(context, 48));
        view.setButtonTintList(ColorStateList.valueOf(primary));
        return view;
    }

    private static Button action(Context context, Typeface font, String title, int textColor, int fill) {
        Button view = new Button(context);
        view.setText(title);
        view.setTextSize(13);
        view.setAllCaps(false);
        view.setTypeface(font);
        view.setTextColor(textColor);
        view.setMinHeight(dp(context, 48));
        view.setBackground(shape(context, fill, null));
        return view;
    }

    private static GradientDrawable shape(Context context, int fill, Integer stroke) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(context, 12));
        if (stroke != null) shape.setStroke(dp(context, 1), stroke);
        return shape;
    }

    private static LinearLayout priceField(Context context, Typeface font, String title, EditText input, int color) {
        LinearLayout field = column(context);
        TextView caption = label(context, font, title, 13, color);
        caption.setLabelFor(input.getId());
        caption.setPadding(0, dp(context, 4), 0, dp(context, 4));
        field.addView(caption);
        field.addView(input, new LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT));
        return field;
    }

    private static EditText field(Context context, Typeface font, String value, int text, int border) {
        EditText input = new EditText(context);
        input.setTypeface(font);
        input.setId(View.generateViewId());
        input.setTextColor(text);
        input.setTextSize(14);
        input.setMinHeight(dp(context, 48));
        input.setPadding(dp(context, 9), 0, dp(context, 9), 0);
        input.setBackground(shape(context, Color.TRANSPARENT, border));
        input.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        input.setTextDirection(View.TEXT_DIRECTION_LTR);
        input.setSingleLine(true);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(12)});
        input.setText(value);
        return input;
    }

    private static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }
}
