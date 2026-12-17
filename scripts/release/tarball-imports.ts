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

function stringLeaves(target: unknown): string[] {
  if (typeof target === "string") {
    return [target];
  }
  if (!isRecord(target)) {
    return [];
  }
  return Object.values(target).flatMap(stringLeaves);
}

const RUNTIME_CONDITIONS = ["import", "node", "default"];
const TYPES_CONDITIONS = ["types", "import", "node", "default"];

/** Resolves a condition object the way Node and tsc do: first matching key wins, nested objects are walked. */
function resolveConditions(
  target: unknown,
  conditions: string[],
): string | undefined {
  if (typeof target === "string") {
    return target;
  }
  if (!isRecord(target)) {
    return undefined;
  }
  return Object.entries(target)
    .filter(([condition]) => conditions.includes(condition))
    .map(([, nested]) => resolveConditions(nested, conditions))
    .find((resolved) => resolved !== undefined);
}

function toEntry(subpath: string, target: unknown): ExportEntry {
  const files = stringLeaves(target);
  const runtimeFile = resolveConditions(target, RUNTIME_CONDITIONS);
  const typesFile = resolveConditions(target, TYPES_CONDITIONS);
  const importFile =
    runtimeFile && COMPILED_JS_PATTERN.test(runtimeFile)
      ? runtimeFile
      : undefined;
  return {
    subpath,
    files,
    ...(importFile ? { importFile } : {}),
    ...(typesFile && DECLARATION_PATTERN.test(typesFile) ? { typesFile } : {}),
  };
}

/** The entries of a package.json exports map; wildcard subpaths are skipped. */
export function exportEntries(exportsField: unknown): ExportEntry[] {
  if (typeof exportsField === "string") {
    return exportEntries({ ".": exportsField });
  }
  if (!isRecord(exportsField)) {
    return [];
  }
  const isSubpathMap = Object.keys(exportsField).some((key) =>
    key.startsWith("."),
  );
  if (!isSubpathMap) {
    return exportEntries({ ".": exportsField });
  }
  const entries = Object.entries(exportsField)
    .filter(([subpath]) => subpath.startsWith(".") && !subpath.includes("*"))
    .map(([subpath, target]) => toEntry(subpath, target));
  const unreadable = entries.find((entry) => entry.files.length === 0);
  if (unreadable) {
    throw new Error(`Export "${unreadable.subpath}" points at no file.`);
  }
  return entries;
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
    (specifier, index) =>
      `import * as entry${index} from ${JSON.stringify(specifier)};`,
  );
  const usage = specifiers.map((_, index) => `entry${index}`);
  return `${imports.join("\n")}\n\nexport const entries = [${usage.join(", ")}];\n`;
}

export interface PackedPackage {
  name: string;
  entries: ExportEntry[];
  peerDependencies: Record<string, string>;
}

function checkedPackages(packages: PackedPackage[]): PackedPackage[] {
  return packages.filter(
    (packed) => !SOURCE_EXPORT_PACKAGES.includes(packed.name),
  );
}

function specifiersWhere(
  packages: PackedPackage[],
  hasFile: (entry: ExportEntry) => boolean,
): string[] {
  return checkedPackages(packages).flatMap((packed) =>
    packed.entries
      .filter(hasFile)
      .map((entry) => specifierFor(packed.name, entry.subpath)),
  );
}

/** Entries Node can import: compiled JavaScript, in packages not on the source list. */
export function importSpecifiers(packages: PackedPackage[]): string[] {
  return specifiersWhere(packages, (entry) => entry.importFile !== undefined);
}

/** Entries with a declaration file, in packages not on the source list. */
export function typedSpecifiers(packages: PackedPackage[]): string[] {
  return specifiersWhere(packages, (entry) => entry.typesFile !== undefined);
}

/**
 * Peers of every package except the tarballs under test. Optional peers are
 * not installed automatically, but an entry that needs one (a plugin, a test
 * helper) cannot be imported without it; an app using that entry installs it.
 * When packages declare different ranges the first is installed, and npm fails
 * the install if it does not satisfy the others.
 */
export function externalPeerDependencies(
  packages: PackedPackage[],
): Record<string, string> {
  const siblings = new Set(packages.map((packed) => packed.name));
  const peers: Record<string, string> = {};
  for (const packed of packages) {
    for (const [name, range] of Object.entries(packed.peerDependencies)) {
      if (siblings.has(name)) {
        continue;
      }
      peers[name] ??= range;
    }
  }
  return peers;
}

const DIAGNOSTIC_START = /^\S.*\(\d+,\d+\): error /;
const GLOBAL_DIAGNOSTIC = /^error TS\d+:/;
// Not under node_modules, or inside one of our own installed packages but not
// inside a dependency nested beneath it. The leading ../ covers a scratch
// project whose dependencies resolve into the repository's node_modules.
const OWN_PATH =
  /^(?!(?:\.\.\/)*node_modules\/)|^node_modules\/@neon-pixels\/[^/]+\/(?!node_modules\/)/;

function startsBlock(line: string): boolean {
  return DIAGNOSTIC_START.test(line) || GLOBAL_DIAGNOSTIC.test(line);
}

function splitBlocks(output: string): string[] {
  return output.split("\n").reduce<string[]>((blocks, line) => {
    if (startsBlock(line) || blocks.length === 0) {
      return [...blocks, line];
    }
    return [...blocks.slice(0, -1), `${blocks.at(-1)}\n${line}`];
  }, []);
}

/**
 * Splits tsc output into the diagnostics that fail the check (in the typecheck
 * file or an installed @neon-pixels package) and third-party ones that do not.
 * Anything that is not a located diagnostic, such as a crash, is kept.
 */
export function splitDiagnostics(output: string): {
  own: string[];
  thirdParty: string[];
} {
  const blocks = splitBlocks(output);
  const isThirdParty = (block: string) =>
    DIAGNOSTIC_START.test(block) && !OWN_PATH.test(block);
  return {
    own: blocks.filter((block) => !isThirdParty(block)),
    thirdParty: blocks.filter(isThirdParty),
  };
}
