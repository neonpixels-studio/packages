import { parseArgs } from "node:util";
import type { Variables } from "../workflow-command.ts";

export const DEFAULT_MIGRATIONS_DIRECTORY = "server/db/migrations";
export const DEFAULT_DATABASE_URL_VARIABLE = "DATABASE_URL";
const MIGRATIONS_DIRECTORY_VARIABLE = "MIGRATIONS_DIR";

export interface MigrationsOptions {
  migrationsDirectory: string;
  databaseUrlVariable: string;
}

/**
 * The migrations directory comes from `--migrations-dir`, then MIGRATIONS_DIR,
 * then the Nuxt convention. The database URL is only ever read from an
 * environment variable (named by `--database-url-variable`), never from argv,
 * so it cannot show up in process listings or logs.
 */
export function readMigrationsOptions(
  argv: string[],
  variables: Variables,
): MigrationsOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      "migrations-dir": { type: "string" },
      "database-url-variable": { type: "string" },
    },
  });
  return resolveMigrationsOptions(values, variables);
}

function resolveMigrationsOptions(
  values: { "migrations-dir"?: string; "database-url-variable"?: string },
  variables: Variables,
): MigrationsOptions {
  return {
    migrationsDirectory:
      values["migrations-dir"] ||
      variables[MIGRATIONS_DIRECTORY_VARIABLE] ||
      DEFAULT_MIGRATIONS_DIRECTORY,
    databaseUrlVariable:
      values["database-url-variable"] || DEFAULT_DATABASE_URL_VARIABLE,
  };
}

export interface SnapshotsOptions {
  migrationsDirectory: string;
  /** The first journal idx that must have a snapshot; entries below it are not checked. */
  fromIndex: number;
}

const FROM_INDEX_PATTERN = /^\d+$/;

/** `--from` must be a whole number (digits only); range checks need the journal. */
export function parseFromIndex(raw: string | undefined): number {
  if (raw === undefined) {
    return 0;
  }
  if (!FROM_INDEX_PATTERN.test(raw) || !Number.isSafeInteger(Number(raw))) {
    throw new Error(`--from must be a whole number of 0 or more, got "${raw}"`);
  }
  return Number(raw);
}

/** The migrations options plus `--from <idx>`, which only the snapshot check understands. */
export function readSnapshotsOptions(
  argv: string[],
  variables: Variables,
): SnapshotsOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      "migrations-dir": { type: "string" },
      // Accepted and ignored so one argument list can feed both migration bins.
      "database-url-variable": { type: "string" },
      from: { type: "string" },
    },
  });
  return {
    migrationsDirectory: resolveMigrationsOptions(values, variables)
      .migrationsDirectory,
    fromIndex: parseFromIndex(values.from),
  };
}
