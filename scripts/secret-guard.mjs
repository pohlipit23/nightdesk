// PreToolUse hook. Reads the pending tool call from stdin and exits 2 (blocks) when it would
// write a key-shaped string, or touch one of the externally supplied token paths.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseInput, readStdin, toolInputOf, toolNameOf } from "./hook-io.mjs";

const TOKEN_PATHS = [
  /(^|\/)src\/theme\/tokens\.css$/,
  /(^|\/)src\/theme\/tokens\.ts$/,
  /(^|\/)src\/theme\/fonts\.css$/,
  /(^|\/)src\/theme\/fonts(\/|$)/,
];

const GUARDED_PATHS = [
  /(^|\/)src\//,
  /(^|\/)worker\//,
  /(^|\/)shared\//,
  /(^|\/)fixtures\//,
  /(^|\/)docs\//,
  /(^|\/)\.kiro\//,
  /(^|\/)wrangler\.[^/]+$/,
  /(^|\/)package\.json$/,
  /(^|\/)\.github\//,
];

// Cloudflare publishes these Turnstile keys for tests. They are not secrets.
const PUBLISHED_TEST_KEY = /^[123]x0{10,}[A-Za-z0-9]*$/;

const SECRET_SHAPES = [
  ["a private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a bearer token", /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/],
  ["a cloud access key id", /\bAKIA[0-9A-Z]{16}\b/],
  ["a live payment key", /\b(?:sk|rk)_live_[A-Za-z0-9]{10,}/],
  ["an API token", /\bsk-[A-Za-z0-9_-]{24,}/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ["a JSON web token", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
];

const ASSIGNMENT = /\b([A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD))\s*[=:]\s*["']?([^\s"'`,;]+)/g;
const WRITE_VERBS =
  /(\bSet-Content\b|\bAdd-Content\b|\bOut-File\b|\bNew-Item\b|\bRemove-Item\b|\bMove-Item\b|\bCopy-Item\b|\bRename-Item\b|\bClear-Content\b|\bgit\s+(checkout|restore|reset|rm|mv)\b|(^|\s)(rm|del|mv|cp|move|copy|ren)\s|>)/i;

export function normalisePath(path) {
  return String(path).replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isTokenPath(path) {
  const p = normalisePath(path);
  return TOKEN_PATHS.some((re) => re.test(p));
}

export function isGuardedPath(path) {
  const p = normalisePath(path);
  return GUARDED_PATHS.some((re) => re.test(p));
}

function looksLikeSecretValue(value) {
  if (value.length < 20) return false;
  if (value.startsWith("$") || value.startsWith("<") || value.startsWith("{")) return false;
  if (PUBLISHED_TEST_KEY.test(value)) return false;
  if (/^(test|example|placeholder|changeme|your|dummy|fake|unit-test|xxx)/i.test(value)) return false;
  if (!/[0-9]/.test(value) || !/[A-Za-z]/.test(value)) return false;
  return /^[A-Za-z0-9_\-+/=.]+$/.test(value);
}

/** Returns a list of reasons the text must not be written. Never includes the matched value. */
export function findSecrets(text, extraHosts = []) {
  const reasons = [];
  for (const [label, re] of SECRET_SHAPES) {
    if (re.test(text)) reasons.push(`contains ${label}`);
  }
  for (const m of text.matchAll(ASSIGNMENT)) {
    if (looksLikeSecretValue(m[2])) reasons.push(`assigns a key-shaped value to ${m[1]}`);
  }
  const lower = text.toLowerCase();
  for (const host of extraHosts) {
    if (host && lower.includes(host.toLowerCase())) reasons.push("names a host on the deny list");
  }
  return reasons;
}

function textsOf(input) {
  return ["text", "content", "newStr", "new_str", "newText", "file_text", "command"]
    .map((k) => input[k])
    .filter((v) => typeof v === "string");
}

function pathsOf(input) {
  return ["path", "file_path", "filePath", "target"].map((k) => input[k]).filter((v) => typeof v === "string");
}

const TOKEN_MESSAGE =
  "Blocked: src/theme/tokens.css, tokens.ts, fonts.css and fonts/ are supplied externally and read-only. " +
  "File a request in docs/handoff/token-requests.md instead.";

/** Returns null when the call is allowed, or a message when it must be blocked. */
export function evaluate(event, extraHosts = []) {
  const name = toolNameOf(event);
  const input = toolInputOf(event);

  if (/pwsh|shell|bash|command/i.test(name)) {
    const command = typeof input.command === "string" ? input.command : "";
    const normalised = command.replace(/\\/g, "/");
    const touchesToken = /src\/theme\/(tokens\.(css|ts)|fonts\.css|fonts\b)/.test(normalised);
    if (touchesToken && WRITE_VERBS.test(command)) return TOKEN_MESSAGE;
    const reasons = findSecrets(command, extraHosts);
    return reasons.length ? `Blocked: this command ${reasons[0]}. Keep secrets in .dev.vars or Worker secrets.` : null;
  }

  const paths = pathsOf(input);
  if (paths.some(isTokenPath)) return TOKEN_MESSAGE;
  if (paths.length && !paths.some(isGuardedPath)) return null;
  for (const text of textsOf(input)) {
    const reasons = findSecrets(text, extraHosts);
    if (reasons.length) {
      return `Blocked: the write ${reasons[0]}. This repo is public. Keep secrets in .dev.vars or Worker secrets and use placeholders.`;
    }
  }
  return null;
}

export function main() {
  const hosts = (process.env.ND_DENY_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const message = evaluate(parseInput(readStdin()), hosts);
  if (message) {
    console.error(message);
    process.exit(2);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
