import type Dotenvx from "@dotenvx/dotenvx";
import type { DeployContext } from "./deployContext.ts";

const PRODUCTION_ENV_FILE = ".env.production";
const NON_PRODUCTION_ENV_FILE = ".env.dev";
const DOTENVX_PACKAGE = "@dotenvx/dotenvx";

// Maps each deploy context to an env file. A context left out of the object
// uses the default file for it.
export type EnvFileChoice =
  | Partial<Record<DeployContext, string>>
  | ((deployContext: DeployContext) => string);

export type EnvLoader = (deployContext: DeployContext) => void | Promise<void>;

export type FunctionEnvOptions =
  // Skip loading: the environment is baked in at build time.
  | false
  // Decrypt a different file with dotenvx.
  | { file: EnvFileChoice; load?: never }
  // Replace dotenvx entirely; dotenvx is then never imported.
  | { load: EnvLoader; file?: never };

let loading: Promise<void> | undefined;

export function envFileForDeployContext(deployContext: DeployContext): string {
  if (deployContext === "production") {
    return PRODUCTION_ENV_FILE;
  }
  return NON_PRODUCTION_ENV_FILE;
}

function chooseEnvFile(
  deployContext: DeployContext,
  choice: EnvFileChoice | undefined,
): string {
  const path =
    typeof choice === "function"
      ? choice(deployContext)
      : (choice?.[deployContext] ?? envFileForDeployContext(deployContext));
  // dotenvx treats an empty path as "pick a file yourself", which could load
  // another environment's secrets.
  if (!path?.trim()) {
    throw new Error(
      `loadFunctionEnv: env.file gave no file for "${deployContext}".`,
    );
  }
  return path;
}

function isMissingDotenvx(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const { code } = error as { code?: string };
  const notFound =
    code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND";
  return notFound && error.message.includes(`'${DOTENVX_PACKAGE}'`);
}

// The import stays literal so a bundler can see it, and lives in a try block
// so a bundle without the optional peer still builds.
// The package is CommonJS, so Node exposes its API as the default export.
async function importDotenvx(): Promise<{ default: typeof Dotenvx }> {
  try {
    return (await import("@dotenvx/dotenvx")) as unknown as {
      default: typeof Dotenvx;
    };
  } catch (error) {
    if (!isMissingDotenvx(error)) {
      throw error;
    }
    throw new Error(
      `loadFunctionEnv: ${DOTENVX_PACKAGE} is not installed. Install it ("pnpm add ${DOTENVX_PACKAGE}"), or pass env: false or env: { load } to skip dotenvx.`,
      { cause: error },
    );
  }
}

// Strict mode makes a missing private key or unbundled file throw, instead of
// injecting raw ciphertext as each variable's value.
async function decryptEnvFile(path: string): Promise<void> {
  const { default: dotenvx } = await importDotenvx();
  dotenvx.config({ path, strict: true });
}

async function runEnvLoad(
  deployContext: DeployContext,
  options: Exclude<FunctionEnvOptions, false> | undefined,
): Promise<void> {
  if (options?.load) {
    await options.load(deployContext);
    return;
  }
  await decryptEnvFile(chooseEnvFile(deployContext, options?.file));
}

// Loads the env for the context once per instance: a custom loader when given,
// otherwise dotenvx decrypting `.env.production` (production) or `.env.dev`
// (everything else), or the file chosen with `file`. Overlapping calls share
// one load, and the first call's options win: later calls with different
// options do not load again. A failure rejects every waiting call and the next
// call retries. The package never logs variable values.
export function loadFunctionEnv(
  deployContext: DeployContext,
  options?: Exclude<FunctionEnvOptions, false>,
): Promise<void> {
  loading ??= runEnvLoad(deployContext, options).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}
