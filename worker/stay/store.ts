// One stay record per StaySession object, kept under a single key so every write is atomic. The record holds what
// never leaves the object (shopping id, owner digest, partner search id, fields, digests); toView is the only way
// out and it drops all of those.
import { z } from "zod";
import { OfferSchema, type Offer } from "../../shared/schemas/offer";
import type { Money } from "../../shared/schemas/search";
import {
  ContactSchema,
  FieldDefSchema,
  StayFailureSchema,
  PriceChangeSchema,
  STAY_STATES,
  StaySearchSchema,
  TravelerSchema,
  type Contact,
  type FieldDef,
  type PriceChange,
  type StayFailure,
  type StaySearch,
  type StayState,
  type StayView,
  type Traveler,
} from "../../shared/schemas/stay";
import { contactEmail } from "./fields";

export const STAY_KEY = "stay";

export interface StayDigests {
  travelers?: string;
  contact?: string;
  acknowledge?: string;
  /** The state that acknowledgement resumed the stay to; a replay is answered only there. */
  acknowledgedTo?: StayState;
}

export interface StayRecord {
  version: 1;
  stayId: string;
  /** SHA-256 hex of the session id (R06.10.14). */
  ownerDigest: string;
  state: StayState;
  failure: StayFailure | null;
  /** Epoch ms. */
  createdAt: number;
  heldAt: number | null;
  expiresAt: number;
  purgeAt: number;
  propertyId: string;
  /** The partner's search id; never leaves the object. */
  partnerSearchId: string;
  offerId: string;
  /** As the view shows it, with the session-bound searchId the browser sent. */
  search: StaySearch;
  offer: Offer;
  hotelName: string | null;
  dueAtHotel: string[] | null;
  /** Never leaves the object. */
  shoppingId: string | null;
  total: Money;
  acknowledgedTotal: Money;
  priceChange: PriceChange | null;
  fields: FieldDef[] | null;
  travelers: Traveler[] | null;
  contact: Contact | null;
  /** SHA-256 of the canonical accepted input, for replays (R06.1.5). Never a second copy of guest data. */
  digests: StayDigests;
  /**
   * A replacement save whose outcome is unknown (the partner may hold other details than the record): replays are off
   * and prebook waits until a save of that section succeeds.
   */
  unconfirmed?: { travelers?: boolean; contact?: boolean };
  /** When the registry did not take the real expiry at create: the time to try again (the alarm does it). */
  registryRetryAt?: number | null;
}

export interface StayStore {
  load(): StayRecord | null;
  save(record: StayRecord): void;
  /** Removes everything the object stores, including its alarm (R06.1.7). */
  purge(): Promise<void>;
}

const STATES: ReadonlySet<string> = new Set(STAY_STATES);
// The largest time a Date can hold.
const MAX_TIME = 8.64e15;

// A stored value from another version, or a damaged one, reads as no stay: the guest gets 404, never a crash.
export function isStayRecord(value: unknown): value is StayRecord {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  const time = (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_TIME;
  const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
  const money = (v: unknown) => object(v) && Number.isSafeInteger(v.amount) && typeof v.currency === "string";
  return (
    r.version === 1 &&
    typeof r.stayId === "string" &&
    typeof r.ownerDigest === "string" &&
    typeof r.state === "string" &&
    STATES.has(r.state) &&
    time(r.createdAt) &&
    time(r.expiresAt) &&
    time(r.purgeAt) &&
    typeof r.propertyId === "string" &&
    (r.hotelName === null || typeof r.hotelName === "string") &&
    (r.dueAtHotel === null || z.array(z.string()).safeParse(r.dueAtHotel).success) &&
    (r.heldAt === null || time(r.heldAt)) &&
    (r.shoppingId === null || typeof r.shoppingId === "string") &&
    (r.failure === null || StayFailureSchema.safeParse(r.failure).success) &&
    (r.fields === null || z.array(FieldDefSchema).safeParse(r.fields).success) &&
    StaySearchSchema.safeParse(r.search).success &&
    OfferSchema.safeParse(r.offer).success &&
    (r.travelers === null || z.array(TravelerSchema).safeParse(r.travelers).success) &&
    (r.contact === null || ContactSchema.safeParse(r.contact).success) &&
    (r.priceChange === null || PriceChangeSchema.safeParse(r.priceChange).success) &&
    money(r.total) &&
    money(r.acknowledgedTotal) &&
    object(r.digests)
  );
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** For Node tests: the same contract over a variable. */
export function createMemoryStore(initial: StayRecord | null = null): StayStore & { purged: number; saves: number } {
  let record = initial === null ? null : clone(initial);
  const store = {
    purged: 0,
    saves: 0,
    // Read through the same guard as the durable store.
    load: () => (record === null || !isStayRecord(record) ? null : clone(record)),
    save(r: StayRecord) {
      store.saves += 1;
      record = clone(r);
    },
    async purge() {
      store.purged += 1;
      record = null;
    },
  };
  return store;
}

/** The SQLite-backed synchronous KV storage of a Durable Object. */
export function createDurableStore(storage: DurableObjectStorage): StayStore {
  return {
    load() {
      const value = storage.kv.get<unknown>(STAY_KEY);
      return isStayRecord(value) ? value : null;
    },
    save(record) {
      storage.kv.put(STAY_KEY, record);
    },
    // Data first: if deleting it fails, the alarm is still set and the purge runs again.
    async purge() {
      await storage.deleteAll();
      await storage.deleteAlarm();
    },
  };
}

/**
 * The browser's view of a stay: no shopping id, owner digest, partner search id, fields or digests. The fields only
 * say which saved contact value is the email address (`contactEmail`).
 */
export function toView(r: StayRecord): StayView {
  const name = r.hotelName === null ? null : r.hotelName.trim();
  return {
    stayId: r.stayId,
    state: r.state,
    expiresAt: new Date(r.expiresAt).toISOString(),
    hotel: { id: r.propertyId, name: name === null || name.length === 0 ? null : name },
    search: {
      checkIn: r.search.checkIn,
      checkOut: r.search.checkOut,
      nights: r.search.nights,
      rooms: r.search.rooms.map((room) => ({ adults: room.adults, children: [...room.children] })),
      searchId: r.search.searchId,
      currency: r.search.currency,
    },
    offer: clone(r.offer),
    total: { ...r.total },
    acknowledgedTotal: { ...r.acknowledgedTotal },
    dueAtHotel: r.dueAtHotel === null ? null : [...r.dueAtHotel],
    travelers: r.travelers === null ? null : clone(r.travelers),
    contact: r.contact === null ? null : clone(r.contact),
    contactEmail: contactEmail(r.fields, r.contact),
    priceChange: r.priceChange === null ? null : clone(r.priceChange),
    failure: r.failure,
  };
}
