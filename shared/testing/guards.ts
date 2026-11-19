import { afterEach } from "vitest";

export function assertFixtureMode(value: unknown): void {
  if (value !== "true") {
    throw new Error('Fixture mode is required: set FIXTURE_MODE="true" to run tests.');
  }
}

function describeInput(input: unknown): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (typeof input === "object" && input !== null && "url" in input) return String((input as { url: unknown }).url);
  return String(input);
}

// Replaces global fetch so a test can never reach the network. Tests that need fetch stub it themselves.
export function installFetchGuard(): void {
  const attempts: string[] = [];
  globalThis.fetch = ((input: unknown) => {
    const url = describeInput(input);
    attempts.push(url);
    return Promise.reject(new Error(`Network call blocked in tests: ${url}`));
  }) as typeof fetch;
  afterEach(() => {
    if (attempts.length > 0) {
      const urls = attempts.splice(0).join(", ");
      throw new Error(`Test attempted a network call: ${urls}`);
    }
  });
}
