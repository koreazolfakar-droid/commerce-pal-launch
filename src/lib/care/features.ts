// Which customer-facing Care entry points exist. Fails closed: anything but a
// literal `true` from the server counts as off. Framework-free.

export type CareFeatures = { tracking: boolean; guestRequests: boolean; portal: boolean };

export const CARE_FEATURES_OFF: CareFeatures = Object.freeze({
  tracking: false,
  guestRequests: false,
  portal: false,
});

export function parseCareFeatures(raw: unknown): CareFeatures {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return CARE_FEATURES_OFF;
  const value = raw as Record<string, unknown>;
  return {
    tracking: value.tracking === true,
    guestRequests: value.guest_requests === true,
    portal: value.portal === true,
  };
}

export type CareEntryRules = {
  anyCare: boolean;
  trackingOn: boolean;
  requestsOn: boolean;
  guestOn: boolean;
  portalOn: boolean;
};

/** One rule per entry point (design spec 6.1). Sign-in is checked by the pages. */
export function careEntryRules(input: {
  build: boolean;
  features: CareFeatures;
  hasGuestSiteKey: boolean;
}): CareEntryRules {
  const { build, features } = input;
  const trackingOn = build && features.tracking;
  const guestRequests = build && features.guestRequests;
  const portalOn = build && features.portal;
  return {
    anyCare: trackingOn || guestRequests || portalOn,
    trackingOn,
    requestsOn: guestRequests || portalOn,
    guestOn: guestRequests && input.hasGuestSiteKey,
    portalOn,
  };
}
