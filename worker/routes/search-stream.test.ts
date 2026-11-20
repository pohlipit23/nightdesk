import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ApiErrorBody } from "../../shared/errors";
import { PartnerFailureError } from "../partner/schemas";
import type { PartnerClient } from "../partner/partner-client";
import { fixtureClient, harness, searchBody } from "./test-utils";

const errorOf = async (res: Response) => ((await res.json()) as ApiErrorBody).error;

function failingClient(status: number, retryAfterHeader?: string): PartnerClient {
  const fail = async (): Promise<never> => {
    throw new PartnerFailureError({ kind: "http", status, ...(retryAfterHeader ? { retryAfterHeader } : {}) });
  };
  return { ...fixtureClient(harness().clock), search: fail, searchStream: fail };
}

describe("POST /api/search/stream partner failures on a new search", () => {
  it("maps a partner 400 to 400 invalid_request, not search_expired", async () => {
    const res = await harness({ client: failingClient(400) }).post("/api/search/stream", searchBody());
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe("invalid_request");
  });

  it("maps a partner 404 to 404 not_found, not search_expired", async () => {
    const res = await harness({ client: failingClient(404) }).post("/api/search/stream", searchBody());
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe("not_found");
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 14: a fresh stream maps partner failures like POST /api/search
  it("P03.14 a fresh stream maps every partner HTTP failure like POST /api/search and never returns search_expired", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 100, max: 599 }),
        fc.option(fc.oneof(fc.string(), fc.integer({ min: -5, max: 5000 }).map(String)), { nil: undefined }),
        async (status, retryAfter) => {
          const client = failingClient(status, retryAfter);
          const stream = await harness({ client }).post("/api/search/stream", searchBody());
          const plain = await harness({ client }).post("/api/search", searchBody());
          const streamError = await errorOf(stream);
          const plainError = await errorOf(plain);
          expect(stream.status).toBe(plain.status);
          expect(streamError.code).toBe(plainError.code);
          expect(streamError.retryAfter).toBe(plainError.retryAfter);
          expect(streamError.code).not.toBe("search_expired");
          expect(stream.headers.get("Cache-Control")).toBe("no-store");
        },
      ),
      { numRuns: 100, examples: [[400, undefined], [404, undefined], [410, undefined], [422, undefined]] },
    );
  });
});

describe("POST /api/search/stream first frame", () => {
  const encoder = new TextEncoder();
  const clientOpeningWith = (text: string): PartnerClient => ({
    ...fixtureClient(harness().clock),
    searchStream: async () => ({
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(text));
          controller.close();
        },
      }),
      abort: () => undefined,
    }),
  });

  it("answers with a JSON error when the partner opens with an error frame", async () => {
    const res = await harness({
      client: clientOpeningWith(': connected\n\nevent: error\ndata: {"message":"The search could not be completed"}\n\n'),
    }).post("/api/search/stream", searchBody());
    expect(res.status).toBe(502);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect((await errorOf(res)).code).toBe("partner_unavailable");
  });

  it("answers with a JSON error when the partner sends only a comment and closes", async () => {
    const res = await harness({ client: clientOpeningWith(": connected\n\n") }).post("/api/search/stream", searchBody());
    expect(res.status).toBe(502);
    expect(res.headers.get("Content-Type")).toContain("application/json");
  });

  it("opens an event stream when the first frame is meta", async () => {
    const res = await harness({
      client: clientOpeningWith(': connected\n\nevent: meta\ndata: {"search_id":"s1"}\n\nevent: done\ndata: {"total_count":0}\n\n'),
    }).post("/api/search/stream", searchBody());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    // Session MAC, then the MAC over the search's dates, party and currency (spec 06 hardening).
    expect(await res.text()).toMatch(/"searchId":"s1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}"/);
  });
});
