#!/usr/bin/env node
import {
  runScriptsVersionCheck,
  systemEnvironment,
} from "./scripts-version/run.ts";

// package.json sits one level above both src/ and dist/.
process.exitCode = runScriptsVersionCheck(
  systemEnvironment(new URL("../package.json", import.meta.url)),
);
