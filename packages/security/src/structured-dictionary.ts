// A parser for the Reporting-Endpoints header, a structured-fields dictionary (RFC 8941).
// It reads values that came from a file, so anything outside printable ASCII is malformed.

const KEY = /[a-z*][a-z0-9_\-.*]*/y;
const QUOTED_BODY = '(?:[\\x20\\x21\\x23-\\x5b\\x5d-\\x7e]|\\\\["\\\\])*';
const QUOTED = new RegExp(`"(${QUOTED_BODY})"`, "y");
// The bare items of RFC 8941: token, number, boolean, byte sequence.
const BARE_SOURCE = [
  "[A-Za-z*][!#$%&'*+\\-.^_|~/:0-9A-Za-z`]*",
  "-?\\d{1,12}\\.\\d{1,3}",
  "-?\\d{1,15}",
  "\\?[01]",
  ":[A-Za-z0-9+/=]*:",
].join("|");
const ITEM_SOURCE = `(?:${BARE_SOURCE}|"${QUOTED_BODY}")`;
const PARAMETERS_SOURCE = `(?:; *[a-z*][a-z0-9_\\-.*]*(?:=${ITEM_SOURCE})?)*`;
const BARE_ITEM = new RegExp(BARE_SOURCE, "y");
const LIST_MEMBER_SOURCE = `${ITEM_SOURCE}${PARAMETERS_SOURCE}`;
// Members need a space between them; without one a run of letters can be split
// into tokens in exponentially many ways when the closing ")" is missing.
const INNER_LIST = new RegExp(
  `\\( *(?:${LIST_MEMBER_SOURCE}(?: +${LIST_MEMBER_SOURCE})*)? *\\)`,
  "y",
);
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

function skipSpaces(input: string, index: number): number {
  let position = index;
  while (input[position] === " ") {
    position += 1;
  }
  return position;
}

function skipWhitespace(input: string, index: number): number {
  return index + (matchAt(OPTIONAL_WHITESPACE, input, index)?.[0].length ?? 0);
}

function parseValue(
  input: string,
  index: number,
  allowInnerList: boolean,
): ParsedValue | undefined {
  const quoted = matchAt(QUOTED, input, index);
  if (quoted) {
    return {
      end: index + quoted[0].length,
      text: (quoted[1] ?? "").replace(ESCAPED_CHARACTER, "$1"),
    };
  }
  const innerList = allowInnerList ? matchAt(INNER_LIST, input, index) : null;
  const other = innerList ?? matchAt(BARE_ITEM, input, index);
  return other ? { end: index + other[0].length, text: undefined } : undefined;
}

// "key" alone means true; "key=value" carries a value.
function parseKeyAndValue(
  input: string,
  index: number,
  allowInnerList: boolean,
): (ParsedValue & { key: string }) | undefined {
  const key = matchAt(KEY, input, index)?.[0];
  if (!key) {
    return undefined;
  }
  const afterKey = index + key.length;
  if (input[afterKey] !== ASSIGNMENT) {
    return { key, end: afterKey, text: undefined };
  }
  const value = parseValue(input, afterKey + 1, allowInnerList);
  return value ? { key, ...value } : undefined;
}

// Parameters follow a member's value and are ignored.
function skipParameters(input: string, index: number): number | undefined {
  let position = index;
  while (input[position] === PARAMETER_SEPARATOR) {
    const parameter = parseKeyAndValue(
      input,
      skipSpaces(input, position + 1),
      false,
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
  const member = parseKeyAndValue(input, index, true);
  const end = member && skipParameters(input, member.end);
  if (!member || end === undefined) {
    return undefined;
  }
  return { entry: { key: member.key, text: member.text }, end };
}

// After a member: the index of the next one, the end of input, or undefined
// when what follows is not a comma and another member.
function nextMemberIndex(input: string, end: number): number | undefined {
  const index = skipWhitespace(input, end);
  if (index === input.length) {
    return index;
  }
  if (input[index] !== MEMBER_SEPARATOR) {
    return undefined;
  }
  const next = skipWhitespace(input, index + 1);
  return next === input.length ? undefined : next;
}

/** Returns the members in order, or `undefined` when the value is not a valid dictionary. */
export function parseStructuredDictionary(
  input: string,
): DictionaryEntry[] | undefined {
  const entries: DictionaryEntry[] = [];
  let index: number | undefined = skipWhitespace(input, 0);
  while (index !== undefined && index < input.length) {
    const member = parseMember(input, index);
    if (!member) {
      return undefined;
    }
    entries.push(member.entry);
    index = nextMemberIndex(input, member.end);
  }
  return index === undefined ? undefined : entries;
}
