import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { StreamFrameSchema, type StreamFrame } from "../../shared/schemas/search";
import { createClock, createFakeTimers, createIdGenerator, flushMicrotasks } from "../../shared/testing/helpers";
import searchComplete from "../../fixtures/partner/search.complete.json";
import { normalizeHotel } from "./normalize";
import { PartnerFailureError, type PartnerFailure } from "./schemas";
import { HEARTBEAT_MS, IDLE_TIMEOUT_MS, clampProgress, createStreamProxy, openStream, parseBlock, parseSseFrames } from "./stream";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const validHotel = searchComplete.data.results[0];

function makeUpstream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let aborts = 0;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    upstream: { body, abort: () => (aborts += 1) },
    push: (text: string) => controller.enqueue(encoder.encode(text)),
    close: () => controller.close(),
    error: () => controller.error(new Error("upstream broke")),
    aborts: () => aborts,
  };
}

function collect(stream: ReadableStream<Uint8Array>) {
  const chunks: string[] = [];
  const state = { closed: false };
  const reader = stream.getReader();
  void (async () => {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      chunks.push(decoder.decode(r.value));
    }
    state.closed = true;
  })();
  return { chunks, state, cancel: () => reader.cancel() };
}

function framesOf(chunks: readonly string[]): StreamFrame[] {
  return chunks
    .join("")
    .split("\n\n")
    .map(parseBlock)
    .filter((f): f is NonNullable<typeof f> => f !== undefined)
    .map((f) => StreamFrameSchema.parse(JSON.parse(f.data)));
}

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function setup() {
  const clock = createClock();
  const timers = createFakeTimers(clock);
  const up = makeUpstream();
  const stream = createStreamProxy({
    upstream: up.upstream,
    timers,
    normalizeHotel: (i) => normalizeHotel(i, { currency: "USD" }),
    genId: createIdGenerator(),
  });
  return { clock, timers, up, out: collect(stream) };
}

describe("parseSseFrames", () => {
  it("reassembles frames split across chunks and ignores comments", async () => {
    const text = `: hello\n\n${sse("meta", { search_id: "a" })}${sse("done", { total_count: 1 })}`;
    const bytes = encoder.encode(text);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
        c.close();
      },
    });
    const out: string[] = [];
    for await (const f of parseSseFrames(body)) out.push(f.event);
    expect(out).toEqual(["meta", "done"]);
  });
});

describe("stream proxy behaviour", () => {
  it("forwards a frame as soon as it arrives, without advancing any timer", async () => {
    const { up, out, clock } = setup();
    const t0 = clock.now();
    up.push(sse("meta", { search_id: "nd-s-1" }));
    await flushMicrotasks();
    expect(framesOf(out.chunks)).toEqual([{ type: "meta", searchId: "nd-s-1" }]);
    expect(clock.now() - t0).toBeLessThan(50);
  });

  it("sends a heartbeat at 15 s and every 15 s after, and forwards in order", async () => {
    const { up, out, timers } = setup();
    up.push(sse("meta", { search_id: "nd-s-1" }));
    await flushMicrotasks();
    timers.advance(HEARTBEAT_MS);
    await flushMicrotasks();
    expect(out.chunks.filter((c) => c === ": keep-alive\n\n")).toHaveLength(1);
    up.push(": ping\n\n");
    await flushMicrotasks();
    timers.advance(HEARTBEAT_MS);
    await flushMicrotasks();
    expect(out.chunks.filter((c) => c === ": keep-alive\n\n")).toHaveLength(2);
    up.push(sse("done", { total_count: 0 }));
    await flushMicrotasks();
    expect(out.state.closed).toBe(true);
    expect(framesOf(out.chunks).map((f) => f.type)).toEqual(["meta", "done"]);
  });

  it("times out after 30 s of upstream silence with one partner_timeout error frame, then aborts and closes", async () => {
    const { up, out, timers } = setup();
    up.push(sse("meta", { search_id: "nd-s-1" }));
    await flushMicrotasks();
    timers.advance(IDLE_TIMEOUT_MS);
    await flushMicrotasks();
    const errors = framesOf(out.chunks).filter((f) => f.type === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ error: { code: "partner_timeout" } });
    expect(up.aborts()).toBe(1);
    expect(out.state.closed).toBe(true);
    expect(timers.pending()).toBe(0);
  });

  it("aborts upstream and clears timers when the browser cancels", async () => {
    const { up, out, timers } = setup();
    up.push(sse("meta", { search_id: "nd-s-1" }));
    await flushMicrotasks();
    await out.cancel();
    expect(up.aborts()).toBeGreaterThanOrEqual(1);
    expect(timers.pending()).toBe(0);
    const before = out.chunks.length;
    timers.advance(60_000);
    await flushMicrotasks();
    expect(out.chunks.length).toBe(before);
  });

  it("emits exactly one error frame when the upstream fails after the first frame", async () => {
    const { up, out } = setup();
    up.push(sse("meta", { search_id: "nd-s-1" }));
    await flushMicrotasks();
    up.error();
    await flushMicrotasks();
    const frames = framesOf(out.chunks);
    expect(frames.map((f) => f.type)).toEqual(["meta", "error"]);
    expect(frames[1]).toMatchObject({ error: { code: "partner_unavailable" } });
    expect(out.state.closed).toBe(true);
  });

  it("ends with a done frame when the upstream closes cleanly at full progress", async () => {
    const { up, out } = setup();
    up.push(sse("meta", { search_id: "nd-s-1" }));
    up.push(sse("results", { progress: 1, results: [validHotel] }));
    await flushMicrotasks();
    up.close();
    await flushMicrotasks();
    const frames = framesOf(out.chunks);
    expect(frames.map((f) => f.type)).toEqual(["meta", "results", "done"]);
    expect(frames[2]).toMatchObject({ totalCount: 1 });
    expect(out.state.closed).toBe(true);
  });
  it("still reports an error when the upstream closes cleanly before full progress", async () => {
    const { up, out } = setup();
    up.push(sse("meta", { search_id: "nd-s-1" }));
    up.push(sse("results", { progress: 0.5, results: [validHotel] }));
    await flushMicrotasks();
    up.close();
    await flushMicrotasks();
    expect(framesOf(out.chunks).map((f) => f.type)).toEqual(["meta", "results", "error"]);
  });
  it("maps a partner error frame without leaking its text", async () => {
    const { up, out } = setup();
    up.push(sse("error", { errorId: "x", httpStatus: 429, message: "secret upstream wording" }));
    await flushMicrotasks();
    const text = out.chunks.join("");
    expect(text).not.toContain("secret upstream wording");
    expect(framesOf(out.chunks)).toMatchObject([{ type: "error", error: { code: "rate_limited" } }]);
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 9: Search progress forwarded by the stream is monotonic
  it("P03.9 forwarded progress is monotonic and equals sorted in-range input", () => {
    const anyNumber = fc.oneof(fc.double({ min: -2, max: 3, noNaN: false }), fc.constantFrom(Infinity, -Infinity, NaN));
    fc.assert(
      fc.property(fc.array(anyNumber, { maxLength: 30 }), (values) => {
        let prev = 0;
        for (const v of values) {
          const next = clampProgress(prev, v);
          expect(next).toBeGreaterThanOrEqual(prev);
          expect(next).toBeGreaterThanOrEqual(0);
          expect(next).toBeLessThanOrEqual(1);
          prev = next;
        }
      }),
      { numRuns: 200 },
    );
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { maxLength: 30 }), (values) => {
        const sorted = [...values].sort((a, b) => a - b);
        let prev = 0;
        const out = sorted.map((v) => (prev = clampProgress(prev, v)));
        expect(out).toEqual(sorted);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: partner-proxy, Property 10: Stream forwarding keeps order and only known frames
  it("P03.10 stream forwarding keeps order and only known frames", async () => {
    type Spec =
      | { kind: "meta" }
      | { kind: "results"; progress: number | undefined; valid: number; invalid: number }
      | { kind: "done" }
      | { kind: "error" }
      | { kind: "unknown"; name: string };
    const spec: fc.Arbitrary<Spec> = fc.oneof(
      fc.constant<Spec>({ kind: "meta" }),
      fc.record({
        kind: fc.constant("results" as const),
        progress: fc.option(fc.double({ min: -0.5, max: 1.5, noNaN: true }), { nil: undefined }),
        valid: fc.nat(3),
        invalid: fc.nat(2),
      }),
      fc.constant<Spec>({ kind: "done" }),
      fc.constant<Spec>({ kind: "error" }),
      fc.record({ kind: fc.constant("unknown" as const), name: fc.constantFrom("ping", "debug", "other") }),
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(spec, { maxLength: 10 }),
        fc.array(fc.nat(2000), { maxLength: 8 }),
        async (specs, cuts) => {
          const text = specs
            .map((s) => {
              switch (s.kind) {
                case "meta":
                  return sse("meta", { search_id: "nd-s" });
                case "results":
                  return sse("results", {
                    ...(s.progress === undefined ? {} : { progress: s.progress }),
                    results: [...Array.from({ length: s.valid }, () => validHotel), ...Array.from({ length: s.invalid }, () => ({ id: "" }))],
                  });
                case "done":
                  return sse("done", { total_count: 3 });
                case "error":
                  return sse("error", { httpStatus: 500, message: "upstream words" });
                case "unknown":
                  return sse(s.name, { a: 1 });
              }
            })
            .join("");
          const bytes = encoder.encode(text);
          const points = [...new Set(cuts.map((c) => c % (bytes.length + 1)))].sort((a, b) => a - b);
          const pieces: Uint8Array[] = [];
          let last = 0;
          for (const p of [...points, bytes.length]) {
            if (p > last) pieces.push(bytes.slice(last, p));
            last = Math.max(last, p);
          }
          const clock = createClock();
          const stream = createStreamProxy({
            upstream: {
              body: new ReadableStream<Uint8Array>({
                start(c) {
                  for (const piece of pieces) c.enqueue(piece);
                  c.close();
                },
              }),
              abort: () => undefined,
            },
            timers: createFakeTimers(clock),
            normalizeHotel: (i) => normalizeHotel(i, { currency: "USD" }),
            genId: createIdGenerator(),
          });
          const out = collect(stream);
          for (let i = 0; i < 200 && !out.state.closed; i += 1) await flushMicrotasks(5);
          expect(out.state.closed).toBe(true);

          const expected: { type: string; hotels?: number }[] = [];
          let terminal = false;
          for (const s of specs) {
            if (s.kind === "unknown") continue;
            if (s.kind === "meta") expected.push({ type: "meta" });
            if (s.kind === "results") expected.push({ type: "results", hotels: s.valid });
            if (s.kind === "done") {
              expected.push({ type: "done" });
              terminal = true;
            }
            if (s.kind === "error") {
              expected.push({ type: "error" });
              terminal = true;
            }
            if (terminal) break;
          }
          // A clean close without a terminal frame is a finished search when progress reached 1 (it closes with
          // done), else an error.
          const full = specs.some((s) => s.kind === "results" && s.progress !== undefined && s.progress >= 1);
          if (!terminal) expected.push({ type: full ? "done" : "error" });

          const frames = framesOf(out.chunks);
          expect(frames.map((f) => ({ type: f.type, ...(f.type === "results" ? { hotels: f.hotels.length } : {}) }))).toEqual(expected);
          const raw = out.chunks.join("");
          expect(raw).not.toContain("upstream words");
          const terminalIndex = frames.findIndex((f) => f.type === "done" || f.type === "error");
          expect(terminalIndex).toBe(frames.length - 1);
          let prev = 0;
          for (const f of frames) {
            if (f.type === "results" && f.progress !== undefined) {
              expect(f.progress).toBeGreaterThanOrEqual(prev);
              prev = f.progress;
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

async function drain(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  let text = "";
  for (;;) {
    const r = await reader.read();
    if (r.done) return text;
    text += decoder.decode(r.value, { stream: true });
  }
}
async function failureOf(promise: Promise<unknown>): Promise<PartnerFailure> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof PartnerFailureError) return err.failure;
    throw err;
  }
  throw new Error("expected openStream to reject");
}

const timersFor = () => createFakeTimers(createClock());

describe("openStream", () => {
  it("waits past comments and unknown frames, then replays every byte", async () => {
    const up = makeUpstream();
    const pending = openStream(up.upstream, timersFor());
    up.push(": connected\n\n");
    up.push(sse("checked", { hotels: [] }));
    up.push(sse("meta", { search_id: "s1" }));
    up.push(sse("done", { total_count: 0 }));
    up.close();
    const ready = await pending;
    expect(await drain(ready.body)).toBe(
      `: connected\n\n${sse("checked", { hotels: [] })}${sse("meta", { search_id: "s1" })}${sse("done", { total_count: 0 })}`,
    );
  });

  it("rejects when an error frame comes before the first frame, and aborts upstream", async () => {
    const up = makeUpstream();
    const pending = openStream(up.upstream, timersFor());
    up.push(": connected\n\n");
    up.push(sse("error", { message: "The search could not be completed" }));
    expect(await failureOf(pending)).toMatchObject({ kind: "http", status: 502 });
    expect(up.aborts()).toBe(1);
  });

  it("keeps the partner status of an error frame that carries one", async () => {
    const up = makeUpstream();
    const pending = openStream(up.upstream, timersFor());
    up.push(sse("error", { httpStatus: 429, message: "slow down" }));
    expect(await failureOf(pending)).toMatchObject({ kind: "http", status: 429 });
  });

  it("rejects with a network failure when the stream ends before a first frame", async () => {
    const up = makeUpstream();
    const pending = openStream(up.upstream, timersFor());
    up.push(": connected\n\n");
    up.close();
    expect(await failureOf(pending)).toEqual({ kind: "network" });
    expect(up.aborts()).toBe(1);
  });

  it("rejects with a timeout after 30 seconds without a first frame", async () => {
    const up = makeUpstream();
    const timers = timersFor();
    const pending = openStream(up.upstream, timers);
    up.push(": connected\n\n");
    await flushMicrotasks();
    timers.advance(IDLE_TIMEOUT_MS);
    expect(await failureOf(pending)).toEqual({ kind: "timeout" });
    expect(up.aborts()).toBe(1);
    expect(timers.pending()).toBe(0);
  });
});

describe("properties", () => {
  const noise = fc.oneof(
    fc.constant(": connected\n\n"),
    fc.constant(": checking\n\n"),
    fc.constant(sse("checked", { hotels: [] })),
    fc.constant(sse("mystery", { n: 1 })),
  );
  const split = (text: string, cuts: readonly number[]): string[] => {
    const points = [...new Set(cuts.map((c) => c % (text.length + 1)))].sort((a, b) => a - b);
    const parts: string[] = [];
    let last = 0;
    for (const point of points) {
      parts.push(text.slice(last, point));
      last = point;
    }
    parts.push(text.slice(last));
    return parts.filter((s) => s.length > 0);
  };

  // Feature: partner-proxy, Property 16: the first frame decides between a JSON error and a stream
  it("P03.16 openStream returns the stream for a valid first frame and fails for an error frame, however the bytes are split", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(noise, { maxLength: 4 }),
        fc.constantFrom("meta", "results", "done", "error"),
        fc.array(fc.nat(400), { maxLength: 6 }),
        async (prefix, kind, cuts) => {
          const first = kind === "error" ? sse("error", { message: "x" }) : sse(kind, { search_id: "s", results: [], total_count: 0 });
          const text = prefix.join("") + first + sse("done", { total_count: 0 });
          const up = makeUpstream();
          const pending = openStream(up.upstream, timersFor());
          for (const part of split(text, cuts)) up.push(part);
          up.close();
          if (kind === "error") {
            expect(await failureOf(pending)).toMatchObject({ kind: "http" });
            expect(up.aborts()).toBe(1);
          } else {
            expect(await drain((await pending).body)).toBe(text);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("stream currency", () => {
  it("labels hotels with the currency the meta frame reports", async () => {
    const clock = createClock();
    const timers = createFakeTimers(clock);
    const up = makeUpstream();
    const out = collect(
      createStreamProxy({
        upstream: up.upstream,
        timers,
        normalizeHotel: (i, currency) => normalizeHotel(i, { currency: currency ?? "USD" }),
        genId: createIdGenerator(),
      }),
    );
    up.push(sse("meta", { search_id: "s", currency: "eur" }));
    up.push(sse("results", { results: [validHotel] }));
    up.push(sse("done", { total_count: 1 }));
    await flushMicrotasks(60);
    const results = framesOf(out.chunks).find((f) => f.type === "results");
    expect(results?.type === "results" ? results.hotels[0]?.total.currency : undefined).toBe("EUR");
  });
});
