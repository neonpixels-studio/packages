import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import packageJson from "../package.json" with { type: "json" };

export const PACKAGE_DIR = resolve(fileURLToPath(import.meta.url), "../..");
const PACKAGE_NAME = "@neon-pixels/fallow-config";
const FALLOW_TIMEOUT_MS = 30_000;
const PUBLISHED_FILES = ["package.json", ...packageJson.files];

// Each version is its own aliased devDependency. All three ship a `fallow` bin,
// so node_modules/.bin cannot be used to choose between them.
function createMajor(dependency: string, presetExtends: string) {
  return {
    dependency,
    bin: join(PACKAGE_DIR, "node_modules", dependency, "bin/fallow"),
    presetExtends,
  };
}

export type Fallow = ReturnType<typeof createMajor>;

export const FALLOW_FLOOR = createMajor("fallow-floor", `npm:${PACKAGE_NAME}`);
export const FALLOW_3_VERSIONS = [
  FALLOW_FLOOR,
  createMajor("fallow", `npm:${PACKAGE_NAME}`),
];
export const FALLOW_4 = createMajor(
  "fallow-4",
  `npm:${PACKAGE_NAME}/fallow-4.json`,
);
export const ALL_VERSIONS = [...FALLOW_3_VERSIONS, FALLOW_4];

const projectDirs: string[] = [];

export function removeProjects(): void {
  for (const projectDir of projectDirs.splice(0)) {
    rmSync(projectDir, { recursive: true, force: true });
  }
}

export function writeProjectFile(
  projectDir: string,
  path: string,
  content: string | object,
): void {
  const target = join(projectDir, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(
    target,
    typeof content === "string" ? content : JSON.stringify(content),
  );
}

// Copied rather than symlinked: fallow 3.52 refuses to read a package.json that resolves outside its node_modules package.
function installPresetPackage(projectDir: string): void {
  const installedDir = join(projectDir, "node_modules", PACKAGE_NAME);
  mkdirSync(installedDir, { recursive: true });
  for (const fileName of PUBLISHED_FILES) {
    cpSync(join(PACKAGE_DIR, fileName), join(installedDir, fileName));
  }
}

export function createProject(consumerConfig: object): string {
  const projectDir = mkdtempSync(join(tmpdir(), "fallow-config-"));
  projectDirs.push(projectDir);
  installPresetPackage(projectDir);
  writeProjectFile(projectDir, ".fallowrc.json", consumerConfig);
  return projectDir;
}

export function runFallow(fallow: Fallow, projectDir: string, args: string[]) {
  const result = spawnSync(fallow.bin, args, {
    cwd: projectDir,
    encoding: "utf8",
    timeout: FALLOW_TIMEOUT_MS,
  });
  if (result.error) {
    throw result.error;
  }
  return result;
}

export function resolveConfig(fallow: Fallow, projectDir: string) {
  const args = fallow === FALLOW_4 ? ["config", "show"] : ["config"];
  const result = runFallow(fallow, projectDir, args);
  if (result.status !== 0) {
    throw new Error(`fallow config failed: ${result.stderr}`);
  }
  return JSON.parse(result.stdout);
}
