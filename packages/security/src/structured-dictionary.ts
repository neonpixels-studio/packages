// A parser for the Reporting-Endpoints header, a structured-fields dictionary (RFC 8941).
// It reads values that came from a file, so anything outside printable ASCII is malformed.

/** Key syntax shared by dictionary members and parameters. */
export const STRUCTURED_KEY_SOURCE = "[a-z*][a-z0-9_\\-.*]*";

const KEY = new RegExp(STRUCTURED_KEY_SOURCE, "y");
const QUOTED_BODY = '(?:[\\x20\\x21\\x23-\\x5b\\x5d-\\x7e]|\\\\["\\\\])*';
const QUOTED = new RegExp(`"(${QUOTED_BODY})"`, "y");
const INNER_LIST = new RegExp(
  `\\((?:[\\x20\\x21\\x23-\\x27\\x2a-\\x7e]|"${QUOTED_BODY}")*\\)`,
  "y",
);
const BARE_ITEM = /[\x21\x23-\x27\x2a\x2b\x2d-\x3a\x3c-\x7e]+/y;
const OPTIONAL_WHITESPACE = /[ \t]*/y;
const ESCAPED_CHARACTER = /\\(["\\])/g;
const MEMBER_SEPARATOR = ",";
const PARAMETER_SEPARATOR = ";";
const ASSIGNMENT = "=";

export interface DictionaryEntry {
  key: string;
  /** The value when it is a quoted string, otherwise `undefined`. */
  text: string | undefined;
}

interface ParsedValue {
  end: number;
  text: string | undefined;
}

function matchAt(
  pattern: RegExp,
  input: string,
  index: number,
): RegExpExecArray | null {
  pattern.lastIndex = index;
  return pattern.exec(input);
}

function skipWhitespace(input: string, index: number): number {
  return index + (matchAt(OPTIONAL_WHITESPACE, input, index)?.[0].length ?? 0);
}

function parseValue(input: string, index: number): ParsedValue | undefined {
  const quoted = matchAt(QUOTED, input, index);
  if (quoted) {
    return {
      end: index + quoted[0].length,
      text: (quoted[1] ?? "").replace(ESCAPED_CHARACTER, "$1"),
    };
  }
  const other =
    matchAt(INNER_LIST, input, index) ?? matchAt(BARE_ITEM, input, index);
  return other ? { end: index + other[0].length, text: undefined } : undefined;
}

// "key" alone means true; "key=value" carries a value.
function parseKeyAndValue(
  input: string,
  index: number,
): (ParsedValue & { key: string }) | undefined {
  const key = matchAt(KEY, input, index)?.[0];
  if (!key) {
    return undefined;
  }
  const afterKey = index + key.length;
  if (input[afterKey] !== ASSIGNMENT) {
    return { key, end: afterKey, text: undefined };
  }
  const value = parseValue(input, afterKey + 1);
  return value ? { key, ...value } : undefined;
}

// Parameters follow a member's value and are ignored.
function skipParameters(input: string, index: number): number | undefined {
  let position = index;
  while (input[position] === PARAMETER_SEPARATOR) {
    const parameter = parseKeyAndValue(
      input,
      skipWhitespace(input, position + 1),
    );
    if (!parameter) {
      return undefined;
    }
    position = parameter.end;
  }
  return position;
}

function parseMember(
  input: string,
  index: number,
): { entry: DictionaryEntry; end: number } | undefined {
  const member = parseKeyAndValue(input, index);
  const end = member && skipParameters(input, member.end);
  if (!member || end === undefined) {
    return undefined;
  }
  return { entry: { key: member.key, text: member.text }, end };
}

/** Returns the members in order, or `undefined` when the value is not a valid dictionary. */
export function parseStructuredDictionary(
  input: string,
): DictionaryEntry[] | undefined {
  const entries: DictionaryEntry[] = [];
  let index = skipWhitespace(input, 0);
  while (index < input.length) {
    const member = parseMember(input, index);
    if (!member) {
      return undefined;
    }
    entries.push(member.entry);
    index = skipWhitespace(input, member.end);
    if (index === input.length) {
      return entries;
    }
    if (input[index] !== MEMBER_SEPARATOR) {
      return undefined;
    }
    index = skipWhitespace(input, index + 1);
    if (index === input.length) {
      return undefined;
    }
  }
  return entries;
}
