import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import type { NeonHttpDatabase } from "drizzle-orm/neon-http";
import type { BatchItem } from "drizzle-orm/batch";
import { DatabaseError } from "./errors.ts";
import { withConnectionRetry } from "./retry.ts";
import type { ConnectionRetryOptions } from "./retry.ts";

import type { Schema } from "./types.ts";

export interface DatabaseOptions {
  /**
   * How a connection Neon refuses is retried. `false` turns the retry off.
   */
  connectionRetry?: ConnectionRetryOptions | false;
}

function createSqlClient(
  databaseUrl: string,
  { connectionRetry }: DatabaseOptions,
) {
  const sql = neon(databaseUrl);
  if (connectionRetry === false) {
    return sql;
  }
  return withConnectionRetry(sql, connectionRetry);
}

/**
 * Builds a drizzle client on the Neon HTTP driver from an explicit
 * connection string. Throws a `DatabaseError` when the string is empty or the
 * options are invalid. A query or batch Neon refuses to connect for is
 * retried; see `DatabaseOptions`.
 */
export function createDatabase<TSchema extends Schema>(
  databaseUrl: string,
  schema: TSchema,
  options: DatabaseOptions = {},
): NeonHttpDatabase<TSchema> {
  if (!databaseUrl.trim()) {
    throw new DatabaseError(
      "missing-database-url",
      "Cannot create a database client: the database URL is empty.",
    );
  }
  return drizzle(createSqlClient(databaseUrl, options), { schema });
}

/**
 * Returns a getter that builds the client on first call and reuses it. The
 * resolver runs only once, so it is where an app reads its own config.
 */
export function createCachedDatabase<TSchema extends Schema>(
  resolveUrl: () => string,
  schema: TSchema,
  options: DatabaseOptions = {},
): () => NeonHttpDatabase<TSchema> {
  let cached: NeonHttpDatabase<TSchema> | undefined;
  return () => {
    cached ??= createDatabase(resolveUrl(), schema, options);
    return cached;
  };
}

/**
 * Runs a variable-length list of statements as one batch (one transaction on
 * the Neon HTTP driver). Drizzle types `batch()` as a non-empty tuple, so the
 * cast and the empty-list guard live here: no statements means no call.
 */
export async function runBatch(
  database: Pick<NeonHttpDatabase<never>, "batch">,
  statements: BatchItem<"pg">[],
): Promise<unknown[]> {
  if (statements.length === 0) {
    return [];
  }
  return database.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
}
