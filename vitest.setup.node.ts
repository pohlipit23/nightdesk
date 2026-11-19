import { assertFixtureMode, installFetchGuard } from "./shared/testing/guards";

assertFixtureMode(process.env.FIXTURE_MODE);
installFetchGuard();
