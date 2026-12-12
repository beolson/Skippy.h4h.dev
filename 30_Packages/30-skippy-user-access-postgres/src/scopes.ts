/**
 * The only place that maps features to provider scopes and back. Features are what callers ask
 * for (`calendar.read`, `calendar.write`); scopes are what the provider grants.
 */

export type Provider = "google" | "apple";

/** The features a grant can cover. */
export const knownFeatures = ["calendar.read", "calendar.write"] as const;
export type Feature = (typeof knownFeatures)[number];

const isFeature = (feature: string): feature is Feature =>
  (knownFeatures as ReadonlyArray<string>).includes(feature);

const google = "https://www.googleapis.com/auth/";
export const googleScopes = {
  calendar: `${google}calendar`,
  readonly: `${google}calendar.readonly`,
  events: `${google}calendar.events`,
} as const;

/** An Apple app-specific password is one grant over CalDAV, which covers every feature. */
export const appleScope = "caldav";

/** The scope to ask for, for each feature. */
const requested: Record<Provider, Record<Feature, string>> = {
  google: { "calendar.read": googleScopes.readonly, "calendar.write": googleScopes.events },
  apple: { "calendar.read": appleScope, "calendar.write": appleScope },
};

/** The scopes that each cover a feature: any one of them is enough. */
const covering: Record<Provider, Record<Feature, ReadonlyArray<string>>> = {
  google: {
    "calendar.read": [googleScopes.readonly, googleScopes.calendar],
    "calendar.write": [googleScopes.events, googleScopes.calendar],
  },
  apple: { "calendar.read": [appleScope], "calendar.write": [appleScope] },
};

/** The scopes to ask for the features, and the features this module does not know. */
export const scopesFor = (
  provider: Provider,
  features: ReadonlyArray<string>,
): { readonly scopes: ReadonlyArray<string>; readonly unknown: ReadonlyArray<string> } => ({
  scopes: [...new Set(features.filter(isFeature).map((feature) => requested[provider][feature]))],
  unknown: features.filter((feature) => !isFeature(feature)),
});

/** The features the granted scopes cover. */
export const featuresCovered = (
  provider: Provider,
  scopes: ReadonlyArray<string>,
): ReadonlyArray<Feature> =>
  knownFeatures.filter((feature) =>
    covering[provider][feature].some((scope) => scopes.includes(scope)),
  );
