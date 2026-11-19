import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import * as schemas from "../worker/partner/schemas";
import { mapPlaceType } from "../worker/partner/place-type-map";
// @ts-expect-error The script is plain JavaScript without type declarations.
import { runContract } from "./contract-live.mjs";

const KEY = "unit-test-key-should-never-print";
const SECRET_VALUE = "secret-hotel-name-value";
const env = { PARTNER_API_KEY: KEY, PARTNER_API_BASE_URL: "https://partner.example.test/v1" };
const load = async () => ({ ...schemas, mapPlaceType });
const now = () => Date.UTC(2026, 10, 1);

const goodBodies: Record<string, unknown> = {
  "/hotels/places": { places: [{ id: "p1", code: null, type: "city", name: "Testville" }], properties: [] },
  "/hotels/search": {
    search_id: "s1",
    results: [{ id: "h1", name: "Hotel One", price_info: { total_amount: 100 } }],
  },
  "/hotels/search/s1/rooms": { data: [{ id: "o1", price_info: { total_amount: 100 }, rooms: [] }] },
};

function makeFetch(overrides: Record<string, () => Response | Promise<Response>> = {}) {
  return vi.fn(async (input: string) => {
    const path = new URL(input).pathname.replace("/v1", "");
    const override = overrides[path];
    if (override) return override();
    const body = goodBodies[path];
    if (body === undefined) return new Response("{}", { status: 404 });
    return Response.json({ data: body });
  });
}

async function run(fetchImpl: ReturnType<typeof makeFetch>, environment: Record<string, string> = env) {
  const lines: string[] = [];
  const code = await runContract({ env: environment, fetchImpl, now, out: (l: string) => lines.push(l), load });
  return { code: code as number, lines };
}

describe("contract-live", () => {
  it("makes no call and exits non-zero without a key", async () => {
    const fetchImpl = makeFetch();
    const { code, lines } = await run(fetchImpl, { PARTNER_API_BASE_URL: env.PARTNER_API_BASE_URL });
    expect(code).not.toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(lines.join("\n")).toContain("PARTNER_API_KEY");
  });

  it("exits 0 on a clean run and never prints the key or values", async () => {
    const fetchImpl = makeFetch();
    const { code, lines } = await run(fetchImpl);
    expect(code).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(lines.join("\n")).not.toContain(KEY);
    expect(lines.join("\n")).not.toContain("Hotel One");
  });

  it("continues after a failed call and exits non-zero", async () => {
    const fetchImpl = makeFetch({ "/hotels/search/s1/rooms": () => new Response("{}", { status: 500 }) });
    const { code, lines } = await run(fetchImpl);
    expect(code).not.toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(lines.join("\n")).toContain("rooms: call failed");
  });

  it("continues with later routes when the first call fails", async () => {
    const fetchImpl = makeFetch({ "/hotels/places": () => new Response("{}", { status: 503 }) });
    const { code, lines } = await run(fetchImpl);
    expect(code).not.toBe(0);
    expect(lines.join("\n")).toContain("places: call failed");
    expect(lines.join("\n")).toContain("search: skipped");
  });

  it("prints field paths only on a schema mismatch", async () => {
    const fetchImpl = makeFetch({
      "/hotels/search": () =>
        Response.json({ data: { search_id: "s1", results: [{ id: "h1", name: SECRET_VALUE }] } }),
    });
    const { code, lines } = await run(fetchImpl);
    const text = lines.join("\n");
    expect(code).not.toBe(0);
    expect(text).toContain("search: mismatch at results.0.price_info");
    expect(text).not.toContain(SECRET_VALUE);
    expect(text).not.toContain(KEY);
  });

  it("does not write files or print the key in its source", () => {
    const source = readFileSync(new URL("./contract-live.mjs", import.meta.url), "utf8");
    expect(source).not.toMatch(/writeFile|appendFile|createWriteStream|node:fs/);
    expect(source).not.toMatch(/(?:log|out)\([^)]*\bkey\b/);
  });
});
