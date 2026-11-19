import { env } from "cloudflare:workers";
import { assertFixtureMode, installFetchGuard } from "../shared/testing/guards";

assertFixtureMode(env.FIXTURE_MODE);
installFetchGuard();
