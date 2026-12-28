import { spawn, type ChildProcess } from "node:child_process";

export interface AuditProcessResult {
  stdout: string;
  stderr: string;
  error?: Error | undefined;
  /** Set when running the command again would fail the same way. */
  permanent?: boolean;
}

export interface ProcessLimits {
  timeoutMilliseconds: number;
  maxOutputBytes: number;
}

// Windows has no process groups; there only the command itself is killed.
const USES_PROCESS_GROUP = process.platform !== "win32";
const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
// The command is missing or may not be executed.
const PERMANENT_SPAWN_ERRORS: ReadonlySet<string> = new Set([
  "ENOENT",
  "EACCES",
]);

// The command leads its own process group, so this also reaches whatever it
// spawned (pnpm can re-run itself as a child process).
function killProcessTree(child: ChildProcess): void {
  if (!USES_PROCESS_GROUP || child.pid === undefined) {
    child.kill("SIGKILL");
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // The whole group has already exited.
  }
}

// A separate process group no longer receives Ctrl-C or a cancelled job's
// signal, so pass it on before dying from it.
function killOnParentSignal(child: ChildProcess): () => void {
  const stopForwarding = () => {
    for (const signal of FORWARDED_SIGNALS) {
      process.removeListener(signal, forward);
    }
  };
  const forward = (signal: NodeJS.Signals) => {
    stopForwarding();
    killProcessTree(child);
    process.kill(process.pid, signal);
  };
  for (const signal of FORWARDED_SIGNALS) {
    process.on(signal, forward);
  }
  return stopForwarding;
}

// A spawn that runs out of file descriptors returns a child without pipes.
// Closing them means a process that left the group cannot keep the gate waiting.
function terminate(child: ChildProcess): void {
  killProcessTree(child);
  child.stdout?.destroy();
  child.stderr?.destroy();
}

// Buffers both streams, counting them against one shared size limit.
function collectOutput(
  child: ChildProcess,
  maxOutputBytes: number,
  onOverflow: () => void,
): () => { stdout: string; stderr: string } {
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  let outputBytes = 0;
  const collect = (chunks: Buffer[]) => (chunk: Buffer) => {
    outputBytes += chunk.length;
    if (outputBytes > maxOutputBytes) {
      onOverflow();
      return;
    }
    chunks.push(chunk);
  };

  child.stdout?.on("data", collect(stdout));
  child.stderr?.on("data", collect(stderr));
  return () => ({
    stdout: Buffer.concat(stdout).toString("utf-8"),
    stderr: Buffer.concat(stderr).toString("utf-8"),
  });
}

/**
 * Runs a command to completion and returns its output, whatever its exit code.
 * A command over either limit is killed and reported in `error`.
 */
export function runProcess(
  command: string,
  args: string[],
  { timeoutMilliseconds, maxOutputBytes }: ProcessLimits,
): Promise<AuditProcessResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      detached: USES_PROCESS_GROUP,
    });
    const stopForwarding = killOnParentSignal(child);
    let failure: Pick<AuditProcessResult, "error" | "permanent"> = {};
    const abort = (reason: string, permanent: boolean) => {
      failure = { error: new Error(reason), permanent };
      terminate(child);
    };
    const timer = setTimeout(
      () =>
        abort(`timed out after ${timeoutMilliseconds / 1000} seconds`, false),
      timeoutMilliseconds,
    );
    const readOutput = collectOutput(child, maxOutputBytes, () =>
      abort(`printed more than ${maxOutputBytes} bytes`, true),
    );
    const finish = () => {
      clearTimeout(timer);
      stopForwarding();
      resolve({ ...readOutput(), ...failure });
    };

    // A command that never started may not emit `close`.
    child.on("error", (error: NodeJS.ErrnoException) => {
      failure = {
        error,
        permanent: PERMANENT_SPAWN_ERRORS.has(error.code ?? ""),
      };
      finish();
    });
    child.on("close", finish);
  });
}
