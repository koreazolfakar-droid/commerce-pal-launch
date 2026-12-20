import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { CARE_PORTAL_BUILD_ENABLED, careTurnstileSiteKey } from "@/lib/care/env";
import { careEntryRules, type CareEntryRules } from "@/lib/care/features";

import { useCareFeatures } from "./useCareFeatures";

/** The Care entry points to show, from the build switch, the server flags and the session. */
export function useCareEntries(): CareEntryRules & { signedIn: boolean; ready: boolean } {
  const { features, ready } = useCareFeatures();
  const { user } = useCustomerAuth();
  const rules = careEntryRules({
    build: CARE_PORTAL_BUILD_ENABLED,
    features,
    hasGuestSiteKey: Boolean(careTurnstileSiteKey),
  });
  return { ...rules, signedIn: Boolean(user && !user.is_anonymous), ready };
}
