#!/usr/bin/env node
import { runAuditGate } from "./audit-gate/run.ts";

process.exitCode = await runAuditGate(process.argv.slice(2));
