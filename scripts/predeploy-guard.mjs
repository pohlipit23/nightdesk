// Runs before `npm run deploy`. Refuses to deploy a build made for e2e (fixture mode on),
// which a local `npm run e2e` leaves behind in dist/.
import { existsSync, readFileSync } from "node:fs";

const BUILT_CONFIG = "dist/nightdesk/wrangler.json";

if (!existsSync(BUILT_CONFIG)) {
  console.error(`${BUILT_CONFIG} not found. Run npm run build first.`);
  process.exit(1);
}
const vars = JSON.parse(readFileSync(BUILT_CONFIG, "utf8")).vars ?? {};
if (vars.FIXTURE_MODE === "true") {
  console.error("The build in dist/ has FIXTURE_MODE=true (an e2e build). Run npm run build, then deploy.");
  process.exit(1);
}
console.log("predeploy guard: fixture mode is off in the build.");
