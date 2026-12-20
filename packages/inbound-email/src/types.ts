/**
 * One authentication result as reported by Resend. `gray` means something
 * different for each field (see `InboundEmail["authentication"]`).
 */
export type AuthenticationResult =
  "pass" | "fail" | "gray" | "processing_failed" | "unknown";

export interface EmailAddress {
  address: string;
  name: string | null;
}

export interface InboundAttachment {
  id: string;
  filename: string | null;
  contentType: string | null;
  contentDisposition: string | null;
  contentId: string | null;
  size: number | null;
}

export interface InboundEmail {
  id: string;
  messageId: string | null;
  from: EmailAddress | null;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo: string[];
  /** Addresses from the `for` clause of the Received headers (the envelope recipients). */
  receivedFor: string[];
  subject: string | null;
  html: string | null;
  text: string | null;
  /** Header names are lower-cased. */
  headers: Record<string, string>;
  /**
   * SPF, DKIM, and DMARC results computed by the receiving mail server, not
   * read from the message headers. Each is `null` when Resend did not report
   * it. This object is never `null`: Resend returns `authentication` as `null`
   * for mail received before the field existed, and then all three results
   * here are `null`. What `gray` means depends on the field:
   * - `spf`: the SPF result was `none`, `softfail`, or `neutral`.
   * - `dkim`: the message isn't signed, or the signing domain doesn't match
   *   the `From` domain. So `dkim: "pass"` is a signature that matches `From`.
   * - `dmarc`: SPF or DKIM passed, but the sending domain has no DMARC policy
   *   or uses `p=none`. This is the only value that means "no DMARC policy".
   *
   * Resend documents `spf: "pass"` with no statement about the `From` domain.
   * Use `isSenderVerified` instead of reading these directly.
   */
  authentication: {
    spf: AuthenticationResult | null;
    dkim: AuthenticationResult | null;
    dmarc: AuthenticationResult | null;
  };
  /** Metadata only; contents are not downloaded. */
  attachments: InboundAttachment[];
  receivedAt: string | null;
}

/** The Resend `email.received` event as it arrives on the wire. */
export interface ReceivedEmailEvent {
  type: "email.received";
  created_at?: string;
  data: Record<string, unknown>;
}

export interface InboundEmailMetadata {
  kind: "received";
  emailId: string;
  /** The `svix-id` of the delivery. Retries reuse it, so de-duplicate on it. */
  deliveryId: string | null;
  messageId: string | null;
  from: EmailAddress | null;
  to: string[];
  cc: string[];
  bcc: string[];
  receivedFor: string[];
  subject: string | null;
  attachments: InboundAttachment[];
  receivedAt: string | null;
}

export interface IgnoredInboundEvent {
  kind: "ignored";
  reason: "unsupported-type" | "malformed";
  type: string | null;
}

export type ParsedInboundEvent = InboundEmailMetadata | IgnoredInboundEvent;

export interface InboundRecipient {
  /** Lower-cased full address as delivered, including any plus tag. */
  address: string;
  local: string;
  tag: string | null;
  domain: string;
}
