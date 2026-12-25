package store.spacecallapp.app;

public final class SpaceCallUrlPolicySelfTest {
    private static int checks = 0;

    private static void expect(String name, String expected, String actual) {
        checks++;
        if (!expected.equals(actual)) {
            throw new AssertionError(
                    name + " expected <" + expected + "> but was <" + actual + ">");
        }
    }

    public static void main(String[] args) {
        expect(
                "nullUrlFallsBackToCanonicalLaunch",
                SpaceCallUrlPolicy.CANONICAL_URL,
                SpaceCallUrlPolicy.sanitize(null));

        expect(
                "canonicalHttpsPathAndQueryArePreserved",
                "https://www.spacecallapp.store/shop?q=iphone#top",
                SpaceCallUrlPolicy.sanitize(
                        "https://www.spacecallapp.store/shop?q=iphone#top"));

        expect(
                "httpIsUpgradedToHttps",
                "https://www.spacecallapp.store/my-orders?id=123",
                SpaceCallUrlPolicy.sanitize(
                        "http://www.spacecallapp.store/my-orders?id=123"));

        expect(
                "bareDomainIsCanonicalizedToWww",
                "https://www.spacecallapp.store/product/42",
                SpaceCallUrlPolicy.sanitize(
                        "https://spacecallapp.store/product/42"));

        expect(
                "foreignHostIsRejected",
                SpaceCallUrlPolicy.CANONICAL_URL,
                SpaceCallUrlPolicy.sanitize(
                        "https://evil.example/phishing"));

        expect(
                "lookalikeSubdomainIsRejected",
                SpaceCallUrlPolicy.CANONICAL_URL,
                SpaceCallUrlPolicy.sanitize(
                        "https://www.spacecallapp.store.evil.example/shop"));

        expect(
                "userInfoHostSpoofIsRejected",
                SpaceCallUrlPolicy.CANONICAL_URL,
                SpaceCallUrlPolicy.sanitize(
                        "https://www.spacecallapp.store@evil.example/shop"));

        expect(
                "nonWebSchemeIsRejected",
                SpaceCallUrlPolicy.CANONICAL_URL,
                SpaceCallUrlPolicy.sanitize(
                        "javascript:alert(1)"));

        expect(
                "explicitPortIsRemoved",
                "https://www.spacecallapp.store/shop",
                SpaceCallUrlPolicy.sanitize(
                        "https://www.spacecallapp.store:8443/shop"));

        expect(
                "malformedUrlIsRejected",
                SpaceCallUrlPolicy.CANONICAL_URL,
                SpaceCallUrlPolicy.sanitize(
                        "https://[invalid"));

        expect(
                "encodedPathQueryAndFragmentArePreserved",
                "https://www.spacecallapp.store/product/%D9%87%D8%A7%D8%AA%D9%81?q=a%2Bb%26c#part%202",
                SpaceCallUrlPolicy.sanitize(
                        "https://spacecallapp.store/product/%D9%87%D8%A7%D8%AA%D9%81?q=a%2Bb%26c#part%202"));

        expect(
                "literalUnicodeIsEncodedOnce",
                "https://www.spacecallapp.store/shop?q=%D9%87%D8%A7%D8%AA%D9%81",
                SpaceCallUrlPolicy.sanitize("https://www.spacecallapp.store/shop?q=هاتف"));

        expect(
                "encodedSeparatorsStayEncoded",
                "https://www.spacecallapp.store/product/a%2Fb?q=x%23y%3Fz",
                SpaceCallUrlPolicy.sanitize(
                        "http://www.spacecallapp.store:8443/product/a%2Fb?q=x%23y%3Fz"));

        expect(
                "canonicalAuthorityCannotBeOverriddenByPath",
                "https://www.spacecallapp.store//evil.example/shop",
                SpaceCallUrlPolicy.sanitize("https://www.spacecallapp.store//evil.example/shop"));

        expect(
                "emptyQueryAndFragmentArePreserved",
                "https://www.spacecallapp.store/?#",
                SpaceCallUrlPolicy.sanitize("https://www.spacecallapp.store?#"));

        expect(
                "malformedPercentEncodingIsRejected",
                SpaceCallUrlPolicy.CANONICAL_URL,
                SpaceCallUrlPolicy.sanitize("https://www.spacecallapp.store/shop?q=%ZZ"));

        expect(
                "credentialsAndPortAreRemoved",
                "https://www.spacecallapp.store/shop?q=a%20b",
                SpaceCallUrlPolicy.sanitize("https://user:pass@spacecallapp.store:8443/shop?q=a%20b"));

        System.out.println("Space Call URL policy passed " + checks + " Java 8 security checks.");
    }
}
