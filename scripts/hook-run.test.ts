import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const run = (...args: string[]) =>
  spawnSync(process.execPath, ["scripts/hook-run.mjs", ...args], { encoding: "utf8" });

describe("hook-run", () => {
  it("exits 0 when the command succeeds", () => {
    expect(run("node", "-e", "0").status).toBe(0);
  });

  it("exits 2 and passes the command output to stderr when it fails", () => {
    const result = run("node", "-e", "console.error('lint-says-no');process.exit(1)");
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("lint-says-no");
  });

  it("exits 2 without a command", () => {
    expect(run().status).toBe(2);
  });
});
