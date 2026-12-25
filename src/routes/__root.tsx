import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  ScriptOnce,
  Scripts,
} from "@tanstack/react-router";
import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { LANGUAGE_INIT_SCRIPT, LanguageProvider, useLanguage } from "@/lib/i18n";
import { CARE_TRACK_FRAGMENT_SCRIPT } from "@/lib/care/trackingLink";

import { absoluteUrl } from "@/lib/seo";

import appCss from "../styles.css?url";
import {
  CustomerAccountProvider,
  useCustomerAccount,
} from "@/components/customer-account/CustomerAccountProvider";
import { SupportChatRoot } from "@/components/support/SupportChatContext";
import {
  CustomerAuthProvider,
  useCustomerAuth,
} from "@/components/customer-auth/CustomerAuthProvider";
import { DeferredToaster } from "@/components/DeferredToaster";
import { useCartSync } from "@/hooks/useCartSync";
import { usePersistedStoreHydration } from "@/hooks/usePersistedStoreHydration";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { reportRuntimeError } from "../lib/runtime-error-reporting";
import { STORE_NAME } from "@/lib/storeConfig";
import { buildContentSecurityPolicy } from "@/lib/contentSecurityPolicy";
import { importWithChunkRecovery } from "@/lib/lazyChunkRecovery";
import plexSansLatin400 from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2?url";

// The latin regular face is used by every page's first paint; preloading it
// starts the download alongside the stylesheet instead of after it.
const PRIMARY_FONT_URL = plexSansLatin400;

function NotFoundComponent() {
  const { t } = useLanguage();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{t("pageNotFound")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("pageNotFoundDetail")}</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("goHome")}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const { t } = useLanguage();
  useEffect(() => {
    reportRuntimeError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t("somethingWentWrong")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("pageErrorDetail")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (
                typeof window !== "undefined" &&
                window.location.pathname.startsWith("/dashboard")
              ) {
                window.location.reload();
                return;
              }
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("tryAgain")}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {t("goHome")}
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  headers: ({ ssr }) => {
    const nonce = ssr?.nonce;
    if (!nonce) return undefined;
    return {
      "Content-Security-Policy": buildContentSecurityPolicy(nonce),
    };
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { title: STORE_NAME },
      {
        name: "description",
        content: `Shop phones, tablets, audio, wearables and accessories in Lebanon from ${STORE_NAME}.`,
      },
      {
        name: "robots",
        content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
      },
      { property: "og:title", content: STORE_NAME },
      {
        property: "og:description",
        content: `Shop phones, tablets, audio, wearables and accessories in Lebanon from ${STORE_NAME}.`,
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: STORE_NAME },
      { property: "og:locale", content: "en_LB" },
      { property: "og:locale:alternate", content: "ar_LB" },
      { property: "og:image", content: absoluteUrl("/logo.svg") },
      { name: "twitter:image", content: absoluteUrl("/logo.svg") },
      { name: "twitter:card", content: "summary_large_image" },
    ],

    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "preload",
        href: PRIMARY_FONT_URL,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "preconnect",
        href: "https://rtwyankpxtffqqrasyzw.supabase.co",
        crossOrigin: "anonymous",
      },
      { rel: "icon", href: "/logo.svg", type: "image/svg+xml" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // Lets the storefront type scale (src/store-type-scale.css) reach dialogs and
  // drawers outside the store layout while leaving the dashboard untouched.
  const surface = useRouterState({
    select: (state) =>
      state.location.pathname === "/dashboard" || state.location.pathname.startsWith("/dashboard/")
        ? "dashboard"
        : "store",
  });
  return (
    <html lang="en" data-surface={surface} suppressHydrationWarning>
      <head>
        <ScriptOnce>{THEME_INIT_SCRIPT}</ScriptOnce>
        <ScriptOnce>{LANGUAGE_INIT_SCRIPT}</ScriptOnce>
        {/* Moves a Care tracking link's code out of the address bar before the router starts. */}
        <ScriptOnce>{CARE_TRACK_FRAGMENT_SCRIPT}</ScriptOnce>
        <HeadContent />
      </head>
      <body>
        <LanguageProvider>
          <LocalizedDocument />
          {children}
        </LanguageProvider>
        <Scripts />
      </body>
    </html>
  );
}

const LazyCustomerAuthDialog = lazy(() =>
  importWithChunkRecovery("customer-auth-dialog", () =>
    import("@/components/customer-auth/CustomerAuthDialog").then(({ CustomerAuthDialog }) => ({
      default: CustomerAuthDialog,
    })),
  ),
);

const LazyCustomerAddressHub = lazy(() =>
  importWithChunkRecovery("customer-address-hub", () =>
    import("@/components/customer-account/CustomerAddressHub").then(({ CustomerAddressHub }) => ({
      default: CustomerAddressHub,
    })),
  ),
);

function DeferredCustomerOverlays() {
  const { authOpen } = useCustomerAuth();
  const { addressBookOpen } = useCustomerAccount();

  if (!authOpen && !addressBookOpen) return null;

  return (
    <Suspense fallback={null}>
      {authOpen ? <LazyCustomerAuthDialog /> : null}
      {addressBookOpen ? <LazyCustomerAddressHub /> : null}
    </Suspense>
  );
}

function StoreNavigationProgress() {
  const { language } = useLanguage();
  const pending = useRouterState({
    select: (state) => state.status === "pending" && !!state.resolvedLocation &&
      state.resolvedLocation.pathname !== state.location.pathname,
  });
  if (!pending) return null;
  return (
    <div
      role="progressbar"
      aria-label={language === "ar" ? "جارٍ فتح الصفحة" : "Opening page"}
      className="pointer-events-none fixed inset-x-0 top-0 z-[150] h-1 bg-primary/20"
    >
      <div className="h-full w-2/3 bg-primary motion-safe:animate-pulse" />
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const dashboardRoute = useRouterState({
    select: (state) =>
      state.location.pathname === "/dashboard" || state.location.pathname.startsWith("/dashboard/"),
  });
  usePersistedStoreHydration();
  useCartSync();

  return (
    <QueryClientProvider client={queryClient}>
      <CustomerAuthProvider>
        <CustomerAccountProvider>
          {/* Shared with the account sheet, which renders outside the store layout. */}
          <SupportChatRoot enabled={!dashboardRoute}>
            {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
            <Outlet />
            <DeferredCustomerOverlays />
          </SupportChatRoot>
        </CustomerAccountProvider>
      </CustomerAuthProvider>
      {dashboardRoute ? null : <StoreNavigationProgress />}
      {dashboardRoute ? null : <DeferredToaster />}
    </QueryClientProvider>
  );
}

function LocalizedDocument() {
  const { language, direction } = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = direction;
  }, [language, direction]);
  return null;
}
