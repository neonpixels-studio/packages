import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkScriptsVersions,
  formatMismatch,
  formatNotCheckable,
} from "./check.ts";

const WORKFLOWS_DIRECTORY = ".github/workflows";
const YAML_PATTERN = /\.ya?ml$/;

/** Everything the check needs from the machine, so tests can replace it. */
export interface ScriptsVersionEnvironment {
  installedVersion(): string;
  listWorkflowFiles(): string[];
  readTextFile(path: string): string;
}

/** GitHub only runs top-level workflow files. */
export function listWorkflowFilesIn(rootDirectory: string): string[] {
  const directory = join(rootDirectory, WORKFLOWS_DIRECTORY);
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) =>
        (entry.isFile() || entry.isSymbolicLink()) &&
        YAML_PATTERN.test(entry.name),
    )
    .map((entry) => join(WORKFLOWS_DIRECTORY, entry.name))
    .sort();
}

export function readPackageVersion(packageJsonUrl: URL): string {
  const version: unknown = JSON.parse(
    readFileSync(packageJsonUrl, "utf-8"),
  ).version;
  if (typeof version !== "string" || version === "") {
    throw new Error(`no version in ${packageJsonUrl.pathname}`);
  }
  return version;
}

export function systemEnvironment(
  packageJsonUrl: URL,
): ScriptsVersionEnvironment {
  return {
    installedVersion: () => readPackageVersion(packageJsonUrl),
    listWorkflowFiles: () => listWorkflowFilesIn("."),
    readTextFile: (path) => readFileSync(path, "utf-8"),
  };
}

function report(environment: ScriptsVersionEnvironment): number {
  const expected = environment.installedVersion();
  const workflowFiles = environment.listWorkflowFiles();
  if (workflowFiles.length === 0) {
    throw new Error(
      `no files found under ${WORKFLOWS_DIRECTORY}, run it from the repository root`,
    );
  }
  const files = workflowFiles.map((file) => ({
    file,
    content: environment.readTextFile(file),
  }));
  const result = checkScriptsVersions(files, expected);
  for (const finding of result.mismatches) {
    console.error(`np-check-scripts-version: ${formatMismatch(finding)}`);
  }
  for (const finding of result.notCheckable) {
    console.error(`np-check-scripts-version: ${formatNotCheckable(finding)}`);
  }
  const failures = result.mismatches.length + result.notCheckable.length;
  if (failures === 0) {
    console.log(
      `np-check-scripts-version: ${result.checked} scripts-version inputs, all ${expected}`,
    );
  }
  return failures > 0 ? 1 : 0;
}

/** Checks the workflows in the working directory against the installed package version; returns the exit code. */
export function runScriptsVersionCheck(
  environment: ScriptsVersionEnvironment,
): number {
  try {
    return report(environment);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`np-check-scripts-version: ${reason}`);
    return 1;
  }
}
