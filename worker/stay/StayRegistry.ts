import { DurableObject } from "cloudflare:workers";
import type { Env } from "../lib/session";
import type { ReserveResult, StayRegistryApi } from "./api";
import { close, reserve, setExpiry, type RegistryEntry } from "./registry-core";

const KEY = "entries";
const CLOCK_KEY = "clock";

function isEntry(value: unknown): value is RegistryEntry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.stayId === "string" &&
    typeof v.createdAt === "number" &&
    typeof v.expiresAt === "number" &&
    typeof v.closed === "boolean"
  );
}

function validArgs(stayId: unknown, ...times: unknown[]): boolean {
  return typeof stayId === "string" && stayId.length > 0 && times.every((t) => typeof t === "number" && Number.isFinite(t));
}

// One per browser session. The whole entry list lives under one key of the SQLite-backed synchronous KV storage, so
// each method reads, decides and writes with no await in between: the object's input gate makes every call atomic.
// The storage helpers are #private so they are not part of the RPC surface.
export class StayRegistry extends DurableObject<Env> implements StayRegistryApi {
  #load(): RegistryEntry[] {
    const stored = this.ctx.storage.kv.get<unknown>(KEY);
    return Array.isArray(stored) ? stored.filter(isEntry) : [];
  }

  #save(entries: RegistryEntry[]): void {
    if (entries.length === 0) this.ctx.storage.kv.delete(KEY);
    else this.ctx.storage.kv.put(KEY, entries);
  }

  // Calls can arrive in a different order than their callers stamped them. Time never runs backwards here: each call
  // acts at the latest time this registry has seen, so a late, earlier-stamped call cannot see a lapsed slot as open.
  #now(callerNow: number): number {
    const seen = this.ctx.storage.kv.get<unknown>(CLOCK_KEY);
    const now = typeof seen === "number" && seen > callerNow ? seen : callerNow;
    if (now !== seen) this.ctx.storage.kv.put(CLOCK_KEY, now);
    return now;
  }

  reserve(stayId: string, now: number): ReserveResult {
    // A malformed call can never take a slot.
    if (!validArgs(stayId, now)) return { ok: false, retryAfter: 1 };
    const step = reserve(this.#load(), stayId, this.#now(now));
    this.#save(step.entries);
    return step.result;
  }

  setExpiry(stayId: string, expiresAt: number, now: number): boolean {
    if (!validArgs(stayId, expiresAt, now)) return false;
    const step = setExpiry(this.#load(), stayId, expiresAt, this.#now(now));
    this.#save(step.entries);
    return step.recorded;
  }

  close(stayId: string, now: number): void {
    if (!validArgs(stayId, now)) return;
    this.#save(close(this.#load(), stayId, this.#now(now)).entries);
  }
}
