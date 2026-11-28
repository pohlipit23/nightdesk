import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appendRow, cell, describeTask, formatRow, repoRelative, summarise } from "./kiro-log.mjs";

describe("kiro log", () => {
  it("reads spec and task from several event shapes", () => {
    expect(describeTask({ specName: "partner-proxy", taskId: "7.2" })).toEqual({ spec: "partner-proxy", task: "7.2" });
    expect(describeTask({ spec: { name: "foundation" }, task: { id: 3 } })).toEqual({ spec: "foundation", task: "3" });
    expect(describeTask({})).toEqual({ spec: "unknown spec", task: "task (the hook event named none)" });
  });
  it("logs a spec name and a repo-relative path, never a local directory", () => {
    const event = { name: "C:\\Users\\someone\\Sites\\nightdesk\\.kiro\\specs\\payment\\tasks.md" };
    expect(describeTask(event).spec).toBe("payment");
    expect(repoRelative("C:\\Users\\someone\\Sites\\nightdesk\\docs\\kiro-log.md")).toBe("docs/kiro-log.md");
    expect(repoRelative("/home/runner/work/nightdesk/src/app/main.tsx")).toBe("src/app/main.tsx");
    expect(repoRelative("docs/kiro-log.md")).toBe("docs/kiro-log.md");
    expect(JSON.stringify(describeTask(event))).not.toMatch(/Users|someone/);
  });

  it("keeps a cell on one line with no pipes or long dashes", () => {
    expect(cell("a | b\nc \u2014 d")).toBe("a / b c - d");
  });

  it("formats a six-column row with the spec session type", () => {
    const row = formatRow({ date: "2026-11-20", spec: "partner-proxy", task: "1.1", result: "Typecheck clean, tests pass (5)." });
    expect(row.split(" | ")).toHaveLength(5);
    expect(row.startsWith("| 2026-11-20 | spec | partner-proxy |")).toBe(true);
    expect(row).toContain("task 1.1");
  });

  it("summarises typecheck and test results", () => {
    const passOutput = " Tests  365 passed (365)";
    expect(summarise({ ok: true, output: "" }, { ok: true, output: passOutput })).toBe("Typecheck clean, tests pass (365).");
    expect(summarise({ ok: false, output: "" }, { ok: false, output: "" })).toBe("Typecheck FAIL, tests FAIL.");
  });

  it("appends a row on its own line, even when the file lacks a final newline", () => {
    const file = join(mkdtempSync(join(tmpdir(), "kiro-log-")), "log.md");
    writeFileSync(file, "| head |");
    appendRow("| row 1 |", file);
    appendRow("| row 2 |", file);
    expect(readFileSync(file, "utf8")).toBe("| head |\n| row 1 |\n| row 2 |\n");
  });
});
