import * as Sentry from "@sentry/nuxt";
import { resolveScrubber } from "../../shared/lib/sentry-scrubber.ts";

// Defaults are already true in the SDK; kept explicit so a future SDK default
// change cannot weaken privacy.
const REPLAY_PRIVACY_OPTIONS = {
  maskAllText: true,
  maskAllInputs: true,
  blockAllMedia: true,
} as const;

// Start and stop share one queue because stop() is async (it flushes first),
// and a quick stop then start must not let the old stop tear down the new
// recording.
let operationQueue: Promise<void> = Promise.resolve();

function enqueue(operation: () => void | Promise<void>): Promise<void> {
  operationQueue = operationQueue.then(operation).catch((error: unknown) => {
    console.warn("[sentry-replay] replay operation failed", error);
  });
  return operationQueue;
}

function isSentryEnabled(): boolean {
  return Boolean(Sentry.getClient()?.getOptions().dsn);
}

// Read from the client so a restart samples with the same rates as the first start.
function readSampleRates() {
  const options = Sentry.getClient<Sentry.BrowserClient>()?.getOptions();
  return {
    session: options?.replaysSessionSampleRate ?? 0,
    onError: options?.replaysOnErrorSampleRate ?? 0,
  };
}

type ReplayMode = "session" | "buffer" | "none";
type ReplayIntegration = NonNullable<ReturnType<typeof Sentry.getReplay>>;

const URL_CHANGE_EVENTS = ["hashchange", "popstate"] as const;

// What the app asked for. The URL rule only pauses and resumes this; it never
// starts Replay the app did not request.
let replayRequested = false;
let requestedScrubPatterns: readonly string[] = [];
// True while recording is held back because the page URL has a query or fragment.
let pausedForUrl = false;
// The sample decision of the app's last start, reused by every URL resume so a
// visitor moving between clean and tokened pages does not get new rolls.
let resumeMode: ReplayMode | undefined;
let urlWatchInstalled = false;

function rollReplayMode(): ReplayMode {
  const rates = readSampleRates();
  if (Math.random() < rates.session) {
    return "session";
  }
  // The SDK rolls the on-error rate itself when an error occurs while buffering.
  return rates.onError > 0 ? "buffer" : "none";
}

function applyReplayMode(replay: ReplayIntegration, mode: ReplayMode): void {
  if (mode === "session") {
    replay.start();
    return;
  }
  if (mode === "buffer") {
    replay.startBuffering();
  }
}

// start() ignores sampling, so reapply the session sample decision on a
// restart; an unsampled session buffers for error replays instead.
function restartReplay(replay: ReplayIntegration) {
  if (replay.getReplayId()) {
    return;
  }
  resumeMode = rollReplayMode();
  applyReplayMode(replay, resumeMode);
}

// The recorded page URL (query string and fragment included) lands in the
// rrweb meta event, which no public Replay option can scrub.
function isUrlRestricted(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const { search, hash } = window.location;
  return search !== "" || hash !== "";
}

function pauseForUrl(): Promise<void> | undefined {
  if (pausedForUrl) {
    return undefined;
  }
  pausedForUrl = true;
  const replay = Sentry.getReplay();
  if (!replay) {
    return undefined;
  }
  // An integration that is not recording was sampled out by the SDK.
  const mode = replay.getRecordingMode();
  resumeMode = mode ?? "none";
  return mode ? replay.stop() : undefined;
}

function resumeForUrl(): void {
  if (!pausedForUrl) {
    return;
  }
  pausedForUrl = false;
  const replay = Sentry.getReplay();
  if (!replay || resumeMode === undefined) {
    startReplayNow();
    return;
  }
  if (replay.getReplayId()) {
    return;
  }
  applyReplayMode(replay, resumeMode);
}

function applyUrlRule(): Promise<void> | undefined {
  if (!replayRequested) {
    return undefined;
  }
  if (isUrlRestricted()) {
    return pauseForUrl();
  }
  resumeForUrl();
  return undefined;
}

function syncReplayWithUrl(): void {
  if (!replayRequested) {
    return;
  }
  void enqueue(applyUrlRule);
}

// Installed once, on the first start with a DSN. Router navigations do not fire
// DOM events, so the router hook covers them; the DOM events cover back and
// forward and plain `<a href="#section">` links.
function watchUrlChanges(): void {
  if (urlWatchInstalled || typeof window === "undefined") {
    return;
  }
  // Look the router up first: if that throws, nothing is half installed.
  const router = useRouter();
  for (const eventName of URL_CHANGE_EVENTS) {
    window.addEventListener(eventName, syncReplayWithUrl);
  }
  router.afterEach(syncReplayWithUrl);
  urlWatchInstalled = true;
}

// Resets the sample decision in the queue, not at the call, so a pause that
// was queued before this start cannot leave the previous session's decision.
function startReplayForUrl(): void {
  resumeMode = undefined;
  if (isUrlRestricted()) {
    pausedForUrl = true;
    return;
  }
  pausedForUrl = false;
  startReplayNow();
}

function startReplayNow(): void {
  const existingReplay = Sentry.getReplay();
  if (existingReplay) {
    restartReplay(existingReplay);
    return;
  }
  Sentry.addIntegration(
    Sentry.replayIntegration({
      ...REPLAY_PRIVACY_OPTIONS,
      beforeAddRecordingEvent: resolveScrubber(requestedScrubPatterns)
        .scrubRecordingEvent,
    }),
  );
}

/**
 * Starts Session Replay by adding the integration on the first call. Safe to
 * call twice, and does nothing when the DSN is empty. The Replay code is part
 * of the `@sentry/nuxt` client bundle; it is only started here.
 *
 * Replay records only while the page URL has no query string or fragment: on
 * such a URL the start is held back, and recording pauses and resumes as the
 * visitor moves between URLs.
 */
export function startSentryReplay(): Promise<void> {
  if (!Sentry.getClient()) {
    console.warn(
      "[sentry-replay] Sentry client not initialised; replay not started",
    );
    return Promise.resolve();
  }
  if (!isSentryEnabled()) {
    return Promise.resolve();
  }
  // Read here: useRuntimeConfig() needs the Nuxt context, which the queue may have left.
  const { scrubPatterns } = useRuntimeConfig().public.sentry;
  replayRequested = true;
  requestedScrubPatterns = scrubPatterns;
  watchUrlChanges();
  return enqueue(() => startReplayForUrl());
}

/**
 * Stops recording. Safe to call when Replay never started, and does nothing
 * when the DSN is empty.
 */
export function stopSentryReplay(): Promise<void> {
  if (!isSentryEnabled()) {
    return Promise.resolve();
  }
  replayRequested = false;
  pausedForUrl = false;
  resumeMode = undefined;
  return enqueue(() => Sentry.getReplay()?.stop());
}
