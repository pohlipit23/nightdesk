import { describe, expect, it } from "vitest";
import { configProblems } from "./config";

const good = {
  FIXTURE_MODE: "false",
  PARTNER_API_BASE_URL: "https://partner.example.test/v1",
  PARTNER_API_KEY: "k",
  SESSION_SECRET: "s".repeat(32),
};

describe("configProblems", () => {
  it("is empty for a complete live config", () => {
    expect(configProblems(good)).toEqual([]);
  });

  it("flags an empty or non-https base URL and a missing key in live mode", () => {
    expect(configProblems({ ...good, PARTNER_API_BASE_URL: "" })).toEqual(["partner_base_url"]);
    expect(configProblems({ ...good, PARTNER_API_BASE_URL: "http://partner.example.test" })).toEqual(["partner_base_url"]);
    expect(configProblems({ ...good, PARTNER_API_KEY: "" })).toEqual(["partner_key"]);
  });

  it("needs no partner settings in fixture mode", () => {
    expect(configProblems({ ...good, FIXTURE_MODE: "true", PARTNER_API_BASE_URL: "", PARTNER_API_KEY: "" })).toEqual([]);
  });

  it("flags a session secret shorter than 32 characters", () => {
    expect(configProblems({ ...good, SESSION_SECRET: "short" })).toEqual(["session_secret"]);
  });
});
