# @neon-pixels/netlify-functions

Helpers for scheduled and background Netlify functions, which run outside the server runtime: each one loads its own environment, starts and flushes error reporting, and can report to a Sentry cron monitor. Functions use the current Netlify handler form, `(request, context) => Response`.

## Install

```sh
pnpm add @neon-pixels/netlify-functions @dotenvx/dotenvx @sentry/node
```

`@dotenvx/dotenvx` and `@sentry/node` are peer dependencies, so your app controls their versions. Supported majors: `@dotenvx/dotenvx` 2 and `@sentry/node` 11. `@dotenvx/dotenvx` is an optional peer: skip it (and the install) when you pass `env: false` or `env: { load }` to `scheduledFunction` (see "Env loading"). Default loading without it fails with an error that names the package. Install `@sentry/node` at the same version as your project's other Sentry SDKs (`@sentry/nuxt`, `@sentry/vue`, and so on) so one copy is installed and they share a client. The package does not import `@neon-pixels/sentry`; the scrubber and environment name are arguments.

## Usage

```ts
import {
  runInBatches,
  scheduledFunction,
} from "@neon-pixels/netlify-functions";
import { MAX_SCRUB_LENGTH, scrubEvent, scrubSpan } from "@neon-pixels/sentry";

export default scheduledFunction(
  {
    name: "purge-expired",
    environment: (deployContext) =>
      deployContext === "production" ? "production" : "preview",
    beforeSend: scrubEvent,
    beforeSendTransaction: scrubEvent,
    beforeSendSpan: scrubSpan,
    maxValueLength: MAX_SCRUB_LENGTH,
    tracesSampleRate: 0.1,
    monitor: {
      slug: "purge-expired",
      schedule: "0 3 * * *",
      checkinMargin: 5,
      maxRuntime: 5,
    },
  },
  async () => {
    const { processed, failures, hasMore } = await runInBatches({
      loadBatch: (limit) => loadExpiredRows(limit),
      handle: (row) => purgeRow(row),
      batchSize: 100,
      timeBudgetMs: 20_000,
    });
    // Item failures are returned, not reported. A non-2xx response records an error check-in.
    return Response.json(
      { processed, hasMore, failed: failures.length },
      { status: failures.length > 0 ? 500 : 200 },
    );
  },
);

// Netlify reads the schedule from source, so keep it an inline literal.
export const config = { schedule: "0 3 * * *" };
```

Wire the scrubber to `beforeSend`, `beforeSendTransaction`, and `beforeSendSpan`, and raise `maxValueLength`: transactions skip `beforeSend`, Sentry 11 streams spans by default (`traceLifecycle: "stream"`) and only `beforeSendSpan` sees them (`beforeSendTransaction` applies when `traceLifecycle` is `"static"`), and Sentry truncates values (250 characters by default) before the scrubber runs, which can cut a secret in half and defeat its patterns.

`scheduledFunction` runs, in order: resolve the deploy context, load env (awaited), start Sentry, run the job (inside the monitor when `monitor` is given), capture any error, flush, rethrow. Without `monitor`, a job that returns a non-2xx `Response` is logged and captured in Sentry with the function name (as the `function` tag) and the status, and the response is returned unchanged. Each function and status is grouped as its own Sentry issue. With `monitor`, nothing extra is logged or captured: the failure is recorded by the error check-in, and so is not recorded at all without a Sentry DSN. The Sentry DSN is read from `SENTRY_DSN` after env is loaded. The job receives `{ request, context, deployContext }`. Sentry starts after env is loaded (the DSN normally lives there), so a failure to resolve the context or load env is rethrown and logged, and reaches Sentry only if a client is already running.

### Cron monitor settings

Besides `slug`, `schedule`, `checkinMargin`, and `maxRuntime`, the `monitor` option (and `withCronMonitor`) accepts three optional settings:

- `failureIssueThreshold`: how many consecutive failed check-ins it takes before Sentry opens an issue.
- `recoveryThreshold`: how many consecutive successful check-ins it takes before Sentry resolves it.
- `timezone`: the tz database name Sentry reads `schedule` in, for example `"America/New_York"`. It does not change when Netlify runs the function (Netlify schedules are in UTC), so set it only to a zone that matches.

```ts
monitor: {
  slug: "sync-feeds",
  schedule: "*/15 * * * *",
  checkinMargin: 5,
  maxRuntime: 5,
  failureIssueThreshold: 3,
  recoveryThreshold: 1,
  timezone: "UTC",
},
```

The monitor settings are sent to Sentry with the check-ins, so every value you pass here overwrites what was set by hand for that monitor in Sentry. A setting you leave out is not sent.

### Env loading

By default `scheduledFunction` decrypts `.env.production` (production) or `.env.dev` (every other context) with dotenvx in strict mode, once per instance. The `env` option changes that. Env loading finishes before Sentry starts, so a failure (a missing key, a missing file, a loader that throws) is rethrown to the caller and logged by the runtime. It is not sent to Sentry unless a client is already running in the process: the DSN usually lives in the env that failed to load. Env loads once per instance and the first call's `env` option wins, so give every `scheduledFunction` in one function the same `env`. The package never logs variable values.

Baked env: the app writes its environment into the bundle at build time, so there is nothing to load and `@dotenvx/dotenvx` need not be installed.

```ts
export default scheduledFunction(
  {
    name: "purge-expired",
    environment: (deployContext) =>
      deployContext === "production" ? "production" : "preview",
    env: false,
  },
  job,
);
```

Custom file for local development: map contexts to files. A context you leave out keeps its default file.

```ts
export default scheduledFunction(
  {
    name: "purge-expired",
    environment: (deployContext) =>
      deployContext === "production" ? "production" : "preview",
    env: { file: { dev: ".env.local" } },
  },
  job,
);
```

`file` also takes a function of the deploy context. For full control, `env: { load: (deployContext) => ... }` replaces dotenvx (it may be async, and dotenvx is never imported):

```ts
export default scheduledFunction(
  {
    name: "purge-expired",
    environment: (deployContext) =>
      deployContext === "production" ? "production" : "preview",
    env: {
      load: async (deployContext) => {
        process.env.DATABASE_URL = await readSecret(deployContext);
      },
    },
  },
  job,
);
```

### Async workloads

An async workload's handler receives an event, not a Netlify function context, so `resolveDeployContext` has nothing to read. Send the deploy context in the event data from the function that enqueues the workload (a scheduled or HTTP function, which does have the context), then pass it back in as the `context` argument. Call this from the handler you register with Netlify Async Workloads, with the event data it receives:

```ts
const run = scheduledFunction(
  {
    name: "reindex",
    environment: (deployContext) =>
      deployContext === "production" ? "production" : "preview",
    env: false,
  },
  async ({ deployContext }) => {
    await reindex(deployContext);
    return new Response("ok");
  },
);

export const runReindex = (eventData: { deployContext: string }) =>
  run(new Request("https://workload.invalid/"), {
    deploy: { context: eventData.deployContext },
  });
```

A workload retries when its handler throws, not on a non-2xx `Response`, so throw from the job to fail the run.

### Release

Give `scheduledFunction` a `release` (a string, or a function of the deploy context like `environment`; an empty value passes no `release` to the SDK) so events from functions carry one. Without it, an issue you resolve "in the next release" is not reopened when the error continues after the deploy.

Netlify sets `COMMIT_REF` only during the build, so the function cannot read it at run time. Write it into a module during the build and import that module from the function, so the bundler inlines it. Keep the module outside `netlify/functions/`, where every top-level file is deployed as its own function. Add `scripts/write-release.mjs`:

```js
import { writeFileSync } from "node:fs";

const release = process.env.COMMIT_REF ?? "";
writeFileSync(
  new URL("../netlify/release.generated.ts", import.meta.url),
  `export const RELEASE = ${JSON.stringify(release)};\n`,
);
```

Run it before the app build, and gitignore the generated file:

```toml
# netlify.toml
[build]
  command = "node scripts/write-release.mjs && pnpm build"
```

```ts
import { RELEASE } from "../release.generated.js";

export default scheduledFunction(
  {
    name: "purge-expired",
    environment: (deployContext) =>
      deployContext === "production" ? "production" : "preview",
    release: RELEASE,
  },
  job,
);
```

The file is gitignored, so run the script once locally (`node scripts/write-release.mjs`) and before any CI type check or test step, or the import does not resolve. With `COMMIT_REF` unset it writes an empty string, which passes no `release` to the SDK, so it falls back to its own detection (`SENTRY_RELEASE`, then known CI variables). Use the same commit value for the release your app's Sentry build step creates, or the function events will not match the release's deploy.

### API

- `resolveDeployContext(context)` reads `context.deploy.context` and returns `production`, `deploy-preview`, `branch-deploy`, or `dev`. It throws when the value is missing or unknown, because guessing could load the wrong env file.
- `loadFunctionEnv(deployContext, options?)` returns a promise. It decrypts `.env.production` (production) or `.env.dev` (everything else) with dotenvx in strict mode, once per instance, or runs `options.load`, or uses the file chosen by `options.file` (see "Env loading"). It rejects when loading fails, and with an error naming `@dotenvx/dotenvx` when it is needed but not installed. `scheduledFunction` calls it for you; you only need it to load env outside a scheduled function, and you must now `await` it. Bundle both files with the function (`included_files` in `netlify.toml`) and set the matching `DOTENV_PRIVATE_KEY_*` variables in the Functions scope.
- `initFunctionSentry({ dsn, environment, release, beforeSend, beforeSendTransaction, beforeSendSpan, traceLifecycle, maxValueLength, tracesSampleRate })` starts the Sentry Node SDK once and never throws. `release` is a string; an empty or missing value passes no `release` to the SDK, which then falls back to its own detection (`SENTRY_RELEASE`, then known CI variables). Without a DSN it logs once and does nothing. It logs one error, and still starts, when `tracesSampleRate` is above 0 and `beforeSend` is given without the trace hook for the active lifecycle (`beforeSendSpan` for the default `"stream"`, `beforeSendTransaction` for `"static"`).
- `flushFunctionSentry(timeoutMs = 2000)` waits for queued events and never throws. A timeout is logged.
- `withCronMonitor({ slug, schedule, checkinMargin, maxRuntime, failureIssueThreshold?, recoveryThreshold?, timezone? }, job)` sends an `in_progress` check-in, runs the job, then sends `ok` or `error`. A throw or a non-2xx response counts as `error`, and a job that returns nothing counts as `ok`; the original response or error passes through. Without a DSN it runs the job with no check-ins. `schedule` is a crontab expression; the margin and runtime are in minutes. The last three are optional and are also accepted by `scheduledFunction`'s `monitor` (see "Cron monitor settings").
- `runInBatches({ loadBatch, handle, batchSize, timeBudgetMs })` loads up to `batchSize` items at a time until `loadBatch` returns none or the budget is spent (checked between batches). It returns `{ processed, failures, hasMore }`. One failed item does not stop its batch; a batch with failures ends the run with `hasMore: true`, so make `loadBatch` skip items that failed or were already handled. Failures are not reported automatically, and an error thrown by `loadBatch` propagates without the partial counts.
