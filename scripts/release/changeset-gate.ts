import { isTestFile, matchesFilesEntry } from "./tarball-rules.ts";
import type { WorkspacePackage } from "./workspace.ts";

export interface GateInput {
  changedFiles: string[];
  /** Raw contents of the changeset files this pull request adds or edits. */
  changesetContents: string[];
  packages: WorkspacePackage[];
  /** Names of the labels on the pull request. */
  labels?: string[];
}

export interface GateResult {
  /** Published packages that changed without a changeset naming them. */
  missing: string[];
  /** Package names in a changeset that are not in the workspace. */
  unknown: string[];
  /** Packages a changeset bumps by major without the approval label. */
  unapprovedMajors: string[];
  /** Dependents of a major-bumped package that no changeset names. */
  missingDependents: MissingDependent[];
}

export interface MissingDependent {
  major: string;
  dependent: string;
}

export const MAJOR_APPROVAL_LABEL = "semver-major";

const BUMP_TYPES = new Set(["major", "minor", "patch"]);
const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---/;
const RELEASE_LINE_PATTERN = /^["']?([^"':]+)["']?\s*:\s*(\w+)\s*$/;
function isDocsOnly(file: string): boolean {
  return file.endsWith(".md");
}

/** True when the file lands in the published tarball, so users could notice it. */
function changesPublishedOutput(
  workspacePackage: WorkspacePackage,
  file: string,
): boolean {
  const relative = file.slice(workspacePackage.directory.length + 1);
  if (isTestFile(relative) || isDocsOnly(relative)) {
    return false;
  }
  if (relative === "package.json" || !workspacePackage.files) {
    return true;
  }
  return workspacePackage.files.some((pattern) =>
    matchesFilesEntry(relative, pattern),
  );
}

interface ChangesetRelease {
  name: string;
  bump: string;
}

function parseReleases(contents: string): ChangesetRelease[] {
  const frontmatter = FRONTMATTER_PATTERN.exec(contents)?.[1] ?? "";
  return frontmatter.split(/\r?\n/).flatMap((line) => {
    const match = RELEASE_LINE_PATTERN.exec(line.trim());
    return match?.[1] && BUMP_TYPES.has(match[2] ?? "")
      ? [{ name: match[1].trim(), bump: match[2] ?? "" }]
      : [];
  });
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error("PR_LABELS must be a JSON array of label names.", {
      cause: error,
    });
  }
}

/** Parses the JSON array of label names the workflow passes in PR_LABELS. */
export function parseLabels(raw: string | undefined): string[] {
  if (!raw || raw.trim() === "") {
    return [];
  }
  const parsed = parseJson(raw);
  if (
    !Array.isArray(parsed) ||
    parsed.some((label) => typeof label !== "string")
  ) {
    throw new Error("PR_LABELS must be a JSON array of label names.");
  }
  return parsed as string[];
}

export function parseChangesetPackages(contents: string): string[] {
  return parseReleases(contents).map((release) => release.name);
}

function findChangedPackages(
  packages: WorkspacePackage[],
  changedFiles: string[],
): string[] {
  return packages
    .filter((workspacePackage) => !workspacePackage.isPrivate)
    .filter((workspacePackage) =>
      changedFiles.some(
        (file) =>
          file.startsWith(`${workspacePackage.directory}/`) &&
          changesPublishedOutput(workspacePackage, file),
      ),
    )
    .map((workspacePackage) => workspacePackage.name);
}

function findMajorNames(releases: ChangesetRelease[]): string[] {
  return [
    ...new Set(
      releases
        .filter((release) => release.bump === "major")
        .map((release) => release.name),
    ),
  ];
}

function findMissingDependents(
  packages: WorkspacePackage[],
  releases: ChangesetRelease[],
): MissingDependent[] {
  const named = new Set(releases.map((release) => release.name));
  return findMajorNames(releases).flatMap((major) =>
    packages
      .filter((workspacePackage) => !workspacePackage.isPrivate)
      .filter((workspacePackage) =>
        workspacePackage.dependencies?.includes(major),
      )
      .filter((workspacePackage) => !named.has(workspacePackage.name))
      .map((workspacePackage) => ({ major, dependent: workspacePackage.name })),
  );
}

export function checkChangesets(input: GateInput): GateResult {
  const releases = input.changesetContents.flatMap(parseReleases);
  const named = new Set(releases.map((release) => release.name));
  const known = new Set(
    input.packages.map((workspacePackage) => workspacePackage.name),
  );
  const approved = (input.labels ?? []).includes(MAJOR_APPROVAL_LABEL);

  return {
    missing: findChangedPackages(input.packages, input.changedFiles).filter(
      (name) => !named.has(name),
    ),
    unknown: [...named].filter((name) => !known.has(name)),
    unapprovedMajors: approved ? [] : findMajorNames(releases),
    missingDependents: findMissingDependents(input.packages, releases),
  };
}
