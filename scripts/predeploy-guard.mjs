// Runs before `npm run deploy`. Refuses to deploy:
//  - a build made for e2e (fixture mode on), which a local `npm run e2e` leaves behind in dist/;
//  - a build whose PAYMENT_PROVIDER is not one of the three the Worker knows (it would read as `none`);
//  - a live payment key (the shapes of Stripe's live secret and restricted keys) in the built config or in the
//    environment the deploy runs in. Night Desk takes Stripe test mode only.
// Problems name the setting, never its value.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BUILT_CONFIG = "dist/nightdesk/wrangler.json";
const DEPLOY_REDIRECT = ".wrangler/deploy/config.json";

/**
 * The config `wrangler deploy` will use. The Cloudflare Vite plugin writes `.wrangler/deploy/config.json`, and Wrangler
 * follows its `configPath`, so that is the build to check; without it (or with one that cannot be read) it is dist/.
 * @param {string | undefined} redirectText the redirect file's text, when there is one
 * @param {string} redirectDir the directory that file sits in
 */
export function builtConfigPath(redirectText, redirectDir) {
  try {
    const configPath = redirectText === undefined ? undefined : JSON.parse(redirectText).configPath;
    if (typeof configPath === "string" && configPath !== "") return resolve(redirectDir, configPath);
  } catch {
    // An unreadable redirect is checked as the default build.
  }
  return resolve(BUILT_CONFIG);
}
export const PAYMENT_PROVIDERS = ["none", "test-balance", "stripe-test"];
const LIVE_KEY = /\b(?:sk|rk)_live_[A-Za-z0-9]/;

/**
 * @param {Record<string, unknown>} vars the built config's `vars`
 * @param {Record<string, string | undefined>} env the environment the deploy runs in
 * @param {string} [configText] the whole built config, scanned for live-key shapes anywhere in it
 * @returns {string[]} one message per problem; empty when the build may be deployed
 */
export function findProblems(vars, env, configText = "") {
  const problems = [];
  if (vars.FIXTURE_MODE === "true") {
    problems.push("The build in dist/ has FIXTURE_MODE=true (an e2e build). Run npm run build, then deploy.");
  }
  const provider = vars.PAYMENT_PROVIDER;
  if (provider !== undefined && provider !== "" && !PAYMENT_PROVIDERS.includes(String(provider))) {
    problems.push(`PAYMENT_PROVIDER in the build is not one of ${PAYMENT_PROVIDERS.join(", ")}.`);
  }
  if (LIVE_KEY.test(configText)) problems.push("The built config contains a live payment key. Night Desk takes Stripe test keys only.");
  for (const [name, value] of Object.entries(env)) {
    if (typeof value === "string" && LIVE_KEY.test(value)) {
      problems.push(`The environment variable ${name} holds a live payment key. Night Desk takes Stripe test keys only.`);
    }
  }
  const envProvider = env.PAYMENT_PROVIDER;
  if (envProvider !== undefined && envProvider !== "" && !PAYMENT_PROVIDERS.includes(envProvider)) {
    problems.push(`The environment variable PAYMENT_PROVIDER is not one of ${PAYMENT_PROVIDERS.join(", ")}.`);
  }
  return problems;
}

export function main() {
  const redirect = resolve(DEPLOY_REDIRECT);
  const built = builtConfigPath(existsSync(redirect) ? readFileSync(redirect, "utf8") : undefined, dirname(redirect));
  if (!existsSync(built)) {
    console.error(`${BUILT_CONFIG} not found. Run npm run build first.`);
    process.exit(1);
  }
  const text = readFileSync(built, "utf8");
  const problems = findProblems(JSON.parse(text).vars ?? {}, process.env, text);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log("predeploy guard: fixture mode is off, the payment provider is known and no live payment key is present.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
