# @neon-pixels/db

A drizzle client on the Neon HTTP driver, URL resolvers, a batch helper, audit timestamp columns, offset pagination helpers, and an in-memory Postgres (PGlite) test database. Schema, migrations, and seed scripts stay in your app. Nothing here reads `process.env` or a framework's runtime config; you pass values in.

## Install

```sh
pnpm add @neon-pixels/db drizzle-orm @neondatabase/serverless
pnpm add -D @electric-sql/pglite   # only for @neon-pixels/db/testing
```

`drizzle-orm` and `@neondatabase/serverless` are peer dependencies. `@electric-sql/pglite` is an optional peer, needed only by `./testing`.

## Client

```ts
import {
  createCachedDatabase,
  createDatabase,
  resolveDatabaseUrl,
} from "@neon-pixels/db";
import * as schema from "./schema";

// One-off client
const database = createDatabase(process.env.DATABASE_URL ?? "", schema);

// Built on first call, then reused. The resolver is yours.
export const getDatabase = createCachedDatabase(
  () => resolveDatabaseUrl(process.env),
  schema,
);
```

`createDatabase` throws a `DatabaseError` with `code: "missing-database-url"` when the URL is empty.

`resolveDatabaseUrl(env)` returns `E2E_DATABASE_URL`, else `DATABASE_URL`. `resolveMigrationDatabaseUrl(env)` returns `E2E_DATABASE_URL`, else `DATABASE_URL_UNPOOLED`, else `DATABASE_URL`. Both return `""` when nothing is set.

`runBatch(database, statements)` runs a list of statements as one batch, and returns `[]` without calling the database when the list is empty.

## Refused connections

Neon sometimes refuses to open a connection with `Too many database connection attempts`. It refuses before the statement reaches the database, so `createDatabase` and `createCachedDatabase` repeat that query or batch, writes included. Nothing else is retried: a timeout, a dropped connection, or an error from Postgres may mean the statement ran.

| Limit                   | Constant                         | Default | Accepted    |
| ----------------------- | -------------------------------- | ------- | ----------- |
| Retries after the first | `CONNECTION_RETRY_MAX_RETRIES`   | 3       | 0 to 10     |
| First wait ceiling (ms) | `CONNECTION_RETRY_BASE_DELAY_MS` | 100     | 0 to 10,000 |

The ceiling doubles for each retry, up to `CONNECTION_RETRY_MAX_DELAY_MS` (10,000 ms), and each wait is a random time between half of it and all of it. With the defaults, the waits add at most 700 ms (100 + 200 + 400) to a query or batch, on top of the time Neon takes to refuse each of the four attempts. After the last attempt the driver's error is raised unchanged. A single query still arrives wrapped in drizzle's `DrizzleQueryError`, with that error as its `cause`.

```ts
createDatabase(url, schema, {
  connectionRetry: { maxRetries: 5, baseDelayMs: 50 },
});

createCachedDatabase(resolveUrl, schema, { connectionRetry: false });
```

A value outside the accepted range throws a `DatabaseError` with `code: "invalid-connection-retry"`.

If your app already wraps calls in its own retry for this refusal, the two multiply: three retries inside three retries is up to 16 attempts. Remove your wrapper, or keep it and pass `connectionRetry: false`.

The refusal is recognized by the wording of Neon's message. If Neon changes it, the error reaches your code without a retry.

## Audit timestamps

```ts
import { auditTimestamps } from "@neon-pixels/db";

export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  ...auditTimestamps(),
});
```

Adds `created_at` and `updated_at`: `timestamptz`, not null, default now, with `updated_at` refreshed on update through drizzle.

## Pagination

```ts
import {
  parsePageNumber,
  parsePageSize,
  probeLimit,
  splitPage,
  toLimitOffset,
} from "@neon-pixels/db";

const page = parsePageNumber(query.page);
const { limit, offset } = toLimitOffset(page, parsePageSize(query.pageSize));
const rows = await database
  .select()
  .from(posts)
  .limit(probeLimit(limit))
  .offset(offset);
const { items, hasMore } = splitPage(rows, limit);
```

`parsePageNumber(value, maxPage = 1000)` falls back to 1 for anything missing, non-integer, or out of range. `parsePageSize(value, { fallback = 20, max = 100 })` clamps to `1..max`.

## Testing

```ts
import {
  applyMigration,
  createMigratedDatabase,
  PGLITE_BOOT_TIMEOUT_MS,
  truncateAllTables,
} from "@neon-pixels/db/testing";

const { client, database } = await createMigratedDatabase({
  migrationsFolder: "server/db/migrations",
  schema,
  stopBefore: "0007_rewrite_slugs", // optional
});
await client.exec("INSERT ...");
await applyMigration(client, "server/db/migrations", "0007_rewrite_slugs");
```

Migrations run in `meta/_journal.json` order, each in a transaction. They are not recorded in drizzle's migrations table, so do not pass this database to drizzle's `migrate()`. Boot one instance per test file in `beforeAll` (give it `PGLITE_BOOT_TIMEOUT_MS`) and call `truncateAllTables(client)` in `beforeEach`.
