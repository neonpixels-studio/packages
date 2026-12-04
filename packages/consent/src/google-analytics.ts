import type { BrowserWindow } from "./types.ts";

export const GTAG_SCRIPT_URL = "https://www.googletagmanager.com/gtag/js";

export interface ScriptElementLike {
  async: boolean;
  src: string;
}

export interface AnalyticsDocument {
  createElement(tagName: "script"): ScriptElementLike;
  head: { appendChild(node: never): unknown };
}

export interface AnalyticsBrowser {
  document: AnalyticsDocument;
  window: BrowserWindow;
}

interface DataLayerWindow {
  dataLayer?: unknown[];
  [flag: string]: unknown;
}

const configuredIds = new WeakMap<object, Set<string>>();

export function disableFlagName(measurementId: string): string {
  return `ga-disable-${measurementId}`;
}

/** Sets the flag gtag.js checks before sending anything. */
export function setAnalyticsDisabled(
  browserWindow: BrowserWindow,
  measurementId: string,
  disabled: boolean,
) {
  (browserWindow as DataLayerWindow)[disableFlagName(measurementId)] = disabled;
}

/**
 * Turns Google Analytics off for a measurement id by setting the flag gtag.js
 * checks. It writes nothing to storage or cookies, so no consent choice is
 * recorded. Use it to react to a withdrawal made elsewhere; use deny() to
 * record a denial. It disables only the id given: call it for every id loaded.
 */
export function disableGoogleAnalytics(
  browserWindow: BrowserWindow,
  measurementId: string,
) {
  setAnalyticsDisabled(browserWindow, measurementId, true);
}

/** Switches off every measurement id this package configured on the window. */
export function disableConfiguredAnalytics(browserWindow: BrowserWindow) {
  for (const measurementId of configuredIds.get(browserWindow) ?? []) {
    disableGoogleAnalytics(browserWindow, measurementId);
  }
}

// gtag.js only understands the `arguments` object, not an array.
function queueCommand(dataLayer: unknown[], ...args: unknown[]) {
  function gtag(..._args: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  }
  gtag(...args);
}

function hasEnabledAnalytics(browserWindow: BrowserWindow): boolean {
  const target = browserWindow as DataLayerWindow;
  const measurementIds = Array.from(configuredIds.get(browserWindow) ?? []);
  return (
    measurementIds.length > 0 &&
    measurementIds.every(
      (measurementId) => target[disableFlagName(measurementId)] !== true,
    )
  );
}

/**
 * Queues a gtag `event` command on a window that loadGoogleAnalytics has
 * configured. It does nothing before the tag is loaded or once analytics is
 * disabled (after deny()), so nothing queued before a grant is sent after a
 * later one. It never throws.
 */
export function trackGoogleAnalyticsEvent(
  browserWindow: BrowserWindow,
  eventName: string,
  params?: Record<string, unknown>,
) {
  try {
    const dataLayer = (browserWindow as DataLayerWindow).dataLayer;
    if (!Array.isArray(dataLayer) || !hasEnabledAnalytics(browserWindow)) {
      return;
    }
    if (params === undefined) {
      queueCommand(dataLayer, "event", eventName);
      return;
    }
    queueCommand(dataLayer, "event", eventName, params);
  } catch {
    // Analytics must never break the app.
  }
}

/**
 * Injects gtag.js once per window, however often it is called. Google signals
 * and ad personalization are off. No Consent Mode commands are sent: the
 * caller loads this only after a grant. A second, different measurement id on
 * the same window is configured without a second tag.
 */
export function loadGoogleAnalytics(
  measurementId: string,
  { document, window }: AnalyticsBrowser,
) {
  setAnalyticsDisabled(window, measurementId, false);
  const known = configuredIds.get(window);
  if (known?.has(measurementId)) {
    return;
  }
  // Inject first: if it throws, nothing is queued or recorded and a later call retries.
  if (known === undefined) {
    appendScript(document, measurementId);
  }
  const target = window as DataLayerWindow;
  const dataLayer = (target.dataLayer ??= []);
  if (known === undefined) {
    queueCommand(dataLayer, "js", new Date());
  }
  queueCommand(dataLayer, "config", measurementId, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  configuredIds.set(window, (known ?? new Set()).add(measurementId));
}

function appendScript(document: AnalyticsDocument, measurementId: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = `${GTAG_SCRIPT_URL}?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(script as never);
}
