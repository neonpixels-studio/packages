import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const TEMPLATE_URL = new URL(
  "../templates/base/.gitleaks.toml",
  import.meta.url,
);

// Key-shaped values are built at runtime so the repo's own gitleaks scan
// does not flag this file.
const KEY_BODY = "A".repeat(20);
const KEY = "sk_" + "test_" + KEY_BODY;
const LONGER_IDENTIFIER = "task_" + "test_" + KEY_BODY;

// Keep the pattern within syntax shared by JavaScript and Go RE2, which gitleaks uses.
function readClerkRegex(): RegExp {
  const template = readFileSync(TEMPLATE_URL, "utf8");
  const rule = template
    .split("[[rules]]")
    .find((block) => block.includes('id = "clerk-secret-key"'));
  const literal = rule?.match(/^regex = '''(.*)'''$/m);
  if (!literal?.[1]) {
    throw new Error("clerk-secret-key regex not found in template");
  }
  return new RegExp(literal[1]);
}

describe("gitleaks clerk-secret-key rule", () => {
  const regex = readClerkRegex();

  it("starts with a word boundary", () => {
    expect(regex.source.startsWith("\\bsk_")).toBe(true);
  });

  it.each([
    ["after an equals sign", `CLERK_SECRET_KEY=${KEY}`],
    ["after a double quote", `const key = "${KEY}"`],
    ["after a single quote", `const key = '${KEY}'`],
    ["at the start of a line", KEY],
    ["for a live key", `x=${"sk_" + "live_" + KEY_BODY}`],
  ])("matches a key %s", (_label, text) => {
    expect(regex.test(text)).toBe(true);
  });

  it.each([
    ["inside an identifier", LONGER_IDENTIFIER],
    ["inside an identifier after an equals sign", `x=${LONGER_IDENTIFIER}`],
    ["after an underscore", `MY_${KEY}`],
    ["after a digit", `1${KEY}`],
  ])("does not match a key-shaped value %s", (_label, text) => {
    expect(regex.test(text)).toBe(false);
  });
});
