import process from "node:process";
import { URL } from "node:url";
import { test as setup } from "@playwright/test";
import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { createPlaywrightConfig } from "./index.js";

export const AUTH_STATE_FILE = "e2e/.auth/user.json";

const SETUP_PROJECT_NAME = "setup";
const SETUP_FILE_PATTERN = /auth\.setup\.[cm]?[jt]s$/;

const SESSION_SETTLE_TIMEOUT_MS = 15_000;
const SESSION_POLL_INTERVAL_MS = 100;
const NAVIGATION_ERROR_PATTERN = /Execution context was destroyed/;

// @clerk/testing reads the standard CLERK_* names; Nuxt apps use these.
const CLERK_ENV_ALIASES = [
  ["NUXT_CLERK_SECRET_KEY", "CLERK_SECRET_KEY"],
  ["NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_PUBLISHABLE_KEY"],
];

export function applyClerkEnvironment(env = process.env) {
  for (const [nuxtName, clerkName] of CLERK_ENV_ALIASES) {
    if (env[clerkName] || !env[nuxtName]) {
      continue;
    }
    env[clerkName] = env[nuxtName];
  }
}

/** @param {import("./index.js").PlaywrightPresetOptions} options */
export function createClerkPlaywrightConfig(options) {
  applyClerkEnvironment();
  const base = createPlaywrightConfig(options);
  const [browserProject] = base.projects ?? [];

  return {
    ...base,
    projects: [
      { name: SETUP_PROJECT_NAME, testMatch: SETUP_FILE_PATTERN },
      {
        ...browserProject,
        dependencies: [SETUP_PROJECT_NAME],
        testIgnore: SETUP_FILE_PATTERN,
        use: { ...browserProject?.use, storageState: AUTH_STATE_FILE },
      },
    ],
  };
}

// Runs in the browser page, where `window` exists.
/* global window */
function hasSignedInClerkUser() {
  return Boolean(window.Clerk?.user);
}

// A full-page redirect can destroy the execution context mid-evaluate;
// treat that as "not signed in yet" so the next pass reports the new URL.
function isNavigationError(error) {
  return NAVIGATION_ERROR_PATTERN.test(error?.message ?? "");
}

async function readSignedInClerkUser(page, remainingMilliseconds) {
  try {
    return await Promise.race([
      page.evaluate(hasSignedInClerkUser),
      pause(remainingMilliseconds).then(() => false),
    ]);
  } catch (error) {
    if (isNavigationError(error)) {
      return false;
    }
    throw error;
  }
}

function signInFailure(protectedPath, landedPathname) {
  return new Error(
    `Clerk sign-in failed: expected ${protectedPath}, landed on ${landedPathname}.`,
  );
}

function sessionTimeoutFailure(protectedPath) {
  return new Error(
    `Clerk sign-in failed: no signed-in Clerk user appeared on ${protectedPath} within ${SESSION_SETTLE_TIMEOUT_MS}ms.`,
  );
}

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// goto() can resolve before Clerk loads and before a client-side auth
// redirect runs, so wait for the URL to hold and Clerk to report a user.
// The pathname is compared so a signed-out redirect such as
// /login?redirect=/dashboard does not count as signed in.
async function waitForSettledSession(page, protectedPath) {
  const deadline = Date.now() + SESSION_SETTLE_TIMEOUT_MS;

  while (true) {
    const landedPathname = new URL(page.url()).pathname;
    if (landedPathname !== protectedPath) {
      throw signInFailure(protectedPath, landedPathname);
    }
    if (
      (await readSignedInClerkUser(page, deadline - Date.now())) &&
      new URL(page.url()).pathname === protectedPath
    ) {
      return;
    }
    if (Date.now() >= deadline) {
      throw sessionTimeoutFailure(protectedPath);
    }
    await pause(SESSION_POLL_INTERVAL_MS);
  }
}

/**
 * @param {import("./clerk.js").ClerkAuthSetupOptions & {
 *   page: import("@playwright/test").Page;
 *   clerkTesting?: Pick<import("./clerk.js").ClerkTesting, "clerk" | "clerkSetup">;
 * }} options
 */
export async function authenticate(options) {
  const {
    page,
    emailAddress,
    signInPath,
    protectedPath,
    clerkTesting = { clerk, clerkSetup },
  } = options;

  // Called here, not in globalSetup, so CLERK_TESTING_TOKEN is not
  // inherited by the web server, where it would authenticate every request.
  await clerkTesting.clerkSetup();

  await page.goto(signInPath);
  await clerkTesting.clerk.signIn({ page, emailAddress });

  await page.goto(protectedPath);
  await waitForSettledSession(page, protectedPath);

  await page.context().storageState({ path: AUTH_STATE_FILE });
}

/** @param {import("./clerk.js").ClerkAuthSetupOptions} options */
export function defineClerkAuthSetup(options) {
  setup("authenticate", ({ page }) => authenticate({ page, ...options }));
}
