import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parseAllowlist, type AllowlistEntry } from "./allowlist.ts";
import {
  describeExpiringEntry,
  describeStaleEntry,
  evaluateAudit,
  formatSummary,
  type GateResult,
} from "./gate.ts";
import {
  auditCommandFor,
  detectPackageManager,
  SCOPE_LABELS,
  type AuditScope,
  type PackageManager,
} from "./package-manager.ts";
import { runProcess, type AuditProcessResult } from "./process.ts";
import { AUDIT_TIMEOUT_MILLISECONDS, auditWithRetries } from "./retry.ts";

export const DEFAULT_ALLOWLIST_PATH = "audit-allowlist.json";
const MAX_AUDIT_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Everything the gate needs from the machine, so tests can replace it. */
export interface AuditGateEnvironment {
  listProjectFiles(): string[];
  /** Returns null when the file does not exist. */
  readTextFile(path: string): string | null;
  /** Runs the audit once, under a time limit. */
  runAudit(
    packageManager: PackageManager,
    scope: AuditScope,
  ): Promise<AuditProcessResult>;
  sleep(milliseconds: number): Promise<void>;
  now(): Date;
  appendStepSummary(markdown: string): void;
}

function runAuditCommand(
  packageManager: PackageManager,
  scope: AuditScope,
): Promise<AuditProcessResult> {
  const { command, args } = auditCommandFor(packageManager, scope);
  return runProcess(command, args, {
    timeoutMilliseconds: AUDIT_TIMEOUT_MILLISECONDS,
    maxOutputBytes: MAX_AUDIT_OUTPUT_BYTES,
  });
}

export const systemEnvironment: AuditGateEnvironment = {
  listProjectFiles: () => readdirSync("."),
  readTextFile: (path) =>
    existsSync(path) ? readFileSync(path, "utf-8") : null,
  runAudit: runAuditCommand,
  sleep: (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
  now: () => new Date(),
  appendStepSummary: (markdown) => {
    const summaryPath = process.env["GITHUB_STEP_SUMMARY"];
    if (summaryPath) {
      appendFileSync(summaryPath, markdown);
    }
  },
};

function loadAllowlist(
  environment: AuditGateEnvironment,
  explicitPath: string | undefined,
): AllowlistEntry[] {
  const content = environment.readTextFile(
    explicitPath ?? DEFAULT_ALLOWLIST_PATH,
  );
  if (content === null && explicitPath !== undefined) {
    throw new Error(`allowlist file not found: ${explicitPath}`);
  }
  return content === null ? [] : parseAllowlist(content);
}

function printResult(result: GateResult, scope: AuditScope): void {
  console.log(`np-audit-gate: audited ${SCOPE_LABELS[scope]}`);
  for (const entry of result.staleEntries) {
    console.warn(`np-audit-gate: ${describeStaleEntry(entry, scope)}`);
  }
  for (const expiring of result.expiringEntries) {
    console.warn(`np-audit-gate: ${describeExpiringEntry(expiring)}`);
  }
  for (const failure of result.failures) {
    console.error(`np-audit-gate: ${failure}`);
  }
  if (result.failures.length === 0) {
    console.log(
      `np-audit-gate: no un-allowlisted high or critical advisories in ${SCOPE_LABELS[scope]}`,
    );
  }
}

interface GateRun {
  result: GateResult;
  scope: AuditScope;
}

async function runGate(
  argv: string[],
  environment: AuditGateEnvironment,
): Promise<GateRun> {
  const { values } = parseArgs({
    args: argv,
    options: {
      allowlist: { type: "string" },
      "include-dev": { type: "boolean", default: false },
    },
  });
  const scope: AuditScope = values["include-dev"] ? "all" : "production";
  const allowlist = loadAllowlist(environment, values.allowlist);
  const packageManager = detectPackageManager(environment.listProjectFiles());
  const advisories = await auditWithRetries({
    command: packageManager,
    run: () => environment.runAudit(packageManager, scope),
    sleep: (milliseconds) => environment.sleep(milliseconds),
  });
  return {
    result: evaluateAudit(advisories, allowlist, environment.now()),
    scope,
  };
}

/** Runs the gate and returns the process exit code. */
export async function runAuditGate(
  argv: string[],
  environment: AuditGateEnvironment = systemEnvironment,
): Promise<number> {
  try {
    const { result, scope } = await runGate(argv, environment);
    printResult(result, scope);
    environment.appendStepSummary(formatSummary(result, scope));
    return result.failures.length > 0 ? 1 : 0;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`np-audit-gate: ${reason}`);
    return 1;
  }
}
