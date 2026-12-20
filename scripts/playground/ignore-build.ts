// Netlify ignore command for the nuxt-ui playground site. Exit 0 cancels the
// build, any other code runs it. Usage: node scripts/playground/ignore-build.ts
import { execFileSync } from "node:child_process";
import { listWorkspacePackages } from "../release/workspace.ts";
import { decideBuild, watchedDirectories } from "./build-decision.ts";

const PLAYGROUND_PACKAGE = "@neon-pixels/nuxt-ui";
const SKIP_BUILD = 0;
const RUN_BUILD = 1;

function readChangedFiles(from: string, to: string): string[] {
  return execFileSync("git", ["diff", "--name-only", from, to], {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  })
    .split("\n")
    .filter((line) => line.length > 0);
}

const watched = [
  ...watchedDirectories(
    listWorkspacePackages(process.cwd()),
    PLAYGROUND_PACKAGE,
  ),
  "scripts/playground",
];

const decision = decideBuild(
  {
    pullRequest: process.env.PULL_REQUEST === "true",
    cachedCommit: process.env.CACHED_COMMIT_REF,
    commit: process.env.COMMIT_REF,
  },
  watched,
  readChangedFiles,
);

console.log(
  `${decision.build ? "Building" : "Skipping"} the playground: ${decision.reason}`,
);
process.exit(decision.build ? RUN_BUILD : SKIP_BUILD);
