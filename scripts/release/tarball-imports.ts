// Pure helpers for check-tarball-imports.ts: which export entries a packed
// package declares, and which of them can be imported or typechecked.

export interface ExportEntry {
  /** The subpath as written in the exports map, such as "." or "./testing". */
  subpath: string;
  /** Every file the entry points at, relative to the package root. */
  files: string[];
  /** The compiled JavaScript file Node imports, when the entry has one. */
  importFile?: string;
  /** The declaration file TypeScript resolves, when the entry has one. */
  typesFile?: string;
}

// These layers export .ts source on purpose, for Nuxt to compile in the app.
// Node refuses to strip types under node_modules, so importing them in a
// scratch project would always fail; they are packed and checked for missing
// files only.
export const SOURCE_EXPORT_PACKAGES: readonly string[] = [
  "@neon-pixels/nuxt-base",
  "@neon-pixels/nuxt-auth",
  "@neon-pixels/nuxt-ui",
];

const COMPILED_JS_PATTERN = /\.[cm]?js$/;
const DECLARATION_PATTERN = /\.d\.[cm]?ts$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function toEntry(subpath: string, target: unknown): ExportEntry {
  if (typeof target === "string") {
    return { subpath, files: [target] };
  }
  if (!isRecord(target)) {
    return { subpath, files: [] };
  }

  const typesFile = stringValue(target.types);
  const runtimeFile = stringValue(target.default) ?? stringValue(target.import);
  const importFile =
    runtimeFile && COMPILED_JS_PATTERN.test(runtimeFile)
      ? runtimeFile
      : undefined;
  const files = [typesFile, runtimeFile].filter((file) => file !== undefined);
  return {
    subpath,
    files,
    ...(importFile ? { importFile } : {}),
    ...(typesFile && DECLARATION_PATTERN.test(typesFile) ? { typesFile } : {}),
  };
}

/** The entries of a package.json exports map; wildcard subpaths are skipped. */
export function exportEntries(exportsField: unknown): ExportEntry[] {
  if (!isRecord(exportsField)) {
    return [];
  }
  return Object.entries(exportsField)
    .filter(([subpath]) => subpath.startsWith(".") && !subpath.includes("*"))
    .map(([subpath, target]) => toEntry(subpath, target));
}

/** The specifier an app writes: "@scope/name" for ".", else "@scope/name/sub". */
export function specifierFor(packageName: string, subpath: string): string {
  return subpath === "." ? packageName : `${packageName}/${subpath.slice(2)}`;
}

/** The entries whose files must exist in the installed package. */
export function filesToExist(entries: ExportEntry[]): string[] {
  return entries.flatMap((entry) => entry.files);
}

/** Source of a file that imports every typed entry, one namespace import each. */
export function typecheckSource(specifiers: string[]): string {
  const imports = specifiers.map(
    (specifier, index) => `import * as entry${index} from "${specifier}";`,
  );
  const usage = specifiers.map((_, index) => `entry${index}`);
  return `${imports.join("\n")}\n\nexport const entries = [${usage.join(", ")}];\n`;
}
