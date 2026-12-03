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

const INPUT_PATTERN = /^\s*(?:-\s+)?["']?scripts-version["']?\s*:\s*(.*)$/;
const EXPRESSION_MARKER = "${{";

// A quoted value ends at its closing quote; a bare one ends at a comment.
function parseValue(rawValue: string): string {
  const quoted = /^(?:'([^']*)'|"([^"]*)")/.exec(rawValue);
  if (quoted) {
    return quoted[1] ?? quoted[2] ?? "";
  }
  return rawValue.replace(/\s+#.*$/, "").trim();
}

/** Every `scripts-version:` that carries a value; a bare key is a declaration and is skipped. */
function findInputs(
  file: string,
  content: string,
  expected: string,
): ScriptsVersionFinding[] {
  return content.split(/\r?\n/).flatMap((text, index) => {
    const match = INPUT_PATTERN.exec(text);
    const found = match ? parseValue(match[1] ?? "") : "";
    if (found === "" || found.startsWith("#")) {
      return [];
    }
    return [{ file, line: index + 1, found, expected }];
  });
}

/** Compares each `scripts-version` input in the given workflow files with the installed version. */
export function checkScriptsVersions(
  files: Array<{ file: string; content: string }>,
  expected: string,
): ScriptsVersionReport {
  const inputs = files.flatMap(({ file, content }) =>
    findInputs(file, content, expected),
  );
  return {
    checked: inputs.length,
    notCheckable: inputs.filter((input) =>
      input.found.includes(EXPRESSION_MARKER),
    ),
    mismatches: inputs.filter(
      (input) =>
        !input.found.includes(EXPRESSION_MARKER) &&
        input.found !== input.expected,
    ),
  };
}

export function formatMismatch(finding: ScriptsVersionFinding): string {
  return `${finding.file}:${finding.line} scripts-version is ${finding.found}, expected ${finding.expected}`;
}

export function formatNotCheckable(finding: ScriptsVersionFinding): string {
  return `${finding.file}:${finding.line} scripts-version is the expression ${finding.found}, which cannot be checked; use a literal version`;
}
