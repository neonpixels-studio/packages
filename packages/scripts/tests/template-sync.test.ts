import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeDifference } from "../src/template-sync/diff.ts";
import { STACKS, TEMPLATE_FILES } from "../src/template-sync/manifest.ts";
import { preserveSections } from "../src/template-sync/markers.ts";
import { applyPackageFields } from "../src/template-sync/package-fields.ts";
import { runSyncTemplates } from "../src/template-sync/run.ts";

const TEMPLATES_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "templates",
);
const SYNCED_ENGINES_RANGE = "^22.18.0 || ^24.0.0 || >=26.0.0";
const PREVIOUS_ENGINES_RANGE = "^22.17.0 || ^24.0.0 || >=26.0.0";
const PACKAGE_JSON = `${JSON.stringify(
  { name: "app", version: "1.2.3", scripts: { test: "vitest" } },
  null,
  2,
)}\n`;

let sandbox: string;
let repository: string;
let errors: string[];
let logs: string[];

// Built at runtime so no secret-shaped literal is committed.
const FAKE_CLERK_KEY = `sk_${"test"}_exampleabcdefghij`;
const OTHER_FAKE_CLERK_KEY = `sk_${"test"}_zzzzyyyyxxxxwwwwvvvv`;

// Each gitleaks test spawns the binary several times, which is slow on CI runners.
const GITLEAKS_TEST_TIMEOUT_MS = 60_000;
const SCOPED_ALLOWLIST = [
  "[[allowlists]]",
  'description = "One fixture for one rule"',
  'targetRules = ["clerk-secret-key", "stripe-access-token"]',
  'condition = "AND"',
  "paths = ['''src/mocks/session\\.ts$''']",
  `regexes = ['''${FAKE_CLERK_KEY}''']`,
  "",
].join("\n");

function withRepoAllowlists(config: string, entries: string): string {
  return config.replace(
    "# np-sync:begin repo-allowlists\n",
    () => `# np-sync:begin repo-allowlists\n${entries}`,
  );
}

function sync(args: string[]): number {
  return runSyncTemplates(args, {
    root: repository,
    templatesRoot: TEMPLATES_ROOT,
  });
}

function put(path: string, text: string): void {
  mkdirSync(dirname(join(repository, path)), { recursive: true });
  writeFileSync(join(repository, path), text);
}

function read(path: string): string {
  return readFileSync(join(repository, path), "utf8");
}

function listFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)))
    .sort();
}

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), "np-sync-templates-"));
  repository = join(sandbox, "repository");
  mkdirSync(repository);
  put("package.json", PACKAGE_JSON);
  errors = [];
  logs = [];
  vi.spyOn(console, "error").mockImplementation((line) => errors.push(line));
  vi.spyOn(console, "log").mockImplementation((line) => logs.push(line));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(sandbox, { recursive: true, force: true });
});

describe("copying templates", () => {
  it("creates every manifest file in an empty repository", () => {
    expect(sync(["--stack", "node"])).toBe(0);
    for (const path of TEMPLATE_FILES) {
      expect(existsSync(join(repository, path)), path).toBe(true);
    }
    expect(read(".nvmrc")).toBe("26.13.1\n");
  });

  it("overwrites a file that drifted from the template", () => {
    put(".nvmrc", "20\n");
    sync(["--stack", "node"]);
    expect(read(".nvmrc")).toBe("26.13.1\n");
  });

  it("changes nothing on a second run", () => {
    sync(["--stack", "node"]);
    logs.length = 0;
    expect(sync(["--stack", "node"])).toBe(0);
    expect(logs).toEqual(["np-sync-templates: already up to date."]);
  });

  it("uses a stack's own variant and falls back to the base", () => {
    sync(["--stack", "nuxt"]);
    expect(read(".husky/pre-push")).toContain("npx nuxt prepare");
    expect(read(".github/dependabot.yml")).not.toContain("vite-vitepress");
    expect(read(".github/dependabot.yml")).toContain("@pinia/nuxt");

    sync(["--stack", "node"]);
    expect(read(".github/dependabot.yml")).not.toContain("@pinia/nuxt");

    sync(["--stack", "vitepress"]);
    expect(read(".husky/pre-push")).not.toContain("nuxt prepare");
    expect(read(".github/dependabot.yml")).toContain("vite-vitepress");
  });

  it("rejects a missing or unknown stack", () => {
    expect(sync([])).toBe(1);
    expect(sync(["--stack", "rails"])).toBe(1);
    expect(errors.join("\n")).toContain("--stack is required");
    expect(listFiles(repository)).toEqual(["package.json"]);
  });

  it("fails without a package.json and writes nothing", () => {
    rmSync(join(repository, "package.json"));
    expect(sync(["--stack", "node"])).toBe(1);
    expect(listFiles(repository)).toEqual([]);
  });
});

function npmGroups(dependabotConfig: string): {
  names: string[];
  body: string;
} {
  const npmEntry = dependabotConfig
    .split(/^ {2}- package-ecosystem: /m)
    .find((entry) => entry.startsWith("npm"));
  const groupsBlock = npmEntry?.split(/^ {4}groups:\n/m)[1] ?? "";
  const names = [...groupsBlock.matchAll(/^ {6}([\w-]+):$/gm)].map(
    (match) => match[1] ?? "",
  );
  return { names, body: groupsBlock };
}

describe("dependabot neon-pixels group", () => {
  it.each(["nuxt", "vitepress", "node"])(
    "is the first npm group, matches @neon-pixels/*, and has no update-types for %s",
    (stack) => {
      sync(["--stack", stack]);
      const { names, body } = npmGroups(read(".github/dependabot.yml"));
      expect(names[0]).toBe("neon-pixels");
      expect(names).toContain("minor-and-patch");
      if (stack === "vitepress") {
        expect(names.indexOf("minor-and-patch")).toBeLessThan(
          names.indexOf("vite-vitepress"),
        );
      }
      const neonBlock =
        (body.match(/^ {6}neon-pixels:\n((?: {8,}.*\n)*)/m) ?? [])[1] ?? "";
      expect(neonBlock).toContain('- "@neon-pixels/*"');
      expect(neonBlock).not.toContain("update-types");
    },
  );

  it("is reported by --check on the old template and applied alone by a sync", () => {
    const current = readFileSync(
      join(TEMPLATES_ROOT, "base", ".github", "dependabot.yml"),
      "utf8",
    );
    const oldTemplate = current.replace(
      / {6}# Listed first[\s\S]*?"@neon-pixels\/\*"\n/,
      "",
    );
    expect(oldTemplate).not.toContain("neon-pixels");
    sync(["--stack", "node"]);
    put(".github/dependabot.yml", oldTemplate);
    expect(sync(["--stack", "node", "--check"])).toBe(1);
    const diffLines = errors
      .join("\n")
      .split("\n")
      .filter((line) => /^[+-] /.test(line));
    expect(diffLines.length).toBeGreaterThan(0);
    expect(diffLines.every((line) => line.startsWith("+"))).toBe(true);
    expect(diffLines.join("\n")).toMatch(/neon-pixels:/);
    expect(read(".github/dependabot.yml")).toBe(oldTemplate);
    sync(["--stack", "node"]);
    expect(read(".github/dependabot.yml")).toBe(current);
  });
});

const VITE_GROUP_PATTERNS = [
  "vite",
  "vitepress",
  "@tailwindcss/vite",
  "@vitejs/plugin-vue",
  "vitest",
  "@vitest/*",
];
const REPOSITORY_GROUPS = `      vue-tooling:
        patterns:
          - vue
          - vue-tsc
          - "@vue/*"
`;
const REPOSITORY_IGNORES = `    ignore:
      - dependency-name: left-pad
        update-types:
          - version-update:semver-major
`;

const DEPENDABOT_PATH = ".github/dependabot.yml";

interface DependabotGroup {
  patterns?: string[];
  "update-types"?: string[];
  "applies-to"?: string;
}

interface DependabotEntry {
  "package-ecosystem": string;
  groups: Record<string, DependabotGroup>;
  ignore?: unknown;
}

function npmEntry(text: string): DependabotEntry {
  const config = parse(text) as { updates: DependabotEntry[] };
  const entry = config.updates.find(
    (update) => update["package-ecosystem"] === "npm",
  );
  if (!entry) {
    throw new Error("dependabot.yml has no npm entry");
  }
  return entry;
}

function editDependabot(edit: (text: string) => string): void {
  put(DEPENDABOT_PATH, edit(read(DEPENDABOT_PATH)));
}

function driftInterval(text: string): string {
  expect(text).toContain("interval: weekly");
  return text.replace("interval: weekly", "interval: daily");
}

function fillSection(text: string, name: string, lines: string): string {
  const marker = new RegExp(`(# np-sync:begin ${name}\n)`);
  expect(text).toMatch(marker);
  return text.replace(marker, `$1${lines}`);
}

function withRepositorySections(text: string): string {
  return fillSection(
    fillSection(text, "repo-groups", REPOSITORY_GROUPS),
    "repo-ignores",
    REPOSITORY_IGNORES,
  );
}

function syncWithRepositorySections(stack: string): void {
  sync(["--stack", stack]);
  editDependabot(withRepositorySections);
}

const EXPECTED_GROUPS: Record<string, string[]> = {
  nuxt: [
    "neon-pixels",
    "vitest",
    "vitest-security",
    "pinia",
    "pinia-security",
    "minor-and-patch",
  ],
  vitepress: [
    "neon-pixels",
    "minor-and-patch",
    "vite-vitepress",
    "vite-vitepress-security",
  ],
};

function expectedGroups(stack: string): string[] {
  return EXPECTED_GROUPS[stack] ?? ["neon-pixels", "minor-and-patch"];
}

function expectNuxtGroups(groups: DependabotEntry["groups"]): void {
  const vitest = ["vitest", "@vitest/*"];
  const pinia = ["pinia", "@pinia/nuxt"];
  expect(groups["vitest"]).toEqual({ patterns: vitest });
  expect(groups["vitest-security"]).toEqual({
    "applies-to": "security-updates",
    patterns: vitest,
  });
  expect(groups["pinia"]).toEqual({ patterns: pinia });
  expect(groups["pinia-security"]).toEqual({
    "applies-to": "security-updates",
    patterns: pinia,
  });
}

function expectVitepressGroups(groups: DependabotEntry["groups"]): void {
  expect(groups["vite-vitepress"]).toEqual({ patterns: VITE_GROUP_PATTERNS });
  expect(groups["vite-vitepress-security"]).toEqual({
    "applies-to": "security-updates",
    patterns: VITE_GROUP_PATTERNS,
  });
}

const STACK_GROUP_CHECKS: Record<
  string,
  (groups: DependabotEntry["groups"]) => void
> = {
  nuxt: expectNuxtGroups,
  vitepress: expectVitepressGroups,
};

describe("dependabot repository sections", () => {
  it.each(STACKS)(
    "keeps a coupled group and an ignore entry across a sync for %s, with the groups in order",
    (stack) => {
      syncWithRepositorySections(stack);
      editDependabot(driftInterval);
      expect(sync(["--stack", stack])).toBe(0);
      expect(read(DEPENDABOT_PATH)).not.toContain("interval: daily");
      const entry = npmEntry(read(DEPENDABOT_PATH));
      const names = Object.keys(entry.groups);
      expect(names).toEqual([
        "neon-pixels",
        "vue-tooling",
        ...expectedGroups(stack).slice(1),
      ]);
      expect(entry.groups["vue-tooling"]).toEqual({
        patterns: ["vue", "vue-tsc", "@vue/*"],
      });
      expect(entry.ignore).toEqual([
        {
          "dependency-name": "left-pad",
          "update-types": ["version-update:semver-major"],
        },
      ]);
    },
  );

  it.each(STACKS)(
    "parses as today's config with empty sections for %s",
    (stack) => {
      sync(["--stack", stack]);
      const entry = npmEntry(read(DEPENDABOT_PATH));
      expect(entry.ignore).toBeUndefined();
      expect(Object.keys(entry.groups)).toEqual(expectedGroups(stack));
      expect(entry.groups["neon-pixels"]).toEqual({
        patterns: ["@neon-pixels/*"],
      });
      expect(entry.groups["minor-and-patch"]).toEqual({
        "update-types": ["minor", "patch"],
      });
      STACK_GROUP_CHECKS[stack]?.(entry.groups);
    },
  );

  it("keeps everything but the groups identical across stacks", () => {
    const [first, ...others] = STACKS.map((stack) => {
      sync(["--stack", stack]);
      const text = read(DEPENDABOT_PATH);
      const npm = npmEntry(text);
      const { updates } = parse(text) as { updates: DependabotEntry[] };
      return {
        npm: { ...npm, groups: undefined },
        neonPixels: npm.groups["neon-pixels"],
        minorAndPatch: npm.groups["minor-and-patch"],
        rest: updates.filter((update) => update["package-ecosystem"] !== "npm"),
      };
    });
    expect(first?.neonPixels).toBeDefined();
    for (const other of others) {
      expect(other).toEqual(first);
    }
  });

  it("groups vitest with @vitest/* in every template that groups vitest", () => {
    const templates = readdirSync(TEMPLATES_ROOT).map((directory) =>
      join(TEMPLATES_ROOT, directory, ".github", "dependabot.yml"),
    );
    const groupedVitest = templates
      .filter((path) => existsSync(path))
      .flatMap((path) =>
        Object.values(npmEntry(readFileSync(path, "utf8")).groups),
      )
      .filter((group) => (group.patterns ?? []).includes("vitest"));
    expect(groupedVitest.length).toBeGreaterThanOrEqual(2);
    for (const group of groupedVitest) {
      expect(group.patterns).toContain("@vitest/*");
    }
  });

  it.each(STACKS)(
    "--check reports no drift when only the sections were edited for %s",
    (stack) => {
      syncWithRepositorySections(stack);
      expect(sync(["--stack", stack, "--check"])).toBe(0);
      expect(errors).toEqual([]);
    },
  );

  it("--check still reports an edit outside the sections", () => {
    syncWithRepositorySections("node");
    editDependabot(driftInterval);
    expect(sync(["--stack", "node", "--check"])).toBe(1);
    const reported = errors.join("\n");
    expect(reported).toContain("interval");
    expect(reported).not.toContain("vue-tooling");
  });
});

const WORKFLOW_DEPENDENCY =
  "neonpixels-studio/packages/.github/workflows/production-deploy-trigger.yml";

function githubActionsEntry(text: string): DependabotEntry {
  const config = parse(text) as { updates: DependabotEntry[] };
  const entry = config.updates.find(
    (update) => update["package-ecosystem"] === "github-actions",
  );
  if (!entry) {
    throw new Error("dependabot.yml has no github-actions entry");
  }
  return entry;
}

// Dependabot patterns use `*` as a wildcard over the whole dependency name.
function matchesPattern(pattern: string, name: string): boolean {
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`).test(name);
}

function groupMatches(group: DependabotGroup, name: string): boolean {
  if (!group.patterns) {
    return true;
  }
  return group.patterns.some((pattern) => matchesPattern(pattern, name));
}

function groupsMatching(entry: DependabotEntry, name: string): string[] {
  return Object.entries(entry.groups)
    .filter(([, group]) => groupMatches(group, name))
    .map(([groupName]) => groupName);
}

describe("dependabot reusable workflow group", () => {
  it("matchesPattern treats * as spanning path separators", () => {
    expect(
      matchesPattern("neonpixels-studio/packages/*", WORKFLOW_DEPENDENCY),
    ).toBe(true);
    expect(
      matchesPattern("neonpixels-studio/packages/*", "actions/checkout"),
    ).toBe(false);
  });

  it.each(STACKS)(
    "claims every shared workflow reference before the broader actions group for %s",
    (stack) => {
      sync(["--stack", stack]);
      const entry = githubActionsEntry(read(DEPENDABOT_PATH));
      expect(entry.groups.actions).toBeDefined();
      const groupNames = Object.keys(entry.groups);
      const [firstMatch] = groupsMatching(entry, WORKFLOW_DEPENDENCY);
      expect(firstMatch).toBe("shared-workflows");
      expect(
        entry.groups["shared-workflows"]?.["update-types"],
      ).toBeUndefined();
      expect(groupNames.indexOf("shared-workflows")).toBeLessThan(
        groupNames.indexOf("actions"),
      );
    },
  );

  it.each(STACKS)(
    "does not let the shared workflow group claim ordinary actions for %s",
    (stack) => {
      sync(["--stack", stack]);
      const entry = githubActionsEntry(read(DEPENDABOT_PATH));
      const [firstMatch] = groupsMatching(entry, "actions/checkout");
      expect(firstMatch).toBe("actions");
      expect(entry.groups.actions?.["update-types"]).toEqual([
        "minor",
        "patch",
      ]);
    },
  );
});

describe("package.json fields", () => {
  it("sets engines.node and leaves every other field alone", () => {
    sync(["--stack", "node"]);
    expect(JSON.parse(read("package.json"))).toEqual({
      name: "app",
      version: "1.2.3",
      scripts: { test: "vitest" },
      engines: { node: SYNCED_ENGINES_RANGE },
    });
  });

  it("keeps the tab indentation and missing trailing newline", () => {
    const text = applyPackageFields('{\n\t"name": "app"\n}', '{"a":{"b":1}}');
    expect(text).toBe('{\n\t"name": "app",\n\t"a": {\n\t\t"b": 1\n\t}\n}');
  });

  it("merges into an existing engines object without dropping its keys", () => {
    const text = applyPackageFields(
      '{"engines":{"npm":">=10","node":">=18"}}',
      '{"engines":{"node":">=22"}}',
    );
    expect(JSON.parse(text)).toEqual({
      engines: { npm: ">=10", node: ">=22" },
    });
  });

  it("returns the original text when the fields already match", () => {
    const text = '{ "engines": {"node": ">=22"} }';
    expect(applyPackageFields(text, '{"engines":{"node":">=22"}}')).toBe(text);
  });

  it("fails loudly on invalid JSON", () => {
    expect(() => applyPackageFields("{nope", "{}")).toThrow("not valid JSON");
  });

  it("pins the exact range, with the Node 22 floor at 22.18.0", () => {
    const range = JSON.parse(
      readFileSync(join(TEMPLATES_ROOT, "base/package-fields.json"), "utf8"),
    ).engines.node as string;
    expect(range).toBe(SYNCED_ENGINES_RANGE);
    expect(rangeAccepts(range, [22, 17, 0])).toBe(false);
    expect(rangeAccepts(range, [22, 18, 0])).toBe(true);
    expect(rangeAccepts(range, [23, 0, 0])).toBe(false);
    expect(rangeAccepts(range, [25, 0, 0])).toBe(false);
    expect(rangeAccepts(range, [26, 0, 0])).toBe(true);
    expect(rangeAccepts(range, [27, 0, 0])).toBe(true);
  });

  it("pins an engines range that accepts the pinned .nvmrc version", () => {
    const pinned = readFileSync(join(TEMPLATES_ROOT, "base/.nvmrc"), "utf8")
      .trim()
      .split(".")
      .map(Number);
    const range = JSON.parse(
      readFileSync(join(TEMPLATES_ROOT, "base/package-fields.json"), "utf8"),
    ).engines.node as string;
    expect(rangeAccepts(range, pinned)).toBe(true);
  });
});

function rangeAccepts(range: string, version: number[]): boolean {
  return range.split("||").some((part) => accepts(part.trim(), version));
}

/** Understands only the `^x.y.z` and `>=x.y.z` forms the template uses. */
function accepts(alternative: string, version: number[]): boolean {
  const match = /^(\^|>=)(.+)$/.exec(alternative);
  if (!match) {
    throw new Error(`accepts() does not understand "${alternative}"`);
  }
  const bound = match[2]!.split(".").map(Number);
  if (compareVersions(version, bound) < 0) {
    return false;
  }
  return match[1] === ">=" || version[0] === bound[0];
}

function compareVersions(left: number[], right: number[]): number {
  for (const index of [0, 1, 2]) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}

describe("--check", () => {
  it("reports a repository on the old engines range, and a sync changes only engines.node", () => {
    const oldRepository = `${JSON.stringify(
      {
        name: "app",
        version: "1.2.3",
        scripts: { test: "vitest" },
        engines: { node: PREVIOUS_ENGINES_RANGE },
      },
      null,
      2,
    )}\n`;
    sync(["--stack", "node"]);
    put("package.json", oldRepository);
    expect(sync(["--stack", "node", "--check"])).toBe(1);
    const printed = errors.join("\n");
    expect(printed).toContain("package.json differs");
    expect(printed).toContain(`-     "node": "${PREVIOUS_ENGINES_RANGE}"`);
    expect(printed).toContain(`+     "node": "${SYNCED_ENGINES_RANGE}"`);
    expect(read("package.json")).toBe(oldRepository);
    sync(["--stack", "node"]);
    expect(read("package.json")).toBe(
      oldRepository.replace(PREVIOUS_ENGINES_RANGE, SYNCED_ENGINES_RANGE),
    );
  });

  it("exits 0 for a synced repository", () => {
    sync(["--stack", "node"]);
    expect(sync(["--stack", "node", "--check"])).toBe(0);
    expect(errors).toEqual([]);
  });

  it("exits non-zero, prints a diff, and writes nothing", () => {
    sync(["--stack", "node"]);
    put(".nvmrc", "20\n");
    put("package.json", PACKAGE_JSON);
    const before = listFiles(repository).map((path) => [path, read(path)]);

    expect(sync(["--stack", "node", "--check"])).toBe(1);

    const printed = errors.join("\n");
    expect(printed).toContain(".nvmrc differs from the template");
    expect(printed).toContain("- 20");
    expect(printed).toContain("+ 26.13.1");
    expect(printed).toContain("package.json differs");
    expect(listFiles(repository).map((path) => [path, read(path)])).toEqual(
      before,
    );
  });

  it("reports a missing file", () => {
    sync(["--stack", "node"]);
    rmSync(join(repository, ".husky/post-merge"));
    expect(sync(["--stack", "node", "--check"])).toBe(1);
    expect(errors.join("\n")).toContain("(file is missing)");
    expect(existsSync(join(repository, ".husky/post-merge"))).toBe(false);
  });

  it("does not fail on a repo-specific section", () => {
    sync(["--stack", "node"]);
    put(
      ".gitleaks.toml",
      withRepoAllowlists(read(".gitleaks.toml"), SCOPED_ALLOWLIST),
    );
    expect(sync(["--stack", "node", "--check"])).toBe(0);
  });
});

describe("repo-specific sections", () => {
  const REPO_RULE = "[[rules]]\nid = \"app-token\"\nregex = '''tok_[a-z]+'''\n";

  it("keeps a section's lines and overwrites everything around it", () => {
    sync(["--stack", "node"]);
    put(
      ".gitleaks.toml",
      withRepoAllowlists(
        read(".gitleaks.toml").replace(
          "# np-sync:begin extra-rules\n",
          `# np-sync:begin extra-rules\n${REPO_RULE}`,
        ),
        SCOPED_ALLOWLIST,
      ).replace("useDefault = true", "useDefault = false"),
    );

    expect(sync(["--stack", "node"])).toBe(0);

    const result = read(".gitleaks.toml");
    expect(result).toContain(REPO_RULE);
    expect(result).toContain(SCOPED_ALLOWLIST);
    expect(result).toContain("useDefault = true");
  });

  it("preserves a hook's own steps", () => {
    put(
      ".husky/pre-push",
      "# old\n# np-sync:begin repo-specific\nnpm run e2e\n# np-sync:end repo-specific\nold command\n",
    );
    sync(["--stack", "node"]);
    expect(read(".husky/pre-push")).toContain(
      "# np-sync:begin repo-specific\nnpm run e2e\n# np-sync:end repo-specific",
    );
    expect(read(".husky/pre-push")).not.toContain("old command");
  });

  it("uses the template's default when the repository has no such section", () => {
    put(".gitleaks.toml", "useDefault = false\n");
    sync(["--stack", "node"]);
    expect(read(".gitleaks.toml")).toBe(
      readFileSync(join(TEMPLATES_ROOT, "base/.gitleaks.toml"), "utf8"),
    );
  });

  it("stops without writing anything when the repository's markers are broken", () => {
    put(".husky/pre-push", "# np-sync:begin repo-specific\nkeep me\n");
    expect(sync(["--stack", "node"])).toBe(1);
    expect(errors.join("\n")).toContain("never closed");
    expect(read(".husky/pre-push")).toBe(
      "# np-sync:begin repo-specific\nkeep me\n",
    );
    expect(existsSync(join(repository, ".nvmrc"))).toBe(false);
  });

  it("rejects nested, duplicate, and unmatched markers", () => {
    const begin = (name: string) => `# np-sync:begin ${name}\n`;
    const end = (name: string) => `# np-sync:end ${name}\n`;
    expect(() =>
      preserveSections("x\n", `${begin("a")}${begin("b")}`, "f"),
    ).toThrow("starts inside");
    expect(() =>
      preserveSections(
        "x\n",
        `${begin("a")}${end("a")}${begin("a")}${end("a")}`,
        "f",
      ),
    ).toThrow("appears twice");
    expect(() =>
      preserveSections("x\n", `${begin("custom")}keep\n${end("custom")}`, "f"),
    ).toThrow("not in the template");
    expect(preserveSections("x\n", `${begin("old")}${end("old")}`, "f")).toBe(
      "x\n",
    );
    expect(() => preserveSections("x\n", end("a"), "f")).toThrow(
      "unmatched end marker",
    );
    expect(() => preserveSections(begin("a"), null, "f")).toThrow(
      "never closed",
    );
  });
});

describe("gitleaks allowlists", { timeout: GITLEAKS_TEST_TIMEOUT_MS }, () => {
  // The `ci` job installs gitleaks and sets REQUIRE_GITLEAKS=1, so a missing
  // binary there fails the run instead of skipping these tests. Other jobs that
  // run the tests (such as release) leave it unset and keep the skip.
  const GITLEAKS_REQUIRED = process.env.REQUIRE_GITLEAKS === "1";
  const GITLEAKS_INSTALLED = spawnSync("gitleaks", ["version"]).status === 0;
  const RUN_GITLEAKS_TESTS = GITLEAKS_INSTALLED || GITLEAKS_REQUIRED;

  it.runIf(GITLEAKS_REQUIRED)(
    "has the gitleaks binary installed when required",
    () => {
      expect(GITLEAKS_INSTALLED).toBe(true);
    },
  );

  const LEAKS_FOUND_EXIT_CODE = 42;

  function runGitleaks(target: string): number {
    const result = spawnSync("gitleaks", [
      "dir",
      target,
      "--config",
      join(repository, ".gitleaks.toml"),
      "--redact",
      "--no-banner",
      "--exit-code",
      String(LEAKS_FOUND_EXIT_CODE),
    ]);
    if (result.status !== 0 && result.status !== LEAKS_FOUND_EXIT_CODE) {
      throw new Error(
        `gitleaks failed (status ${result.status}): ${result.stderr}`,
      );
    }
    return result.status;
  }

  function loadsInGitleaks(): boolean {
    const emptyDirectory = join(sandbox, "scan-target");
    mkdirSync(emptyDirectory, { recursive: true });
    return runGitleaks(emptyDirectory) === 0;
  }

  function oldSectionFile(lines: string): string {
    return `[extend]\nuseDefault = true\n\n[allowlist]\npaths = ['''x''']\n# np-sync:begin allowlist\n${lines}# np-sync:end allowlist\n`;
  }

  it.each(["nuxt", "vitepress", "node"])(
    "ships no [allowlist] table for the %s stack",
    (stack) => {
      expect(sync(["--stack", stack])).toBe(0);
      const synced = read(".gitleaks.toml");
      expect(synced).not.toMatch(/^\[allowlist\]/m);
      expect(synced).toMatch(/^\[\[allowlists\]\]/m);
    },
  );

  function scanContentFinds(path: string, content: string): boolean {
    const target = join(sandbox, "scan-behavior");
    rmSync(target, { recursive: true, force: true });
    mkdirSync(dirname(join(target, path)), { recursive: true });
    writeFileSync(join(target, path), content);
    return runGitleaks(target) === LEAKS_FOUND_EXIT_CODE;
  }

  function scanFinds(path: string, key: string = FAKE_CLERK_KEY): boolean {
    return scanContentFinds(path, `const key = "${key}";\n`);
  }

  it.runIf(RUN_GITLEAKS_TESTS)(
    "allowlists the default paths and still reports the same secret elsewhere",
    () => {
      sync(["--stack", "node"]);
      expect(scanFinds("tests/fixtures/session.ts")).toBe(false);
      expect(scanFinds("src/session.ts")).toBe(true);
    },
  );

  // Built at runtime so no credentialed URL or key-shaped literal is committed.
  const REALISTIC_CLERK_KEY = `sk_${"test"}_${"Zk3v9QpLw2Xr8TnB5mHc7YdFa4JsE6"}`;
  const HYPHENATED_KEY = `sk-${"test"}-${"Zk3v9QpLw2Xr8TnB5mHc"}`;
  const REALISTIC_POSTGRES_URL = `postgres://app_user:${"Zk3v9QpLw2Xr8T"}@db.internal.corp/app`;

  it.runIf(RUN_GITLEAKS_TESTS)(
    "reports realistic secrets in sample env files",
    () => {
      sync(["--stack", "node"]);
      for (const path of [
        ".env.sample",
        ".env.example",
        "config/app.example",
      ]) {
        expect(
          scanContentFinds(path, `CLERK_SECRET_KEY=${REALISTIC_CLERK_KEY}\n`),
          path,
        ).toBe(true);
        expect(
          scanContentFinds(path, `DATABASE_URL=${REALISTIC_POSTGRES_URL}\n`),
          path,
        ).toBe(true);
        expect(
          scanContentFinds(path, `API_KEY=${HYPHENATED_KEY}\n`),
          path,
        ).toBe(true);
      }
    },
  );

  it.runIf(RUN_GITLEAKS_TESTS)(
    "keeps scanning sample files with rules the exemption does not name",
    () => {
      sync(["--stack", "node"]);
      const lookalikeToken = `AKIA${"FAKE"}${"ZKQPLWXRTNBC"}`;
      expect(
        scanContentFinds(
          ".env.sample",
          `AWS_ACCESS_KEY_ID=${lookalikeToken}\n`,
        ),
      ).toBe(true);
    },
  );

  it.runIf(RUN_GITLEAKS_TESTS)(
    "reports a real password behind a placeholder-looking user or host",
    () => {
      sync(["--stack", "node"]);
      const password = ["Zk3v9Qp", "Lw2Xr8T"].join("");
      for (const url of [
        `postgres://test:${password}@db.internal.corp/app`,
        `postgres://admin:${password}@test:5432/app`,
        `postgres://app:${password}@db.yourcompany.com/app`,
        `postgres://app:${password}@db.example.com/app`,
        `postgres://app:${password}-test@db.internal.corp/app`,
        `postgres://app:${password}@\${DB_HOST}:5432/app`,
        `postgres://<user>:${password}@prod.internal.corp/app`,
        `postgres://app:${password}\${SUFFIX}@prod.internal.corp/app`,
        `postgres://app:${password}<x9>@prod.internal.corp/app`,
        `postgres://app:\${DB_PASSWORD-${password}}@prod.internal.corp/app`,
        `postgres://user:password@localhost,postgres://app:${password}@prod.internal.corp/app`,
        `postgres://admin:${password}@prod.internal.corp/test`,
      ]) {
        expect(
          scanContentFinds(".env.sample", `DATABASE_URL=${url}\n`),
          url,
        ).toBe(true);
      }
    },
  );

  it.runIf(RUN_GITLEAKS_TESTS)(
    "does not report documented placeholders in sample env files",
    () => {
      sync(["--stack", "node"]);
      const placeholders = [
        "CLERK_SECRET_KEY=sk_" + "test_xxxxxxxxxxxxxxxxxxxxxxxx",
        "CLERK_SECRET_KEY=sk_" + "live_your_secret_key_goes_here",
        "CLERK_SECRET_KEY=sk_" + "test_changemechangemechangeme",
        "DATABASE_URL=postgres://<user>:<password>@localhost:5432/app",
        "DATABASE_URL=postgres://user:changeme@localhost:5432/app",
        "DATABASE_URL=postgres://test:test@localhost:5432/app",
        "DATABASE_URL=postgres://postgres:postgres@localhost:5432/app",
        "DATABASE_URL=postgres://user:password@localhost:5432/app",
        "DATABASE_URL=postgres://user:{{DB_PASSWORD}}@localhost:5432/app",
        "DATABASE_URL=postgresql://${DB_USER}:${DB_PASSWORD}@localhost/app",
      ];
      const cases = [
        ".env.sample",
        ".env.example",
        "config/app.example",
      ].flatMap((path) => placeholders.map((line) => ({ path, line })));
      for (const { path, line } of cases) {
        expect(scanContentFinds(path, `${line}\n`), `${path}: ${line}`).toBe(
          false,
        );
      }
    },
  );

  it.runIf(RUN_GITLEAKS_TESTS)(
    "exempts fixture directories only under a test root",
    () => {
      sync(["--stack", "node"]);
      const key = `export const key = "${REALISTIC_CLERK_KEY}";\n`;
      expect(scanContentFinds("fixtures/session.ts", key)).toBe(true);
      expect(scanContentFinds("src/fixtures/session.ts", key)).toBe(true);
      expect(scanContentFinds("test-fixtures/session.ts", key)).toBe(true);
      expect(scanContentFinds("__fixtures__/session.ts", key)).toBe(true);
      expect(scanContentFinds("tests/fixtures/session.ts", key)).toBe(false);
      expect(scanContentFinds("e2e/fixtures/session.ts", key)).toBe(false);
      expect(scanContentFinds("spec/fixtures/session.ts", key)).toBe(false);
      expect(scanContentFinds("packages/a/test/__fixtures__/s.ts", key)).toBe(
        false,
      );
      expect(scanContentFinds(".vitepress/tests/fixtures/s.ts", key)).toBe(
        false,
      );
    },
  );

  it.runIf(RUN_GITLEAKS_TESTS)(
    "still exempts what a repo-allowlists entry names",
    () => {
      sync(["--stack", "node"]);
      const entry = [
        "[[allowlists]]",
        'description = "One sample value"',
        'targetRules = ["clerk-secret-key", "stripe-access-token", "generic-api-key"]',
        'condition = "AND"',
        "paths = ['''(^|/)\\.env\\.sample$''']",
        `regexes = ['''${REALISTIC_CLERK_KEY}''']`,
        "",
      ].join("\n");
      put(".gitleaks.toml", withRepoAllowlists(read(".gitleaks.toml"), entry));
      const line = `CLERK_SECRET_KEY=${REALISTIC_CLERK_KEY}\n`;
      expect(scanContentFinds(".env.sample", line)).toBe(false);
      expect(scanContentFinds("src/session.ts", line)).toBe(true);
    },
  );

  it.runIf(RUN_GITLEAKS_TESTS)(
    "applies a rule-scoped entry only to its rule, path, and value",
    () => {
      sync(["--stack", "node"]);
      put(
        ".gitleaks.toml",
        withRepoAllowlists(read(".gitleaks.toml"), SCOPED_ALLOWLIST),
      );
      expect(scanFinds("src/mocks/session.ts")).toBe(false);
      expect(scanFinds("src/other.ts")).toBe(true);
      expect(scanFinds("src/mocks/session.ts", OTHER_FAKE_CLERK_KEY)).toBe(
        true,
      );
    },
  );

  it("rejects bare keys in repo-allowlists that would change the template's entry", () => {
    sync(["--stack", "node"]);
    const bare = withRepoAllowlists(
      read(".gitleaks.toml"),
      'commits = ["abc123"]\n',
    );
    put(".gitleaks.toml", bare);

    expect(sync(["--stack", "node"])).toBe(1);
    expect(errors.join("\n")).toContain(
      "must start with a `[[allowlists]]` line",
    );
    expect(read(".gitleaks.toml")).toBe(bare);
  });

  it("rejects an [allowlist] table inside repo-allowlists", () => {
    sync(["--stack", "node"]);
    put(
      ".gitleaks.toml",
      withRepoAllowlists(
        read(".gitleaks.toml"),
        '[[allowlists]]\ndescription = "x"\n[allowlist]\npaths = []\n',
      ),
    );
    expect(sync(["--stack", "node"])).toBe(1);
    expect(errors.join("\n")).toContain("must start with a");
  });

  it.each(["[[rules.allowlists]]", "[[rules]]", "[extend]", '["allowlist"]'])(
    "rejects a %s table after a valid entry",
    (header) => {
      sync(["--stack", "node"]);
      const config = withRepoAllowlists(
        read(".gitleaks.toml"),
        `[[allowlists]]\ndescription = "ok"\n${header}\nregexes = ['x']\n`,
      );
      put(".gitleaks.toml", config);
      expect(sync(["--stack", "node"])).toBe(1);
      expect(read(".gitleaks.toml")).toBe(config);
    },
  );

  it("accepts a header with a trailing comment and leading comments", () => {
    sync(["--stack", "node"]);
    put(
      ".gitleaks.toml",
      withRepoAllowlists(
        read(".gitleaks.toml"),
        '# reviewed\n[[allowlists]] # one entry\ncommits = ["abc123"]\n',
      ),
    );
    expect(sync(["--stack", "node", "--check"])).toBe(0);
  });

  it("keeps the default allowlisted paths and rules", () => {
    sync(["--stack", "node"]);
    const synced = read(".gitleaks.toml");
    for (const fragment of [
      "\\.env\\.(example|sample)",
      "\\.example$",
      "fixtures?|__fixtures__|test-fixtures?",
      'id = "clerk-secret-key"',
      'id = "postgres-connection-string-with-credentials"',
      "useDefault = true",
    ]) {
      expect(synced).toContain(fragment);
    }
  });

  it("keeps a rule-scoped entry unchanged and the result still loads", () => {
    sync(["--stack", "node"]);
    put(
      ".gitleaks.toml",
      withRepoAllowlists(read(".gitleaks.toml"), SCOPED_ALLOWLIST),
    );
    const before = read(".gitleaks.toml");

    expect(sync(["--stack", "node"])).toBe(0);
    expect(read(".gitleaks.toml")).toBe(before);
    expect(read(".gitleaks.toml")).toContain(SCOPED_ALLOWLIST);
    expect(sync(["--stack", "node", "--check"])).toBe(0);
    if (RUN_GITLEAKS_TESTS) {
      expect(loadsInGitleaks()).toBe(true);
    }
  });

  it.runIf(RUN_GITLEAKS_TESTS)(
    "loads the untouched template in gitleaks",
    () => {
      sync(["--stack", "node"]);
      expect(loadsInGitleaks()).toBe(true);
    },
  );

  it("fails with what to move where when the old section holds bare keys", () => {
    const old = oldSectionFile('commits = ["abc123"]\n');
    put(".gitleaks.toml", old);

    expect(sync(["--stack", "node"])).toBe(1);

    const printed = errors.join("\n");
    expect(printed).toContain('section "allowlist" is retired');
    expect(printed).toContain("repo-allowlists");
    expect(printed).toContain("[[allowlists]]");
    expect(read(".gitleaks.toml")).toBe(old);
    expect(existsSync(join(repository, ".husky/pre-commit"))).toBe(false);

    errors.length = 0;
    expect(sync(["--stack", "node", "--check"])).toBe(1);
    expect(errors.join("\n")).toContain('section "allowlist" is retired');
  });

  it("migrates a file by following the documented steps", () => {
    put(".gitleaks.toml", oldSectionFile('commits = ["abc123"]\n'));
    expect(sync(["--stack", "node"])).toBe(1);

    put(
      ".gitleaks.toml",
      [
        "[extend]",
        "useDefault = true",
        "# np-sync:begin repo-allowlists",
        "[[allowlists]]",
        'description = "moved"',
        'commits = ["abc123"]',
        "# np-sync:end repo-allowlists",
        "",
      ].join("\n"),
    );
    expect(sync(["--stack", "node"])).toBe(0);
    const synced = read(".gitleaks.toml");
    expect(synced).toContain('commits = ["abc123"]');
    expect(synced).not.toMatch(/^\[allowlist\]/m);
    expect(sync(["--stack", "node", "--check"])).toBe(0);
  });

  it("replaces an empty old section with the new one", () => {
    put(".gitleaks.toml", oldSectionFile(""));
    expect(sync(["--stack", "node"])).toBe(0);
    const synced = read(".gitleaks.toml");
    expect(synced).not.toContain("np-sync:begin allowlist\n");
    expect(synced).toContain("np-sync:begin repo-allowlists");
    expect(synced).not.toMatch(/^\[allowlist\]/m);
    expect(synced).toMatch(/^\[\[allowlists\]\]/m);
  });
});

describe("what it touches", () => {
  it("leaves files outside the manifest alone", () => {
    put("README.md", "# app\n");
    put(".husky/custom-hook", "echo hi\n");
    put(".github/workflows/ci.yml", "name: ci\n");
    sync(["--stack", "node"]);
    expect(read("README.md")).toBe("# app\n");
    expect(read(".husky/custom-hook")).toBe("echo hi\n");
    expect(read(".github/workflows/ci.yml")).toBe("name: ci\n");
    expect(listFiles(repository)).toEqual(
      [
        ...TEMPLATE_FILES,
        "package.json",
        "README.md",
        ".husky/custom-hook",
        ".github/workflows/ci.yml",
      ].sort(),
    );
  });

  it("only copies files that are listed in the manifest", () => {
    const shipped = listFiles(TEMPLATES_ROOT)
      .map((path) => path.split("/").slice(1).join("/"))
      .filter((path) => path !== "package-fields.json");
    for (const path of shipped) {
      expect(TEMPLATE_FILES as readonly string[], path).toContain(path);
    }
  });

  it("refuses to write through a symlink that leaves the repository", () => {
    const outside = join(sandbox, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(repository, ".husky"));

    expect(sync(["--stack", "node"])).toBe(1);

    expect(errors.join("\n")).toContain("resolves outside the repository");
    expect(listFiles(outside)).toEqual([]);
  });
});

describe("symlinks", () => {
  it("refuses a dangling symlink that points outside the repository", () => {
    const outside = join(sandbox, "outside");
    mkdirSync(outside);
    symlinkSync(join(outside, "nvmrc"), join(repository, ".nvmrc"));

    expect(sync(["--stack", "node"])).toBe(1);

    expect(errors.join("\n")).toContain("symbolic link");
    expect(listFiles(outside)).toEqual([]);
  });
});

describe("a dangling directory symlink", () => {
  it("is refused with a clear message", () => {
    symlinkSync(join(sandbox, "missing"), join(repository, ".husky"));
    expect(sync(["--stack", "node"])).toBe(1);
    expect(errors.join("\n")).toContain("broken symbolic link");
  });
});

describe("a symlinked package.json", () => {
  it("is refused", () => {
    const outside = join(sandbox, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "package.json"), PACKAGE_JSON);
    rmSync(join(repository, "package.json"));
    symlinkSync(
      join(outside, "package.json"),
      join(repository, "package.json"),
    );

    expect(sync(["--stack", "node"])).toBe(1);

    expect(errors.join("\n")).toContain("symbolic link");
    expect(readFileSync(join(outside, "package.json"), "utf8")).toBe(
      PACKAGE_JSON,
    );
  });
});

describe("describeDifference", () => {
  it("lists removed and added lines and skips unchanged ones", () => {
    expect(describeDifference("a\nb\nc", "a\nx\nc\nd")).toEqual([
      "- b",
      "+ x",
      "+ d",
    ]);
  });

  it("reports nothing for equal text", () => {
    expect(describeDifference("a\nb", "a\nb")).toEqual([]);
  });
});
