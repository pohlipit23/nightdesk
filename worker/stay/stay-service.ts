// One stay operation at a time, with every input and output injected so it runs in tests with fakes. Each operation:
// owner check, then the machine's `allows`, then at most the partner calls its row names, then the machine, then
// persist and re-arm the alarm. The StaySession Durable Object wraps every mutating call in its serial lock.
import type { ApiError, ApiErrorCode } from "../../shared/errors";
import type { Money } from "../../shared/schemas/search";
import {
  FieldsResponseSchema,
  isExpirableState,
  type AcknowledgePriceRequest,
  type Contact,
  type FieldDef,
  type FieldScope,
  type SaveContactRequest,
  type SaveTravelersRequest,
  type StayState,
  type Traveler,
} from "../../shared/schemas/stay";
import { moneyEquals } from "../../shared/stay-money";
import { latestTodayIso, limitFieldErrors, validateContact, validateTravelers } from "../../shared/stay-rules";
import { GUEST_MESSAGES, contextFieldKey, mapPartnerFailure, mapShoppingFailure, type LogEntry, type MappedFailure, type ShoppingRoute } from "../partner/errors";
import { normalizeRooms } from "../partner/normalize";
import type { PartnerCallContext, PartnerClient } from "../partner/partner-client";
import { PartnerFailureError, type PartnerFailure } from "../partner/schemas";
import type { CreateStayCommand, StayErrorStatus, StayResult } from "./api";
import { fieldKeys, pickValues } from "./fields";
import { allows, transition, type MachineState, type StayEvent, type StayOperation } from "./machine";
import { toView, type StayRecord, type StayStore } from "./store";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY_MS = 24 * HOUR;
/** The hold when the cart sends no usable expire_at (R06.10.2), and the provisional expiry while the cart is open. */
export const HOLD_DEFAULT_MS = 30 * MINUTE;
export const HOLD_MIN_MS = MINUTE;
export const HOLD_MAX_MS = DAY_MS;
/** Guest details are kept at most this long after creation (R06.1.7). */
export const PURGE_AFTER_MS = DAY_MS;
const REGISTRY_ATTEMPTS = 3;
const LANGUAGE = "en-US" as const;

export const STAY_NOT_FOUND_MESSAGE = "No such door on this floor.";
export const NOT_REFUNDABLE_MESSAGE = "Only free-cancellation rates can be booked.";
export const LOAD_FIELDS_FIRST_MESSAGE = "Load the guest fields first.";
export const CHECK_FIELDS_MESSAGE = "Check the marked details.";
export const PRICE_MOVED_MESSAGE = "The price has changed again. Reload to see it.";
export const PARTNER_REJECTED_MESSAGE = "The booking system did not accept these details. Check them and save again.";
export const PARTNER_REJECTED_FIELD_MESSAGE = "The booking system did not accept this detail. Check it and save again.";

export function invalidStateMessage(state: StayState): string {
  return `This stay is ${state.replace(/_/g, " ")}.`;
}

export interface TransitionLog {
  stay: "transition";
  from: StayState;
  to: StayState;
  correlationId: string;
}

/** The registry entry of this stay, addressed by the owner digest. Failures are the caller's to swallow. */
export interface StayRegistryPort {
  setExpiry(stayId: string, ownerDigest: string, expiresAt: number, now: number): Promise<boolean>;
  close(stayId: string, ownerDigest: string, now: number): Promise<void>;
}

export interface HotelFacts {
  name: string | null;
  dueAtHotel: string[] | null;
}

export interface StayDeps {
  store: StayStore;
  partner: PartnerClient;
  /** Epoch ms. */
  now: () => number;
  /** Correlation ids for work no request started (the alarm). */
  genId: () => string;
  /** SHA-256 hex of a string. */
  digest: (text: string) => Promise<string>;
  scheduleAlarm: (at: number) => void | Promise<void>;
  /** Transition log: state names and the correlation id only (R06.9.3). */
  log: (entry: TransitionLog) => void;
  registry?: StayRegistryPort;
  /** Hotel name and due-at-hotel lines on create. Any failure is read as unknown (R06.10.6). */
  readHotel?: (propertyId: string, ctx: PartnerCallContext) => Promise<HotelFacts>;
  /** Where partner failure mapping logs contract failures and rejected keys; console when absent. */
  partnerLog?: (entry: LogEntry) => void;
}

export interface StayService {
  create(cmd: CreateStayCommand): Promise<StayResult>;
  get(owner: string): StayResult;
  fields(owner: string, correlationId: string): Promise<StayResult<FieldDef[]>>;
  saveTravelers(owner: string, body: SaveTravelersRequest, correlationId: string): Promise<StayResult>;
  saveContact(owner: string, body: SaveContactRequest, correlationId: string): Promise<StayResult>;
  prebook(owner: string, correlationId: string): Promise<StayResult>;
  acknowledge(owner: string, body: AcknowledgePriceRequest, correlationId: string): Promise<StayResult>;
  alarm(): Promise<void>;
}

/**
 * The hold expiry from the cart's expire_at: an ISO date-time clamped to [heldAt + 1 min, heldAt + 24 h], or
 * heldAt + 30 min when it is absent or unreadable (R06.10.2).
 */
export function clampHoldExpiry(expireAt: string | null | undefined, heldAt: number): number {
  const parsed = typeof expireAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(expireAt) ? Date.parse(expireAt) : NaN;
  if (!Number.isFinite(parsed)) return heldAt + HOLD_DEFAULT_MS;
  return Math.min(heldAt + HOLD_MAX_MS, Math.max(heldAt + HOLD_MIN_MS, parsed));
}

/** The one alarm a stay object has: the hold expiry while the state can lapse, else the purge time. */
export function nextAlarmAt(record: Pick<StayRecord, "state" | "expiresAt" | "purgeAt">): number {
  return isExpirableState(record.state) ? Math.min(record.expiresAt, record.purgeAt) : record.purgeAt;
}

// Keys sorted at every level, so equal inputs give equal text whatever order the browser sent.
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function trimmedValues(values: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]));
}

function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / DAY_MS);
}

function machineOf(r: StayRecord): MachineState {
  return {
    state: r.state,
    total: r.total,
    acknowledgedTotal: r.acknowledgedTotal,
    priceChange: r.priceChange,
    travelersSaved: r.travelers !== null,
    contactSaved: r.contact !== null,
    failure: r.failure,
  };
}

function asFailure(e: unknown): PartnerFailure {
  // Anything that is not a partner failure is a fault on our side: answered as internal, never as a partner reply.
  return e instanceof PartnerFailureError ? e.failure : { kind: "config" };
}

function isGone(f: PartnerFailure): boolean {
  return f.kind === "http" && (f.status === 404 || f.status === 410);
}

function isRejection(f: PartnerFailure): boolean {
  return f.kind === "http" && (f.status === 400 || f.status === 422);
}

const TERMINAL: ReadonlySet<StayState> = new Set<StayState>(["expired", "failed"]);

export function createStayService(deps: StayDeps): StayService {
  const fixture = () => deps.partner.isFixture;

  function err<T>(
    status: StayErrorStatus,
    code: ApiErrorCode,
    message: string,
    correlationId: string,
    extra: { fields?: Record<string, string>; retryAfter?: number } = {},
  ): StayResult<T> {
    const error: ApiError = {
      code,
      message,
      ...(extra.retryAfter === undefined ? {} : { retryAfter: extra.retryAfter }),
      ...(extra.fields === undefined ? {} : { fields: extra.fields }),
      correlationId,
    };
    return { ok: false, status, error, ...(extra.retryAfter === undefined ? {} : { retryAfter: extra.retryAfter }), fixture: fixture() };
  }

  function fromMapped<T>(mapped: MappedFailure): StayResult<T> {
    const e = mapped.body.error;
    return err<T>(mapped.status, e.code, e.message, e.correlationId, e.retryAfter === undefined ? {} : { retryAfter: e.retryAfter });
  }

  function ok<T>(data: T, status: 200 | 201 = 200): StayResult<T> {
    return { ok: true, status, data, fixture: fixture() };
  }

  function partnerCtx(r: StayRecord, correlationId: string): PartnerCallContext {
    return {
      language: LANGUAGE,
      currency: r.search.currency,
      vertical: "hotel",
      ...(r.shoppingId === null ? {} : { shoppingId: r.shoppingId }),
      correlationHint: correlationId,
    };
  }

  function mapOptions(route: string) {
    return { route, ...(deps.partnerLog ? { log: deps.partnerLog } : {}) };
  }

  async function closeRegistry(r: StayRecord): Promise<void> {
    if (!deps.registry) return;
    try {
      await deps.registry.close(r.stayId, r.ownerDigest, deps.now());
    } catch {
      // The registry also lets an entry lapse at its own expiry; a missed close only delays that.
    }
  }

  async function recordExpiry(r: StayRecord): Promise<void> {
    if (!deps.registry) return;
    for (let attempt = 0; attempt < REGISTRY_ATTEMPTS; attempt += 1) {
      try {
        if (await deps.registry.setExpiry(r.stayId, r.ownerDigest, r.expiresAt, deps.now())) return;
      } catch {
        // Retried; the route repeats the write after the answer.
      }
    }
  }

  /** Applies an event to the record in place. Logs one line per state passed through. */
  function apply(r: StayRecord, event: StayEvent, correlationId: string): boolean {
    const result = transition(machineOf(r), event);
    if (!result.ok) return false;
    let from = r.state;
    for (const to of result.path) {
      deps.log({ stay: "transition", from, to, correlationId });
      from = to;
    }
    const next = result.next;
    r.state = next.state;
    r.total = next.total;
    r.acknowledgedTotal = next.acknowledgedTotal;
    r.priceChange = next.priceChange;
    r.failure = next.failure;
    return true;
  }

  async function persist(r: StayRecord, before: StayState): Promise<void> {
    deps.store.save(r);
    await deps.scheduleAlarm(nextAlarmAt(r));
    if (TERMINAL.has(r.state) && !TERMINAL.has(before)) await closeRegistry(r);
  }

  type Begun = { record: StayRecord } | { result: StayResult<never> };

  // Owner first (R06.1.3), then a hold that has run out lapses before anything else is decided, then `allows`.
  async function begin(owner: string, op: StayOperation, correlationId: string): Promise<Begun> {
    const record = deps.store.load();
    if (record === null || record.ownerDigest !== owner || deps.now() >= record.purgeAt) {
      return { result: err(404, "not_found", STAY_NOT_FOUND_MESSAGE, correlationId) };
    }
    if (allows(record.state, "expire") && deps.now() >= record.expiresAt) {
      const before = record.state;
      if (apply(record, { type: "EXPIRE" }, correlationId)) await persist(record, before);
    }
    if (!allows(record.state, op)) {
      return { result: err(409, "invalid_state", invalidStateMessage(record.state), correlationId) };
    }
    return { record };
  }

  async function expireNow(r: StayRecord, correlationId: string): Promise<StayResult<never>> {
    const before = r.state;
    if (apply(r, { type: "EXPIRE" }, correlationId)) await persist(r, before);
    return err(409, "invalid_state", invalidStateMessage(r.state), correlationId);
  }

  // A failure of any call after the cart (R06.10.3, R06.10.12): the cart is gone -> expired; a rejected value on a
  // save -> 400 naming the field when the partner's context names a stored key; anything else is the mapped error and
  // the state stays as it was.
  async function laterFailure<T>(
    r: StayRecord,
    e: unknown,
    route: ShoppingRoute,
    correlationId: string,
    rejection?: { scope: FieldScope; prefix: string },
  ): Promise<StayResult<T>> {
    const f = asFailure(e);
    if (isGone(f)) return expireNow(r, correlationId);
    if (rejection && isRejection(f)) {
      const key = contextFieldKey(f, fieldKeys(r.fields ?? [], rejection.scope));
      return err(400, "invalid_request", PARTNER_REJECTED_MESSAGE, correlationId, key === undefined ? {} : {
        fields: { [`${rejection.prefix}.${key}`]: PARTNER_REJECTED_FIELD_MESSAGE },
      });
    }
    return fromMapped(mapShoppingFailure(f, () => correlationId, { ...mapOptions(route), route }));
  }

  async function readHotel(propertyId: string, ctx: PartnerCallContext): Promise<HotelFacts> {
    if (!deps.readHotel) return { name: null, dueAtHotel: null };
    try {
      const facts = await deps.readHotel(propertyId, ctx);
      const name = typeof facts.name === "string" && facts.name.trim().length > 0 ? facts.name.trim() : null;
      return { name, dueAtHotel: Array.isArray(facts.dueAtHotel) ? [...facts.dueAtHotel] : null };
    } catch {
      return { name: null, dueAtHotel: null };
    }
  }

  return {
    async create(cmd) {
      const cid = cmd.correlationId;
      // Defensive: a stay id is used once. Answered without touching the existing record.
      if (deps.store.load() !== null) return err(500, "internal", GUEST_MESSAGES.internal, cid);
      const req = cmd.request;
      const currency = req.search.currency;
      const ctx: PartnerCallContext = { language: LANGUAGE, currency, correlationHint: cid };

      // Re-fetch the offers: the browser's copy is never trusted for price or terms (R06.2.1).
      let offers;
      try {
        offers = normalizeRooms(await deps.partner.rooms(cmd.partnerSearchId, req.propertyId, ctx), currency).offers;
      } catch (e) {
        const f = asFailure(e);
        // The search context makes a 4xx on the rooms call a lapsed search (410).
        const withContext = f.kind === "http" ? { ...f, searchContext: true } : f;
        return fromMapped(mapPartnerFailure(withContext, () => cid, mapOptions("rooms")));
      }
      const offer = offers.find((o) => o.id === req.offerId);
      if (!offer) return err(409, "offer_unavailable", GUEST_MESSAGES.offer_unavailable, cid);
      if (!offer.refundable) return err(400, "invalid_request", NOT_REFUNDABLE_MESSAGE, cid);

      const hotel = await readHotel(req.propertyId, ctx);
      const createdAt = deps.now();
      const record: StayRecord = {
        version: 1,
        stayId: cmd.stayId,
        ownerDigest: cmd.ownerDigest,
        state: "created",
        failure: null,
        createdAt,
        heldAt: null,
        expiresAt: createdAt + HOLD_DEFAULT_MS,
        purgeAt: createdAt + PURGE_AFTER_MS,
        propertyId: req.propertyId,
        partnerSearchId: cmd.partnerSearchId,
        offerId: req.offerId,
        search: {
          checkIn: req.search.checkIn,
          checkOut: req.search.checkOut,
          nights: nightsBetween(req.search.checkIn, req.search.checkOut),
          rooms: req.search.rooms.map((r) => ({ adults: r.adults, children: [...r.children] })),
          searchId: req.searchId,
          currency,
        },
        offer,
        hotelName: hotel.name,
        dueAtHotel: hotel.dueAtHotel,
        shoppingId: null,
        total: offer.total,
        acknowledgedTotal: offer.total,
        priceChange: null,
        fields: null,
        travelers: null,
        contact: null,
        digests: {},
      };
      await persist(record, "created");

      let cart;
      try {
        cart = await deps.partner.openCart(req.propertyId, { searchId: cmd.partnerSearchId, offerId: req.offerId }, ctx);
      } catch (e) {
        // No retry: a second cart could place a second hold (R06.2.7).
        apply(record, { type: "HOLD_FAILED" }, cid);
        await persist(record, "created");
        return fromMapped(mapShoppingFailure(asFailure(e), () => cid, { ...mapOptions("cart"), route: "cart" }));
      }

      const heldAt = deps.now();
      record.shoppingId = cart.shoppingId;
      record.heldAt = heldAt;
      record.expiresAt = clampHoldExpiry(cart.expiresAt, heldAt);
      const held: Money = cart.total ?? offer.total;
      apply(record, { type: "HOLD_PLACED", total: held, priceChanged: cart.priceChanged || !moneyEquals(held, offer.total) }, cid);
      await persist(record, "created");
      // The durable record of the slot: the registry learns the real expiry before the guest hears of the stay.
      await recordExpiry(record);
      return ok(toView(record), 201);
    },

    get(owner) {
      const record = deps.store.load();
      if (record === null || record.ownerDigest !== owner || deps.now() >= record.purgeAt) {
        return err(404, "not_found", STAY_NOT_FOUND_MESSAGE, deps.genId());
      }
      return ok(toView(record));
    },

    async fields(owner, cid) {
      const begun = await begin(owner, "fields", cid);
      if ("result" in begun) return begun.result;
      const r = begun.record;
      if (r.fields !== null) return ok(r.fields);
      const ctx = partnerCtx(r, cid);
      let fields: FieldDef[];
      try {
        const travelers = await deps.partner.shoppingOptions("travelers", ctx);
        const contact = await deps.partner.shoppingOptions("booking-contacts", ctx);
        fields = [...travelers, ...contact];
      } catch (e) {
        return laterFailure(r, e, "options", cid);
      }
      const checked = FieldsResponseSchema.safeParse({ fields });
      if (!checked.success) {
        const fieldPath = checked.error.issues[0]?.path.map(String).join(".") ?? "fields";
        return fromMapped(mapPartnerFailure({ kind: "contract", fieldPath, correlationId: cid }, () => cid, mapOptions("options")));
      }
      r.fields = checked.data.fields;
      await persist(r, r.state);
      return ok(r.fields);
    },

    async saveTravelers(owner, body, cid) {
      const begun = await begin(owner, "saveTravelers", cid);
      if ("result" in begun) return begun.result;
      const r = begun.record;
      const fields = r.fields;
      if (fields === null) return err(409, "invalid_state", LOAD_FIELDS_FIRST_MESSAGE, cid);

      const input: Traveler[] = body.travelers.map((t) => ({
        room: t.room,
        type: t.type,
        ...(t.age === undefined ? {} : { age: t.age }),
        values: trimmedValues(t.values),
      }));
      const digest = await deps.digest(canonicalJson(input));
      if (r.travelers !== null && r.digests.travelers === digest) return ok(toView(r));

      const problems = validateTravelers(fields, input, r.search, r.offer.rooms, { todayIso: latestTodayIso(deps.now()) });
      if (Object.keys(problems).length > 0) {
        return err(400, "invalid_request", CHECK_FIELDS_MESSAGE, cid, { fields: limitFieldErrors(problems) });
      }
      const travelers = input.map((t) => ({ ...t, values: pickValues(t.values, fields, "traveler") }));
      try {
        await deps.partner.setTravelers(travelers, fields, partnerCtx(r, cid));
      } catch (e) {
        return laterFailure(r, e, "travelers", cid, { scope: "traveler", prefix: "t0" });
      }
      const before = r.state;
      if (!apply(r, { type: "TRAVELERS_ACCEPTED" }, cid)) return err(409, "invalid_state", invalidStateMessage(r.state), cid);
      r.travelers = travelers;
      r.digests = { ...r.digests, travelers: digest };
      await persist(r, before);
      return ok(toView(r));
    },

    async saveContact(owner, body, cid) {
      const begun = await begin(owner, "saveContact", cid);
      if ("result" in begun) return begun.result;
      const r = begun.record;
      const fields = r.fields;
      if (fields === null) return err(409, "invalid_state", LOAD_FIELDS_FIRST_MESSAGE, cid);

      const input: Contact = { values: trimmedValues(body.values) };
      const digest = await deps.digest(canonicalJson(input));
      if (r.contact !== null && r.digests.contact === digest) return ok(toView(r));

      const problems = validateContact(fields, input, { todayIso: latestTodayIso(deps.now()) });
      if (Object.keys(problems).length > 0) {
        return err(400, "invalid_request", CHECK_FIELDS_MESSAGE, cid, { fields: limitFieldErrors(problems) });
      }
      const contact: Contact = { values: pickValues(input.values, fields, "contact") };
      try {
        await deps.partner.setContact(contact, fields, partnerCtx(r, cid));
      } catch (e) {
        return laterFailure(r, e, "contact", cid, { scope: "contact", prefix: "c" });
      }
      const before = r.state;
      if (!apply(r, { type: "CONTACT_ACCEPTED" }, cid)) return err(409, "invalid_state", invalidStateMessage(r.state), cid);
      r.contact = contact;
      r.digests = { ...r.digests, contact: digest };
      await persist(r, before);
      return ok(toView(r));
    },

    async prebook(owner, cid) {
      const begun = await begin(owner, "prebook", cid);
      if ("result" in begun) return begun.result;
      const r = begun.record;
      // Already confirmed: the same answer, no second partner call (R06.1.5).
      if (r.state === "ready_for_payment") return ok(toView(r));

      let result;
      try {
        result = await deps.partner.prebook(partnerCtx(r, cid));
      } catch (e) {
        return laterFailure(r, e, "prebook", cid);
      }
      const before = r.state;
      const event: StayEvent =
        result.errorItemCount > 0 ? { type: "PREBOOK_ERROR_ITEMS" } : { type: "PREBOOK_CONFIRMED", total: result.total ?? r.total };
      if (!apply(r, event, cid)) return err(409, "invalid_state", invalidStateMessage(r.state), cid);
      await persist(r, before);
      // The state carries the outcome, error items included: the SPA routes by it (R06.6.3).
      return ok(toView(r));
    },

    async acknowledge(owner, body, cid) {
      const record = deps.store.load();
      if (record !== null && record.ownerDigest === owner && deps.now() < record.purgeAt && record.state !== "price_changed") {
        const digest = await deps.digest(canonicalJson({ amount: body.total.amount, currency: body.total.currency.toUpperCase() }));
        // The same acknowledgement after it succeeded: the stay has already resumed.
        if (record.digests.acknowledge === digest) return ok(toView(record));
      }
      const begun = await begin(owner, "acknowledge", cid);
      if ("result" in begun) return begun.result;
      const r = begun.record;
      const digest = await deps.digest(canonicalJson({ amount: body.total.amount, currency: body.total.currency.toUpperCase() }));
      const before = r.state;
      // Only the total the guest was shown can be accepted; anything else means the price moved again (R06.7.4).
      if (!apply(r, { type: "ACKNOWLEDGE", total: body.total }, cid)) return err(409, "invalid_state", PRICE_MOVED_MESSAGE, cid);
      r.digests = { ...r.digests, acknowledge: digest };
      await persist(r, before);
      return ok(toView(r));
    },

    // Idempotent: acts only on deadlines that have passed, so a retried alarm does nothing twice.
    async alarm() {
      const r = deps.store.load();
      if (r === null) return;
      const now = deps.now();
      if (now >= r.purgeAt) {
        if (!TERMINAL.has(r.state)) await closeRegistry(r);
        await deps.store.purge();
        return;
      }
      if (allows(r.state, "expire") && now >= r.expiresAt) {
        const before = r.state;
        if (apply(r, { type: "EXPIRE" }, deps.genId())) {
          await persist(r, before);
          return;
        }
      }
      await deps.scheduleAlarm(nextAlarmAt(r));
    },
  };
}
