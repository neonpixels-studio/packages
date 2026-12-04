import { join } from "node:path";
import {
  describeError,
  prefixedConsole,
  type Variables,
} from "../workflow-command.ts";
import { systemFiles, type MigrationFiles } from "./filesystem.ts";
import {
  journalPath,
  metaDirectory,
  type JournalEntry,
  parseJsonFile,
  readJournal,
} from "./journal.ts";
import { readSnapshotsOptions } from "./options.ts";
import {
  findBrokenChainLinks,
  type ChainStart,
  findMissingSnapshotTags,
  findOrphanSnapshotFiles,
  snapshotFilenameForTag,
  type SnapshotAnchor,
  type SnapshotChainLink,
} from "./snapshots.ts";

/** Everything the command needs from the machine, so tests can replace it. */
export interface CheckSnapshotsEnvironment {
  variables: Variables;
  files: MigrationFiles;
  log(message: string): void;
  error(message: string): void;
}

export const systemEnvironment: CheckSnapshotsEnvironment = {
  variables: process.env,
  files: systemFiles,
  ...prefixedConsole("np-check-migration-snapshots"),
};

function describeExpectedSnapshot(tag: string): string {
  const filename = snapshotFilenameForTag(tag);
  return filename ? `expected ${filename}` : "tag has no NNNN_ prefix";
}

function loadSnapshotLink(
  files: MigrationFiles,
  metaFolder: string,
  tag: string,
): SnapshotChainLink {
  const filename = snapshotFilenameForTag(tag) ?? "";
  const path = join(metaFolder, filename);
  const snapshot = (parseJsonFile(files.readText(path), path) ?? {}) as {
    id?: unknown;
    prevId?: unknown;
  };
  if (typeof snapshot.id !== "string" || typeof snapshot.prevId !== "string") {
    throw new Error(`${path} is missing a string "id" or "prevId"`);
  }
  return { tag, id: snapshot.id, prevId: snapshot.prevId };
}

function loadSnapshotChain(
  files: MigrationFiles,
  metaFolder: string,
  journalTags: string[],
): SnapshotChainLink[] {
  return journalTags.map((tag) => loadSnapshotLink(files, metaFolder, tag));
}

function assertFromIndexInJournal(
  fromIndex: number,
  entries: JournalEntry[],
): void {
  const lastIndex = Math.max(...entries.map((entry) => entry.idx));
  if (fromIndex > lastIndex) {
    throw new Error(
      `--from ${fromIndex} is beyond the last journal idx (${lastIndex})`,
    );
  }
}

// A skipped snapshot is never validated, so one that cannot be read or has no
// id simply leaves the first checked snapshot unanchored.
function readAnchor(
  files: MigrationFiles,
  metaFolder: string,
  filenames: string[],
  tag: string,
): SnapshotAnchor | undefined {
  const filename = snapshotFilenameForTag(tag);
  if (!filename || !filenames.includes(filename)) {
    return undefined;
  }
  const path = join(metaFolder, filename);
  const text = files.readText(path);
  try {
    const snapshot = parseJsonFile(text, path) as { id?: unknown } | null;
    return typeof snapshot?.id === "string"
      ? { tag, id: snapshot.id }
      : undefined;
  } catch {
    return undefined;
  }
}

// Entries below `--from` are skipped, so the first checked snapshot is
// anchored to the snapshot just before it when one exists, and accepted
// as is when none does.
function chainStartFor(
  files: MigrationFiles,
  metaFolder: string,
  filenames: string[],
  skippedEntries: JournalEntry[],
): ChainStart {
  const lastSkipped = skippedEntries.at(-1);
  if (!lastSkipped) {
    return { kind: "root" };
  }
  const previous = readAnchor(files, metaFolder, filenames, lastSkipped.tag);
  return previous ? { kind: "after", previous } : { kind: "unanchored" };
}

const PASSED_SUFFIX = "have a matching, correctly-chained snapshot file";

function describeSuccess(
  fromIndex: number,
  checkedCount: number,
  skippedCount: number,
): string {
  if (skippedCount === 0) {
    return `All ${checkedCount} journal entries ${PASSED_SUFFIX}.`;
  }
  const skippedWord = skippedCount === 1 ? "entry" : "entries";
  return `All ${checkedCount} journal entries from idx ${fromIndex} ${PASSED_SUFFIX} (${skippedCount} earlier ${skippedWord} not checked).`;
}

function reportProblems(
  environment: CheckSnapshotsEnvironment,
  title: string,
  problems: string[],
  hint: string,
): number {
  environment.error(title);
  for (const problem of problems) {
    environment.error(`  ${problem}`);
  }
  environment.error(hint);
  return 1;
}

/** Checks that every journal entry has a correctly chained snapshot; returns the exit code. */
export async function runCheckMigrationSnapshots(
  argv: string[],
  environment: CheckSnapshotsEnvironment = systemEnvironment,
): Promise<number> {
  try {
    const { migrationsDirectory, fromIndex } = readSnapshotsOptions(
      argv,
      environment.variables,
    );
    const metaFolder = metaDirectory(migrationsDirectory);
    const journalFile = journalPath(migrationsDirectory);
    const entries = readJournal(environment.files, migrationsDirectory);
    if (entries.length === 0) {
      throw new Error(`${journalFile} has no entries`);
    }
    assertFromIndexInJournal(fromIndex, entries);
    const journalTags = entries.map((entry) => entry.tag);
    const skippedEntries = entries.filter((entry) => entry.idx < fromIndex);
    const checkedTags = entries
      .filter((entry) => entry.idx >= fromIndex)
      .map((entry) => entry.tag);
    const filenames = environment.files.listNames(metaFolder);

    const missing = findMissingSnapshotTags(checkedTags, filenames);
    if (missing.length > 0) {
      return reportProblems(
        environment,
        "Missing migration snapshot file(s):",
        missing.map((tag) => `${tag} (${describeExpectedSnapshot(tag)})`),
        `Each entry in ${journalFile} must have a matching <NNNN>_snapshot.json in ${metaFolder}/, or the next \`drizzle-kit generate\` will diff against a stale base schema.`,
      );
    }
    const orphans = findOrphanSnapshotFiles(journalTags, filenames);
    if (orphans.length > 0) {
      return reportProblems(
        environment,
        "Snapshot file(s) with no matching journal entry:",
        orphans,
        `Each <NNNN>_snapshot.json in ${metaFolder}/ must have a matching entry in ${journalFile}, or \`drizzle-kit generate\` will diff against an orphaned, unreferenced snapshot.`,
      );
    }
    const broken = findBrokenChainLinks(
      loadSnapshotChain(environment.files, metaFolder, checkedTags),
      chainStartFor(environment.files, metaFolder, filenames, skippedEntries),
    );
    if (broken.length > 0) {
      return reportProblems(
        environment,
        "Broken migration snapshot chain link(s):",
        broken,
        "Each snapshot's prevId must match the id of the snapshot before it in journal order, or `drizzle-kit generate` will diff against the wrong base schema.",
      );
    }
    environment.log(
      describeSuccess(fromIndex, checkedTags.length, skippedEntries.length),
    );
    return 0;
  } catch (error) {
    environment.error(describeError(error));
    return 1;
  }
}
