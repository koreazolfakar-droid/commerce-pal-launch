package store.spacecallapp.app;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.Collections;

public final class NativeCatalogSelfTest {
    public static void main(String[] args) {
        check(NativeProduct.safeHandle("iphone-18-pro"), "valid handle");
        check(!NativeProduct.safeHandle("../cart"), "path traversal rejected");
        check(!NativeProduct.safeHandle("x?redirect=bad"), "query rejected");
        check(!NativeProduct.safeHandle("//example.com"), "authority rejected");
        NativeProduct product = new NativeProduct("iphone-18", "iPhone 18 Pro", "آيفون ١٨ برو",
                "Premium phone", "", "Phones", "Apple", "USD", new BigDecimal("900.50"),
                null, "2026-12-01", true, true, Collections.emptyList());
        check(product.matches("apple pro"), "cross-field token match");
        check(product.matches("ايفون 18"), "Arabic letter and numeral variants");
        check(product.matches("آيفون بُرو"), "Arabic accents ignored");
        check(!product.matches("Apple Samsung"), "all tokens required");
        check(product.displayTitle(true).equals("آيفون ١٨ برو"), "Arabic title");
        check(product.displayDescription(true).equals("Premium phone"), "missing translation fallback");
        check(NativeProduct.minimumPrice(new BigDecimal("900"), Arrays.asList(
                new BigDecimal("950"), new BigDecimal("875.20"))).equals(new BigDecimal("875.20")), "minimum active variant");
        check(NativeProduct.minimumPrice(new BigDecimal("900"), Collections.emptyList())
                .equals(new BigDecimal("900")), "base fallback");
        System.out.println("Native catalog: 11 checks passed.");
    }
    private static void check(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }
}
