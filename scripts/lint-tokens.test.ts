import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const CLI = join(process.cwd(), "scripts", "lint-tokens.mjs");
const dirs: string[] = [];

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "nd-lint-"));
  dirs.push(root);
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function run(root: string) {
  const result = spawnSync(process.execPath, [CLI, "--root", root], { encoding: "utf8" });
  return { code: result.status, stderr: result.stderr, stdout: result.stdout };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("lint-tokens CLI", () => {
  it("exits 0 and prints nothing for a clean tree", () => {
    const root = tree({
      "src/components/button.css": "a { color: var(--nd-bone); }\n",
      "src/theme/tokens.css": ":root { --nd-neon: red; --nd-blood-wet: #d91822; }\n",
      "src/theme/tokens.ts": "export const x = '--nd-blood-wet';\n",
    });
    const result = run(root);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
  });

  it("prints path:line: message and exits 1 with one violation per rule", () => {
    const root = tree({
      "src/components/a.css": "a {\n  color: #fff;\n}\n",
      "src/features/b.tsx": 'import { Button } from "@ui-sdk/react/button";\n',
      "src/features/c.css": ".x { color: var(--nd-neon); }\n",
      "src/features/d.css": ".x { color: var(--nd-blood-wet); }\n",
    });
    const result = run(root);
    expect(result.code).toBe(1);
    const lines = result.stderr.trim().split("\n");
    expect(lines).toHaveLength(4);
    for (const line of lines) expect(line).toMatch(/^src\/[\w/.-]+:\d+: .+/);
    expect(lines).toContainEqual(expect.stringMatching(/^src\/components\/a\.css:2: raw colour #fff/));
    expect(lines).toContainEqual(expect.stringMatching(/^src\/features\/b\.tsx:1: UI SDK imports/));
    expect(lines).toContainEqual(expect.stringMatching(/^src\/features\/c\.css:1: --nd-neon/));
    expect(lines).toContainEqual(expect.stringMatching(/^src\/features\/d\.css:1: --nd-blood-wet/));
  });

  it("reports the rest of src/theme but skips tests and fixtures", () => {
    const root = tree({
      "src/theme/global.css": ".x { color: var(--nd-neon); }\n",
      "src/theme/theme.test.ts": 'const a = "--nd-neon";\n',
      "src/theme/fixtures/bad.ts": 'const a = "--nd-neon";\n',
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.stderr.trim().split("\n")).toHaveLength(1);
    expect(result.stderr).toContain("src/theme/global.css:1:");
  });
});
