import type { HotelSummary, StreamFrame } from "../../shared/schemas/search";
import { mapPartnerFailure } from "./errors";
import { partnerCurrency } from "./normalize";
import type { Timers } from "./partner-client";
import {
  PartnerErrorObjectSchema,
  PartnerStreamDoneSchema,
  PartnerStreamMetaSchema,
  PartnerStreamResultsSchema,
  PartnerFailureError,
  type PartnerStream,
} from "./schemas";

export const HEARTBEAT_MS = 15_000;
export const IDLE_TIMEOUT_MS = 30_000;

export interface RawFrame {
  event: string;
  data: string;
}

// Splits an SSE byte stream into frames. A frame may be split across chunks. Comment lines are ignored.
export async function* parseSseFrames(body: ReadableStream<Uint8Array>): AsyncGenerator<RawFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = findBoundary(buffer);
      while (boundary) {
        const block = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary.length);
        const frame = parseBlock(block);
        if (frame) yield frame;
        boundary = findBoundary(buffer);
      }
    }
    buffer += decoder.decode();
    const tail = parseBlock(buffer);
    if (tail) yield tail;
  } finally {
    reader.releaseLock();
  }
}

export function findBoundary(text: string): { index: number; length: number } | undefined {
  const m = /\r\n\r\n|\n\n|\r\r/.exec(text);
  return m ? { index: m.index, length: m[0].length } : undefined;
}

export function parseBlock(block: string): RawFrame | undefined {
  let event = "";
  const data: string[] = [];
  for (const line of block.split(/\r\n|\n|\r/)) {
    if (line.length === 0 || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  if (data.length === 0) return undefined;
  return { event, data: data.join("\n") };
}

// Keeps progress non-decreasing and inside 0..1, so the lit lamps in the hall never go backward.
export function clampProgress(prev: number, next: number): number {
  const n = Number.isFinite(next) ? Math.min(1, Math.max(0, next)) : 0;
  return Math.max(prev, n);
}

export interface StreamProxyOptions {
  upstream: PartnerStream;
  timers: Timers;
  // currency is the one the partner meta frame reported, when it reported one.
  normalizeHotel: (input: unknown, currency?: string) => HotelSummary | null;
  genId: () => string;
  // Maps the partner search id to the id the browser sees. Defaults to the partner id unchanged.
  mapSearchId?: (partnerId: string) => Promise<string>;
}

const encoder = new TextEncoder();

export function encodeFrame(frame: StreamFrame): Uint8Array {
  return encoder.encode(`event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`);
}

function toJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function frameType(raw: RawFrame, json: unknown): string {
  if (raw.event.length > 0) return raw.event;
  if (typeof json === "object" && json !== null && "type" in json && typeof json.type === "string") return json.type;
  return "";
}

const FIRST_FRAME_TYPES = new Set(["meta", "results", "done"]);

// Reads upstream until the first meta, results or done frame, so a failure before it can still be a JSON
// error response. Comments and unknown frames do not count. Every byte read is replayed to the proxy.
export async function openStream(upstream: PartnerStream, timers: Timers): Promise<PartnerStream> {
  const reader = upstream.body.getReader();
  const chunks: Uint8Array[] = [];
  const decoder = new TextDecoder();
  let buffer = "";
  let timer: unknown;
  const timeout = new Promise<never>((_, reject) => {
    timer = timers.set(() => reject(new PartnerFailureError({ kind: "timeout" })), IDLE_TIMEOUT_MS);
  });
  // A rejected race loser must not surface as an unhandled rejection.
  timeout.catch(() => undefined);

  function abandon(): void {
    upstream.abort();
    reader.cancel().catch(() => undefined);
  }

  try {
    for (;;) {
      const next = await Promise.race([reader.read(), timeout]);
      if (next.done) throw new PartnerFailureError({ kind: "network" });
      chunks.push(next.value);
      buffer += decoder.decode(next.value, { stream: true });
      for (let b = findBoundary(buffer); b; b = findBoundary(buffer)) {
        const raw = parseBlock(buffer.slice(0, b.index));
        buffer = buffer.slice(b.index + b.length);
        if (!raw) continue;
        const json = toJson(raw.data);
        const type = frameType(raw, json);
        if (type === "error") {
          const p = PartnerErrorObjectSchema.safeParse(json);
          throw new PartnerFailureError({
            kind: "http",
            status: p.success ? (p.data.httpStatus ?? 502) : 502,
            ...(p.success ? { partnerError: p.data } : {}),
          });
        }
        if (FIRST_FRAME_TYPES.has(type)) return replay(chunks, reader, upstream);
      }
    }
  } catch (err) {
    abandon();
    throw err instanceof PartnerFailureError ? err : new PartnerFailureError({ kind: "network" });
  } finally {
    timers.clear(timer);
  }
}

function replay(
  chunks: readonly Uint8Array[],
  reader: ReadableStreamDefaultReader<Uint8Array>,
  upstream: PartnerStream,
): PartnerStream {
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const buffered = chunks[index];
      if (buffered) {
        index += 1;
        controller.enqueue(buffered);
        return;
      }
      const next = await reader.read();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { body, abort: () => upstream.abort() };
}

export function createStreamProxy(options: StreamProxyOptions): ReadableStream<Uint8Array> {
  const { upstream, timers, normalizeHotel, genId } = options;
  const mapSearchId = options.mapSearchId ?? (async (id: string) => id);
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
  let heartbeat: unknown;
  let idle: unknown;
  let finished = false;
  let progress = 0;
  let hotelCount = 0;
  let currency: string | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  function clearTimers(): void {
    if (heartbeat !== undefined) timers.clear(heartbeat);
    if (idle !== undefined) timers.clear(idle);
    heartbeat = undefined;
    idle = undefined;
  }

  function armHeartbeat(): void {
    if (heartbeat !== undefined) timers.clear(heartbeat);
    heartbeat = timers.set(() => {
      if (finished) return;
      controllerRef?.enqueue(encoder.encode(": keep-alive\n\n"));
      armHeartbeat();
    }, HEARTBEAT_MS);
  }

  function armIdle(): void {
    if (idle !== undefined) timers.clear(idle);
    idle = timers.set(() => fail({ kind: "timeout" }), IDLE_TIMEOUT_MS);
  }

  function send(frame: StreamFrame): void {
    if (finished) return;
    controllerRef?.enqueue(encodeFrame(frame));
    armHeartbeat();
  }

  function finish(): void {
    if (finished) return;
    finished = true;
    clearTimers();
    try {
      controllerRef?.close();
    } catch {
      // Already closed by the consumer.
    }
  }

  function stopUpstream(): void {
    upstream.abort();
    reader?.cancel().catch(() => undefined);
  }

  function fail(failure: Parameters<typeof mapPartnerFailure>[0]): void {
    if (finished) return;
    const mapped = mapPartnerFailure(failure, genId, { route: "search_stream" });
    send({ type: "error", error: mapped.body.error });
    stopUpstream();
    finish();
  }

  async function handle(raw: RawFrame): Promise<void> {
    const json = toJson(raw.data);
    if (json === undefined) return;
    switch (frameType(raw, json)) {
      case "meta": {
        const p = PartnerStreamMetaSchema.safeParse(json);
        if (p.success) {
          currency = partnerCurrency(p.data.currency);
          const searchId = await mapSearchId(p.data.search_id);
          send({ type: "meta", searchId });
        }
        return;
      }
      case "results": {
        const p = PartnerStreamResultsSchema.safeParse(json);
        if (!p.success) return;
        const hotels: HotelSummary[] = [];
        for (const item of p.data.results) {
          const hotel = normalizeHotel(item, currency);
          if (hotel) hotels.push(hotel);
        }
        hotelCount += hotels.length;
        if (p.data.progress === undefined) {
          send({ type: "results", hotels });
        } else {
          progress = clampProgress(progress, p.data.progress);
          send({ type: "results", progress, hotels });
        }
        return;
      }
      case "done": {
        const p = PartnerStreamDoneSchema.safeParse(json);
        send({ type: "done", totalCount: p.success ? Math.max(0, Math.round(p.data.total_count)) : 0 });
        stopUpstream();
        finish();
        return;
      }
      case "error": {
        const p = PartnerErrorObjectSchema.safeParse(json);
        fail({ kind: "http", status: p.success ? (p.data.httpStatus ?? 502) : 502, ...(p.success ? { partnerError: p.data } : {}) });
        return;
      }
      default:
        return;
    }
  }

  async function pump(): Promise<void> {
    reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      armIdle();
      armHeartbeat();
      while (!finished) {
        const { done, value } = await reader.read();
        if (finished) return;
        if (done) break;
        armIdle();
        buffer += decoder.decode(value, { stream: true });
        for (let b = findBoundary(buffer); b && !finished; b = findBoundary(buffer)) {
          const block = buffer.slice(0, b.index);
          buffer = buffer.slice(b.index + b.length);
          const raw = parseBlock(block);
          if (raw) await handle(raw);
        }
      }
      if (!finished) {
        const tail = parseBlock(buffer + decoder.decode());
        if (tail) await handle(tail);
      }
      // A clean close at full progress is a finished search that omitted its done frame.
      if (!finished && progress >= 1) {
        send({ type: "done", totalCount: hotelCount });
        stopUpstream();
        finish();
      } else if (!finished) {
        fail({ kind: "network" });
      }
    } catch {
      if (!finished) fail({ kind: "network" });
    }
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      void pump();
    },
    cancel() {
      if (finished) return;
      finished = true;
      clearTimers();
      stopUpstream();
    },
  });
}
