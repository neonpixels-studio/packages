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
  externalPeerDependencies,
  filesToExist,
  importSpecifiers,
  typecheckSource,
  typedSpecifiers,
  type PackedPackage,
} from "./tarball-imports.ts";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));
// Inside .git so the scratch project is never part of the workspace or tracked.
// Node and tsc still walk up to the repository's node_modules from here, which
// can hide a dependency a package forgot to declare; CI passes a directory
// under RUNNER_TEMP so the check there has nothing to fall back on.
const DEFAULT_SCRATCH_PARENT = join(REPOSITORY_ROOT, ".git");
const STEP_TIMEOUT_MS = 120_000;
const TYPECHECK_FILE = "typecheck.ts";
const TSCONFIG = {
  compilerOptions: {
    module: "nodenext",
    moduleResolution: "nodenext",
    target: "es2023",
    strict: true,
    noEmit: true,
    skipLibCheck: false,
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
// An entry that opens a handle on import (a pool, a timer) must not hang CI.
process.exit(0);
`;

interface PackedFile extends PackedPackage {
  tarball: string;
}

function describePackage(tarball: string): PackedFile {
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
  ) as { devDependencies?: Record<string, string> };
  const range = manifest.devDependencies?.["@types/node"];
  if (!range) {
    throw new Error("The root package.json has no @types/node devDependency.");
  }
  return range;
}

function writeScratchManifest(scratch: string, packages: PackedFile[]): void {
  const tarballs = Object.fromEntries(
    packages.map((packed) => [packed.name, `file:${packed.tarball}`]),
  );
  writeFileSync(
    join(scratch, "package.json"),
    JSON.stringify({
      name: "tarball-imports-scratch",
      private: true,
      type: "module",
      dependencies: { ...externalPeerDependencies(packages), ...tarballs },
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

function missingFiles(scratch: string, packed: PackedFile): string[] {
  return filesToExist(packed.entries)
    .filter(
      (file) => !existsSync(join(scratch, "node_modules", packed.name, file)),
    )
    .map((file) => `${packed.name}: exports points at missing file ${file}`);
}

function runStep(
  command: string,
  args: string[],
  scratch: string,
): string | null {
  const result = spawnSync(command, args, {
    cwd: scratch,
    encoding: "utf-8",
    timeout: STEP_TIMEOUT_MS,
  });
  if (result.error) {
    return `${command} failed to run: ${result.error.message}`;
  }
  if (result.signal) {
    return `${command} was killed by ${result.signal}`;
  }
  if (result.status === 0) {
    return null;
  }
  return `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
}

function importEntries(scratch: string, specifiers: string[]): string | null {
  return runStep(
    process.execPath,
    ["--input-type=module", "-e", IMPORT_SCRIPT, JSON.stringify(specifiers)],
    scratch,
  );
}

const DIAGNOSTIC_START = /^\S.*\(\d+,\d+\): error /;
const OWN_PATH = /^(?!node_modules\/)|^node_modules\/@neon-pixels\//;

/**
 * Third-party declarations are not ours to fix, so only diagnostics in the
 * typecheck file or in an installed @neon-pixels package fail the check.
 * Anything tsc printed that is not a diagnostic (a crash) is kept.
 */
function ownDiagnostics(output: string): string | null {
  const blocks: string[] = [];
  for (const line of output.split("\n")) {
    if (DIAGNOSTIC_START.test(line) || blocks.length === 0) {
      blocks.push(line);
      continue;
    }
    blocks[blocks.length - 1] += `\n${line}`;
  }
  const own = blocks.filter(
    (block) => !DIAGNOSTIC_START.test(block) || OWN_PATH.test(block),
  );
  return own.length === 0 ? null : own.join("\n");
}

function typecheckEntries(
  scratch: string,
  specifiers: string[],
): string | null {
  writeFileSync(join(scratch, TYPECHECK_FILE), typecheckSource(specifiers));
  writeFileSync(join(scratch, "tsconfig.json"), JSON.stringify(TSCONFIG));
  const typescript = join(REPOSITORY_ROOT, "node_modules/typescript/bin/tsc");
  const failure = runStep(
    process.execPath,
    [typescript, "-p", scratch],
    scratch,
  );
  return failure === null ? null : ownDiagnostics(failure);
}

function checkPackages(scratch: string, packages: PackedFile[]): string[] {
  const missing = packages.flatMap((packed) => missingFiles(scratch, packed));
  if (missing.length > 0) {
    return missing;
  }

  const specifiers = importSpecifiers(packages);
  const typed = typedSpecifiers(packages);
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

  const scratchParent = resolve(process.argv[3] ?? DEFAULT_SCRATCH_PARENT);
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
