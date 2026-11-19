import type { Env } from "./session";

export type ConfigProblem = "partner_base_url" | "partner_key" | "session_secret";

const MIN_SESSION_SECRET_LENGTH = 32;

// Lists the settings a deployed Worker cannot run without. Fixture mode needs no partner settings.
export function configProblems(env: Pick<Env, "FIXTURE_MODE" | "PARTNER_API_BASE_URL" | "PARTNER_API_KEY" | "SESSION_SECRET">): ConfigProblem[] {
  const problems: ConfigProblem[] = [];
  if (env.FIXTURE_MODE !== "true") {
    if (!/^https:\/\/\S+$/.test(env.PARTNER_API_BASE_URL ?? "")) problems.push("partner_base_url");
    if (!env.PARTNER_API_KEY) problems.push("partner_key");
  }
  if ((env.SESSION_SECRET ?? "").length < MIN_SESSION_SECRET_LENGTH) problems.push("session_secret");
  return problems;
}
