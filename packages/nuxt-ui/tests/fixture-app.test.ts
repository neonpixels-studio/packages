import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LAYER_ENVIRONMENT_NAMES } from "../../nuxt-base/tests/helpers.ts";
import {
  accentStorageKey,
  buildAppearanceScript,
  themeStorageKey,
} from "../shared/lib/index.ts";
import {
  APPEARANCE_OFF_DIRECTORY,
  CONFIG,
  FIXTURE_DIRECTORY,
  LAYER_DIRECTORY,
} from "./helpers.ts";
import type { Browser } from "@playwright/test";
import { launchBrowser, openWatchedPage } from "./browser-helpers.ts";
import { describeComponentsInBrowser } from "./ui-browser.ts";

const BUILD_TIMEOUT_MS = 240_000;
const BROWSER_TIMEOUT_MS = 60_000;
const TEST_TIMEOUT_MS = 30_000;
// Appears in every script `buildAppearanceScript` writes, whatever the config.
const APPEARANCE_SCRIPT_MARKER = "function systemDark()";
const FAKE_MEASUREMENT_ID = "G-FIXTURE1";
const FAKE_DSN = "https://fixture@sentry.example.invalid/1";
const STARTUP_ATTEMPTS = 100;
const STARTUP_POLL_MS = 100;
const NONCE_PATTERN = /'nonce-([A-Za-z0-9+/_=-]+)'/;
const GENERATED = [".nuxt", ".output", "dist", "node_modules"];

interface RunningFixture {
  child: ChildProcess;
  origin: string;
}

let server: RunningFixture | undefined;
let appearanceOffServer: RunningFixture | undefined;
let origin = "";
let appearanceOffOrigin = "";

function withoutLayerEnvironment(): NodeJS.ProcessEnv {
  const remaining = { ...process.env };
  for (const name of LAYER_ENVIRONMENT_NAMES) {
    delete remaining[name];
  }
  delete remaining.NUXT_PUBLIC_GA_MEASUREMENT_ID;
  return remaining;
}

// The layer reads `@neon-pixels/consent` from its built output, and `pnpm test:ci`
// runs before `pnpm build`.
function buildConsentPackage(): void {
  execFileSync("pnpm", ["--filter", "@neon-pixels/consent", "run", "build"], {
    cwd: LAYER_DIRECTORY,
    stdio: "pipe",
  });
}

function buildFixture(directory: string): void {
  execFileSync(resolve(LAYER_DIRECTORY, "node_modules/.bin/nuxt"), ["build"], {
    cwd: directory,
    stdio: "pipe",
    env: {
      ...withoutLayerEnvironment(),
      NITRO_PRESET: "node-server",
      SENTRY_DSN: FAKE_DSN,
      NUXT_PUBLIC_GA_MEASUREMENT_ID: FAKE_MEASUREMENT_ID,
      NUXT_TELEMETRY_DISABLED: "1",
    },
  });
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolvePort(port));
    });
  });
}

async function waitForServer(
  child: ChildProcess,
  fixtureOrigin: string,
): Promise<void> {
  for (let attempt = 0; attempt < STARTUP_ATTEMPTS; attempt += 1) {
    if (hasExited(child)) {
      throw new Error(`the built fixture server exited with ${child.exitCode}`);
    }
    const reachable = await fetch(fixtureOrigin).then(
      () => true,
      () => false,
    );
    if (reachable) {
      return;
    }
    await new Promise((done) => setTimeout(done, STARTUP_POLL_MS));
  }
  throw new Error("the built fixture server did not start");
}

async function startServer(directory: string): Promise<RunningFixture> {
  const port = await freePort();
  const fixtureOrigin = `http://127.0.0.1:${port}`;
  const child = spawn(
    process.execPath,
    [join(directory, ".output/server/index.mjs")],
    {
      env: {
        ...withoutLayerEnvironment(),
        PORT: String(port),
        HOST: "127.0.0.1",
      },
      stdio: "ignore",
    },
  );
  try {
    await waitForServer(child, fixtureOrigin);
  } catch (error) {
    child.kill();
    throw error;
  }
  return { child, origin: fixtureOrigin };
}

function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

async function stopServer(running: RunningFixture | undefined): Promise<void> {
  if (!running || hasExited(running.child)) {
    return;
  }
  const exited = new Promise((done) => running.child.once("exit", done));
  running.child.kill();
  await exited;
}

function removeGenerated(directory: string): void {
  for (const name of GENERATED) {
    rmSync(resolve(directory, name), { recursive: true, force: true });
  }
}

function scriptTags(html: string): string[] {
  return html.match(/<script\b[^>]*>/g) ?? [];
}

function headOf(html: string): string {
  return /<head>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? "";
}

beforeAll(async () => {
  buildConsentPackage();
  buildFixture(FIXTURE_DIRECTORY);
  server = await startServer(FIXTURE_DIRECTORY);
  origin = server.origin;
}, BUILD_TIMEOUT_MS);

beforeAll(async () => {
  buildFixture(APPEARANCE_OFF_DIRECTORY);
  appearanceOffServer = await startServer(APPEARANCE_OFF_DIRECTORY);
  appearanceOffOrigin = appearanceOffServer.origin;
}, BUILD_TIMEOUT_MS);

afterAll(async () => {
  await Promise.allSettled([
    stopServer(server),
    stopServer(appearanceOffServer),
  ]);
  removeGenerated(FIXTURE_DIRECTORY);
  removeGenerated(APPEARANCE_OFF_DIRECTORY);
});

describe("a rendered page of an app that extends the layer", () => {
  it("has the appearance script in the head, before the stylesheets and bundles", async () => {
    const html = await (await fetch(origin)).text();
    const head = headOf(html);
    const script = buildAppearanceScript(CONFIG);
    expect(head).toContain(script);
    const scriptAt = head.indexOf(script);
    const firstLink = head.indexOf("<link");
    expect(firstLink === -1 || scriptAt < firstLink).toBe(true);
  });

  it("stamps the response's nonce on the script, under an enforced policy", async () => {
    const response = await fetch(origin);
    const html = await response.text();
    const policy = response.headers.get("content-security-policy") ?? "";
    const nonce = NONCE_PATTERN.exec(policy)?.[1];
    expect(nonce).toBeTruthy();
    expect(policy).not.toMatch(/script-src [^;]*'unsafe-(inline|eval)'/);

    const scriptAt = html.indexOf(buildAppearanceScript(CONFIG));
    expect(scriptAt).toBeGreaterThan(-1);
    const openingTag = html.slice(
      html.lastIndexOf("<script", scriptAt),
      scriptAt,
    );
    expect(openingTag).toContain(`nonce="${nonce}"`);
    for (const tag of scriptTags(html)) {
      expect(tag).toContain(`nonce="${nonce}"`);
    }
  });

  it("renders the consent defaults on the server: configured services, no prompt, not hydrated", async () => {
    const html = await (await fetch(origin)).text();
    expect(html).toMatch(
      /analytics,sessionReplay\s+false\s+false\s+false\s+false/,
    );
  });

  it("renders the server defaults: system theme and the default accent", async () => {
    const html = await (await fetch(origin)).text();
    expect(html).toContain("system light violet");
  });
});

describeComponentsInBrowser(() => origin);

describe("a rendered page of an app that turned appearance off", () => {
  it("has no appearance script, where the app that left it on has one", async () => {
    const withAppearance = await (await fetch(origin)).text();
    expect(headOf(withAppearance)).toContain(APPEARANCE_SCRIPT_MARKER);

    const html = await (await fetch(appearanceOffOrigin)).text();
    expect(html).not.toContain(APPEARANCE_SCRIPT_MARKER);
    expect(html).not.toContain("neon-pixels-appearance");
    expect(html).not.toContain(themeStorageKey(CONFIG));
    expect(html).not.toContain(accentStorageKey(CONFIG));
  });

  it("keeps the nonce policy: every script carries the response's nonce", async () => {
    const response = await fetch(appearanceOffOrigin);
    const html = await response.text();
    const policy = response.headers.get("content-security-policy") ?? "";
    const nonce = NONCE_PATTERN.exec(policy)?.[1];
    expect(nonce).toBeTruthy();
    expect(scriptTags(html).length).toBeGreaterThan(0);
    for (const tag of scriptTags(html)) {
      expect(tag).toContain(`nonce="${nonce}"`);
    }
  });

  it("makes useAppearance throw an error that names the option", async () => {
    const html = await (await fetch(appearanceOffOrigin)).text();
    expect(html).toMatch(
      /useAppearance\(\) needs appearance, but appConfig\.appearance is false/,
    );
  });

  it("makes defineAppearanceSync throw an error that names the option", async () => {
    const html = await (await fetch(appearanceOffOrigin)).text();
    expect(html).toMatch(
      /defineAppearanceSync\(\) needs appearance, but appConfig\.appearance is false/,
    );
  });

  it("renders consent on the server", async () => {
    const html = await (await fetch(appearanceOffOrigin)).text();
    expect(html).toMatch(/analytics,sessionReplay\s+false/);
  });
});

describe("a browser on a page of an app that turned appearance off", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await launchBrowser();
  }, BROWSER_TIMEOUT_MS);

  afterAll(async () => {
    await browser?.close();
  });

  it(
    "leaves the dark class and data-accent the app set, and writes no storage key, even with stored choices",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const theme = themeStorageKey(CONFIG);
      const accent = accentStorageKey(CONFIG);
      const stored = `
        localStorage.setItem(${JSON.stringify(theme)}, "light");
        localStorage.setItem(${JSON.stringify(accent)}, "teal");
        window.__before = Object.keys(localStorage).sort();
      `;
      const watched = await openWatchedPage(
        browser,
        `${appearanceOffOrigin}/components`,
        stored,
      );
      try {
        const outcome = await watched.page.evaluate(
          ([themeKey, accentKey]) => ({
            isDark: document.documentElement.classList.contains("dark"),
            accent: document.documentElement.getAttribute("data-accent"),
            before: (window as unknown as { __before: string[] }).__before,
            keys: Object.keys(localStorage).sort(),
            values: [
              localStorage.getItem(themeKey as string),
              localStorage.getItem(accentKey as string),
            ],
          }),
          [theme, accent],
        );
        expect(outcome.isDark).toBe(true);
        expect(outcome.accent).toBe("custom");
        expect(outcome.values).toEqual(["light", "teal"]);
        expect(outcome.keys).toEqual(outcome.before);
      } finally {
        await watched.close();
      }
    },
  );
});

describe("the components of an app that turned appearance off", () => {
  describeComponentsInBrowser(() => appearanceOffOrigin);
});
