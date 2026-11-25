import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { builtConfigPath, findProblems } from "./predeploy-guard.mjs";

// Shapes are built at run time so no key-shaped literal sits in the source.
const liveKey = (prefix: "sk" | "rk") => `${prefix}_` + "live_" + "a1B2c3D4e5F6g7H8i9J0";
const testKey = "sk_" + "test_" + "a1B2c3D4e5F6g7H8i9J0";

describe("predeploy guard", () => {
  it("passes a build with fixture mode off, a known provider and no live key", () => {
    for (const provider of ["none", "test-balance", "stripe-test", "", undefined]) {
      expect(findProblems({ FIXTURE_MODE: "false", PAYMENT_PROVIDER: provider }, { STRIPE_SECRET_KEY: testKey }, "{}")).toEqual([]);
    }
  });

  it("refuses an e2e build", () => {
    expect(findProblems({ FIXTURE_MODE: "true" }, {})).toHaveLength(1);
  });

  it("refuses an unknown payment provider, in the build or the environment", () => {
    expect(findProblems({ FIXTURE_MODE: "false", PAYMENT_PROVIDER: "stripe-live" }, {})).toHaveLength(1);
    expect(findProblems({ FIXTURE_MODE: "false" }, { PAYMENT_PROVIDER: "wowpay" })).toHaveLength(1);
  });

  it.each(["sk", "rk"] as const)("refuses a live %s key in the environment and names the variable, not the value", (prefix) => {
    const key = liveKey(prefix);
    const problems = findProblems({ FIXTURE_MODE: "false" }, { STRIPE_SECRET_KEY: key, PATH: "/bin" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("STRIPE_SECRET_KEY");
    expect(problems.join("\n")).not.toContain(key);
  });

  it("refuses a live key anywhere in the built config, without echoing it", () => {
    const key = liveKey("sk");
    const text = JSON.stringify({ vars: { FIXTURE_MODE: "false", NOTE: key } });
    const problems = findProblems({ FIXTURE_MODE: "false" }, {}, text);
    expect(problems).toHaveLength(1);
    expect(problems.join("\n")).not.toContain(key);
  });

  it("lets a test key through", () => {
    expect(findProblems({ FIXTURE_MODE: "false" }, { STRIPE_SECRET_KEY: testKey }, JSON.stringify({ vars: {} }))).toEqual([]);
  });
});

describe("the build the guard reads", () => {
  const dir = resolve("some", "deploy");
  it("follows the deploy redirect, the file Wrangler itself follows, so an e2e build it points at is refused", () => {
    const text = JSON.stringify({ configPath: "../e2e-stripe-4174/dist/nightdesk/wrangler.json" });
    expect(builtConfigPath(text, dir)).toBe(resolve("some", "e2e-stripe-4174", "dist", "nightdesk", "wrangler.json"));
  });

  it("reads dist when there is no redirect or it cannot be read", () => {
    const dist = resolve("dist", "nightdesk", "wrangler.json");
    for (const text of [undefined, "", "{nope", "{}", JSON.stringify({ configPath: 3 }), JSON.stringify({ configPath: "" })]) {
      expect(builtConfigPath(text, dir)).toBe(dist);
    }
  });
});
