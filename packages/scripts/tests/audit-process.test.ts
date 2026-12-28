import { describe, expect, it, vi } from "vitest";
import { runProcess } from "../src/audit-gate/process.ts";

const LIMITS = { timeoutMilliseconds: 10_000, maxOutputBytes: 1024 };

const runScript = (script: string, limits = LIMITS) =>
  runProcess(process.execPath, ["-e", script], limits);

function isRunning(processId: number): boolean {
  try {
    process.kill(processId, 0);
    return true;
  } catch {
    return false;
  }
}

// Starts a child of its own, prints the child's id, then hangs.
const HANGING_TREE = `
  const { spawn } = require("node:child_process");
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: "inherit",
  });
  process.stdout.write(String(child.pid));
  setInterval(() => {}, 1000);
`;

describe("runProcess", () => {
  it("returns both streams whatever the exit code", async () => {
    const result = await runScript(
      'process.stdout.write("out"); process.stderr.write("err"); process.exit(1)',
    );
    expect(result).toEqual({ stdout: "out", stderr: "err", error: undefined });
  });

  it("reports a command that does not exist", async () => {
    const result = await runProcess("np-no-such-command", [], LIMITS);
    expect(result.error?.message).toContain("ENOENT");
  });

  it.skipIf(process.platform === "win32")(
    "kills a timed-out command and its child processes",
    async () => {
      const result = await runScript(HANGING_TREE, {
        ...LIMITS,
        timeoutMilliseconds: 2_000,
      });
      expect(result.error?.message).toBe("timed out after 2 seconds");
      const childId = Number(result.stdout);
      expect(childId).toBeGreaterThan(0);
      await vi.waitFor(() => expect(isRunning(childId)).toBe(false));
    },
  );

  it("kills a command that prints more than the limit", async () => {
    const result = await runScript(
      'process.stdout.write("x".repeat(4096)); setInterval(() => {}, 1000)',
    );
    expect(result.error?.message).toBe("printed more than 1024 bytes");
  });

  it.skipIf(process.platform === "win32")(
    "kills the command and re-raises a signal sent to the gate",
    async () => {
      const realKill = process.kill.bind(process);
      const raised: unknown[] = [];
      const kill = vi
        .spyOn(process, "kill")
        .mockImplementation((id, signal) => {
          if (id !== process.pid) {
            return realKill(id, signal);
          }
          raised.push(signal);
          return true;
        });
      const running = runScript("setInterval(() => {}, 1000)");
      process.emit("SIGHUP", "SIGHUP");
      const result = await running;
      kill.mockRestore();
      expect(raised).toEqual(["SIGHUP"]);
      // Ended by the kill, not by the time limit.
      expect(result.error).toBeUndefined();
    },
  );

  it("removes its signal listeners when the command ends", async () => {
    const before = process.listenerCount("SIGINT");
    await runScript("");
    expect(process.listenerCount("SIGINT")).toBe(before);
  });
});
