import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  runActionPinningCheck,
  type ActionPinningEnvironment,
} from "../src/action-pinning/run.ts";
import {
  runAuditGate,
  type AuditGateEnvironment,
} from "../src/audit-gate/run.ts";
import type { AuditProcessResult } from "../src/audit-gate/process.ts";
import {
  AUDIT_ATTEMPTS,
  AUDIT_TIMEOUT_MILLISECONDS,
  RETRY_DELAYS_MILLISECONDS,
} from "../src/audit-gate/retry.ts";

const NOW = new Date("2026-11-22T00:00:00Z");
const HIGH_REPORT = JSON.stringify({
  vulnerabilities: {
    pkg: {
      via: [
        {
          name: "pkg",
          title: "Bad thing",
          url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
          severity: "high",
        },
      ],
    },
  },
});
const CLEAN_REPORT = JSON.stringify({ vulnerabilities: {} });

const reporting = (stdout: string) => async () => ({ stdout, stderr: "" });

function auditEnvironment(
  overrides: Partial<AuditGateEnvironment> & {
    files?: Record<string, string>;
  } = {},
): AuditGateEnvironment & { summaries: string[] } {
  const summaries: string[] = [];
  const { files = {}, ...rest } = overrides;
  return {
    listProjectFiles: () => ["package.json", "pnpm-lock.yaml"],
    readTextFile: (path) => files[path] ?? null,
    runAudit: reporting(CLEAN_REPORT),
    sleep: async () => {},
    now: () => NOW,
    appendStepSummary: (markdown) => summaries.push(markdown),
    ...rest,
    summaries,
  };
}

let errors: string[];
let logs: string[];

beforeEach(() => {
  errors = [];
  logs = [];
  vi.spyOn(console, "error").mockImplementation((line) => errors.push(line));
  vi.spyOn(console, "warn").mockImplementation((line) => errors.push(line));
  vi.spyOn(console, "log").mockImplementation((line) => logs.push(line));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runAuditGate", () => {
  it("passes on a clean report and writes the step summary", async () => {
    const environment = auditEnvironment();
    expect(await runAuditGate([], environment)).toBe(0);
    expect(logs.join("\n")).toContain("no un-allowlisted");
    expect(environment.summaries[0]).toContain("## Dependency audit");
  });

  it("names the audited scope in the printed result and the step summary", async () => {
    const production = auditEnvironment();
    expect(await runAuditGate([], production)).toBe(0);
    expect(logs).toContain("np-audit-gate: audited production dependencies");
    expect(logs).toContain(
      "np-audit-gate: no un-allowlisted high or critical advisories in production dependencies",
    );
    expect(production.summaries[0]).toContain(
      "## Dependency audit (production dependencies)",
    );

    logs.length = 0;
    const all = auditEnvironment();
    expect(await runAuditGate(["--include-dev"], all)).toBe(0);
    expect(logs).toContain("np-audit-gate: audited all dependencies");
    expect(logs).toContain(
      "np-audit-gate: no un-allowlisted high or critical advisories in all dependencies",
    );
    expect(all.summaries[0]).toContain(
      "## Dependency audit (all dependencies)",
    );
  });

  describe("an advisory that only exists in a dev dependency", () => {
    // The real audit leaves dev-only packages out of a production report.
    const devOnlyAudit = (_manager: string, scope: string) =>
      reporting(scope === "all" ? HIGH_REPORT : CLEAN_REPORT)();

    it("fails with --include-dev", async () => {
      const environment = auditEnvironment({ runAudit: devOnlyAudit });
      expect(await runAuditGate(["--include-dev"], environment)).toBe(1);
      expect(errors[0]).toContain("GHSA-aaaa-bbbb-cccc");
    });

    it("is ignored without the flag", async () => {
      const environment = auditEnvironment({ runAudit: devOnlyAudit });
      expect(await runAuditGate([], environment)).toBe(0);
      expect(errors).toEqual([]);
    });
  });

  describe("a stale allowlist entry", () => {
    const files = {
      "audit-allowlist.json": JSON.stringify([
        { id: "GHSA-aaaa-bbbb-cccc", reason: "No fix", expires: "2027-01-01" },
      ]),
    };

    it("is not called removable in a production run", async () => {
      const environment = auditEnvironment({ files });
      expect(await runAuditGate([], environment)).toBe(0);
      const warning = errors.join("\n");
      expect(warning).toContain("GHSA-aaaa-bbbb-cccc");
      expect(warning).toContain("--include-dev");
      expect(warning).not.toContain("remove it");
      expect(environment.summaries[0]).not.toContain("safe to remove");
    });

    it("is still called removable in an --include-dev run", async () => {
      const environment = auditEnvironment({ files });
      expect(await runAuditGate(["--include-dev"], environment)).toBe(0);
      expect(errors.join("\n")).toContain(
        "stale allowlist entry GHSA-aaaa-bbbb-cccc, remove it",
      );
      expect(environment.summaries[0]).toContain(
        "Stale allowlist entries (safe to remove):",
      );
    });
  });

  it("asks the audit for the scope the flag selects", async () => {
    const scopes: string[] = [];
    const runAudit = async (_manager: string, scope: string) => {
      scopes.push(scope);
      return { stdout: CLEAN_REPORT, stderr: "" };
    };
    await runAuditGate([], auditEnvironment({ runAudit }));
    await runAuditGate(["--include-dev"], auditEnvironment({ runAudit }));
    expect(scopes).toEqual(["production", "all"]);
  });

  it("applies the same allowlist rules with --include-dev", async () => {
    const environment = auditEnvironment({
      runAudit: reporting(HIGH_REPORT),
      files: {
        "audit-allowlist.json": JSON.stringify([
          {
            id: "GHSA-aaaa-bbbb-cccc",
            reason: "No fix",
            expires: "2026-11-01",
          },
        ]),
      },
    });
    expect(await runAuditGate(["--include-dev"], environment)).toBe(1);
    expect(errors[0]).toContain("expired on 2026-11-01");
  });

  it("accepts an allowlisted advisory with --include-dev", async () => {
    const environment = auditEnvironment({
      runAudit: reporting(HIGH_REPORT),
      files: {
        "audit-allowlist.json": JSON.stringify([
          {
            id: "GHSA-aaaa-bbbb-cccc",
            reason: "No fix",
            expires: "2027-06-01",
          },
        ]),
      },
    });
    expect(await runAuditGate(["--include-dev"], environment)).toBe(0);
    expect(errors).toEqual([]);
    expect(environment.summaries[0]).toContain(
      "- GHSA-aaaa-bbbb-cccc [high] pkg",
    );
  });

  it("fails with one line per blocking advisory", async () => {
    const environment = auditEnvironment({ runAudit: reporting(HIGH_REPORT) });
    expect(await runAuditGate([], environment)).toBe(1);
    expect(errors).toEqual([
      "np-audit-gate: GHSA-aaaa-bbbb-cccc [high] pkg is not allowlisted: Bad thing",
    ]);
  });

  it("still prints failures when the summary cannot be written", async () => {
    const environment = auditEnvironment({
      runAudit: reporting(HIGH_REPORT),
      appendStepSummary: () => {
        throw new Error("ENOENT");
      },
    });
    expect(await runAuditGate([], environment)).toBe(1);
    expect(errors[0]).toContain("is not allowlisted");
  });

  it("reads audit-allowlist.json by default and honors it", async () => {
    const environment = auditEnvironment({
      runAudit: reporting(HIGH_REPORT),
      files: {
        "audit-allowlist.json": JSON.stringify([
          {
            id: "GHSA-aaaa-bbbb-cccc",
            reason: "No fix",
            expires: "2027-01-01",
          },
        ]),
      },
    });
    expect(await runAuditGate([], environment)).toBe(0);
  });

  it("fails an expired allowlist entry", async () => {
    const environment = auditEnvironment({
      runAudit: reporting(HIGH_REPORT),
      files: {
        "audit-allowlist.json": JSON.stringify([
          {
            id: "GHSA-aaaa-bbbb-cccc",
            reason: "No fix",
            expires: "2026-11-01",
          },
        ]),
      },
    });
    expect(await runAuditGate([], environment)).toBe(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("expired on 2026-11-01");
  });

  it("warns about an entry close to expiry and still passes", async () => {
    const environment = auditEnvironment({
      runAudit: reporting(HIGH_REPORT),
      files: {
        "audit-allowlist.json": JSON.stringify([
          {
            id: "GHSA-aaaa-bbbb-cccc",
            reason: "No fix",
            expires: "2026-11-23",
          },
        ]),
      },
    });
    expect(await runAuditGate([], environment)).toBe(0);
    const line =
      "allowlist entry GHSA-aaaa-bbbb-cccc expires on 2026-11-23, 1 day left";
    expect(errors).toEqual([`np-audit-gate: ${line}`]);
    expect(environment.summaries[0]).toContain(`- ${line}`);
  });

  it("fails when an explicit --allowlist file is missing", async () => {
    expect(
      await runAuditGate(["--allowlist", "nope.json"], auditEnvironment()),
    ).toBe(1);
    expect(errors[0]).toContain("allowlist file not found: nope.json");
  });

  it("reads an explicit --allowlist path", async () => {
    const environment = auditEnvironment({
      runAudit: reporting(HIGH_REPORT),
      files: {
        "custom.json": JSON.stringify([
          {
            id: "GHSA-aaaa-bbbb-cccc",
            reason: "No fix",
            expires: "2027-01-01",
          },
        ]),
      },
    });
    expect(
      await runAuditGate(["--allowlist", "custom.json"], environment),
    ).toBe(0);
  });

  it.each([
    [
      "the audit cannot run",
      async () => {
        throw new Error("could not run pnpm");
      },
    ],
    ["the audit prints nothing", reporting("")],
    [
      "the audit returns an error object",
      reporting(JSON.stringify({ error: { summary: "offline" } })),
    ],
  ])("fails when %s", async (_name, runAudit) => {
    expect(await runAuditGate([], auditEnvironment({ runAudit }))).toBe(1);
    expect(errors.at(-1)).toMatch(/^np-audit-gate: /);
  });

  describe("retries", () => {
    const REGISTRY_ERROR = JSON.stringify({ error: { summary: "offline" } });
    const TIMEOUT = {
      stdout: "",
      stderr: "",
      error: new Error("timed out after 90 seconds"),
    };

    // Replays the outcomes in order, repeating the last one.
    function scripted(...outcomes: AuditProcessResult[]) {
      const waits: number[] = [];
      let attempts = 0;
      const environment = auditEnvironment({
        runAudit: async () => {
          attempts += 1;
          return outcomes[Math.min(attempts, outcomes.length) - 1]!;
        },
        sleep: async (milliseconds) => {
          waits.push(milliseconds);
        },
      });
      return { environment, waits, attempts: () => attempts };
    }

    const printed = (stdout: string) => ({ stdout, stderr: "" });

    it.each([
      ["a registry error", printed(REGISTRY_ERROR), "offline"],
      ["a timeout", TIMEOUT, "timed out after 90 seconds"],
      ["no output", printed(""), "no output"],
      ["an unusable report", printed("{nope"), "not valid JSON"],
    ])("passes when %s is followed by a report", async (_name, bad, why) => {
      const run = scripted(bad, printed(CLEAN_REPORT));
      expect(await runAuditGate([], run.environment)).toBe(0);
      expect(run.attempts()).toBe(2);
      expect(run.waits).toEqual([5_000]);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain("attempt 1 of 3 failed");
      expect(errors[0]).toContain(why);
    });

    it.each([
      ["registry errors", printed(REGISTRY_ERROR)],
      ["timeouts", TIMEOUT],
    ])("fails closed after three %s", async (_name, bad) => {
      const run = scripted(bad);
      expect(await runAuditGate([], run.environment)).toBe(1);
      expect(run.attempts()).toBe(3);
      expect(run.waits).toEqual([5_000, 15_000]);
      expect(errors.at(-1)).toContain(
        "the audit could not run after 3 attempts",
      );
    });

    it("retries a spawn that throws", async () => {
      let attempts = 0;
      const environment = auditEnvironment({
        runAudit: async () => {
          attempts += 1;
          if (attempts === 1) {
            throw new Error("spawn ENOMEM");
          }
          return printed(CLEAN_REPORT);
        },
      });
      expect(await runAuditGate([], environment)).toBe(0);
      expect(attempts).toBe(2);
      expect(errors[0]).toContain("could not run pnpm: spawn ENOMEM");
    });

    it("does not retry a failure that would repeat", async () => {
      const missing = {
        ...printed(""),
        error: new Error("spawn pnpm ENOENT"),
        permanent: true,
      };
      const run = scripted(missing, printed(CLEAN_REPORT));
      expect(await runAuditGate([], run.environment)).toBe(1);
      expect(run.attempts()).toBe(1);
      expect(run.waits).toEqual([]);
      expect(errors).toEqual([
        "np-audit-gate: the audit could not run: could not run pnpm: spawn pnpm ENOENT",
      ]);
    });

    it("never retries a report that lists advisories", async () => {
      const run = scripted(printed(HIGH_REPORT), printed(CLEAN_REPORT));
      expect(await runAuditGate([], run.environment)).toBe(1);
      expect(run.attempts()).toBe(1);
      expect(run.waits).toEqual([]);
    });

    it.each([
      [
        "beside an error object",
        printed(
          JSON.stringify({
            ...JSON.parse(HIGH_REPORT),
            error: { summary: "partial" },
          }),
        ),
      ],
      ["before a timeout", { ...TIMEOUT, stdout: HIGH_REPORT }],
    ])("never retries advisories listed %s", async (_name, outcome) => {
      const run = scripted(outcome, printed(CLEAN_REPORT));
      expect(await runAuditGate([], run.environment)).toBe(1);
      expect(run.attempts()).toBe(1);
      expect(errors[0]).toContain("could not run to completion");
    });

    it("keeps the worst case well inside the 10 minute job timeout", () => {
      const waiting = RETRY_DELAYS_MILLISECONDS.reduce(
        (total, delay) => total + delay,
        0,
      );
      const worstCase = AUDIT_ATTEMPTS * AUDIT_TIMEOUT_MILLISECONDS + waiting;
      expect(worstCase).toBeLessThan(5 * 60 * 1000);
    });
  });

  it("fails without a lockfile", async () => {
    const environment = auditEnvironment({
      listProjectFiles: () => ["package.json"],
    });
    expect(await runAuditGate([], environment)).toBe(1);
    expect(errors[0]).toContain("no supported lockfile");
  });

  it("fails on an unknown option", async () => {
    expect(await runAuditGate(["--bogus"], auditEnvironment())).toBe(1);
  });
});

describe("runActionPinningCheck", () => {
  const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";

  function pinningEnvironment(
    files: Record<string, string>,
  ): ActionPinningEnvironment {
    return {
      listActionFiles: () => Object.keys(files),
      readTextFile: (path) => files[path] ?? "",
    };
  }

  it("passes when everything is pinned", () => {
    const environment = pinningEnvironment({
      ".github/workflows/ci.yml": `- uses: actions/checkout@${SHA} # v7`,
    });
    expect(runActionPinningCheck(environment)).toBe(0);
    expect(logs[0]).toContain("1 files, all pinned");
  });

  it("fails with one line per violation across files", () => {
    const environment = pinningEnvironment({
      ".github/workflows/ci.yml": "- uses: actions/checkout@v4",
      ".github/actions/setup/action.yml": "- uses: actions/cache@main",
    });
    expect(runActionPinningCheck(environment)).toBe(1);
    expect(errors).toEqual([
      "np-check-action-pinning: .github/workflows/ci.yml:1 actions/checkout@v4 is not pinned to a full commit SHA",
      "np-check-action-pinning: .github/actions/setup/action.yml:1 actions/cache@main is not pinned to a full commit SHA",
    ]);
  });

  it("fails when no files are found", () => {
    expect(runActionPinningCheck(pinningEnvironment({}))).toBe(1);
    expect(errors[0]).toContain("no files found");
  });

  it("fails with one line when a file cannot be read", () => {
    const environment: ActionPinningEnvironment = {
      listActionFiles: () => ["a.yml"],
      readTextFile: () => {
        throw new Error("EACCES");
      },
    };
    expect(runActionPinningCheck(environment)).toBe(1);
    expect(errors).toEqual(["np-check-action-pinning: EACCES"]);
  });
});
