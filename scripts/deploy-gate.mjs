// PreToolUse hook for shell tools. When the pending command deploys, run typecheck and the
// full test suite first and exit 2 (block) if either fails. Other commands pass untouched.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseInput, readStdin, toolInputOf } from "./hook-io.mjs";

const DEPLOY = /^(?:npx\s+)?(?:wrangler\s+deploy\b|npm\s+run\s+deploy\b)/i;

/** True when any command in a chained line starts a deploy. Mentions inside strings do not count. */
export function isDeployCommand(command) {
  return String(command)
    .split(/&&|\|\||[;|&\n]/)
    .some((segment) => DEPLOY.test(segment.trim()));
}

export const GATE_STEPS = [
  ["typecheck", "npm", ["run", "typecheck"]],
  ["tests", "npm", ["test"]],
];

function defaultRun(command, args) {
  const result = spawnSync([command, ...args].join(" "), { encoding: "utf8", shell: true });
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/** Returns null when the deploy may go ahead, or a message for the agent when it is blocked. */
export function gate(event, run = defaultRun) {
  const command = toolInputOf(event).command;
  if (typeof command !== "string" || !isDeployCommand(command)) return null;
  for (const [label, bin, args] of GATE_STEPS) {
    const { status, output } = run(bin, args);
    if (status !== 0) {
      const tail = output.trim().split(/\r?\n/).slice(-25).join("\n");
      return `Deploy blocked: ${label} failed. Fix it and try again.\n${tail}`;
    }
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const message = gate(parseInput(readStdin()));
  if (message) {
    console.error(message);
    process.exit(2);
  }
}
