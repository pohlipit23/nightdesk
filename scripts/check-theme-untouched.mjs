import { execFileSync } from "node:child_process";

// Fails when a change touches src/theme/. Those files are built outside Kiro.
// An owner-authored change sets THEME_CHANGE_APPROVED=true (CI maps it from the "external-theme" PR label).
const base = process.argv[2] ?? (process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : "");
if (!base) {
  console.log("No base ref (not a pull request). Theme guard skipped.");
  process.exit(0);
}

const out = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`, "--", "src/theme/"], { encoding: "utf8" }).trim();
if (!out) {
  console.log("src/theme/ untouched.");
  process.exit(0);
}
console.log(`Changed under src/theme/:\n${out}`);
if (process.env.THEME_CHANGE_APPROVED === "true") {
  console.log("Approved as external work.");
  process.exit(0);
}
console.error("src/theme/ is built outside Kiro. Add the 'external-theme' label if this change is the owner's.");
process.exit(1);
