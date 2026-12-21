const GOOGLE_TAG_MANAGER_ORIGIN = "https://www.googletagmanager.com";
// Google's CSP guide for Google Analytics lists https://*.google.com in
// connect-src for the collect endpoint (https://www.google.com/g/collect). Only
// the www host is allowed here, in connect-src alone. The guide pairs its
// regional google.<TLD> and doubleclick hosts with Ads-linked features, and
// lists img-src google.com hosts only for those, so they are left out.
// https://developers.google.com/tag-platform/security/guides/csp
const GOOGLE_COLLECT_ORIGIN = "https://www.google.com";
const GOOGLE_ANALYTICS_ORIGINS = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
];

export interface AnalyticsSources {
  scripts: string[];
  images: string[];
  connections: string[];
}

/** The Google Analytics origins each directive needs, shared by every preset. Empty when analytics is off. */
export function analyticsSources(enabled: boolean): AnalyticsSources {
  if (!enabled) {
    return { scripts: [], images: [], connections: [] };
  }
  return {
    scripts: [GOOGLE_TAG_MANAGER_ORIGIN],
    images: [GOOGLE_TAG_MANAGER_ORIGIN, ...GOOGLE_ANALYTICS_ORIGINS],
    connections: [
      GOOGLE_TAG_MANAGER_ORIGIN,
      ...GOOGLE_ANALYTICS_ORIGINS,
      GOOGLE_COLLECT_ORIGIN,
    ],
  };
}
