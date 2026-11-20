import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { evaluate, findSecrets, isTokenPath } from "./secret-guard.mjs";

// Built at run time so this file never contains a key-shaped literal.
const bearer = `Bearer ${"a1B2".repeat(8)}`;
const pem = `-----BEGIN ${"RSA "}PRIVATE KEY-----`;
const write = (path: string, text: string) => ({ tool_name: "fs_write", tool_input: { path, text } });

describe("secret guard", () => {
  it("allows ordinary text", () => {
    expect(evaluate(write("src/app/a.ts", "export const a = 1;"))).toBeNull();
  });

  it("blocks a bearer token and a private key block", () => {
    expect(evaluate(write("docs/x.md", `curl -H "Authorization: ${bearer}"`))).toMatch(/Blocked/);
    expect(evaluate(write("worker/a.ts", pem))).toMatch(/Blocked/);
  });

  it("blocks a key-shaped value assigned to a secret name, but not placeholders or published test keys", () => {
    const real = `PARTNER_API_KEY=${"k9Zx".repeat(8)}`;
    expect(evaluate(write(".kiro/steering/x.md", real))).toMatch(/PARTNER_API_KEY/);
    expect(findSecrets("PARTNER_API_KEY=${PARTNER_API_KEY}")).toEqual([]);
    expect(findSecrets("TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA")).toEqual([]);
    expect(findSecrets("SESSION_SECRET=test-session-secret-0123456789abcdef")).toEqual([]);
  });

  it("never echoes the matched value", () => {
    const message = evaluate(write("docs/x.md", `PARTNER_API_KEY=${"k9Zx".repeat(8)}`)) ?? "";
    expect(message).not.toContain("k9Zx");
  });

  it("blocks hosts from the deny list, case-insensitively", () => {
    expect(evaluate(write("docs/x.md", "see Internal.Example.Test"), ["internal.example.test"])).toMatch(/deny list/);
  });

  it("does not scan paths outside the guarded set", () => {
    expect(evaluate(write("node_modules/x/a.js", bearer))).toBeNull();
  });

  it("blocks writes to the four token paths, including Windows separators", () => {
    for (const path of ["src/theme/tokens.css", "src\\theme\\tokens.ts", "./src/theme/fonts.css", "src/theme/fonts/a.woff2"]) {
      expect(isTokenPath(path)).toBe(true);
      expect(evaluate(write(path, "x"))).toMatch(/token-requests\.md/);
    }
    expect(isTokenPath("src/theme/motion.css")).toBe(false);
  });

  it("blocks shell writes to a token path but allows reads", () => {
    const shell = (command: string) => ({ tool_name: "execute_pwsh", tool_input: { command } });
    expect(evaluate(shell("Set-Content src/theme/tokens.css 'x'"))).toMatch(/token-requests\.md/);
    expect(evaluate(shell("git checkout src/theme/tokens.ts"))).toMatch(/token-requests\.md/);
    expect(evaluate(shell("Get-Content src/theme/tokens.css"))).toBeNull();
  });

  it("exits 2 with a message on stderr when run as a hook", () => {
    const run = (event: unknown) =>
      spawnSync(process.execPath, ["scripts/secret-guard.mjs"], { input: JSON.stringify(event), encoding: "utf8" });
    const blocked = run(write("src/theme/tokens.css", "x"));
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toMatch(/token-requests/);
    expect(run(write("src/a.ts", "ok")).status).toBe(0);
    expect(run("not json").status).toBe(0);
  });
});
