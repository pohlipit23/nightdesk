// One stay record per StaySession object, kept under a single key so every write is atomic. The record holds what
// never leaves the object (shopping id, owner digest, partner search id, fields, digests); toView is the only way
// out and it drops all of those.
import type { Offer } from "../../shared/schemas/offer";
import type { Money } from "../../shared/schemas/search";
import {
  STAY_STATES,
  type Contact,
  type FieldDef,
  type PriceChange,
  type StayFailure,
  type StaySearch,
  type StayState,
  type StayView,
  type Traveler,
} from "../../shared/schemas/stay";

export const STAY_KEY = "stay";

export interface StayDigests {
  travelers?: string;
  contact?: string;
  acknowledge?: string;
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
}

export interface StayStore {
  load(): StayRecord | null;
  save(record: StayRecord): void;
  /** Removes everything the object stores, including its alarm (R06.1.7). */
  purge(): Promise<void>;
}

const STATES: ReadonlySet<string> = new Set(STAY_STATES);

// A stored value from another version, or a damaged one, reads as no stay: the guest gets 404, never a crash.
export function isStayRecord(value: unknown): value is StayRecord {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    r.version === 1 &&
    typeof r.stayId === "string" &&
    typeof r.ownerDigest === "string" &&
    typeof r.state === "string" &&
    STATES.has(r.state) &&
    typeof r.expiresAt === "number" &&
    typeof r.purgeAt === "number" &&
    typeof r.search === "object" &&
    r.search !== null &&
    typeof r.offer === "object" &&
    r.offer !== null &&
    typeof r.total === "object" &&
    r.total !== null &&
    typeof r.acknowledgedTotal === "object" &&
    r.acknowledgedTotal !== null &&
    typeof r.digests === "object" &&
    r.digests !== null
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
    load: () => (record === null ? null : clone(record)),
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
    async purge() {
      await storage.deleteAlarm();
      await storage.deleteAll();
    },
  };
}

/** The browser's view of a stay: no shopping id, owner digest, partner search id, fields or digests. */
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
    priceChange: r.priceChange === null ? null : clone(r.priceChange),
    failure: r.failure,
  };
}
