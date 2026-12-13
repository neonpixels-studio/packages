import { withCronMonitor, type CronMonitorOptions } from "./cronMonitor.ts";
import {
  resolveDeployContext,
  type DeployContext,
  type NetlifyFunctionContext,
} from "./deployContext.ts";
import { loadFunctionEnv, type FunctionEnvOptions } from "./env.ts";
import {
  captureFunctionError,
  flushFunctionSentry,
  initFunctionSentry,
  type FunctionSentryOptions,
} from "./sentry.ts";

export type ScheduledFunctionOptions = {
  name: string;
  // Omit to run without a cron monitor.
  monitor?: CronMonitorOptions;
  // Omit to decrypt `.env.production` or `.env.dev` with dotenvx. `false` skips
  // loading (env baked in at build time), `{ file }` picks the dotenvx file per
  // deploy context, `{ load }` supplies your own loader. Only the default and
  // `{ file }` import `@dotenvx/dotenvx`.
  env?: FunctionEnvOptions;
  // Maps the deploy context to the Sentry environment name.
  environment: (deployContext: DeployContext) => string;
  // A string, or a function of the deploy context. Empty passes no release to the SDK.
  release?: string | ((deployContext: DeployContext) => string | undefined);
  beforeSend?: FunctionSentryOptions["beforeSend"];
  beforeSendTransaction?: FunctionSentryOptions["beforeSendTransaction"];
  beforeSendSpan?: FunctionSentryOptions["beforeSendSpan"];
  traceLifecycle?: FunctionSentryOptions["traceLifecycle"];
  maxValueLength?: FunctionSentryOptions["maxValueLength"];
  tracesSampleRate?: number;
};

export type ScheduledJobArguments = {
  request: Request;
  context: NetlifyFunctionContext;
  deployContext: DeployContext;
};

export type ScheduledJob = (
  jobArguments: ScheduledJobArguments,
) => Promise<Response>;

function resolveRelease(
  options: ScheduledFunctionOptions,
  deployContext: DeployContext,
): string | undefined {
  if (typeof options.release === "function") {
    return options.release(deployContext);
  }
  return options.release;
}

async function loadEnv(
  options: ScheduledFunctionOptions,
  deployContext: DeployContext,
): Promise<void> {
  if (options.env === false) {
    return;
  }
  await loadFunctionEnv(deployContext, options.env);
}

function runJob(
  options: ScheduledFunctionOptions,
  job: ScheduledJob,
  jobArguments: ScheduledJobArguments,
): Promise<Response> {
  if (!options.monitor) {
    return job(jobArguments);
  }
  return withCronMonitor(options.monitor, () => job(jobArguments));
}

// Order: resolve the deploy context, load env, start Sentry, run the job
// (inside the monitor when given), capture any error, flush, rethrow. The
// error is rethrown because only an uncaught exception marks a scheduled run
// as failed in Netlify. Env loads before Sentry starts (the DSN normally lives
// in it), so an env failure is rethrown to the caller and reaches Sentry only if a client is already running.
export function scheduledFunction(
  options: ScheduledFunctionOptions,
  job: ScheduledJob,
): (request: Request, context: NetlifyFunctionContext) => Promise<Response> {
  return async (request, context) => {
    try {
      const deployContext = resolveDeployContext(context);
      await loadEnv(options, deployContext);
      initFunctionSentry({
        dsn: process.env.SENTRY_DSN,
        environment: options.environment(deployContext),
        release: resolveRelease(options, deployContext),
        beforeSend: options.beforeSend,
        beforeSendTransaction: options.beforeSendTransaction,
        beforeSendSpan: options.beforeSendSpan,
        traceLifecycle: options.traceLifecycle,
        maxValueLength: options.maxValueLength,
        tracesSampleRate: options.tracesSampleRate,
      });
      return await runJob(options, job, { request, context, deployContext });
    } catch (error) {
      captureFunctionError(error, options.name);
      throw error;
    } finally {
      await flushFunctionSentry();
    }
  };
}
