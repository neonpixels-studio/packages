import { describe, expect, it } from "vitest";
import { parseStructuredDictionary } from "../src/structured-dictionary.ts";

describe("parseStructuredDictionary", () => {
  it("reads quoted strings, keeping commas, equals signs, and escapes", () => {
    expect(
      parseStructuredDictionary('a="x,y=z", b="say \\"hi\\" \\\\"'),
    ).toEqual([
      { key: "a", text: "x,y=z" },
      { key: "b", text: 'say "hi" \\' },
    ]);
  });

  it("returns undefined text for values that are not strings", () => {
    expect(
      parseStructuredDictionary("a=tok, b=12, c=?1, d, e=(1 2), f=:YQ==:"),
    ).toEqual([
      { key: "a", text: undefined },
      { key: "b", text: undefined },
      { key: "c", text: undefined },
      { key: "d", text: undefined },
      { key: "e", text: undefined },
      { key: "f", text: undefined },
    ]);
  });

  it("skips parameters, including quoted ones with commas", () => {
    expect(parseStructuredDictionary('a="x";p="1,2";q, b="y"')).toEqual([
      { key: "a", text: "x" },
      { key: "b", text: "y" },
    ]);
  });

  it("reads an empty value as an empty dictionary", () => {
    expect(parseStructuredDictionary("  ")).toEqual([]);
  });

  it("rejects malformed input", () => {
    for (const input of [
      'a="x',
      'a="x",',
      ',a="x"',
      'a="x" b="y"',
      'A="x"',
      "a=",
      'a="x";',
      'a="\u00e9"',
      'a="x\ty"',
      'a="x\ny"',
      'a="x"\r',
      'a="x";\tp=1',
      "a=@123",
      'a=/x, b="y"',
      "a=?2",
      "a=1=2",
      "a=(/x)",
      "a=1234567890123456",
    ]) {
      expect(parseStructuredDictionary(input), input).toBeUndefined();
    }
  });
});
