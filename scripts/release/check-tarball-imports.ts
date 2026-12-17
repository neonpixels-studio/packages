// Installs the packed tarballs into a scratch project, then proves a consumer
// can use them: every export target exists, every compiled entry imports under
// Node, and one file importing every typed entry typechecks against the
// installed declarations. `pnpm publish` dry runs only list files, so a broken
// exports map or missing .d.ts would otherwise surface after the release.
// Usage: node scripts/release/check-tarball-imports.ts <directory-with-tarballs> [scratch-directory]
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findTarballs, readTarballManifest } from "./tarball-reader.ts";
import {
  exportEntries,
  filesToExist,
  SOURCE_EXPORT_PACKAGES,
  specifierFor,
  typecheckSource,
  type ExportEntry,
} from "./tarball-imports.ts";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));
// Inside .git so the scratch project is never part of the workspace or tracked.
const DEFAULT_SCRATCH_PARENT = join(REPOSITORY_ROOT, ".git");
const TYPECHECK_FILE = "typecheck.ts";
const TSCONFIG = {
  compilerOptions: {
    module: "nodenext",
    moduleResolution: "nodenext",
    target: "es2023",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: ["node"],
  },
  files: [TYPECHECK_FILE],
};
const IMPORT_SCRIPT = `
const failures = [];
for (const specifier of JSON.parse(process.argv[1])) {
  try {
    await import(specifier);
  } catch (error) {
    failures.push(specifier + ": " + (error instanceof Error ? error.message : error));
  }
}
if (failures.length > 0) {
  console.error(failures.join("\\n"));
  process.exit(1);
}
`;

interface PackedPackage {
  name: string;
  tarball: string;
  entries: ExportEntry[];
  peerDependencies: Record<string, string>;
}

function describePackage(tarball: string): PackedPackage {
  const manifest = readTarballManifest(tarball);
  if (!manifest.name) {
    throw new Error(`${tarball} has no name in its package.json.`);
  }
  return {
    name: manifest.name,
    tarball: resolve(tarball),
    entries: exportEntries(manifest.exports),
    peerDependencies: manifest.peerDependencies ?? {},
  };
}

function rootTypesNodeRange(): string {
  const manifest = JSON.parse(
    readFileSync(join(REPOSITORY_ROOT, "package.json"), "utf-8"),
  ) as { devDependencies: Record<string, string> };
  const range = manifest.devDependencies["@types/node"];
  if (!range) {
    throw new Error("The root package.json has no @types/node devDependency.");
  }
  return range;
}

// Optional peers are not installed automatically, but an entry that needs one
// (a plugin, a test helper) cannot be imported without it. An app that uses
// that entry installs it, so the scratch project does too.
function peerDependencies(packages: PackedPackage[]): Record<string, string> {
  const siblings = new Set(packages.map((packed) => packed.name));
  const peers = packages.flatMap((packed) =>
    Object.entries(packed.peerDependencies),
  );
  return Object.fromEntries(peers.filter(([name]) => !siblings.has(name)));
}

function writeScratchManifest(
  scratch: string,
  packages: PackedPackage[],
): void {
  const tarballs = Object.fromEntries(
    packages.map((packed) => [packed.name, `file:${packed.tarball}`]),
  );
  writeFileSync(
    join(scratch, "package.json"),
    JSON.stringify({
      name: "tarball-imports-scratch",
      private: true,
      type: "module",
      dependencies: { ...peerDependencies(packages), ...tarballs },
      devDependencies: { "@types/node": rootTypesNodeRange() },
      // Siblings depend on each other by range; resolve them to the tarballs
      // under test, not to whatever is published.
      overrides: tarballs,
    }),
  );
}

function install(scratch: string): void {
  execFileSync(
    "npm",
    ["install", "--no-audit", "--no-fund", "--ignore-scripts"],
    { cwd: scratch, stdio: "inherit" },
  );
}

function missingFiles(scratch: string, packed: PackedPackage): string[] {
  return filesToExist(packed.entries)
    .filter(
      (file) => !existsSync(join(scratch, "node_modules", packed.name, file)),
    )
    .map((file) => `${packed.name}: exports points at missing file ${file}`);
}

function importSpecifiers(packages: PackedPackage[]): string[] {
  return packages.flatMap((packed) =>
    packed.entries
      .filter((entry) => entry.importFile)
      .map((entry) => specifierFor(packed.name, entry.subpath)),
  );
}

function typedSpecifiers(packages: PackedPackage[]): string[] {
  return packages.flatMap((packed) =>
    packed.entries
      .filter((entry) => entry.typesFile)
      .map((entry) => specifierFor(packed.name, entry.subpath)),
  );
}

function runStep(
  command: string,
  args: string[],
  scratch: string,
): string | null {
  const result = spawnSync(command, args, { cwd: scratch, encoding: "utf-8" });
  if (result.status === 0) {
    return null;
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function importEntries(scratch: string, specifiers: string[]): string | null {
  return runStep(
    process.execPath,
    ["--input-type=module", "-e", IMPORT_SCRIPT, JSON.stringify(specifiers)],
    scratch,
  );
}

function typecheckEntries(
  scratch: string,
  specifiers: string[],
): string | null {
  writeFileSync(join(scratch, TYPECHECK_FILE), typecheckSource(specifiers));
  writeFileSync(join(scratch, "tsconfig.json"), JSON.stringify(TSCONFIG));
  const typescript = join(REPOSITORY_ROOT, "node_modules/typescript/bin/tsc");
  return runStep(process.execPath, [typescript, "-p", scratch], scratch);
}

function checkPackages(scratch: string, packages: PackedPackage[]): string[] {
  const missing = packages.flatMap((packed) => missingFiles(scratch, packed));
  if (missing.length > 0) {
    return missing;
  }

  const checkedPackages = packages.filter(
    (packed) => !SOURCE_EXPORT_PACKAGES.includes(packed.name),
  );
  const specifiers = importSpecifiers(checkedPackages);
  const typed = typedSpecifiers(checkedPackages);
  console.log(
    `Importing ${specifiers.length} compiled entries, typechecking ${typed.length}.`,
  );
  return [
    importEntries(scratch, specifiers),
    typecheckEntries(scratch, typed),
  ].filter((failure) => failure !== null);
}

function main(): void {
  const directory = process.argv[2];
  if (!directory) {
    throw new Error(
      "Usage: check-tarball-imports.ts <directory-with-tarballs> [scratch-directory]",
    );
  }

  const packages = findTarballs(directory).sort().map(describePackage);
  if (packages.length === 0) {
    throw new Error(`No tarballs found in ${directory}; nothing to check.`);
  }

  const scratchParent = process.argv[3] ?? DEFAULT_SCRATCH_PARENT;
  mkdirSync(scratchParent, { recursive: true });
  const scratch = mkdtempSync(join(scratchParent, "tarball-imports-"));
  try {
    writeScratchManifest(scratch, packages);
    install(scratch);
    const failures = checkPackages(scratch, packages);
    if (failures.length > 0) {
      throw new Error(`Tarball import check failed:\n${failures.join("\n")}`);
    }
    console.log(`Checked ${packages.length} tarball(s).`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

main();
