import type { WorkspacePackage } from "../release/workspace.ts";

export interface BuildRefs {
  /** True for a deploy preview of a pull request (PULL_REQUEST). */
  pullRequest?: boolean;
  /** The commit Netlify last built for this site (CACHED_COMMIT_REF). */
  cachedCommit?: string;
  /** The commit this build is for (COMMIT_REF). */
  commit?: string;
}

export interface BuildDecision {
  build: boolean;
  reason: string;
}

/** Lists the changed files between two commits; throws when git cannot. */
export type ChangedFilesReader = (from: string, to: string) => string[];

/**
 * Directories of the package and of every workspace package it depends on,
 * directly or through another workspace package.
 */
export function watchedDirectories(
  packages: WorkspacePackage[],
  rootPackageName: string,
): string[] {
  const byName = new Map(packages.map((entry) => [entry.name, entry]));
  const visited = new Set<string>();
  const pending = [rootPackageName];

  while (pending.length > 0) {
    const name = pending.pop() as string;
    const workspacePackage = byName.get(name);
    if (!workspacePackage || visited.has(name)) {
      continue;
    }

    visited.add(name);
    pending.push(...(workspacePackage.dependencies ?? []));
  }

  if (!visited.has(rootPackageName)) {
    throw new Error(`${rootPackageName} is not a workspace package`);
  }

  return [...visited].map((name) => byName.get(name)!.directory).sort();
}

function isInside(file: string, directory: string): boolean {
  return file.startsWith(`${directory}/`);
}

/**
 * Decides whether a Netlify build should run. Deploy previews always build,
 * because only production deploys cost credits. Anything uncertain (a missing
 * ref, a rebuild of the same commit, or a failed diff) builds, so a skip only
 * happens when the diff proves nothing watched changed.
 */
export function decideBuild(
  refs: BuildRefs,
  watched: string[],
  readChangedFiles: ChangedFilesReader,
): BuildDecision {
  const { pullRequest, cachedCommit, commit } = refs;
  if (pullRequest) {
    return { build: true, reason: "deploy previews always build" };
  }

  if (!cachedCommit || !commit) {
    return { build: true, reason: "no previous build to compare against" };
  }

  if (cachedCommit === commit) {
    return { build: true, reason: "rebuilding the same commit" };
  }

  let changedFiles: string[];
  try {
    changedFiles = readChangedFiles(cachedCommit, commit);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { build: true, reason: `could not diff the commits: ${message}` };
  }

  const relevant = changedFiles.find((file) =>
    watched.some((directory) => isInside(file, directory)),
  );
  if (relevant) {
    return { build: true, reason: `${relevant} changed` };
  }

  return {
    build: false,
    reason: `nothing changed in ${watched.join(", ")}`,
  };
}
