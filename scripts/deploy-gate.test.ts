import { describe, expect, it, vi } from "vitest";
import { gate, isDeployCommand } from "./deploy-gate.mjs";

const shell = (command: string) => ({ tool_name: "execute_pwsh", tool_input: { command } });
const ok = { status: 0, output: "" };

describe("deploy gate", () => {
  it("recognises deploy commands, also inside a chain", () => {
    expect(isDeployCommand("npm run deploy")).toBe(true);
    expect(isDeployCommand("npx wrangler deploy --env x")).toBe(true);
    expect(isDeployCommand("npm run build; npm run deploy")).toBe(true);
    expect(isDeployCommand("npm run build && wrangler deploy")).toBe(true);
  });

  it("ignores commands that only mention deploying", () => {
    expect(isDeployCommand("npm test")).toBe(false);
    expect(isDeployCommand('git commit -m "fix npm run deploy"')).toBe(false);
    expect(isDeployCommand("Select-String 'wrangler deploy' README.md")).toBe(false);
  });

  it("runs nothing for other commands", () => {
    const run = vi.fn(() => ok);
    expect(gate(shell("npm test"), run)).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it("lets a deploy through when typecheck and tests pass", () => {
    const run = vi.fn(() => ok);
    expect(gate(shell("npm run deploy"), run)).toBeNull();
    expect(run.mock.calls.map((c) => c.slice(1))).toEqual([[["run", "typecheck"]], [["test"]]]);
  });

  it("blocks when typecheck fails and skips the tests", () => {
    const run = vi.fn(() => ({ status: 2, output: "error TS1: bad" }));
    const message = gate(shell("npm run deploy"), run);
    expect(message).toMatch(/typecheck failed/);
    expect(message).toMatch(/error TS1/);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("blocks when the tests fail", () => {
    const run = vi.fn().mockReturnValueOnce(ok).mockReturnValueOnce({ status: 1, output: "1 failed" });
    expect(gate(shell("wrangler deploy"), run)).toMatch(/tests failed/);
  });

  it("allows events with no command", () => {
    expect(gate({}, vi.fn())).toBeNull();
  });
});
