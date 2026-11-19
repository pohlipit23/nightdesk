import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((n) => n.startsWith("@ui-sdk/"));
if (deps.length === 0) {
  console.log("No @ui-sdk/* dependencies. Nothing to bump.");
  process.exit(0);
}

const run = (args) => execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", args, { encoding: "utf8", shell: process.platform === "win32" });

const targets = deps.map((name) => {
  const tags = JSON.parse(run(["view", name, "dist-tags", "--json"]));
  if (tags.beta) return `${name}@${tags.beta}`;
  const all = JSON.parse(run(["view", name, "versions", "--json"]));
  const pre = all.filter((v) => v.includes("-"));
  return `${name}@${(pre.length ? pre : all).at(-1)}`;
});

run(["install", "--save-exact", ...targets]);
const changed = execFileSync("git", ["status", "--porcelain", "package-lock.json"], { encoding: "utf8" }).trim() !== "";
const version = targets.map((t) => t.slice(t.lastIndexOf("@") + 1))[0];
console.log(changed ? `Bumped: ${targets.join(", ")}` : "Already up to date.");
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nversion=${version}\n`);
}
