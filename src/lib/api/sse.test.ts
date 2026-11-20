import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { HotelSummary, StreamFrame } from "../../../shared/schemas/search";
import { createSseParser, MAX_EVENT_CHARS } from "./sse";

const enc = new TextEncoder();

const hotel = (id: string, name = "Hollow Pines Inn"): HotelSummary => ({
  id,
  name,
  stars: 4,
  address: null,
  coordinates: null,
  thumbnail: null,
  guestRating: { overall: 8.6, count: 412 },
  nights: 3,
  total: { amount: 41200, currency: "USD" },
  tax: null,
  freeCancellationDeadline: null,
});

function serialize(frame: StreamFrame, eol = "\n"): string {
  return `event: ${frame.type}${eol}data: ${JSON.stringify(frame)}${eol}${eol}`;
}

function parseAll(chunks: Uint8Array[]): StreamFrame[] {
  const parser = createSseParser();
  const out: StreamFrame[] = [];
  for (const chunk of chunks) out.push(...parser.push(chunk));
  out.push(...parser.end());
  return out;
}

function splitAt(bytes: Uint8Array, cuts: number[]): Uint8Array[] {
  const points = [...new Set(cuts.map((c) => c % (bytes.length + 1)))].sort((a, b) => a - b);
  const chunks: Uint8Array[] = [];
  let prev = 0;
  for (const p of points) {
    chunks.push(bytes.slice(prev, p));
    prev = p;
  }
  chunks.push(bytes.slice(prev));
  return chunks;
}

describe("createSseParser", () => {
  it("reads frames with \\n, \\r\\n and \\r line ends", () => {
    const frames: StreamFrame[] = [
      { type: "meta", searchId: "s-1" },
      { type: "results", progress: 0.5, hotels: [hotel("h1")] },
      { type: "done", totalCount: 1 },
    ];
    for (const eol of ["\n", "\r\n", "\r"]) {
      const text = frames.map((f) => serialize(f, eol)).join("");
      expect(parseAll([enc.encode(text)])).toEqual(frames);
    }
  });

  it("ignores comments and skips frames that are not JSON or fail the schema", () => {
    const text =
      ": connected\n\n" +
      "data: {not json\n\n" +
      'data: {"type":"results","hotels":[{"id":""}]}\n\n' +
      'data: {"type":"meta","searchId":"s-2"}\n\n' +
      'data: {"type":"done",\ndata: "totalCount":0}\n\n';
    expect(parseAll([enc.encode(text)])).toEqual([
      { type: "meta", searchId: "s-2" },
      { type: "done", totalCount: 0 },
    ]);
  });

  it("decodes a multi-byte character split across reads once", () => {
    const text = serialize({ type: "results", hotels: [hotel("h1", "Château Ørn 宿")] });
    const bytes = enc.encode(text);
    const at = bytes.indexOf(0xe5); // first byte of the CJK character
    expect(parseAll([bytes.slice(0, at + 1), bytes.slice(at + 1)])).toEqual([
      { type: "results", hotels: [hotel("h1", "Château Ørn 宿")] },
    ]);
  });

  it("joins \\r at the end of one read with \\n at the start of the next", () => {
    const text = serialize({ type: "meta", searchId: "s-3" }, "\r\n");
    const bytes = enc.encode(text);
    const cut = text.indexOf("\r") + 1;
    expect(parseAll([bytes.slice(0, cut), bytes.slice(cut)])).toEqual([{ type: "meta", searchId: "s-3" }]);
  });

  it("drops an event or a line past the size limit, across reads, and goes on", () => {
    const big = "x".repeat(MAX_EVENT_CHARS);
    const meta = serialize({ type: "meta", searchId: "after" });
    // A data line that never ends within the limit, split over three reads.
    const longLine = `data: ${big}${big}\n\n`;
    const third = Math.floor(longLine.length / 3);
    const chunks = [longLine.slice(0, third), longLine.slice(third, 2 * third), longLine.slice(2 * third) + meta].map((s) => enc.encode(s));
    expect(parseAll(chunks)).toEqual([{ type: "meta", searchId: "after" }]);
    // Many short data lines that add up past the limit.
    const many = `${"data: 1234567\n".repeat(Math.ceil(MAX_EVENT_CHARS / 8) + 10)}\n`;
    expect(parseAll([enc.encode(many + meta)])).toEqual([{ type: "meta", searchId: "after" }]);
  });

  it("drops an unfinished event at the end of the body", () => {
    expect(parseAll([enc.encode('data: {"type":"meta","searchId":"s"}\n')])).toEqual([]);
  });
});

// Arbitraries for valid frames, with names that include multi-byte characters.
const nameArb = fc.string({ unit: "grapheme", maxLength: 12 });
const hotelArb = fc.record({ id: fc.string({ minLength: 1, maxLength: 6 }), name: nameArb }).map(({ id, name }) => hotel(id, name));
const frameArb: fc.Arbitrary<StreamFrame> = fc.oneof(
  fc.string({ minLength: 1, maxLength: 8 }).map((searchId): StreamFrame => ({ type: "meta", searchId })),
  fc
    .record({ progress: fc.option(fc.double({ min: 0, max: 1, noNaN: true }).map((p) => Math.abs(p)), { nil: undefined }), hotels: fc.array(hotelArb, { maxLength: 3 }) })
    .map(({ progress, hotels }): StreamFrame => (progress === undefined ? { type: "results", hotels } : { type: "results", progress, hotels })),
  fc.nat({ max: 500 }).map((totalCount): StreamFrame => ({ type: "done", totalCount })),
  fc.constant<StreamFrame>({ type: "error", error: { code: "partner_timeout", message: "m", correlationId: "c" } }),
);
const noiseArb = fc.oneof(
  fc.constant(": keep-alive\n\n"),
  fc.constant("data: {broken\n\n"),
  fc.constant('data: {"type":"results","hotels":"nope"}\n\n'),
  fc.constant("event: ping\n\n"),
);
const eolArb = fc.constantFrom("\n", "\r\n", "\r");

describe("properties", () => {
  // Feature: front-desk-search, Property P04.13: SSE parsing is independent of chunking
  it("P04.13: the same frames come out however the bytes are split", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(frameArb, fc.option(noiseArb, { nil: null }), eolArb), { maxLength: 8 }),
        fc.array(fc.nat(), { maxLength: 20 }),
        (items, cuts) => {
          const text = items.map(([frame, noise, eol]) => (noise ?? "") + serialize(frame, eol)).join("");
          const bytes = enc.encode(text);
          const expected = items.map(([frame]) => frame);
          expect(parseAll(splitAt(bytes, cuts))).toEqual(expected);
          // One byte at a time cuts inside every line, every character and between every \r and \n.
          expect(parseAll(Array.from(bytes, (b) => Uint8Array.of(b)))).toEqual(expected);
        },
      ),
      { numRuns: 150 },
    );
  });
});
