import { z } from "zod";
import { SUPPORTED_CURRENCIES } from "../currency";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_NIGHTS, MAX_ROOMS, parseIsoDate } from "../search-request-rules";
import { OfferSchema } from "./offer";
import { MoneySchema } from "./search";

// The stay state machine's states. Phase 1 states are the only ones a stay can rest in today. Phase 2 states are
// declared now so the type, the SPA routing table and the machine already have a place for them; every transition
// into them is rejected in phase 1 (R06.1.8). Adding a phase 2 state means adding it here and to the tables that
// are typed as Record<StayState, ...>, which the compiler then lists.
export const PHASE_1_STATES = [
  "created",
  "held",
  "travelers_saved",
  "contact_saved",
  "prebooked",
  "ready_for_payment",
  "price_changed",
  "expired",
  "failed",
] as const;
export const PHASE_2_STATES = ["paying", "booking", "confirmed", "payment_failed", "booking_failed", "cancelled"] as const;
export const STAY_STATES = [...PHASE_1_STATES, ...PHASE_2_STATES] as const;

export const StayStateSchema = z.enum(STAY_STATES);
export type StayState = z.infer<typeof StayStateSchema>;
export type Phase1State = (typeof PHASE_1_STATES)[number];
export type Phase2State = (typeof PHASE_2_STATES)[number];

const PHASE_2_SET: ReadonlySet<string> = new Set(PHASE_2_STATES);
export function isPhase2State(state: StayState): state is Phase2State {
  return PHASE_2_SET.has(state);
}

// States a hold can lapse from: the alarm (server) and the hold clock (SPA) both act only in these (R06.1.6).
export const EXPIRABLE_STATES = ["held", "travelers_saved", "contact_saved", "price_changed", "ready_for_payment"] as const;
const EXPIRABLE_SET: ReadonlySet<string> = new Set(EXPIRABLE_STATES);
export function isExpirableState(state: StayState): boolean {
  return EXPIRABLE_SET.has(state);
}

// payment_failed and booking_failed are the phase 2 failures: the state of the same name carries the failure of that name.
export const STAY_FAILURES = ["room_unavailable", "hold_failed", "payment_failed", "booking_failed"] as const;
export const StayFailureSchema = z.enum(STAY_FAILURES);
export type StayFailure = z.infer<typeof StayFailureSchema>;

// How the guest pays (spec 08). `none` is phase 1: the Pay control stays inactive.
export const PAYMENT_MODES = ["none", "test-balance", "stripe-test"] as const;
export const PaymentModeSchema = z.enum(PAYMENT_MODES);
export type PaymentMode = z.infer<typeof PaymentModeSchema>;

export const PAYMENT_STATUSES = ["unpaid", "pending", "paid", "failed", "refunded"] as const;
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const BOOKING_STATUSES = ["processing", "confirmed", "failed"] as const;
export const BookingStatusSchema = z.enum(BOOKING_STATUSES);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

// A booking reference goes into a URL path on the partner side: visible ASCII only, and never a dot segment.
export const BOOKING_CODE_PATTERN = /^[\x21-\x7e]{1,64}$/;
export function isBookingCodeText(value: unknown): value is string {
  return typeof value === "string" && BOOKING_CODE_PATTERN.test(value) && value !== "." && value !== "..";
}

export const PaymentViewSchema = z.strictObject({ mode: PaymentModeSchema, status: PaymentStatusSchema });
export type PaymentView = z.infer<typeof PaymentViewSchema>;

export const BookingViewSchema = z.strictObject({
  code: z.string().refine(isBookingCodeText),
  status: BookingStatusSchema,
});
export type BookingView = z.infer<typeof BookingViewSchema>;

// Partner field keys, used as value map keys (R06.5.6).
export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
export const FieldKeySchema = z.string().regex(FIELD_KEY_PATTERN);
export const MAX_VALUE_KEYS = 40;
export const MAX_VALUE_LENGTH = 254;

export const FIELD_TYPES = ["text", "email", "tel", "select", "date", "number"] as const;
export const FIELD_SCOPES = ["traveler", "contact"] as const;

// Keys of the traveler envelope sent to the partner. Never a rendered field, never accepted in a value map.
export const RESERVED_TRAVELER_KEYS: readonly string[] = ["type", "room", "age", "shopping_item_id"];

// The rules trim a submitted value before comparing it, so an option value is stored trimmed.
const TRIMMED = /^\S(?:[\s\S]*\S)?$/;

export const FieldOptionSchema = z.strictObject({
  value: z.string().min(1).max(64).regex(TRIMMED),
  label: z.string().min(1).max(120).regex(TRIMMED),
});
export type FieldOption = z.infer<typeof FieldOptionSchema>;

export const FieldDefSchema = z.strictObject({
  key: FieldKeySchema,
  label: z.string().min(1).max(120).regex(TRIMMED),
  scope: z.enum(FIELD_SCOPES),
  required: z.boolean(),
  type: z.enum(FIELD_TYPES),
  options: z.array(FieldOptionSchema).max(300).optional(),
  maxLength: z.number().int().min(1).max(MAX_VALUE_LENGTH).optional(),
  description: z.string().min(1).max(200).optional(),
  // From the known-key table, R06.4.2.
  autocomplete: z.string().min(1).max(64).optional(),
});
export type FieldDef = z.infer<typeof FieldDefSchema>;
export type FieldType = FieldDef["type"];
export type FieldScope = FieldDef["scope"];

export const ValuesSchema = z
  .record(FieldKeySchema, z.string().max(MAX_VALUE_LENGTH))
  .refine((values) => Object.keys(values).length <= MAX_VALUE_KEYS, { message: "too_many_keys" })
  // z.toJSONSchema cannot express the refine; publish the same limit for schema-based clients.
  .meta({ maxProperties: MAX_VALUE_KEYS });

export const TRAVELER_TYPES = ["adult", "child"] as const;

// room is the offer's rooms[].idx, not a position.
export const TravelerSchema = z.strictObject({
  room: z.number().int().min(0),
  type: z.enum(TRAVELER_TYPES),
  age: z.number().int().min(0).max(MAX_CHILD_AGE).optional(),
  values: ValuesSchema,
});
export type Traveler = z.infer<typeof TravelerSchema>;

export const ContactSchema = z.strictObject({ values: ValuesSchema });
export type Contact = z.infer<typeof ContactSchema>;

export const PriceChangeSchema = z
  .strictObject({
    previous: MoneySchema,
    current: MoneySchema,
    resumeTo: z.enum(["held", "ready_for_payment"]),
  })
  // A stay never changes currency; the dialog's difference needs both totals in one.
  .refine((p) => p.previous.currency.toUpperCase() === p.current.currency.toUpperCase(), {
    message: "currency_mismatch",
    path: ["current", "currency"],
  });
export type PriceChange = z.infer<typeof PriceChangeSchema>;

export const SupportedCurrencySchema = z.enum(SUPPORTED_CURRENCIES);

export const StayRoomSchema = z.strictObject({
  adults: z.number().int().min(1).max(MAX_ADULTS),
  children: z.array(z.number().int().min(0).max(MAX_CHILD_AGE)).max(MAX_CHILDREN),
});
export type StayRoom = z.infer<typeof StayRoomSchema>;

// The most travelers one search can carry: every room full of adults and children.
export const MAX_TRAVELERS = MAX_ROOMS * (MAX_ADULTS + MAX_CHILDREN);

const DAY_MS = 86_400_000;

// The search part of POST /api/stays. Structure plus date order and stay length; whether the dates are still
// bookable is the partner's answer when the offers are re-fetched (R06.2.1).
export const CreateStaySearchSchema = z
  .strictObject({
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
    rooms: z.array(StayRoomSchema).min(1).max(MAX_ROOMS),
    // Required: brief 05 always sends it.
    currency: SupportedCurrencySchema,
  })
  .superRefine((search, ctx) => {
    const checkIn = parseIsoDate(search.checkIn);
    const checkOut = parseIsoDate(search.checkOut);
    if (checkIn === undefined) return ctx.addIssue({ code: "custom", path: ["checkIn"], message: "date" });
    if (checkOut === undefined) return ctx.addIssue({ code: "custom", path: ["checkOut"], message: "date" });
    if (checkOut <= checkIn) return ctx.addIssue({ code: "custom", path: ["checkOut"], message: "order" });
    if ((checkOut - checkIn) / DAY_MS > MAX_NIGHTS) ctx.addIssue({ code: "custom", path: ["checkOut"], message: "nights" });
  });
export type CreateStaySearch = z.infer<typeof CreateStaySearchSchema>;

// Same shape as brief 05's CreateStayInput (property-and-key-rack design, Ports).
export const CreateStayRequestSchema = z.strictObject({
  propertyId: z.string().min(1).max(128),
  // Session-bound form issued by the search routes.
  searchId: z.string().min(1).max(512),
  // Partner offer ids are opaque; the rooms endpoint publishes them unbounded, so allow generous length here.
  offerId: z.string().min(1).max(4096),
  search: CreateStaySearchSchema,
});
export type CreateStayRequest = z.infer<typeof CreateStayRequestSchema>;

// Lower-case canonical form, as crypto.randomUUID returns it. Anything else is not a stay id.
export const STAY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const StayIdSchema = z.string().regex(STAY_ID_PATTERN);
export const StayIdParamSchema = z.strictObject({ id: StayIdSchema });
export type StayIdParam = z.infer<typeof StayIdParamSchema>;

export const SaveTravelersRequestSchema = z.strictObject({
  travelers: z.array(TravelerSchema).min(1).max(MAX_TRAVELERS),
});
export type SaveTravelersRequest = z.infer<typeof SaveTravelersRequestSchema>;

export const SaveContactRequestSchema = z.strictObject({ values: ValuesSchema });
export type SaveContactRequest = z.infer<typeof SaveContactRequestSchema>;

// POST /api/stays/:id/prebook takes no input: an empty object or no body at all.
export const PrebookRequestSchema = z.strictObject({});

export const AcknowledgePriceRequestSchema = z.strictObject({ total: MoneySchema });
export type AcknowledgePriceRequest = z.infer<typeof AcknowledgePriceRequestSchema>;

// POST /api/stays/:id/payment (spec 08). Pressing Pay is the guest's acceptance of the terms, so only `true` is a request.
export const BeginPaymentRequestSchema = z.strictObject({ acceptTerms: z.literal(true) });
export type BeginPaymentRequest = z.infer<typeof BeginPaymentRequestSchema>;

// POST /api/stays/:id/payment/check and /payment/restart take no input: an empty object or no body at all. The check
// only asks the Worker to read the provider's session; nothing in the request says what was paid.
export const CheckPaymentRequestSchema = z.strictObject({});
export const RestartPaymentRequestSchema = z.strictObject({});

// The one origin a guest is sent to for a hosted checkout (R08.6.4). The Worker refuses any other URL, and the app
// follows only this origin.
export const CHECKOUT_ORIGIN = "https://checkout.stripe.com";
export function isCheckoutUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.origin === CHECKOUT_ORIGIN && url.username === "" && url.password === "" && url.pathname.startsWith("/");
  } catch {
    return false;
  }
}

// What a payment start adds beside the view: where the guest goes to pay. The view itself never carries it.
export const PaymentRedirectSchema = z.strictObject({
  kind: z.literal("redirect"),
  url: z.string().refine(isCheckoutUrl),
});
export type PaymentRedirect = z.infer<typeof PaymentRedirectSchema>;

// A field list the Ledger can always complete: one definition per (scope, key), no traveler envelope key, every
// select with a choice, and at most MAX_VALUE_KEYS fields per scope so a filled section fits one value map.
export const FieldsResponseSchema = z
  .strictObject({ fields: z.array(FieldDefSchema).max(2 * MAX_VALUE_KEYS) })
  .superRefine(({ fields }, ctx) => {
    const seen = new Set<string>();
    const perScope = { traveler: 0, contact: 0 };
    fields.forEach((f, i) => {
      const id = `${f.scope}:${f.key}`;
      if (seen.has(id)) ctx.addIssue({ code: "custom", path: ["fields", i, "key"], message: "duplicate" });
      seen.add(id);
      perScope[f.scope] += 1;
      if (f.scope === "traveler" && RESERVED_TRAVELER_KEYS.includes(f.key)) {
        ctx.addIssue({ code: "custom", path: ["fields", i, "key"], message: "reserved" });
      }
      // A select needs at least one choice the rules accept, so a required one can always be filled.
      const limit = Math.min(f.maxLength ?? MAX_VALUE_LENGTH, MAX_VALUE_LENGTH);
      if (f.type === "select" && !(f.options ?? []).some((o) => o.value.length <= limit)) {
        ctx.addIssue({ code: "custom", path: ["fields", i, "options"], message: "no_options" });
      }
      // A limit shorter than the shortest value the rules accept would make a required field impossible to fill.
      const shortest = { tel: 7, email: 6, date: 10, select: 1, text: 1, number: 1 }[f.type];
      if (limit < shortest) ctx.addIssue({ code: "custom", path: ["fields", i, "maxLength"], message: "unfillable" });
    });
    for (const scope of FIELD_SCOPES) {
      if (perScope[scope] > MAX_VALUE_KEYS) ctx.addIssue({ code: "custom", path: ["fields"], message: `too_many_${scope}_fields` });
    }
  });
export type FieldsResponse = z.infer<typeof FieldsResponseSchema>;

export const StaySearchSchema = z.strictObject({
  checkIn: z.iso.date(),
  checkOut: z.iso.date(),
  nights: z.number().int().min(1).max(MAX_NIGHTS),
  rooms: z.array(StayRoomSchema).min(1).max(MAX_ROOMS),
  // The session-bound searchId, so the SPA can go back to the offers without a new search. Never put in a URL.
  searchId: z.string().min(1).max(512),
  currency: SupportedCurrencySchema,
});
export type StaySearch = z.infer<typeof StaySearchSchema>;

export const StayViewSchema = z.strictObject({
  stayId: StayIdSchema,
  state: StayStateSchema,
  // ISO date-time in UTC.
  expiresAt: z.iso.datetime(),
  // name is null when property content could not be read at create (R06.10.6).
  hotel: z.strictObject({ id: z.string().min(1).max(128), name: z.string().min(1).nullable() }),
  search: StaySearchSchema,
  offer: OfferSchema,
  total: MoneySchema,
  acknowledgedTotal: MoneySchema,
  // Property fees and on-site payments as plain lines; null means they could not be read.
  dueAtHotel: z.array(z.string()).nullable(),
  travelers: z.array(TravelerSchema).nullable(),
  contact: ContactSchema.nullable(),
  // The booking contact's email address, resolved by the Worker from the contact field typed (or keyed) as email, so
  // the SPA never guesses which value is the address. Null until a contact is saved, or when the form asks for none.
  contactEmail: z.string().min(1).max(MAX_VALUE_LENGTH).nullable(),
  priceChange: PriceChangeSchema.nullable(),
  failure: StayFailureSchema.nullable(),
  // Only the mode and status of the payment; never a provider session or charge reference (R08.2.3).
  payment: PaymentViewSchema,
  // The partner's booking reference once `book` has returned one; null before that.
  booking: BookingViewSchema.nullable(),
})
  // The machine's invariants, checked where the view leaves the Worker and where the SPA reads it: the price dialog
  // and the payment page can rely on them (P06.5).
  .superRefine((v, ctx) => {
    const same = (a: { amount: number; currency: string }, b: { amount: number; currency: string }) =>
      a.amount === b.amount && a.currency.toUpperCase() === b.currency.toUpperCase();
    if (v.total.currency.toUpperCase() !== v.acknowledgedTotal.currency.toUpperCase()) {
      ctx.addIssue({ code: "custom", path: ["acknowledgedTotal", "currency"], message: "currency_mismatch" });
    }
    if (v.state === "price_changed") {
      if (v.priceChange === null) ctx.addIssue({ code: "custom", path: ["priceChange"], message: "missing" });
      else if (!same(v.priceChange.current, v.total) || !same(v.priceChange.previous, v.acknowledgedTotal)) {
        ctx.addIssue({ code: "custom", path: ["priceChange"], message: "totals" });
      }
    }
    if (v.total.currency.toUpperCase() !== v.search.currency) {
      ctx.addIssue({ code: "custom", path: ["total", "currency"], message: "not_stay_currency" });
    }
    // The address is one of the saved contact values, never a value of its own.
    if (v.contactEmail !== null && !Object.values(v.contact?.values ?? {}).includes(v.contactEmail)) {
      ctx.addIssue({ code: "custom", path: ["contactEmail"], message: "not_a_contact_value" });
    }
    if (v.state === "failed" && v.failure === null) ctx.addIssue({ code: "custom", path: ["failure"], message: "missing" });
    if ((v.state === "payment_failed" || v.state === "booking_failed") && v.failure !== v.state) {
      ctx.addIssue({ code: "custom", path: ["failure"], message: "missing" });
    }
    if (v.state === "confirmed" && v.booking?.status !== "confirmed") {
      ctx.addIssue({ code: "custom", path: ["booking"], message: "missing" });
    }
    const checkIn = parseIsoDate(v.search.checkIn);
    const checkOut = parseIsoDate(v.search.checkOut);
    if (checkIn === undefined || checkOut === undefined || Math.round((checkOut - checkIn) / DAY_MS) !== v.search.nights) {
      ctx.addIssue({ code: "custom", path: ["search", "nights"], message: "dates" });
    }
    if (v.state === "ready_for_payment" && !same(v.total, v.acknowledgedTotal)) {
      ctx.addIssue({ code: "custom", path: ["acknowledgedTotal"], message: "unacknowledged" });
    }
  });
export type StayView = z.infer<typeof StayViewSchema>;

// The body of POST /api/stays/:id/payment: the usual `{data: StayView}`, plus `redirect` only when the guest has to
// pay on a hosted page (stripe-test). test-balance and a repeated press carry no `redirect`.
export const StartPaymentResponseSchema = z.strictObject({ data: StayViewSchema, redirect: PaymentRedirectSchema.optional() });
export type StartPaymentResponse = z.infer<typeof StartPaymentResponseSchema>;
