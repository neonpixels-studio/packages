export interface ScriptsVersionFinding {
  file: string;
  line: number;
  found: string;
  expected: string;
}

export interface ScriptsVersionReport {
  mismatches: ScriptsVersionFinding[];
  notCheckable: ScriptsVersionFinding[];
  checked: number;
}

// The key can start the line (after an optional "- ") or follow "{" or ","
// in a flow mapping.
const INPUT_PATTERN =
  /(^\s*(?:-\s+)?|^[^"'#]*[{,]\s*)["']?scripts-version["']?\s*:\s*(.*)$/;
const EXPRESSION_MARKER = "${{";
const BLOCK_SCALAR_PATTERN = /^[|>]/;
const YAML_NODE_PROPERTY_PATTERN = /^[&*!]/;
// A mapping or sequence value is a declaration or a nested node, never a version.
const FLOW_COLLECTION_PATTERN = /^(?:#|[{[])/;
const COMMENT_LINE_PATTERN = /^\s*#/;

// A quoted value ends at its closing quote; a bare one ends at a comment.
function parseValue(rawValue: string): string {
  const quoted = /^(?:'([^']*)'|"([^"]*)")/.exec(rawValue);
  if (quoted) {
    return quoted[1] ?? quoted[2] ?? "";
  }
  const withoutComment = rawValue.replace(/\s+#.*$/, "").trim();
  if (withoutComment.includes(EXPRESSION_MARKER)) {
    return withoutComment;
  }
  // A version never contains "," or "}", so a flow mapping's tail can go.
  return withoutComment.replace(/\s*[,}].*$/, "").trim();
}

/** Every `scripts-version:` that carries a value; a bare key is a declaration and is skipped. */
function findInputs(
  file: string,
  content: string,
): Array<Omit<ScriptsVersionFinding, "expected">> {
  return content.split(/\r?\n/).flatMap((text, index) => {
    const match = COMMENT_LINE_PATTERN.test(text)
      ? null
      : INPUT_PATTERN.exec(text);
    const rawValue = (match?.[2] ?? "").trim();
    if (!match || rawValue === "" || FLOW_COLLECTION_PATTERN.test(rawValue)) {
      return [];
    }
    const found = parseValue(rawValue);
    return [{ file, line: index + 1, found }];
  });
}

function isNotCheckable(input: ScriptsVersionFinding): boolean {
  return (
    input.found.includes(EXPRESSION_MARKER) ||
    BLOCK_SCALAR_PATTERN.test(input.found) ||
    YAML_NODE_PROPERTY_PATTERN.test(input.found)
  );
}

/** Compares each `scripts-version` input in the given workflow files with the installed version. */
export function checkScriptsVersions(
  files: Array<{ file: string; content: string }>,
  expected: string,
): ScriptsVersionReport {
  const inputs = files
    .flatMap(({ file, content }) => findInputs(file, content))
    .map((input) => ({ ...input, expected }));
  return {
    checked: inputs.length,
    notCheckable: inputs.filter(isNotCheckable),
    mismatches: inputs.filter(
      (input) => !isNotCheckable(input) && input.found !== input.expected,
    ),
  };
}

export function formatMismatch(finding: ScriptsVersionFinding): string {
  return `${finding.file}:${finding.line} scripts-version is ${finding.found}, expected ${finding.expected}`;
}

export function formatNotCheckable(finding: ScriptsVersionFinding): string {
  return `${finding.file}:${finding.line} scripts-version is ${finding.found}, which cannot be checked; use a literal version on one line`;
}
