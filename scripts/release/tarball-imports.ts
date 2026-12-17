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

function stringLeaves(target: unknown): string[] {
  if (typeof target === "string") {
    return [target];
  }
  if (!isRecord(target)) {
    return [];
  }
  return Object.values(target).flatMap(stringLeaves);
}

/** The first string under one of the condition names, searching nested conditions. */
function findCondition(target: unknown, names: string[]): string | undefined {
  if (!isRecord(target)) {
    return undefined;
  }
  for (const name of names) {
    const direct = stringValue(target[name]);
    if (direct) {
      return direct;
    }
  }
  for (const nested of Object.values(target)) {
    const found = findCondition(nested, names);
    if (found) {
      return found;
    }
  }
  return undefined;
}

function toEntry(subpath: string, target: unknown): ExportEntry {
  const files = stringLeaves(target);
  if (typeof target === "string") {
    return { subpath, files };
  }

  const typesFile = findCondition(target, ["types"]);
  const runtimeFile = findCondition(target, ["default", "import"]);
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
  if (!isRecord(exportsField)) {
    return [];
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
    (specifier, index) => `import * as entry${index} from "${specifier}";`,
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
 */
export function externalPeerDependencies(
  packages: PackedPackage[],
): Record<string, string> {
  const siblings = new Set(packages.map((packed) => packed.name));
  const peers = packages.flatMap((packed) =>
    Object.entries(packed.peerDependencies),
  );
  return Object.fromEntries(peers.filter(([name]) => !siblings.has(name)));
}
