import type { InboundEmail } from "./types.ts";

/**
 * Whether the message's `From` address is backed by the receiving server's
 * authentication results. True only when DMARC is `pass`, or when DMARC is
 * `gray` (SPF or DKIM passed, but no DMARC policy or `p=none`) and DKIM is
 * `pass`, which Resend documents as a signature matching the `From` domain.
 * An SPF pass alone is never enough: Resend documents no link between it and
 * the `From` domain. `fail`, `unknown`, `processing_failed`, and missing
 * results are all false.
 */
export function isSenderVerified(
  authentication: InboundEmail["authentication"],
): boolean {
  if (authentication.dmarc === "pass") {
    return true;
  }
  return authentication.dmarc === "gray" && authentication.dkim === "pass";
}
