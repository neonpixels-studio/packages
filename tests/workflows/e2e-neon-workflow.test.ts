// Runs the shell of .github/workflows/e2e-neon.yml for real, with `curl`,
// `npx` (dotenvx), and `sleep` replaced by fakes that serve canned responses.
// The Neon API is never called and no real credentials are used. Scripts run
// the way GitHub runs `shell: bash` steps: `bash -eo pipefail <file>`.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  readText,
  runScript as runWithFakes,
  withTemporaryDirectory,
} from "./helpers.ts";

const WORKFLOW = readText(".github/workflows/e2e-neon.yml");
const RUN_BLOCK_INDENT = 10;

const FAKE_API_KEY = "fake-api-key-value";
const FAKE_PROJECT_ID = "fake-project-id";
const POOLED_URL = "postgres://pooled.e2e.example.test/db";
const DIRECT_URL = "postgres://direct.e2e.example.test/db";
const FAKE_ROLE_PASSWORD = "fake-role-password-value";
const BRANCH_ID = "br-fake-123";

const FAKE_CURL = `#!/bin/bash
echo "$*" >> "$FAKE_DIR/curl.log"
method=GET
previous=""
for argument in "$@"; do
  if [ "$previous" = "--request" ]; then method="$argument"; fi
  previous="$argument"
done
queue="$FAKE_DIR/queue.$method"
if [ ! -s "$queue" ]; then
  echo "fake curl: no canned response left for $method" >&2
  exit 99
fi
line=$(head -n1 "$queue")
tail -n +2 "$queue" > "$queue.next" && mv "$queue.next" "$queue"
if [ "$line" = "fail" ]; then exit 7; fi
code=\${line%% *}
body=\${line#* }
if [[ "$*" == *"-o /dev/null"* ]]; then
  printf '%s' "$code"
  exit 0
fi
printf '%s\\n%s' "$body" "$code"
`;

const FAKE_NPX = `#!/bin/bash
echo "$*" >> "$FAKE_DIR/npx.log"
if [ -n "\${FAKE_DOTENVX_EXIT:-}" ]; then exit "$FAKE_DOTENVX_EXIT"; fi
case "$5" in
  NEON_API_KEY) printf '%s' "\${FAKE_API_KEY:-}" ;;
  NEON_PROJECT_ID) printf '%s' "\${FAKE_PROJECT_ID:-}" ;;
esac
`;

const FAKE_SLEEP = `#!/bin/bash
echo "$*" >> "$FAKE_DIR/sleep.log"
`;

function stepScript(stepName: string): string {
  const start = WORKFLOW.indexOf(`      - name: ${stepName}\n`);
  if (start === -1) {
    throw new Error(`Step not found: ${stepName}`);
  }
  const step = WORKFLOW.slice(start).split(/\n {6}- /)[0] ?? "";
  const marker = step.indexOf("run: |\n");
  const lines = step.slice(marker + "run: |\n".length).split("\n");
  const end = lines.findIndex((line) => /^ {8}\S/.test(line));
  return lines
    .slice(0, end === -1 ? undefined : end)
    .map((line) => line.slice(RUN_BLOCK_INDENT))
    .join("\n");
}

interface RunResult {
  status: number;
  stdout: string;
  output: string;
  curlCalls: string[];
  npxCalls: string[];
  sleeps: string[];
}

interface RunOptions {
  script: string;
  environment?: Record<string, string>;
  responses?: Partial<Record<"GET" | "POST" | "DELETE", string[]>>;
}

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function readLines(path: string): string[] {
  return existsSync(path)
    ? readFileSync(path, "utf-8").split("\n").filter(Boolean)
    : [];
}

function runScript({
  script,
  environment = {},
  responses = {},
}: RunOptions): RunResult {
  const directory = mkdtempSync(join(tmpdir(), "np-e2e-neon-"));
  directories.push(directory);
  const fakes = { curl: FAKE_CURL, npx: FAKE_NPX, sleep: FAKE_SLEEP };
  for (const [name, body] of Object.entries(fakes)) {
    writeFileSync(join(directory, name), body);
    chmodSync(join(directory, name), 0o755);
  }
  for (const [method, lines] of Object.entries(responses)) {
    writeFileSync(join(directory, `queue.${method}`), `${lines.join("\n")}\n`);
  }
  writeFileSync(join(directory, "step.sh"), script);
  const output = join(directory, "github-output");
  const result = spawnSync(
    "bash",
    ["--noprofile", "--norc", "-eo", "pipefail", join(directory, "step.sh")],
    {
      env: {
        PATH: `${directory}:${process.env.PATH}`,
        FAKE_DIR: directory,
        GITHUB_OUTPUT: output,
        ...environment,
      },
    },
  );
  return {
    status: result.status ?? -1,
    stdout: result.stdout.toString() + result.stderr.toString(),
    output: existsSync(output) ? readFileSync(output, "utf-8") : "",
    curlCalls: readLines(join(directory, "curl.log")),
    npxCalls: readLines(join(directory, "npx.log")),
    sleeps: readLines(join(directory, "sleep.log")),
  };
}

function created(overrides: Record<string, unknown> = {}): string {
  return `201 ${JSON.stringify({
    branch: { id: BRANCH_ID },
    connection_uris: [
      {
        connection_uri: DIRECT_URL,
        connection_uri_with_pooler: POOLED_URL,
      },
    ],
    ...overrides,
  })}`;
}

describe("e2e-neon create step", () => {
  const script = stepScript("Create Neon branch");
  const baseEnvironment = {
    DOTENV_PRIVATE_KEY_E2E: "fake-dotenvx-key",
    FAKE_API_KEY,
    FAKE_PROJECT_ID,
    BRANCH_NAME: "ci-100-1",
    PARENT_BRANCH_NAME: "",
    BRANCH_EXPIRY_HOURS: "3",
  };

  function create(
    responses: RunOptions["responses"],
    environment: Record<string, string> = {},
  ): RunResult {
    return runScript({
      script,
      environment: { ...baseEnvironment, ...environment },
      responses,
    });
  }

  it("records the branch id and both connection strings on success", () => {
    const result = create({ POST: [created()] });
    expect(result.status).toBe(0);
    expect(result.output).toContain(`branch_id=${BRANCH_ID}\n`);
    expect(result.output).toContain(`db_url=${POOLED_URL}\n`);
    expect(result.output).toContain(`db_url_direct=${DIRECT_URL}\n`);
    expect(result.curlCalls).toHaveLength(1);
    expect(result.sleeps).toEqual([]);
  });

  it("masks the credentials and both connection strings", () => {
    const { stdout } = create({ POST: [created()] });
    for (const value of [
      FAKE_API_KEY,
      FAKE_PROJECT_ID,
      POOLED_URL,
      DIRECT_URL,
    ]) {
      expect(stdout).toContain(`::add-mask::${value}`);
    }
  });

  it("sends the same branch name and no parent when none is given", () => {
    const { curlCalls } = create({ POST: [created()] });
    expect(curlCalls[0]).toContain('"name":"ci-100-1"');
    expect(curlCalls[0]).not.toContain("parent_id");
  });

  function sentExpiry(curlCall: string | undefined): number {
    const match = /--data (\{.*\})/.exec(curlCall ?? "");
    expect(match).not.toBeNull();
    const { branch } = JSON.parse(match?.[1] ?? "{}") as {
      branch: { expires_at?: string };
    };
    expect(branch.expires_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    return Date.parse(branch.expires_at ?? "");
  }

  it("sets expires_at the configured hours ahead, less the one minute margin", () => {
    const before = Date.now();
    const { curlCalls } = create(
      { POST: [created()] },
      { BRANCH_EXPIRY_HOURS: "5" },
    );
    const after = Date.now();
    const expectedOffset = 5 * 3_600_000 - 60_000;
    const expiry = sentExpiry(curlCalls[0]);
    expect(expiry).toBeGreaterThanOrEqual(before + expectedOffset - 1_000);
    expect(expiry).toBeLessThanOrEqual(after + expectedOffset);
  });

  it("fails before any request when the expiry cannot be computed", () => {
    const result = create(
      { POST: [created()] },
      { BRANCH_EXPIRY_HOURS: "abc" },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      "Could not compute the branch expiry timestamp",
    );
    expect(result.curlCalls).toHaveLength(0);
  });

  it("keeps expires_at alongside parent_id when forking", () => {
    const listing = `200 ${JSON.stringify({ branches: [{ id: "br-exact", name: "e2e" }] })}`;
    const { curlCalls } = create(
      { GET: [listing], POST: [created()] },
      { PARENT_BRANCH_NAME: "e2e" },
    );
    expect(curlCalls[1]).toContain('"parent_id":"br-exact"');
    expect(Number.isFinite(sentExpiry(curlCalls[1]))).toBe(true);
  });

  it("sends one expires_at on every retry attempt", () => {
    const { curlCalls } = create({ POST: ["fail", created()] });
    expect(sentExpiry(curlCalls[1])).toBe(sentExpiry(curlCalls[0]));
  });

  it("retries a transport failure and then succeeds with the same name", () => {
    const result = create({ POST: ["fail", created()] });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toHaveLength(2);
    expect(result.curlCalls[1]).toContain('"name":"ci-100-1"');
    expect(result.sleeps).toEqual(["2"]);
    expect(result.output).toContain(`branch_id=${BRANCH_ID}\n`);
  });

  it("gives up after 4 attempts on 5xx with exponential back-off", () => {
    const result = create({ POST: Array(4).fill('503 {"message":"busy"}') });
    expect(result.status).toBe(1);
    expect(result.curlCalls).toHaveLength(4);
    expect(result.sleeps).toEqual(["2", "4", "8"]);
    expect(result.output).toBe("");
    expect(result.stdout).toContain("last HTTP status: 503");
    expect(result.stdout).toContain(
      "::warning::Neon branch ci-100-1 may exist without a recorded id",
    );
  });

  it("gives up after 4 transport failures", () => {
    const result = create({ POST: Array(4).fill("fail") });
    expect(result.status).toBe(1);
    expect(result.curlCalls).toHaveLength(4);
    expect(result.stdout).toContain("last HTTP status: 000");
  });

  it.each(["401", "403", "409", "422"])(
    "stops immediately on %s",
    (statusCode) => {
      const result = create({
        POST: [`${statusCode} {"message":"no"}`, created()],
      });
      expect(result.status).toBe(1);
      expect(result.curlCalls).toHaveLength(1);
      expect(result.sleeps).toEqual([]);
      expect(result.output).toBe("");
    },
  );

  it("warns about a possible orphan when a retry gets a 409 after a lost response", () => {
    const result = create({ POST: ["fail", '409 {"message":"exists"}'] });
    expect(result.status).toBe(1);
    expect(result.curlCalls).toHaveLength(2);
    expect(result.stdout).toContain("may exist without a recorded id");
    expect(result.stdout).toMatch(
      /Neon will delete it by itself at \d{4}-\d{2}-\d{2}T[\d:]+Z \(about 3h after creation\)/,
    );
    expect(result.stdout).not.toContain("manual cleanup");
  });

  it("remembers a lost response when a later attempt fails for another reason", () => {
    const result = create({ POST: ["fail", '422 {"message":"limit"}'] });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("may exist without a recorded id");
  });

  it("warns when a 2xx response carries no branch id", () => {
    const result = create({ POST: ["201 {}"] });
    expect(result.status).toBe(1);
    expect(result.output).toBe("");
    expect(result.stdout).toContain("may exist without a recorded id");
  });

  it.each([
    ["DOTENV_PRIVATE_KEY_E2E is empty", { DOTENV_PRIVATE_KEY_E2E: "" }],
    ["NEON_API_KEY and NEON_PROJECT_ID", { FAKE_API_KEY: "" }],
    ["NEON_API_KEY and NEON_PROJECT_ID", { FAKE_PROJECT_ID: "" }],
    ["NEON_API_KEY and NEON_PROJECT_ID", { FAKE_DOTENVX_EXIT: "1" }],
  ])("fails with an error naming %s", (cause, environment) => {
    const result = create({ POST: [created()] }, environment);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("::error::");
    expect(result.stdout).toContain(cause);
    expect(result.curlCalls).toEqual([]);
  });

  it("fails on raw encrypted: ciphertext instead of sending it to Neon", () => {
    const result = create(
      { POST: [created()] },
      { FAKE_API_KEY: "encrypted:abc123" },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("could not be decrypted");
    expect(result.curlCalls).toEqual([]);
  });

  it("records the branch id even when the response has no connection string", () => {
    const result = create({
      POST: [`201 ${JSON.stringify({ branch: { id: BRANCH_ID } })}`],
    });
    expect(result.status).toBe(1);
    expect(result.output).toBe(`branch_id=${BRANCH_ID}\n`);
    expect(result.stdout).toContain("did not return a branch id");
  });

  it("prints only an allowlist of fields from a response it cannot use", () => {
    const result = create({
      POST: [
        created({
          connection_uris: [
            {
              connection_uri: "",
              connection_uri_with_pooler: "",
              connection_parameters: { password: FAKE_ROLE_PASSWORD },
            },
          ],
          roles: [{ name: "owner", password: FAKE_ROLE_PASSWORD }],
          leaked: POOLED_URL,
        }),
      ],
    });
    expect(result.status).toBe(1);
    const printed = result.stdout
      .split("\n")
      .filter((line) => !line.startsWith("::add-mask::"))
      .join("\n");
    expect(printed).toContain(BRANCH_ID);
    expect(printed).not.toContain(FAKE_ROLE_PASSWORD);
    expect(printed).not.toContain(POOLED_URL);
  });

  it("masks the role password so it stays hidden outside the full URL", () => {
    const result = create({
      POST: [
        created({
          connection_uris: [
            {
              connection_uri: DIRECT_URL,
              connection_uri_with_pooler: POOLED_URL,
              connection_parameters: { password: FAKE_ROLE_PASSWORD },
            },
          ],
        }),
      ],
    });
    expect(result.stdout).toContain(`::add-mask::${FAKE_ROLE_PASSWORD}`);
  });

  it("does not warn about an orphan after a rejected request", () => {
    const result = create({ POST: ['401 {"message":"no"}'] });
    expect(result.stdout).not.toContain("may exist without a recorded id");
  });

  it("derives the pooled string from the pooler host when none is returned", () => {
    const result = create({
      POST: [
        created({
          connection_uris: [
            {
              connection_uri: DIRECT_URL,
              connection_parameters: {
                host: "direct.e2e.example.test",
                pooler_host: "pooler.e2e.example.test",
              },
            },
          ],
        }),
      ],
    });
    expect(result.status).toBe(0);
    expect(result.output).toContain(
      "db_url=postgres://pooler.e2e.example.test/db\n",
    );
    expect(result.output).toContain(`db_url_direct=${DIRECT_URL}\n`);
  });

  it("decrypts only through the project's installed dotenvx", () => {
    const result = create({ POST: [created()] });
    expect(result.npxCalls.length).toBeGreaterThan(0);
    for (const call of result.npxCalls) {
      expect(call).toMatch(/^--no -- dotenvx get /);
    }
  });

  describe("parent branch", () => {
    const environment = { PARENT_BRANCH_NAME: "e2e" };

    it("picks the exact name when a substring match is also returned", () => {
      const listing = `200 ${JSON.stringify({
        branches: [
          { id: "br-substring", name: "e2e-old" },
          { id: "br-exact", name: "e2e" },
          { id: "br-other", name: "pre-e2e" },
        ],
      })}`;
      const result = create({ GET: [listing], POST: [created()] }, environment);
      expect(result.status).toBe(0);
      expect(result.curlCalls[0]).toContain("search=e2e");
      expect(result.curlCalls[1]).toContain('"parent_id":"br-exact"');
      expect(result.curlCalls[1]).not.toContain("br-substring");
    });

    it("fails with a clear error and creates nothing when it is not found", () => {
      const listing = `200 ${JSON.stringify({
        branches: [{ id: "br-substring", name: "e2e-old" }],
      })}`;
      const result = create({ GET: [listing], POST: [created()] }, environment);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain(
        '::error::Neon parent branch "e2e" not found',
      );
      expect(result.curlCalls).toHaveLength(1);
      expect(result.output).toBe("");
    });

    it("retries the lookup after a transport failure", () => {
      const listing = `200 ${JSON.stringify({ branches: [{ id: "br-exact", name: "e2e" }] })}`;
      const result = create(
        { GET: ["fail", listing], POST: [created()] },
        environment,
      );
      expect(result.status).toBe(0);
      expect(result.curlCalls).toHaveLength(3);
    });

    it("reports a failed lookup as an error, not as a missing branch", () => {
      const result = create(
        { GET: Array(4).fill('500 {"message":"busy"}'), POST: [created()] },
        environment,
      );
      expect(result.status).toBe(1);
      expect(result.stdout).toContain("Could not list Neon branches");
      expect(result.curlCalls).toHaveLength(4);
    });

    it("url-encodes the search so the name cannot alter the query", () => {
      const listing = `200 ${JSON.stringify({ branches: [{ id: "br-x", name: "release/1.0" }] })}`;
      const result = create(
        { GET: [listing], POST: [created()] },
        { PARENT_BRANCH_NAME: "release/1.0" },
      );
      expect(result.status).toBe(0);
      expect(result.curlCalls[0]).toContain(
        "--data-urlencode search=release/1.0",
      );
    });
  });
});

describe("e2e-neon delete step", () => {
  const script = stepScript("Delete Neon branch");
  const baseEnvironment = {
    DOTENV_PRIVATE_KEY_E2E: "fake-dotenvx-key",
    FAKE_API_KEY,
    FAKE_PROJECT_ID,
    BRANCH_ID,
  };

  function remove(
    responses: RunOptions["responses"],
    environment: Record<string, string> = {},
  ): RunResult {
    return runScript({
      script,
      environment: { ...baseEnvironment, ...environment },
      responses,
    });
  }

  it("does nothing when no branch id was recorded", () => {
    const result = remove({ DELETE: ["200"] }, { BRANCH_ID: "" });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toEqual([]);
    expect(result.stdout).toContain("nothing to delete");
  });

  it("decrypts only through the project's installed dotenvx", () => {
    const result = remove({ DELETE: ["200"] });
    expect(result.npxCalls.length).toBeGreaterThan(0);
    for (const call of result.npxCalls) {
      expect(call).toMatch(/^--no -- dotenvx get /);
    }
  });

  it("deletes the branch", () => {
    const result = remove({ DELETE: ["200"] });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toHaveLength(1);
    expect(result.curlCalls[0]).toContain(`/branches/${BRANCH_ID}`);
    expect(result.stdout).toContain(`Deleted Neon branch ${BRANCH_ID}`);
  });

  it("treats 404 as already gone, with no warning and no retry", () => {
    const result = remove({ DELETE: ["404", "200"] });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toHaveLength(1);
    expect(result.stdout).toContain("already absent");
    expect(result.stdout).not.toContain("::warning::");
  });

  it("retries a transport failure and a 423, then succeeds", () => {
    const result = remove({ DELETE: ["fail", "423", "200"] });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toHaveLength(3);
    expect(result.sleeps).toEqual(["2", "4"]);
    expect(result.stdout).not.toContain("::warning::");
  });

  it("warns naming the branch and exits 0 when every attempt fails", () => {
    const result = remove({ DELETE: Array(4).fill("500") });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toHaveLength(4);
    expect(result.stdout).toContain(
      `::warning::Failed to delete Neon branch ${BRANCH_ID}`,
    );
  });

  it("warns and exits 0 when every attempt is a transport failure", () => {
    const result = remove({ DELETE: Array(4).fill("fail") });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      `::warning::Failed to delete Neon branch ${BRANCH_ID}`,
    );
  });

  it.each(["401", "403"])("warns without retrying on %s", (statusCode) => {
    const result = remove({ DELETE: [statusCode, "200"] });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toHaveLength(1);
    expect(result.stdout).toContain(
      `::warning::Neon rejected the delete for branch ${BRANCH_ID}`,
    );
  });

  it("warns and exits 0 when the credentials cannot be read", () => {
    const result = remove({ DELETE: ["200"] }, { FAKE_DOTENVX_EXIT: "1" });
    expect(result.status).toBe(0);
    expect(result.curlCalls).toEqual([]);
    expect(result.stdout).toContain(
      `::warning::Cannot read Neon credentials to delete branch ${BRANCH_ID}`,
    );
  });
});

describe("e2e-neon validate step", () => {
  const script = stepScript("Validate inputs");

  function validate(parentBranch: string, expiryHours = "3"): number {
    return runScript({
      script,
      environment: {
        PARENT_BRANCH_NAME: parentBranch,
        BRANCH_EXPIRY_HOURS: expiryHours,
      },
    }).status;
  }

  it.each(["1", "3", "720"])("accepts branch-expiry-hours %j", (hours) => {
    expect(validate("", hours)).toBe(0);
  });

  it.each([
    "",
    "0",
    "721",
    "-1",
    "1.5",
    "3h",
    "0720",
    "100000000000000000000",
    "$(id)",
  ])("rejects branch-expiry-hours %j", (hours) => {
    expect(validate("", hours)).toBe(1);
  });

  it.each(["", "e2e", "release/1.0", "feature_x-2"])(
    "accepts %j",
    (parentBranch) => {
      expect(validate(parentBranch)).toBe(0);
    },
  );

  it.each([
    "e2e branch",
    "e2e;echo pwned",
    "$(id)",
    "a&b",
    "name\nsecond",
    "e2e'",
  ])("rejects %j before any network call", (parentBranch) => {
    expect(validate(parentBranch)).toBe(1);
  });
});

describe("e2e-neon migrate script check", () => {
  const script = stepScript("Check the migrate script exists");

  // A null source leaves the directory without a package.json.
  function checkSource(migrateScript: string, source: string | null) {
    return withTemporaryDirectory("np-migrate-check-", (directory) => {
      if (source !== null) {
        writeFileSync(join(directory, "package.json"), source);
      }
      return runWithFakes(
        script,
        { MIGRATE_SCRIPT: migrateScript },
        {},
        directory,
      );
    });
  }

  function check(migrateScript: string, manifest: object) {
    return checkSource(migrateScript, JSON.stringify(manifest));
  }

  const manifest = { scripts: { "db:migrate": "node migrate.js" } };

  it("accepts a script that exists", () => {
    expect(check("db:migrate", manifest).status).toBe(0);
  });

  it.each([
    ["is not listed", "db:missing", manifest],
    ["is only a prefix of a listed one", "db", manifest],
    ["is asked of a package with no scripts", "db:migrate", {}],
  ])("fails with a clear message when the name %s", (_case, name, contents) => {
    const result = check(name, contents);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      `::error::migrate-script "${name}" is not a script in package.json`,
    );
  });

  it.each([
    ["missing", null],
    ["not valid JSON", "{ scripts:"],
  ])("blames package.json when it is %s", (_case, source) => {
    const result = checkSource("db:migrate", source);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      "::error::package.json is missing or is not valid JSON",
    );
    expect(result.stdout).not.toContain("is not a script");
  });

  it("runs only with the input, before the installs and the Neon branch", () => {
    const position = WORKFLOW.indexOf("name: Check the migrate script exists");
    expect(WORKFLOW).toContain("if: inputs.migrate-script != ''");
    expect(position).toBeLessThan(WORKFLOW.indexOf("run: npm ci"));
    expect(position).toBeLessThan(WORKFLOW.indexOf("name: Create Neon branch"));
  });
});

describe("e2e-neon migrate step", () => {
  const script = stepScript("Apply database migrations to the Neon branch");

  function migrate(migrateScript: string, fakeBody = "") {
    return runWithFakes(
      script,
      { MIGRATE_SCRIPT: migrateScript },
      { npx: fakeBody, npm: fakeBody },
    );
  }

  it("runs only the installed drizzle-kit without the input", () => {
    const result = migrate("");
    expect(result.status).toBe(0);
    expect(result.calls.npx).toEqual(["--no -- drizzle-kit migrate"]);
    expect(result.calls.npm).toEqual([]);
  });

  it("runs the named script in place of drizzle-kit", () => {
    const result = migrate("db:migrate");
    expect(result.status).toBe(0);
    expect(result.calls.npm).toEqual(["run -- db:migrate"]);
    expect(result.calls.npx).toEqual([]);
  });

  it.each(["", "db:migrate"])(
    "fails when the migration fails (input %j)",
    (migrateScript) => {
      expect(migrate(migrateScript, "exit 3").status).toBe(3);
    },
  );
});
