import { describe, expect, it } from "vitest";
import { evaluateAudit, formatSummary } from "../src/audit-gate/gate.ts";
import type { Advisory } from "../src/audit-gate/report.ts";

const NOW = new Date("2026-11-22T00:00:00Z");
const HIGH: Advisory = {
  id: "GHSA-aaaa-bbbb-cccc",
  severity: "high",
  packageName: "pkg",
  title: "Bad thing",
};
const MODERATE: Advisory = {
  ...HIGH,
  id: "GHSA-mmmm-mmmm-mmmm",
  severity: "moderate",
};
const ENTRY = { id: HIGH.id, reason: "No fix", expires: "2027-01-01" };

describe("evaluateAudit", () => {
  it("passes with no advisories", () => {
    expect(evaluateAudit([], [], NOW).failures).toEqual([]);
  });

  it("fails one line per un-allowlisted high or critical advisory", () => {
    const critical = {
      ...HIGH,
      id: "GHSA-cccc-cccc-cccc",
      severity: "critical",
    };
    const { failures } = evaluateAudit([HIGH, critical], [], NOW);
    expect(failures).toEqual([
      "GHSA-aaaa-bbbb-cccc [high] pkg is not allowlisted: Bad thing",
      "GHSA-cccc-cccc-cccc [critical] pkg is not allowlisted: Bad thing",
    ]);
  });

  it("reports but never fails on moderate and low advisories", () => {
    const result = evaluateAudit([MODERATE], [], NOW);
    expect(result.failures).toEqual([]);
    expect(result.severityCounts["moderate"]).toBe(1);
  });

  it("counts odd severity names as plain keys", () => {
    const odd = { ...HIGH, severity: "constructor" };
    expect(evaluateAudit([odd], [], NOW).severityCounts["constructor"]).toBe(1);
  });

  it("passes an allowlisted advisory and lists it as accepted", () => {
    const result = evaluateAudit([HIGH], [ENTRY], NOW);
    expect(result.failures).toEqual([]);
    expect(result.accepted).toEqual([HIGH]);
  });

  it("fails an expired entry with one line and still covers its advisory", () => {
    const expired = { ...ENTRY, expires: "2026-11-22" };
    const { failures } = evaluateAudit([HIGH], [expired], NOW);
    expect(failures).toEqual([
      "allowlist entry GHSA-aaaa-bbbb-cccc expired on 2026-11-22, re-review it (reason was: No fix)",
    ]);
  });

  it("fails an expired entry even when it matches nothing", () => {
    const expired = { ...ENTRY, expires: "2026-01-01" };
    expect(evaluateAudit([], [expired], NOW).failures).toHaveLength(1);
  });

  it("does not let a package-scoped entry cover another package", () => {
    const scoped = { ...ENTRY, package: "other" };
    const { failures } = evaluateAudit([HIGH], [scoped], NOW);
    expect(failures).toHaveLength(1);
  });

  it("reports unmatched entries as stale without failing", () => {
    const result = evaluateAudit([], [ENTRY], NOW);
    expect(result.staleEntries).toEqual([ENTRY]);
    expect(result.failures).toEqual([]);
  });
});

describe("an entry close to expiry", () => {
  const expiringOn = (expires: string) => ({ ...ENTRY, expires });

  it.each([
    ["2026-12-07", []],
    ["2026-12-06", [14]],
    ["2026-11-23", [1]],
    ["2026-11-22", []],
  ])("expiring on %s warns with days left %j", (expires, daysLeft) => {
    const result = evaluateAudit([HIGH], [expiringOn(expires)], NOW);
    expect(result.expiringEntries.map((expiring) => expiring.daysLeft)).toEqual(
      daysLeft,
    );
  });

  it("counts UTC calendar days at any time of day", () => {
    const lateInDay = new Date("2026-11-22T23:59:59Z");
    const result = evaluateAudit(
      [],
      [expiringOn("2026-11-23"), expiringOn("2026-12-07")],
      lateInDay,
    );
    expect(result.expiringEntries).toEqual([
      { entry: expiringOn("2026-11-23"), daysLeft: 1 },
    ]);
  });

  it("does not fail the gate", () => {
    const result = evaluateAudit([HIGH], [expiringOn("2026-11-23")], NOW);
    expect(result.failures).toEqual([]);
  });

  it("fails an expired entry without listing it as expiring", () => {
    const result = evaluateAudit([HIGH], [expiringOn("2026-11-22")], NOW);
    expect(result.failures).toHaveLength(1);
    expect(result.expiringEntries).toEqual([]);
    expect(formatSummary(result)).not.toContain("expiring within");
  });

  it("adds a step summary line with the entry, date, and days left", () => {
    const scoped = { ...expiringOn("2026-12-06"), package: "pkg" };
    expect(formatSummary(evaluateAudit([HIGH], [scoped], NOW))).toContain(
      "Allowlist entries expiring within 14 days:\n- allowlist entry GHSA-aaaa-bbbb-cccc (pkg) expires on 2026-12-06, 14 days left\n",
    );
  });
});

describe("formatSummary", () => {
  it("lists severities outside the usual four in the table", () => {
    const unknown = { ...HIGH, severity: "unknown" };
    expect(formatSummary(evaluateAudit([unknown], [], NOW))).toContain(
      "| unknown | 1 |",
    );
  });

  it("names the audited scope in the heading", () => {
    const result = evaluateAudit([], [], NOW);
    expect(formatSummary(result)).toContain(
      "## Dependency audit (production dependencies)",
    );
    expect(formatSummary(result, "all")).toContain(
      "## Dependency audit (all dependencies)",
    );
  });

  it("includes counts, accepted advisories, stale entries, and failures", () => {
    const stale = { ...ENTRY, id: "GHSA-old-old-old" };
    const summary = formatSummary(
      evaluateAudit(
        [HIGH, { ...HIGH, id: "GHSA-new-new-new" }],
        [ENTRY, stale],
        NOW,
      ),
    );
    expect(summary).toContain("| High | 2 |");
    expect(summary).toContain("- GHSA-aaaa-bbbb-cccc [high] pkg");
    expect(summary).toContain("- GHSA-old-old-old");
    expect(summary).toContain("GHSA-new-new-new [high] pkg is not allowlisted");
  });

  it("words stale entries by scope", () => {
    const result = evaluateAudit([], [ENTRY], NOW);
    const production = formatSummary(result, "production");
    expect(production).toContain("may still need");
    expect(production).not.toContain("safe to remove");
    expect(production).toContain("- GHSA-aaaa-bbbb-cccc");
    const everything = formatSummary(result, "all");
    expect(everything).toContain("Stale allowlist entries (safe to remove):");
    expect(everything).toContain("- GHSA-aaaa-bbbb-cccc");
  });
});
