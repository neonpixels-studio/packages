import type { AuditProcessResult } from "./process.ts";
import { listsAdvisories, parseAuditReport, type Advisory } from "./report.ts";

// Worst case is every attempt timing out: 3 x 90s plus 5s and 15s of waiting is
// under 5 minutes, about half of dependency-audit.yml's 10 minute job timeout.
export const AUDIT_TIMEOUT_MILLISECONDS = 90_000;
export const RETRY_DELAYS_MILLISECONDS: readonly number[] = [5_000, 15_000];
export const AUDIT_ATTEMPTS = RETRY_DELAYS_MILLISECONDS.length + 1;

export interface RetryingAudit {
  command: string;
  run(): Promise<AuditProcessResult>;
  sleep(milliseconds: number): Promise<void>;
}

// `npm audit` and `pnpm audit` exit non-zero whenever they find advisories,
// so the exit code is ignored and the JSON decides. Unusable output fails in
// parseAuditReport.
export function readAuditOutput(
  command: string,
  result: AuditProcessResult,
): string {
  if (result.error) {
    throw new Error(`could not run ${command}: ${result.error.message}`);
  }
  if (result.stdout.trim() === "" && result.stderr.trim() !== "") {
    throw new Error(`${command} audit failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

type Attempt =
  { advisories: Advisory[] } | { reason: string; finalMessage: string | null };

// Why another attempt must not be made, or null when it may be. A report that
// lists advisories is an answer, even from a broken run: asking again could get
// a clean one and let them through.
function whyNotRetry(result: AuditProcessResult): string | null {
  if (listsAdvisories(result.stdout)) {
    return "the audit could not run to completion, but it listed advisories so it was not retried";
  }
  if (result.permanent) {
    return "the audit could not run";
  }
  return null;
}

// Some spawn failures (ENOMEM) are thrown instead of reported.
function toFailedResult(error: unknown): AuditProcessResult {
  return {
    stdout: "",
    stderr: "",
    error: error instanceof Error ? error : new Error(String(error)),
  };
}

async function attemptAudit(audit: RetryingAudit): Promise<Attempt> {
  const result = await audit.run().catch(toFailedResult);
  try {
    return {
      advisories: parseAuditReport(readAuditOutput(audit.command, result)),
    };
  } catch (error) {
    return {
      reason: error instanceof Error ? error.message : String(error),
      finalMessage: whyNotRetry(result),
    };
  }
}

/**
 * Runs the audit until it returns a usable report, and throws when it never
 * does, so a broken audit cannot pass.
 */
export async function auditWithRetries(
  audit: RetryingAudit,
  attemptNumber = 1,
): Promise<Advisory[]> {
  const attempt = await attemptAudit(audit);
  if ("advisories" in attempt) {
    return attempt.advisories;
  }
  if (attempt.finalMessage) {
    throw new Error(`${attempt.finalMessage}: ${attempt.reason}`);
  }
  const delay = RETRY_DELAYS_MILLISECONDS[attemptNumber - 1];
  if (delay === undefined) {
    throw new Error(
      `the audit could not run after ${AUDIT_ATTEMPTS} attempts, last error: ${attempt.reason}`,
    );
  }
  console.warn(
    `np-audit-gate: attempt ${attemptNumber} of ${AUDIT_ATTEMPTS} failed (${attempt.reason}), retrying in ${delay / 1000} seconds`,
  );
  await audit.sleep(delay);
  return auditWithRetries(audit, attemptNumber + 1);
}
