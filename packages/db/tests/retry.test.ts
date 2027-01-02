import { NeonDbError } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONNECTION_RETRY_BASE_DELAY_LIMIT_MS,
  CONNECTION_RETRY_MAX_DELAY_MS,
  CONNECTION_RETRY_MAX_RETRIES,
  CONNECTION_RETRY_MAX_RETRIES_LIMIT,
  createCachedDatabase,
  createDatabase,
  runBatch,
} from "../src/index.ts";
import type { DatabaseOptions } from "../src/index.ts";

const DATABASE_URL = "postgresql://tester@example.neon.tech/db";
const REFUSAL =
  "Failed to acquire permit to connect to the database. Too many database connection attempts are currently ongoing.";
const DEFAULT_ATTEMPTS = CONNECTION_RETRY_MAX_RETRIES + 1;
const NO_WAIT: DatabaseOptions = { connectionRetry: { baseDelayMs: 0 } };

const EMPTY_RESULT = { fields: [], rows: [], command: "SELECT", rowCount: 0 };

type Reply = () => Promise<Response>;

function respond(status: number, body: unknown): Reply {
  return async () => new Response(JSON.stringify(body), { status });
}

// The proxy answers a refusal with a 500, an empty `code`, and the message.
const refused = respond(500, { message: REFUSAL, code: "" });
const accepted = respond(200, EMPTY_RESULT);
const acceptedBatch = respond(200, { results: [EMPTY_RESULT, EMPTY_RESULT] });

/** Stubs `fetch`, which the Neon driver calls, with replies in order. */
function stubFetch(...replies: Reply[]) {
  const fetchStub = vi.fn<Reply>();
  for (const reply of replies.slice(0, -1)) {
    fetchStub.mockImplementationOnce(reply);
  }
  fetchStub.mockImplementation(replies.at(-1) as Reply);
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

async function rejectionOf(action: PromiseLike<unknown>): Promise<unknown> {
  try {
    await action;
  } catch (error) {
    return error;
  }
  throw new Error("Expected a rejection.");
}

const clients = [
  {
    name: "createDatabase",
    create: (options: DatabaseOptions) =>
      createDatabase(DATABASE_URL, {}, options),
  },
  {
    name: "createCachedDatabase",
    create: (options: DatabaseOptions) =>
      createCachedDatabase(() => DATABASE_URL, {}, options)(),
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe.each(clients)("refused connections in $name", ({ create }) => {
  it("retries a single query until it is accepted", async () => {
    const fetchStub = stubFetch(refused, refused, accepted);
    await create(NO_WAIT).execute(sql`select 1`);
    expect(fetchStub).toHaveBeenCalledTimes(3);
  });

  it("retries a batch until it is accepted", async () => {
    const fetchStub = stubFetch(refused, acceptedBatch);
    const database = create(NO_WAIT);
    const results = await runBatch(database, [
      database.execute(sql`select 1`),
      database.execute(sql`select 2`),
    ]);
    expect(results).toHaveLength(2);
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it("raises the driver's error after the last attempt", async () => {
    const fetchStub = stubFetch(refused);
    const error = await rejectionOf(create(NO_WAIT).execute(sql`select 1`));
    const cause = (error as Error).cause as NeonDbError;
    expect(cause).toBeInstanceOf(NeonDbError);
    expect(cause.message).toContain(REFUSAL);
    expect(fetchStub).toHaveBeenCalledTimes(DEFAULT_ATTEMPTS);
  });

  it("raises the driver's error for a batch refused to the end", async () => {
    const fetchStub = stubFetch(refused);
    const database = create(NO_WAIT);
    const error = await rejectionOf(
      runBatch(database, [database.execute(sql`select 1`)]),
    );
    expect(error).toBeInstanceOf(NeonDbError);
    expect((error as Error).message).toContain(REFUSAL);
    expect(fetchStub).toHaveBeenCalledTimes(DEFAULT_ATTEMPTS);
  });
});

const notRetried: [string, Reply][] = [
  [
    "a timeout",
    () => Promise.reject(new DOMException("timed out", "TimeoutError")),
  ],
  [
    "a dropped connection that quotes the refusal",
    () => Promise.reject(new TypeError(REFUSAL)),
  ],
  [
    "a Postgres error that quotes the refusal",
    respond(400, { message: REFUSAL, code: "P0001" }),
  ],
  ["another server error", respond(500, { message: "Internal error" })],
];

describe("other failures", () => {
  it.each(notRetried)("does not retry %s", async (_name, reply) => {
    const fetchStub = stubFetch(reply);
    const database = createDatabase(DATABASE_URL, {}, NO_WAIT);
    await rejectionOf(database.execute(sql`select 1`));
    await rejectionOf(runBatch(database, [database.execute(sql`select 1`)]));
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it("stops retrying when the next attempt fails differently", async () => {
    const fetchStub = stubFetch(
      refused,
      respond(500, { message: "Internal error" }),
    );
    const database = createDatabase(DATABASE_URL, {}, NO_WAIT);
    const error = await rejectionOf(database.execute(sql`select 1`));
    expect(((error as Error).cause as Error).message).toContain(
      "Internal error",
    );
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });
});

describe("connectionRetry options", () => {
  it.each([
    ["false", false],
    ["maxRetries: 0", { maxRetries: 0 }],
  ] as const)("does not retry with %s", async (_name, connectionRetry) => {
    const fetchStub = stubFetch(refused);
    const database = createDatabase(DATABASE_URL, {}, { connectionRetry });
    await rejectionOf(database.execute(sql`select 1`));
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("uses a custom number of retries", async () => {
    const fetchStub = stubFetch(refused);
    const database = createDatabase(
      DATABASE_URL,
      {},
      { connectionRetry: { maxRetries: 5, baseDelayMs: 0 } },
    );
    await rejectionOf(database.execute(sql`select 1`));
    expect(fetchStub).toHaveBeenCalledTimes(6);
  });

  it.each([
    ["the longest", 1, [100, 200, 400]],
    ["the shortest", 0, [50, 100, 200]],
  ])("waits %s jittered delays", async (_name, random, delays) => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(random);
    const fetchStub = stubFetch(refused);
    const database = createDatabase(DATABASE_URL, {});
    const result = rejectionOf(database.execute(sql`select 1`));
    await vi.advanceTimersByTimeAsync(0);
    for (const [index, delay] of delays.entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(fetchStub).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchStub).toHaveBeenCalledTimes(index + 2);
    }
    await result;
  });

  it.each([
    { maxRetries: -1 },
    { maxRetries: 1.5 },
    { maxRetries: 11 },
    { maxRetries: Number.POSITIVE_INFINITY },
    { baseDelayMs: -1 },
    { baseDelayMs: 10_001 },
    { baseDelayMs: Number.NaN },
  ])("rejects %o", (connectionRetry) => {
    expect(() =>
      createDatabase(DATABASE_URL, {}, { connectionRetry }),
    ).toThrowError(
      expect.objectContaining({ code: "invalid-connection-retry" }),
    );
  });

  it.each([
    { maxRetries: CONNECTION_RETRY_MAX_RETRIES_LIMIT },
    { baseDelayMs: CONNECTION_RETRY_BASE_DELAY_LIMIT_MS },
  ])("accepts %o", (connectionRetry) => {
    expect(() =>
      createDatabase(DATABASE_URL, {}, { connectionRetry }),
    ).not.toThrow();
  });

  it("caps each doubled wait", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1);
    const fetchStub = stubFetch(refused);
    const database = createDatabase(
      DATABASE_URL,
      {},
      {
        connectionRetry: {
          maxRetries: 2,
          baseDelayMs: CONNECTION_RETRY_BASE_DELAY_LIMIT_MS,
        },
      },
    );
    const result = rejectionOf(database.execute(sql`select 1`));
    await vi.advanceTimersByTimeAsync(CONNECTION_RETRY_MAX_DELAY_MS);
    expect(fetchStub).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(CONNECTION_RETRY_MAX_DELAY_MS);
    expect(fetchStub).toHaveBeenCalledTimes(3);
    await result;
  });
});
