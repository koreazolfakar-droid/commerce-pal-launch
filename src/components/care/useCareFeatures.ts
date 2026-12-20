import { useQuery } from "@tanstack/react-query";

import { fetchCareFeatures } from "@/lib/care/api";
import { CARE_PORTAL_BUILD_ENABLED } from "@/lib/care/env";
import { CARE_FEATURES_OFF, parseCareFeatures, type CareFeatures } from "@/lib/care/features";

const STORAGE_KEY = "space-call:care-features";
const FRESH_MS = 5 * 60 * 1000;

function readCopy(): CareFeatures | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const value = JSON.parse(raw) as { at?: unknown; features?: unknown };
    if (typeof value.at !== "number" || Date.now() - value.at > FRESH_MS || value.at > Date.now()) {
      return undefined;
    }
    return parseCareFeatures({
      tracking: (value.features as CareFeatures | undefined)?.tracking,
      guest_requests: (value.features as CareFeatures | undefined)?.guestRequests,
      portal: (value.features as CareFeatures | undefined)?.portal,
    });
  } catch {
    return undefined;
  }
}

function writeCopy(features: CareFeatures) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), features }));
  } catch {
    // Storage full or blocked: the next page load asks again.
  }
}

/**
 * Which Care entry points the server allows right now. Fails closed: while
 * loading, when the build switch is off and after any error, everything is off.
 */
export function useCareFeatures(): { features: CareFeatures; ready: boolean } {
  const query = useQuery({
    queryKey: ["care-features"],
    enabled: CARE_PORTAL_BUILD_ENABLED,
    staleTime: FRESH_MS,
    retry: 0,
    // The stored copy is read inside the query, after hydration, so the server
    // and the first client render agree (both "off").
    queryFn: async () => {
      const copy = readCopy();
      if (copy) return copy;
      try {
        const features = await fetchCareFeatures();
        writeCopy(features);
        return features;
      } catch {
        return CARE_FEATURES_OFF;
      }
    },
  });
  if (!CARE_PORTAL_BUILD_ENABLED) return { features: CARE_FEATURES_OFF, ready: true };
  return { features: query.data ?? CARE_FEATURES_OFF, ready: query.data !== undefined };
}
