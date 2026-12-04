import { describe, expect, it } from "vitest";
import {
  parseFromIndex,
  readSnapshotsOptions,
} from "../src/migrations/options.ts";
import { parseJournal } from "../src/migrations/journal.ts";
import {
  findBrokenChainLinks,
  findMissingSnapshotTags,
  findOrphanSnapshotFiles,
  ROOT_SNAPSHOT_PREV_ID,
} from "../src/migrations/snapshots.ts";
import {
  runCheckMigrationSnapshots,
  type CheckSnapshotsEnvironment,
} from "../src/migrations/snapshots-run.ts";
import { fakeFiles, journalJson } from "./migration-fixtures.ts";

const DIRECTORY = "db/migrations";
const META = `${DIRECTORY}/meta`;

describe("parseJournal", () => {
  const entry = (idx: number, tag: string) => ({ idx, tag, when: idx });

  it("orders entries by idx", () => {
    const entries = parseJournal(
      journalJson([entry(1, "0001_b"), entry(0, "0000_a")]),
      "journal",
    );
    expect(entries.map((item) => item.tag)).toEqual(["0000_a", "0001_b"]);
  });

  it.each([
    ["no entries array", "{}"],
    ["an idx that disagrees with the tag", journalJson([entry(3, "0001_b")])],
    ["duplicate idx", journalJson([entry(0, "0000_a"), entry(0, "0000_b")])],
    [
      "a missing when",
      JSON.stringify({ entries: [{ idx: 0, tag: "0000_a" }] }),
    ],
  ])("rejects %s", (_name, raw) => {
    expect(() => parseJournal(raw, "journal")).toThrow();
  });
});

describe("snapshot findings", () => {
  it("finds a journal tag with no snapshot file", () => {
    expect(
      findMissingSnapshotTags(
        ["0000_a", "0001_b"],
        ["0000_snapshot.json", "_journal.json"],
      ),
    ).toEqual(["0001_b"]);
  });

  it("finds a snapshot file with no journal entry", () => {
    expect(
      findOrphanSnapshotFiles(
        ["0000_a"],
        ["0000_snapshot.json", "0007_snapshot.json", "_journal.json"],
      ),
    ).toEqual(["0007_snapshot.json"]);
  });

  it("finds a prevId that skips a snapshot and a bad root", () => {
    expect(
      findBrokenChainLinks([
        { tag: "0000_a", id: "a", prevId: ROOT_SNAPSHOT_PREV_ID },
        { tag: "0001_b", id: "b", prevId: "a" },
        { tag: "0002_c", id: "c", prevId: "a" },
      ]),
    ).toEqual([`0002_c: prevId "a" does not match "0001_b"'s id "b"`]);
    expect(
      findBrokenChainLinks([{ tag: "0000_a", id: "a", prevId: "nope" }]),
    ).toHaveLength(1);
  });
});

function snapshot(id: string, prevId: string): string {
  return JSON.stringify({ id, prevId });
}

function run(files: Record<string, string>) {
  const errors: string[] = [];
  const log: string[] = [];
  const testEnvironment: CheckSnapshotsEnvironment = {
    variables: { MIGRATIONS_DIR: DIRECTORY },
    files: fakeFiles(files),
    log: (message) => log.push(message),
    error: (message) => errors.push(message),
  };
  return { testEnvironment, errors, log };
}

const JOURNAL = journalJson([
  { idx: 0, tag: "0000_a", when: 1 },
  { idx: 1, tag: "0001_b", when: 2 },
]);

describe("runCheckMigrationSnapshots", () => {
  it("passes a complete, chained set", async () => {
    const { testEnvironment, log } = run({
      [`${META}/_journal.json`]: JOURNAL,
      [`${META}/0000_snapshot.json`]: snapshot("a", ROOT_SNAPSHOT_PREV_ID),
      [`${META}/0001_snapshot.json`]: snapshot("b", "a"),
    });
    expect(await runCheckMigrationSnapshots([], testEnvironment)).toBe(0);
    expect(log.join("\n")).toContain("All 2 journal entries");
  });

  it("fails on a missing snapshot", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL,
      [`${META}/0000_snapshot.json`]: snapshot("a", ROOT_SNAPSHOT_PREV_ID),
    });
    expect(await runCheckMigrationSnapshots([], testEnvironment)).toBe(1);
    expect(errors.join("\n")).toContain("0001_b (expected 0001_snapshot.json)");
  });

  it("fails on an orphan snapshot", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL,
      [`${META}/0000_snapshot.json`]: snapshot("a", ROOT_SNAPSHOT_PREV_ID),
      [`${META}/0001_snapshot.json`]: snapshot("b", "a"),
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
    });
    expect(await runCheckMigrationSnapshots([], testEnvironment)).toBe(1);
    expect(errors.join("\n")).toContain("0002_snapshot.json");
  });

  it("fails on a broken chain", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL,
      [`${META}/0000_snapshot.json`]: snapshot("a", ROOT_SNAPSHOT_PREV_ID),
      [`${META}/0001_snapshot.json`]: snapshot("b", "zzz"),
    });
    expect(await runCheckMigrationSnapshots([], testEnvironment)).toBe(1);
    expect(errors.join("\n")).toContain("Broken migration snapshot chain");
  });

  it("fails on a snapshot file containing null", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: journalJson([
        { idx: 0, tag: "0000_a", when: 1 },
      ]),
      [`${META}/0000_snapshot.json`]: "null",
    });
    expect(await runCheckMigrationSnapshots([], testEnvironment)).toBe(1);
    expect(errors.join("\n")).toContain('missing a string "id"');
  });

  it("fails on an empty journal and on a snapshot without ids", async () => {
    const empty = run({ [`${META}/_journal.json`]: journalJson([]) });
    expect(await runCheckMigrationSnapshots([], empty.testEnvironment)).toBe(1);

    const noIds = run({
      [`${META}/_journal.json`]: journalJson([
        { idx: 0, tag: "0000_a", when: 1 },
      ]),
      [`${META}/0000_snapshot.json`]: "{}",
    });
    expect(await runCheckMigrationSnapshots([], noIds.testEnvironment)).toBe(1);
    expect(noIds.errors.join("\n")).toContain('missing a string "id"');
  });
});

describe("malformed files", () => {
  it("names the journal file when it is not JSON", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: "{ nope",
    });
    expect(await runCheckMigrationSnapshots([], testEnvironment)).toBe(1);
    expect(errors.join("\n")).toContain("_journal.json is not valid JSON");
  });
});

describe("--from", () => {
  const JOURNAL_OF_THREE = journalJson([
    { idx: 0, tag: "0000_a", when: 1 },
    { idx: 1, tag: "0001_b", when: 2 },
    { idx: 2, tag: "0002_c", when: 3 },
  ]);

  it("skips missing snapshots and accepts any first prevId when none precedes it", async () => {
    const { testEnvironment, log } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0001_snapshot.json`]: snapshot("b", "anything"),
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], testEnvironment),
    ).toBe(0);
    expect(log.join("\n")).toContain("from idx 1");
  });

  it("still requires snapshots at or after the index", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], testEnvironment),
    ).toBe(1);
    expect(errors.join("\n")).toContain("0001_b");
    expect(errors.join("\n")).not.toContain("0000_a");
  });

  it("checks the chain after the first checked snapshot", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0001_snapshot.json`]: snapshot("b", "anything"),
      [`${META}/0002_snapshot.json`]: snapshot("c", "zzz"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], testEnvironment),
    ).toBe(1);
    expect(errors.join("\n")).toContain("0002_c");
  });

  it("matches the first checked prevId to an earlier snapshot that exists", async () => {
    const files = {
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0000_snapshot.json`]: snapshot("a", "whatever"),
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
    };
    const good = run({
      ...files,
      [`${META}/0001_snapshot.json`]: snapshot("b", "a"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], good.testEnvironment),
    ).toBe(0);

    const bad = run({
      ...files,
      [`${META}/0001_snapshot.json`]: snapshot("b", "nope"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], bad.testEnvironment),
    ).toBe(1);
    expect(bad.errors.join("\n")).toContain(
      `0001_b: prevId "nope" does not match "0000_a"'s id "a"`,
    );
  });

  it("anchors on a snapshot below the index without reporting it as an orphan", async () => {
    const { testEnvironment } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0000_snapshot.json`]: snapshot("a", "x"),
      [`${META}/0001_snapshot.json`]: snapshot("b", "a"),
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], testEnvironment),
    ).toBe(0);
  });

  it("still reports an orphan at or above the index", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
      [`${META}/0001_snapshot.json`]: snapshot("b", "a"),
      [`${META}/0003_snapshot.json`]: snapshot("d", "c"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], testEnvironment),
    ).toBe(1);
    expect(errors.join("\n")).toContain("0003_snapshot.json");
  });

  it("accepts a skipped snapshot with no prevId, leaving the chain unanchored", async () => {
    const { testEnvironment } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0001_snapshot.json`]: JSON.stringify({ id: "b" }),
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "2"], testEnvironment),
    ).toBe(0);
  });

  it("leaves the chain unanchored when the entry before the index has no snapshot, even if older ones do", async () => {
    const { testEnvironment, log } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0000_snapshot.json`]: snapshot("a", "x"),
      [`${META}/0002_snapshot.json`]: snapshot("c", "unrelated"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "2"], testEnvironment),
    ).toBe(0);
    expect(log.join("\n")).toContain("(2 earlier entries not checked)");
  });

  it("leaves the chain unanchored when the skipped snapshot is not valid JSON", async () => {
    const { testEnvironment } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0001_snapshot.json`]: "{ nope",
      [`${META}/0002_snapshot.json`]: snapshot("c", "unrelated"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "2"], testEnvironment),
    ).toBe(0);
  });

  it("keeps the root requirement for --from 0", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL,
      [`${META}/0000_snapshot.json`]: snapshot("a", "nope"),
      [`${META}/0001_snapshot.json`]: snapshot("b", "a"),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "0"], testEnvironment),
    ).toBe(1);
    expect(errors.join("\n")).toContain("not the root sentinel");
  });

  it.each(["abc", "-1", "1.5", "", "1e2", "99999999999999999999"])(
    "rejects the non-whole-number value %j",
    async (value) => {
      const { testEnvironment, errors } = run({
        [`${META}/_journal.json`]: JOURNAL,
      });
      expect(
        await runCheckMigrationSnapshots([`--from=${value}`], testEnvironment),
      ).toBe(1);
      expect(errors.join("\n")).toContain("--from");
    },
  );

  it("rejects an index beyond the last journal idx", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL,
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "2"], testEnvironment),
    ).toBe(1);
    expect(errors.join("\n")).toContain("beyond the last journal idx (1)");
  });

  it("fails loudly when a skipped snapshot cannot be read", async () => {
    const { testEnvironment, errors } = run({
      [`${META}/_journal.json`]: JOURNAL_OF_THREE,
      [`${META}/0001_snapshot.json`]: snapshot("b", "a"),
      [`${META}/0002_snapshot.json`]: snapshot("c", "b"),
    });
    const readText = testEnvironment.files.readText;
    testEnvironment.files.readText = (path) => {
      if (path.endsWith("0001_snapshot.json")) {
        throw new Error("EACCES: denied");
      }
      return readText(path);
    };
    expect(
      await runCheckMigrationSnapshots(["--from", "2"], testEnvironment),
    ).toBe(1);
    expect(errors.join("\n")).toContain("EACCES");
  });

  it("does not report skipped entries when the journal starts at the index", async () => {
    const { testEnvironment, log } = run({
      [`${META}/_journal.json`]: journalJson([
        { idx: 1, tag: "0001_b", when: 2 },
      ]),
      [`${META}/0001_snapshot.json`]: snapshot("b", ROOT_SNAPSHOT_PREV_ID),
    });
    expect(
      await runCheckMigrationSnapshots(["--from", "1"], testEnvironment),
    ).toBe(0);
    expect(log.join("\n")).not.toContain("not checked");
  });

  it.each([
    ["-1", false],
    ["1.5", false],
    ["", false],
    ["007", 7],
    ["0", 0],
  ])("parseFromIndex(%j)", (value, expected) => {
    if (expected === false) {
      expect(() => parseFromIndex(value)).toThrow("--from");
      return;
    }
    expect(parseFromIndex(value)).toBe(expected);
  });

  it("reads --from as a number and defaults it to 0", () => {
    expect(readSnapshotsOptions(["--from", "7"], {}).fromIndex).toBe(7);
    expect(readSnapshotsOptions([], {}).fromIndex).toBe(0);
    expect(() =>
      readSnapshotsOptions(["--database-url-variable", "X"], {}),
    ).not.toThrow();
  });
});
