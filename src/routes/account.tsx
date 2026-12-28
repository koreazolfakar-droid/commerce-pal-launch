import { createFileRoute } from "@tanstack/react-router";
import { UserRound } from "lucide-react";

import { AccountHome } from "@/components/customer-account/AccountHome";
import { useCustomerAccount } from "@/components/customer-account/CustomerAccountProvider";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { StoreLayout } from "@/components/StoreLayout";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import { absoluteUrl, canonicalLink } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: `My account — ${STORE_NAME}` },
      {
        name: "description",
        content: `Your ${STORE_NAME} orders, saved items, delivery addresses and preferences.`,
      },
      { property: "og:title", content: `My account — ${STORE_NAME}` },
      { property: "og:type", content: "website" },
      { property: "og:url", content: absoluteUrl("/account") },
      { name: "robots", content: "noindex, follow" },
    ],
    links: [canonicalLink("/account")],
  }),
  component: AccountPage,
});

const COPY = {
  en: {
    loading: "Loading your account…",
    signInTitle: "Sign in to your account",
    signInBody: "Track orders, keep your delivery addresses and pick up where you left off.",
    signIn: "Sign in",
  },
  ar: {
    loading: "جارٍ تحميل حسابك…",
    signInTitle: "سجّل دخولك",
    signInBody: "تابع طلباتك واحفظ عناوين التوصيل وكمّل من حيث وقفت.",
    signIn: "تسجيل الدخول",
  },
} as const;

/** Shareable, bookmarkable account page; the header button still opens the same view as a sheet. */
function AccountPage() {
  const { language } = useLanguage();
  const copy = COPY[language === "ar" ? "ar" : "en"];
  const { user, loading, openAuth } = useCustomerAuth();
  const { openAccountHub, openAddressBook } = useCustomerAccount();

  return (
    <StoreLayout>
      <div className="store-page-shell mx-auto max-w-5xl px-4 py-7 sm:py-10">
        {loading ? (
          <p className="text-sm text-muted-foreground" role="status">
            {copy.loading}
          </p>
        ) : user ? (
          <AccountHome
            variant="page"
            onClose={() => undefined}
            onEditProfile={() => openAccountHub("profile")}
            onOpenAddresses={openAddressBook}
          />
        ) : (
          <div
            className="mx-auto flex max-w-md flex-col items-center rounded-xl border border-border bg-card px-6 py-12 text-center"
            data-testid="account-signed-out"
          >
            <UserRound className="h-10 w-10 text-muted-foreground/40" aria-hidden="true" />
            <h1 className="store-page-title mt-4 text-xl font-semibold">{copy.signInTitle}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{copy.signInBody}</p>
            <Button className="mt-5 min-h-11 px-6" onClick={() => openAuth()}>
              {copy.signIn}
            </Button>
          </div>
        )}
      </div>
    </StoreLayout>
  );
}
