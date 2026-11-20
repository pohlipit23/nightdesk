// PostTaskExec hook. Appends one row to docs/kiro-log.md for a finished spec task, with the
// date, spec, task id and the typecheck and test result.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseInput, readStdin } from "./hook-io.mjs";

const LOG = "docs/kiro-log.md";

function pick(event, keys) {
  for (const key of keys) {
    const value = event[key] ?? event.task?.[key] ?? event.spec?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return "";
}

export function describeTask(event) {
  return {
    spec: pick(event, ["specName", "spec_name", "spec", "specId", "name"]) || "unknown spec",
    task: pick(event, ["taskId", "task_id", "id", "taskName", "title"]) || "unknown task",
  };
}

/** Table cells must stay on one line and cannot contain a bare pipe or a dash used as a stop. */
export function cell(text) {
  return String(text).replace(/\s+/g, " ").replace(/\|/g, "/").replace(/[\u2013\u2014]/g, "-").trim();
}

export function formatRow({ date, spec, task, result }) {
  return `| ${date} | spec | ${cell(spec)} | ${cell(`Finished task ${task}. ${result}`)} | ${cell("Not recorded by the hook. Add it by hand if Kiro got something wrong.")} |`;
}

function run(args) {
  const r = spawnSync(["npm", ...args].join(" "), { encoding: "utf8", shell: true });
  return { ok: (r.status ?? 1) === 0, output: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

export function summarise(typecheck, tests) {
  const passed = /Tests\s+(?:\d+ failed \| )?(\d+) passed/.exec(tests.output)?.[1];
  const testText = tests.ok ? `tests pass${passed ? ` (${passed})` : ""}` : "tests FAIL";
  return `Typecheck ${typecheck.ok ? "clean" : "FAIL"}, ${testText}.`;
}

export function appendRow(row, path = LOG) {
  const existing = readFileSync(path, "utf8");
  appendFileSync(path, `${existing.endsWith("\n") ? "" : "\n"}${row}\n`);
}

export function main(event, runner = run, today = () => new Date().toISOString().slice(0, 10)) {
  const { spec, task } = describeTask(event);
  const result = summarise(runner(["run", "typecheck"]), runner(["test"]));
  appendRow(formatRow({ date: today(), spec, task, result }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(parseInput(readStdin()));
}
