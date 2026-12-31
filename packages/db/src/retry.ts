import { NeonDbError } from "@neondatabase/serverless";
import type {
  NeonQueryFunction,
  NeonQueryPromise,
} from "@neondatabase/serverless";
import { DatabaseError } from "./errors.ts";

/** Retries after the first attempt, unless `maxRetries` says otherwise. */
export const CONNECTION_RETRY_MAX_RETRIES = 3;
/** Longest wait before the first retry. It doubles for each one after. */
export const CONNECTION_RETRY_BASE_DELAY_MS = 100;
/** Longest wait before any retry, however many times it has doubled. */
export const CONNECTION_RETRY_MAX_DELAY_MS = 10_000;
/** Largest `maxRetries` accepted. */
export const CONNECTION_RETRY_MAX_RETRIES_LIMIT = 10;
/** Largest `baseDelayMs` accepted. */
export const CONNECTION_RETRY_BASE_DELAY_LIMIT_MS = 10_000;

const REFUSED_CONNECTION_MESSAGE = "Too many database connection attempts";

export interface ConnectionRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
}

type RetryLimits = Required<ConnectionRetryOptions>;
type SqlClient = NeonQueryFunction<false, false>;

/**
 * True only for Neon's proxy refusing to open a connection, which happens
 * before the statement is sent to the database. An error with a SQLSTATE came
 * from Postgres, and one with a `sourceError` is a failed request that may
 * have run, so neither counts.
 */
function isRefusedConnection(error: unknown): boolean {
  return (
    error instanceof NeonDbError &&
    !error.code &&
    !error.sourceError &&
    error.message.includes(REFUSED_CONNECTION_MESSAGE)
  );
}

/** A random wait between half of this retry's ceiling and the whole of it. */
function retryDelayMs(baseDelayMs: number, retry: number): number {
  const ceiling = Math.min(
    baseDelayMs * 2 ** retry,
    CONNECTION_RETRY_MAX_DELAY_MS,
  );
  const halfCeiling = ceiling / 2;
  return halfCeiling + Math.random() * halfCeiling;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function retryRefused<TResult>(
  attempt: () => Promise<TResult>,
  limits: RetryLimits,
  retry = 0,
): Promise<TResult> {
  try {
    return await attempt();
  } catch (error) {
    if (retry >= limits.maxRetries || !isRefusedConnection(error)) {
      throw error;
    }
    await sleep(retryDelayMs(limits.baseDelayMs, retry));
    return retryRefused(attempt, limits, retry + 1);
  }
}

/**
 * A Neon query runs when it is awaited, through its own `execute`. Replacing
 * that keeps the object the driver's `transaction()` accepts.
 */
function retryingQuery<
  ArrayMode extends boolean,
  FullResults extends boolean,
  TResult,
>(
  query: NeonQueryPromise<ArrayMode, FullResults, TResult>,
  limits: RetryLimits,
): NeonQueryPromise<ArrayMode, FullResults, TResult> {
  const { execute } = query;
  query.execute = (queryData, options) =>
    retryRefused(() => execute(queryData, options), limits);
  return query;
}

function assertValidLimits({ maxRetries, baseDelayMs }: RetryLimits): void {
  const validRetries =
    Number.isInteger(maxRetries) &&
    maxRetries >= 0 &&
    maxRetries <= CONNECTION_RETRY_MAX_RETRIES_LIMIT;
  const validDelay =
    baseDelayMs >= 0 && baseDelayMs <= CONNECTION_RETRY_BASE_DELAY_LIMIT_MS;
  if (validRetries && validDelay) {
    return;
  }
  throw new DatabaseError(
    "invalid-connection-retry",
    `Invalid connectionRetry: maxRetries must be a whole number from 0 to ${CONNECTION_RETRY_MAX_RETRIES_LIMIT}, and baseDelayMs from 0 to ${CONNECTION_RETRY_BASE_DELAY_LIMIT_MS}.`,
  );
}

/**
 * Makes a Neon client repeat a refused `query()` or `transaction()`, the two
 * calls drizzle sends statements through. Changes `sql` and returns it.
 */
export function withConnectionRetry(
  sql: SqlClient,
  options: ConnectionRetryOptions = {},
): SqlClient {
  const limits: RetryLimits = {
    maxRetries: options.maxRetries ?? CONNECTION_RETRY_MAX_RETRIES,
    baseDelayMs: options.baseDelayMs ?? CONNECTION_RETRY_BASE_DELAY_MS,
  };
  assertValidLimits(limits);
  const { query, transaction } = sql;
  sql.query = ((...parameters) =>
    retryingQuery(query(...parameters), limits)) as SqlClient["query"];
  sql.transaction = ((...parameters) =>
    retryRefused(
      () => transaction(...parameters),
      limits,
    )) as SqlClient["transaction"];
  return sql;
}
