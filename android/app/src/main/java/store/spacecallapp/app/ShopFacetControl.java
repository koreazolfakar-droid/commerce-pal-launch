package store.spacecallapp.app;

import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Typeface;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;

import java.util.function.Consumer;

final class ShopFacetControl {
    private ShopFacetControl() {}

    static void show(Context context, boolean ar, boolean dark, Typeface font, ShopFacets current,
                     Consumer<ShopFacets> apply) {
        LinearLayout fields = new LinearLayout(context);
        int pad = Math.round(22 * context.getResources().getDisplayMetrics().density);
        fields.setPadding(pad, 0, pad, pad / 2);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setLayoutDirection(ar ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);

        AlertDialog.Builder builder = new AlertDialog.Builder(context,
                dark ? android.R.style.Theme_Material_Dialog_Alert : android.R.style.Theme_Material_Light_Dialog_Alert);
        Context themed = builder.getContext();
        CheckBox inStock = new CheckBox(themed);
        inStock.setText(ar ? "متوفر فقط" : "In stock only");
        inStock.setTypeface(font);
        inStock.setChecked(current.inStockOnly);
        fields.addView(inStock);
        CheckBox onSale = new CheckBox(themed);
        onSale.setText(ar ? "عليه عرض" : "On sale");
        onSale.setTypeface(font);
        onSale.setChecked(current.onSaleOnly);
        fields.addView(onSale);
        // Website uses a single availability facet; selecting one clears the other.
        inStock.setOnCheckedChangeListener((view, checked) -> {
            if (checked) onSale.setChecked(false);
        });
        onSale.setOnCheckedChangeListener((view, checked) -> {
            if (checked) inStock.setChecked(false);
        });

        EditText low = field(themed, font, ar ? "الحد الأدنى للسعر (USD)" : "Minimum price (USD)", current.minText());
        EditText high = field(themed, font, ar ? "الحد الأقصى للسعر (USD)" : "Maximum price (USD)", current.maxText());
        fields.addView(low);
        fields.addView(high);
        fields.setFocusableInTouchMode(true);
        fields.requestFocus();
        ScrollView scroller = new ScrollView(themed);
        scroller.addView(fields);

        AlertDialog dialog = builder.setTitle(ar ? "الفلاتر" : "Filters")
                .setView(scroller)
                .setNeutralButton(ar ? "مسح الكل" : "Clear all", (ignored, which) -> apply.accept(ShopFacets.NONE))
                .setNegativeButton(ar ? "إلغاء" : "Cancel", null)
                .setPositiveButton(ar ? "تطبيق" : "Apply filters", null)
                .create();
        dialog.setOnShowListener(ignored -> {
            dialog.getWindow().getDecorView().setLayoutDirection(
                    ar ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
                try {
                    ShopFacets chosen = ShopFacets.parse(inStock.isChecked(), onSale.isChecked(), low.getText().toString(), high.getText().toString());
                    dialog.dismiss();
                    apply.accept(chosen);
                } catch (IllegalArgumentException invalid) {
                    high.setError(ar ? "أدخل أسعاراً صالحة. الحد الأقصى لازم يكون أكبر من الحد الأدنى أو يساويه."
                            : "Enter valid prices. The maximum must be at least the minimum.");
                }
            });
        });
        dialog.show();
    }

    private static EditText field(Context context, Typeface font, String label, String value) {
        EditText input = new EditText(context);
        input.setTypeface(font);
        input.setHint(label);
        input.setContentDescription(label);
        input.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        input.setTextDirection(View.TEXT_DIRECTION_LTR);
        input.setSingleLine(true);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(12)});
        input.setText(value);
        return input;
    }
}
