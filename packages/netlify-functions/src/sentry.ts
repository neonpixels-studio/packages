import * as Sentry from "@sentry/node";

export const DEFAULT_FLUSH_TIMEOUT_MS = 2000;

export type FunctionSentryOptions = {
  dsn: string | undefined;
  environment: string;
  // Netlify sets COMMIT_REF only during the build, so bake it into the bundle
  // and pass it here. An empty value is omitted, so the SDK
  // falls back to its own detection (SENTRY_RELEASE, then known CI variables).
  release?: string;
  beforeSend?: NonNullable<Sentry.NodeOptions["beforeSend"]>;
  // Transactions skip beforeSend, so scrub them here.
  beforeSendTransaction?: NonNullable<
    Sentry.NodeOptions["beforeSendTransaction"]
  >;
  // Spans are streamed (not sent inside transactions) unless traceLifecycle is
  // "static", and only beforeSendSpan sees them.
  beforeSendSpan?: NonNullable<Sentry.NodeOptions["beforeSendSpan"]>;
  traceLifecycle?: NonNullable<Sentry.NodeOptions["traceLifecycle"]>;
  // Sentry truncates values before beforeSend runs; raise this so a scrubber
  // sees whole values.
  maxValueLength?: number;
  tracesSampleRate?: number;
};

let initialized = false;

// Mirrors the Sentry SDK, which treats anything but "static" as "stream".
const DEFAULT_TRACE_LIFECYCLE = "stream";
const STATIC_TRACE_LIFECYCLE = "static";

function logWhenTracesAreUnscrubbed(options: FunctionSentryOptions): void {
  const tracing = (options.tracesSampleRate ?? 0) > 0;
  if (!tracing || !options.beforeSend) {
    return;
  }
  const lifecycle = options.traceLifecycle ?? DEFAULT_TRACE_LIFECYCLE;
  const requiredHook =
    lifecycle === STATIC_TRACE_LIFECYCLE
      ? "beforeSendTransaction"
      : "beforeSendSpan";
  if (options[requiredHook]) {
    return;
  }
  console.error(
    `Sentry tracing is on and beforeSend is set without ${requiredHook}; traces will not be scrubbed.`,
  );
}

// Never throws: reporting must not break the job it observes.
export function initFunctionSentry(options: FunctionSentryOptions): void {
  if (initialized) {
    return;
  }
  if (!options.dsn) {
    initialized = true;
    console.error(
      "Sentry DSN is not set; error reporting is disabled for this instance.",
    );
    return;
  }
  try {
    Sentry.init({
      dsn: options.dsn,
      environment: options.environment,
      ...(options.release ? { release: options.release } : {}),
      beforeSend: options.beforeSend,
      beforeSendTransaction: options.beforeSendTransaction,
      beforeSendSpan: options.beforeSendSpan,
      traceLifecycle: options.traceLifecycle,
      maxValueLength: options.maxValueLength,
      tracesSampleRate: options.tracesSampleRate,
    });
    initialized = true;
    logWhenTracesAreUnscrubbed(options);
  } catch (initError) {
    console.error("Failed to initialize Sentry", initError);
  }
}

// Queued events leave the process asynchronously and a function's runtime is
// frozen once its handler settles, so flush before returning. Never throws, so
// a failed flush cannot replace the error the handler is already failing with.
export async function flushFunctionSentry(
  timeoutMs: number = DEFAULT_FLUSH_TIMEOUT_MS,
): Promise<void> {
  // With no client flush() resolves false, which is not a timeout.
  if (!Sentry.getClient()) {
    return;
  }
  try {
    const flushed = await Sentry.flush(timeoutMs);
    if (!flushed) {
      console.error(
        "Sentry flush timed out; queued events may have been dropped",
      );
    }
  } catch (flushError) {
    console.error("Failed to flush Sentry", flushError);
  }
}

// Never throws. `fingerprint` overrides Sentry's default grouping.
export function captureFunctionError(
  error: unknown,
  functionName: string,
  fingerprint?: string[],
): void {
  try {
    Sentry.captureException(error, {
      tags: { function: functionName },
      ...(fingerprint ? { fingerprint } : {}),
    });
  } catch (captureError) {
    console.error("Failed to capture error in Sentry", captureError);
  }
}
