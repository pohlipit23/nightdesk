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
  type StayView,
  type Traveler,
} from "../../shared/schemas/stay";
import { freeWindowStatus } from "../../shared/cancellation-timeline";
import { moneyEquals } from "../../shared/stay-money";
import { latestTodayIso, leadIndex, limitFieldErrors, offerFitsSearch, validateContact, validateTravelers } from "../../shared/stay-rules";
import {
  GUEST_MESSAGES,
  contextFieldRef,
  mapPartnerFailure,
  mapShoppingFailure,
  type ContextFieldRef,
  type LogEntry,
  type MappedFailure,
  type ShoppingRoute,
} from "../partner/errors";
import { normalizeRooms } from "../partner/normalize";
import type { PartnerCallContext, PartnerClient } from "../partner/partner-client";
import { PartnerFailureError, type PartnerFailure } from "../partner/schemas";
import type { CreateStayCommand, StayErrorStatus, StayResult } from "./api";
import { fieldKeys, pickValues } from "./fields";
import { allows, transition, type MachineState, type StayEvent, type StayOperation } from "./machine";
import { toView, type StayRecord, type StayStore } from "./store";
import { OfferSchema } from "../../shared/schemas/offer";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY_MS = 24 * HOUR;
/** The hold when the cart sends no usable expire_at (R06.10.2), and the provisional expiry while the cart is open. */
export const HOLD_DEFAULT_MS = 30 * MINUTE;
export const HOLD_MIN_MS = MINUTE;
/** The hotel name and fees are optional on a stay, so the lookup never holds up the supplier hold longer than this. */
export const HOTEL_LOOKUP_DEADLINE_MS = 2_500;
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

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("deadline")), ms);
  });
  // A lookup that fails after the deadline has already been read as unknown.
  work.catch(() => undefined);
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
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
  /** Longest create waits for `readHotel` before reading the hotel as unknown. Defaults to HOTEL_LOOKUP_DEADLINE_MS. */
  hotelLookupDeadlineMs?: number;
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
  const parsed = parseIsoDateTime(expireAt);
  if (parsed === undefined) return heldAt + HOLD_DEFAULT_MS;
  return Math.min(heldAt + HOLD_MAX_MS, Math.max(heldAt + HOLD_MIN_MS, parsed));
}

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

// A full ISO 8601 date-time with a zone, on a real calendar day: "2026-02-30T12:00Z" is not a date, so it falls back.
function parseIsoDateTime(value: string | null | undefined): number | undefined {
  if (typeof value !== "string") return undefined;
  const m = ISO_DATE_TIME.exec(value);
  if (!m) return undefined;
  const [year, month, day, hour, minute, second] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number) as [number, number, number, number, number, number];
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return undefined;
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** How soon a registry write that failed at create is tried again; well inside the registry's provisional minute. */
export const REGISTRY_RETRY_MS = 10_000;

/**
 * The one alarm a stay object has: the hold expiry while the state can lapse, else the purge time, or sooner when the
 * registry still has to learn the real expiry.
 */
export function nextAlarmAt(record: Pick<StayRecord, "state" | "expiresAt" | "purgeAt" | "registryRetryAt">): number {
  const deadline = isExpirableState(record.state) ? Math.min(record.expiresAt, record.purgeAt) : record.purgeAt;
  const retry = record.registryRetryAt;
  return typeof retry === "number" && isExpirableState(record.state) ? Math.min(deadline, retry) : deadline;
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

/** The section a save failure belongs to, and how many travelers the save sent. */
interface Rejection {
  scope: FieldScope;
  count: number;
  /**
   * The lead guest's index in the travelers sent. Only the lead carries values (spec 06, amended 2026-11-21, owner
   * UAT), so a refused traveler key with no index can only be the lead's.
   */
  lead?: number;
  /** Restores the last confirmed save after a definite refusal. */
  undo?: () => void;
}

export const TOO_MANY_STAYS_MESSAGE = "The desk can only hold three rooms for you. Wait until a hold lapses.";
/** The longest the cart call can take; the registry counts the slot from creation for this plus the longest hold. */
export const CART_GRACE_MS = 60_000;
const REGISTRY_REFUSED_RETRY_S = 60;
export const SAVE_AGAIN_MESSAGE = "Save the guest details again before continuing.";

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

  async function recordExpiry(r: StayRecord, attempts = REGISTRY_ATTEMPTS): Promise<boolean> {
    if (!deps.registry) return true;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        if (await deps.registry.setExpiry(r.stayId, r.ownerDigest, r.expiresAt, deps.now())) return true;
      } catch {
        // Retried; the route repeats the write after the answer.
      }
    }
    return false;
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

  async function persist(r: StayRecord, before: StayState, closeSlot = true): Promise<void> {
    deps.store.save(r);
    await deps.scheduleAlarm(nextAlarmAt(r));
    if (closeSlot && TERMINAL.has(r.state) && !TERMINAL.has(before)) await closeRegistry(r);
  }

  // After a partner call the clock may have passed a deadline while the alarm waited behind this call: the retention
  // deadline drops the stay, the hold deadline expires it. Undefined when neither has passed.
  async function deadlinePassed(r: StayRecord, correlationId: string): Promise<StayResult<never> | undefined> {
    const now = deps.now();
    if (now >= r.purgeAt) {
      await deps.store.purge();
      return err(404, "not_found", STAY_NOT_FOUND_MESSAGE, correlationId);
    }
    if (allows(r.state, "expire") && now >= r.expiresAt) return expireNow(r, correlationId);
    return undefined;
  }

  type Begun = { record: StayRecord } | { result: StayResult<never> };

  // Owner first (R06.1.3), then a hold that has run out lapses before anything else is decided.
  async function loadOwned(owner: string, correlationId: string): Promise<Begun> {
    const record = deps.store.load();
    if (record === null || record.ownerDigest !== owner || deps.now() >= record.purgeAt) {
      return { result: err(404, "not_found", STAY_NOT_FOUND_MESSAGE, correlationId) };
    }
    if (allows(record.state, "expire") && deps.now() >= record.expiresAt) {
      const before = record.state;
      if (apply(record, { type: "EXPIRE" }, correlationId)) {
        record.registryRetryAt = null;
        await persist(record, before);
      }
    }
    return { record };
  }

  // loadOwned, then `allows` (R06.1.4).
  async function begin(owner: string, op: StayOperation, correlationId: string): Promise<Begun> {
    const owned = await loadOwned(owner, correlationId);
    if ("result" in owned) return owned;
    const record = owned.record;
    if (!allows(record.state, op)) {
      return { result: err(409, "invalid_state", invalidStateMessage(record.state), correlationId) };
    }
    return { record };
  }

  // Before a replacement save: until it succeeds the partner may hold either version, so replays are off and prebook
  // waits for a confirmed save of the section.
  // Returns how to undo the mark when the partner definitely did not apply the replacement (a rejection or a 429).
  function markUnconfirmed(r: StayRecord, section: "travelers" | "contact"): () => void {
    const saved = section === "travelers" ? r.travelers !== null : r.contact !== null;
    if (!saved || r.unconfirmed?.[section]) return () => undefined;
    const previous = r.digests[section];
    const digests = { ...r.digests };
    delete digests[section];
    r.digests = digests;
    r.unconfirmed = { ...r.unconfirmed, [section]: true };
    deps.store.save(r);
    return () => {
      r.digests = { ...r.digests, ...(previous === undefined ? {} : { [section]: previous }) };
      r.unconfirmed = { ...r.unconfirmed, [section]: false };
      deps.store.save(r);
    };
  }

  async function expireNow(r: StayRecord, correlationId: string): Promise<StayResult<never>> {
    const before = r.state;
    if (apply(r, { type: "EXPIRE" }, correlationId)) await persist(r, before);
    return err(409, "invalid_state", invalidStateMessage(r.state), correlationId);
  }

  // The input a partner rejection points at: the contact field, or the traveler the partner's path names. With several
  // travelers and no position the guest gets the form-level message rather than a guess.
  function rejectionInputKey(rejection: Rejection, ref: ContextFieldRef): string | undefined {
    if (rejection.scope === "contact") return `c.${ref.key}`;
    if (ref.index !== undefined) return ref.index < rejection.count ? `t${ref.index}.${ref.key}` : undefined;
    if (rejection.count === 1) return `t0.${ref.key}`;
    return rejection.lead === undefined ? undefined : `t${rejection.lead}.${ref.key}`;
  }

  // A failure of any call after the cart (R06.10.3, R06.10.12): the cart is gone -> expired; a rejected value on a
  // save -> 400 naming the field when the partner's context names a stored key; anything else is the mapped error and
  // the state stays as it was.
  async function laterFailure<T>(
    r: StayRecord,
    e: unknown,
    route: ShoppingRoute,
    correlationId: string,
    rejection?: Rejection,
  ): Promise<StayResult<T>> {
    const f = asFailure(e);
    if (isGone(f)) return expireNow(r, correlationId);
    // The partner refused the replacement outright: what it held before still stands.
    if (rejection?.undo && (isRejection(f) || (f.kind === "http" && f.status === 429))) rejection.undo();
    if (rejection && isRejection(f)) {
      const ref = contextFieldRef(f, fieldKeys(r.fields ?? [], rejection.scope), rejection.scope, rejection.count);
      const inputKey = ref === undefined ? undefined : rejectionInputKey(rejection, ref);
      return err(400, "invalid_request", PARTNER_REJECTED_MESSAGE, correlationId, inputKey === undefined ? {} : {
        fields: { [inputKey]: PARTNER_REJECTED_FIELD_MESSAGE },
      });
    }
    return fromMapped(mapShoppingFailure(f, () => correlationId, { ...mapOptions(route), route }));
  }

  async function readHotel(propertyId: string, ctx: PartnerCallContext): Promise<HotelFacts> {
    if (!deps.readHotel) return { name: null, dueAtHotel: null };
    try {
      const facts = await withDeadline(deps.readHotel(propertyId, ctx), deps.hotelLookupDeadlineMs ?? HOTEL_LOOKUP_DEADLINE_MS);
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
      // Refundable alone is not enough: a free-cancellation window that has already closed cannot be booked either.
      if (!offer.refundable || freeWindowStatus(offer, deps.now()).kind === "ended") return err(400, "invalid_request", NOT_REFUNDABLE_MESSAGE, cid);
      // The offer as the view will publish it: anything the shared schema refuses is the partner's, refused before a hold.
      if (!OfferSchema.safeParse(offer).success) {
        return fromMapped(mapPartnerFailure({ kind: "contract", fieldPath: "offer", correlationId: cid }, () => cid, mapOptions("rooms")));
      }
      // An offer whose rooms cannot take the searched party could never pass the ledger: no hold is placed for it.
      if (!offerFitsSearch(req.search, offer.rooms)) return err(409, "offer_unavailable", GUEST_MESSAGES.offer_unavailable, cid);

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
      // Before the hold exists the registry must count this slot for the longest a hold can last (from the end of the
      // cart call), so a lost reconciliation later can only over-count, never let a fourth hold in. Without that, no cart.
      if (!(await recordExpiry({ ...record, expiresAt: createdAt + CART_GRACE_MS + HOLD_MAX_MS }, 1))) {
        await deps.store.purge();
        return err(429, "too_many_stays", TOO_MANY_STAYS_MESSAGE, cid, { retryAfter: REGISTRY_REFUSED_RETRY_S });
      }

      let cart;
      try {
        cart = await deps.partner.openCart(req.propertyId, { searchId: cmd.partnerSearchId, offerId: req.offerId }, ctx);
      } catch (e) {
        // No retry: a second cart could place a second hold (R06.2.7). Only a definite refusal (a 4xx) frees the slot:
        // after a timeout, a network error or an unreadable reply the hold may exist, so the slot stays counted.
        const f = asFailure(e);
        apply(record, { type: "HOLD_FAILED" }, cid);
        // Definite: the partner refused (a 4xx), or the call never left (configuration, a missing fixture).
        // Anything else, a plain error thrown after the request left included, may hide a hold.
        const definite =
          e instanceof PartnerFailureError &&
          (f.kind === "config" || f.kind === "fixture_missing" || (f.kind === "http" && f.status >= 400 && f.status < 500));
        await persist(record, "created", definite);
        const mapped = fromMapped<StayView>(mapShoppingFailure(f, () => cid, { ...mapOptions("cart"), route: "cart" }));
        // A hold may exist with an expiry nobody knows: the slot keeps the longest reservation made before the cart.
        return definite ? mapped : { ...mapped, holdUnknown: true };
      }

      const heldAt = deps.now();
      record.shoppingId = cart.shoppingId;
      record.heldAt = heldAt;
      record.expiresAt = clampHoldExpiry(cart.expiresAt, heldAt);
      const held: Money = cart.total ?? offer.total;
      apply(record, { type: "HOLD_PLACED", total: held, priceChanged: cart.priceChanged || !moneyEquals(held, offer.total) }, cid);
      await persist(record, "created");
      // The durable record of the slot: the registry learns the real expiry before the guest hears of the stay. When
      // it cannot, the alarm keeps trying while the registry's provisional reservation still holds the slot.
      if (!(await recordExpiry(record)) && isExpirableState(record.state)) {
        record.registryRetryAt = deps.now() + REGISTRY_RETRY_MS;
        await persist(record, record.state);
      }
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
        const passed = await deadlinePassed(r, cid);
        if (passed) return passed;
        const contact = await deps.partner.shoppingOptions("booking-contacts", ctx);
        fields = [...travelers, ...contact];
      } catch (e) {
        return laterFailure(r, e, "options", cid);
      }
      const late = await deadlinePassed(r, cid);
      if (late) return late;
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
      const lapsed = await deadlinePassed(r, cid);
      if (lapsed) return lapsed;
      if (r.travelers !== null && r.digests.travelers === digest && !r.unconfirmed?.travelers) return ok(toView(r));

      const problems = validateTravelers(fields, input, r.search, r.offer.rooms, { todayIso: latestTodayIso(deps.now()) });
      if (Object.keys(problems).length > 0) {
        return err(400, "invalid_request", CHECK_FIELDS_MESSAGE, cid, { fields: limitFieldErrors(problems) });
      }
      const travelers = input.map((t) => ({ ...t, values: pickValues(t.values, fields, "traveler") }));
      const undo = markUnconfirmed(r, "travelers");
      try {
        await deps.partner.setTravelers(travelers, fields, partnerCtx(r, cid));
      } catch (e) {
        return laterFailure(r, e, "travelers", cid, { scope: "traveler", count: travelers.length, lead: leadIndex(travelers, r.offer.rooms), undo });
      }
      const late = await deadlinePassed(r, cid);
      if (late) return late;
      const before = r.state;
      if (!apply(r, { type: "TRAVELERS_ACCEPTED" }, cid)) return err(409, "invalid_state", invalidStateMessage(r.state), cid);
      r.travelers = travelers;
      r.digests = { ...r.digests, travelers: digest };
      r.unconfirmed = { ...r.unconfirmed, travelers: false };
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
      const lapsed = await deadlinePassed(r, cid);
      if (lapsed) return lapsed;
      if (r.contact !== null && r.digests.contact === digest && !r.unconfirmed?.contact) return ok(toView(r));

      const problems = validateContact(fields, input, { todayIso: latestTodayIso(deps.now()) });
      if (Object.keys(problems).length > 0) {
        return err(400, "invalid_request", CHECK_FIELDS_MESSAGE, cid, { fields: limitFieldErrors(problems) });
      }
      const contact: Contact = { values: pickValues(input.values, fields, "contact") };
      const undo = markUnconfirmed(r, "contact");
      try {
        await deps.partner.setContact(contact, fields, partnerCtx(r, cid));
      } catch (e) {
        return laterFailure(r, e, "contact", cid, { scope: "contact", count: 1, undo });
      }
      const late = await deadlinePassed(r, cid);
      if (late) return late;
      const before = r.state;
      if (!apply(r, { type: "CONTACT_ACCEPTED" }, cid)) return err(409, "invalid_state", invalidStateMessage(r.state), cid);
      r.contact = contact;
      r.digests = { ...r.digests, contact: digest };
      r.unconfirmed = { ...r.unconfirmed, contact: false };
      await persist(r, before);
      return ok(toView(r));
    },

    async prebook(owner, cid) {
      const begun = await begin(owner, "prebook", cid);
      if ("result" in begun) return begun.result;
      const r = begun.record;
      // Already confirmed: the same answer, no second partner call (R06.1.5).
      if (r.state === "ready_for_payment") return ok(toView(r));
      // A replacement save whose outcome is unknown: the partner may check other details than the guest last saw.
      if (r.unconfirmed?.travelers || r.unconfirmed?.contact) return err(409, "invalid_state", SAVE_AGAIN_MESSAGE, cid);

      let result;
      try {
        result = await deps.partner.prebook(partnerCtx(r, cid));
      } catch (e) {
        return laterFailure(r, e, "prebook", cid);
      }
      // The check can finish after the hold ran out while the alarm waited behind it: the hold is gone either way.
      const late = await deadlinePassed(r, cid);
      if (late) return late;
      const before = r.state;
      const event: StayEvent =
        result.errorItemCount > 0 ? { type: "PREBOOK_ERROR_ITEMS" } : { type: "PREBOOK_CONFIRMED", total: result.total ?? r.total };
      if (!apply(r, event, cid)) return err(409, "invalid_state", invalidStateMessage(r.state), cid);
      await persist(r, before);
      // The state carries the outcome, error items included: the SPA routes by it (R06.6.3).
      return ok(toView(r));
    },

    async acknowledge(owner, body, cid) {
      const owned = await loadOwned(owner, cid);
      if ("result" in owned) return owned.result;
      const r = owned.record;
      const digest = await deps.digest(canonicalJson({ amount: body.total.amount, currency: body.total.currency.toUpperCase() }));
      const lapsed = await deadlinePassed(r, cid);
      if (lapsed) return lapsed;
      // The same acknowledgement after it succeeded, while the stay rests where it resumed: the same answer.
      if (r.state === r.digests.acknowledgedTo && r.digests.acknowledge === digest) return ok(toView(r));
      if (!allows(r.state, "acknowledge")) return err(409, "invalid_state", invalidStateMessage(r.state), cid);
      const before = r.state;
      // Only the total the guest was shown can be accepted; anything else means the price moved again (R06.7.4).
      if (!apply(r, { type: "ACKNOWLEDGE", total: body.total }, cid)) return err(409, "invalid_state", PRICE_MOVED_MESSAGE, cid);
      r.digests = { ...r.digests, acknowledge: digest, acknowledgedTo: r.state };
      await persist(r, before);
      return ok(toView(r));
    },

    // Idempotent: acts only on deadlines that have passed, so a retried alarm does nothing twice.
    async alarm() {
      const r = deps.store.load();
      // Nothing readable is stored (or a damaged record): clear whatever is there so no data outlives its alarm.
      if (r === null) {
        await deps.store.purge();
        return;
      }
      const now = deps.now();
      if (now >= r.purgeAt) {
        // Guest data first; the registry close is best effort and holds no guest data. A hold that may still be live
        // (a long hold outlasts the retention deadline) keeps its slot until its own expiry; purging data cancels no cart.
        await deps.store.purge();
        const holdLive = isExpirableState(r.state) && r.expiresAt > now;
        if (!TERMINAL.has(r.state) && !holdLive) await closeRegistry(r);
        return;
      }
      if (allows(r.state, "expire") && now >= r.expiresAt) {
        const before = r.state;
        if (apply(r, { type: "EXPIRE" }, deps.genId())) {
          r.registryRetryAt = null;
          await persist(r, before);
          return;
        }
      }
      if (typeof r.registryRetryAt === "number" && now >= r.registryRetryAt) {
        r.registryRetryAt = (await recordExpiry(r, 1)) ? null : now + REGISTRY_RETRY_MS;
        deps.store.save(r);
      }
      await deps.scheduleAlarm(nextAlarmAt(r));
    },
  };
}
