import { describe, expect, it } from "vitest";
import { isSenderVerified } from "../src/index.ts";
import type { InboundEmail } from "../src/index.ts";

type Result = NonNullable<InboundEmail["authentication"]["spf"]>;

function authentication(
  spf: Result | null,
  dkim: Result | null,
  dmarc: Result | null,
): InboundEmail["authentication"] {
  return { spf, dkim, dmarc };
}

describe("isSenderVerified", () => {
  it("accepts a DMARC pass alone", () => {
    expect(isSenderVerified(authentication(null, null, "pass"))).toBe(true);
  });

  it("accepts DMARC gray with a DKIM pass", () => {
    expect(isSenderVerified(authentication("gray", "pass", "gray"))).toBe(true);
  });

  it("rejects DMARC gray with only an SPF pass", () => {
    expect(isSenderVerified(authentication("pass", "gray", "gray"))).toBe(
      false,
    );
  });

  it.each(["fail", "gray", "unknown", "processing_failed", null] as const)(
    "rejects DMARC gray with an SPF pass and DKIM %s",
    (dkim) => {
      expect(isSenderVerified(authentication("pass", dkim, "gray"))).toBe(
        false,
      );
    },
  );

  it.each(["fail", "unknown", "processing_failed"] as const)(
    "rejects DMARC %s even with SPF and DKIM pass",
    (dmarc) => {
      expect(isSenderVerified(authentication("pass", "pass", dmarc))).toBe(
        false,
      );
    },
  );

  it("rejects a null DMARC even with SPF and DKIM pass", () => {
    expect(isSenderVerified(authentication("pass", "pass", null))).toBe(false);
  });

  it("rejects when all three results are null", () => {
    expect(isSenderVerified(authentication(null, null, null))).toBe(false);
  });
});
