import {
  daysUntilExpiry,
  entryCovers,
  isExpired,
  type AllowlistEntry,
} from "./allowlist.ts";
import { SCOPE_LABELS, type AuditScope } from "./package-manager.ts";
import { isBlocking, type Advisory } from "./report.ts";

export const EXPIRY_WARNING_DAYS = 14;

export interface ExpiringEntry {
  entry: AllowlistEntry;
  daysLeft: number;
}

export interface GateResult {
  /** One line per reason the gate fails; empty means it passes. */
  failures: string[];
  /** Allowlist entries that no longer match any blocking advisory. */
  staleEntries: AllowlistEntry[];
  /** Unexpired allowlist entries close enough to expiry to warn about. */
  expiringEntries: ExpiringEntry[];
  /** Blocking advisories covered by an allowlist entry. */
  accepted: Advisory[];
  severityCounts: Record<string, number>;
}

const REPORTED_SEVERITIES = ["critical", "high", "moderate", "low"];

/** Console warning for one stale entry; a production run cannot see dev-only advisories. */
export function describeStaleEntry(
  entry: AllowlistEntry,
  scope: AuditScope,
): string {
  if (scope === "production") {
    return `stale allowlist entry ${entry.id} matched nothing in ${SCOPE_LABELS[scope]}; an --include-dev run may still need it`;
  }
  return `stale allowlist entry ${entry.id}, remove it`;
}

function staleHeading(scope: AuditScope): string {
  if (scope === "production") {
    return `Allowlist entries that matched nothing in ${SCOPE_LABELS[scope]} (an --include-dev run may still need them):`;
  }
  return "Stale allowlist entries (safe to remove):";
}

function describeEntry(entry: AllowlistEntry): string {
  return `${entry.id}${entry.package ? ` (${entry.package})` : ""}`;
}

export function describeExpiringEntry({
  entry,
  daysLeft,
}: ExpiringEntry): string {
  const unit = daysLeft === 1 ? "day" : "days";
  return `allowlist entry ${describeEntry(entry)} expires on ${entry.expires}, ${daysLeft} ${unit} left`;
}

function describeAdvisory(advisory: Advisory): string {
  return `${advisory.id} [${advisory.severity}] ${advisory.packageName}`;
}

function countBySeverity(advisories: Advisory[]): Record<string, number> {
  const counts = new Map<string, number>(
    REPORTED_SEVERITIES.map((severity) => [severity, 0]),
  );
  for (const advisory of advisories) {
    counts.set(advisory.severity, (counts.get(advisory.severity) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

function expiredFailures(entries: AllowlistEntry[], now: Date): string[] {
  return entries
    .filter((entry) => isExpired(entry, now))
    .map(
      (entry) =>
        `allowlist entry ${describeEntry(entry)} expired on ${entry.expires}, re-review it (reason was: ${entry.reason})`,
    );
}

function findExpiringEntries(
  entries: AllowlistEntry[],
  now: Date,
): ExpiringEntry[] {
  return entries
    .filter((entry) => !isExpired(entry, now))
    .map((entry) => ({ entry, daysLeft: daysUntilExpiry(entry, now) }))
    .filter(({ daysLeft }) => daysLeft <= EXPIRY_WARNING_DAYS);
}

/**
 * Decides pass or fail. An expired entry fails the gate by itself but still
 * covers its advisory, so one problem produces one failure line.
 */
export function evaluateAudit(
  advisories: Advisory[],
  allowlist: AllowlistEntry[],
  now: Date,
): GateResult {
  const blocking = advisories.filter(isBlocking);
  const isCovered = (advisory: Advisory) =>
    allowlist.some((entry) => entryCovers(entry, advisory));
  const unaccepted = blocking.filter((advisory) => !isCovered(advisory));
  const staleEntries = allowlist.filter(
    (entry) => !blocking.some((advisory) => entryCovers(entry, advisory)),
  );
  return {
    failures: [
      ...expiredFailures(allowlist, now),
      ...unaccepted.map(
        (advisory) =>
          `${describeAdvisory(advisory)} is not allowlisted: ${advisory.title}`,
      ),
    ],
    staleEntries,
    expiringEntries: findExpiringEntries(allowlist, now),
    accepted: blocking.filter(isCovered),
    severityCounts: countBySeverity(advisories),
  };
}

function otherSeverityRows(counts: Record<string, number>): string[] {
  return Object.entries(counts)
    .filter(([severity]) => !REPORTED_SEVERITIES.includes(severity))
    .map(([severity, count]) => `| ${severity} | ${count} |`);
}

/** Markdown for the GitHub step summary. */
export function formatSummary(
  result: GateResult,
  scope: AuditScope = "production",
): string {
  const { severityCounts } = result;
  const lines = [
    `## Dependency audit (${SCOPE_LABELS[scope]})`,
    "",
    "| Severity | Advisories |",
    "| -------- | ---------- |",
    `| Critical | ${severityCounts["critical"] ?? 0} |`,
    `| High | ${severityCounts["high"] ?? 0} |`,
    `| Moderate | ${severityCounts["moderate"] ?? 0} |`,
    `| Low | ${severityCounts["low"] ?? 0} |`,
    ...otherSeverityRows(severityCounts),
  ];
  if (result.accepted.length > 0) {
    lines.push("", "Allowlisted high/critical advisories:");
    lines.push(
      ...result.accepted.map((advisory) => `- ${describeAdvisory(advisory)}`),
    );
  }
  if (result.staleEntries.length > 0) {
    lines.push("", staleHeading(scope));
    lines.push(...result.staleEntries.map((entry) => `- ${entry.id}`));
  }
  if (result.expiringEntries.length > 0) {
    lines.push(
      "",
      `Allowlist entries expiring within ${EXPIRY_WARNING_DAYS} days:`,
    );
    lines.push(
      ...result.expiringEntries.map(
        (expiring) => `- ${describeExpiringEntry(expiring)}`,
      ),
    );
  }
  if (result.failures.length > 0) {
    lines.push("", "Failures:");
    lines.push(...result.failures.map((failure) => `- ${failure}`));
  }
  return `${lines.join("\n")}\n`;
}
