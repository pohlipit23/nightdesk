// Runs a command for a hook and turns any failure into exit code 2, because Kiro only feeds
// stderr back to the agent for exit 2. Usage: node scripts/hook-run.mjs npm run lint:tokens
import { spawnSync } from "node:child_process";

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("hook-run: no command given.");
  process.exit(2);
}
const result = spawnSync([command, ...args].join(" "), { encoding: "utf8", shell: true });
if ((result.status ?? 1) !== 0) {
  console.error(`${result.stdout ?? ""}${result.stderr ?? ""}`.trim() || `hook-run: ${command} failed.`);
  process.exit(2);
}
