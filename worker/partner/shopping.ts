// Tolerant schemas, normalizers and body builders for the partner's shopping calls (cart, options, travelers,
// contact, prebook), written from https://developers.altovo.io. Only the fields Night Desk reads are required;
// everything else is dropped. Amounts arrive in major units (a number, or a decimal string) and leave as Money.
import { z } from "zod";
import type { Money } from "../../shared/schemas/search";
import {
  FIELD_KEY_PATTERN,
  MAX_VALUE_KEYS,
  RESERVED_TRAVELER_KEYS,
  type Contact,
  type FieldDef,
  type FieldOption,
  type FieldScope,
  type FieldType,
  type Traveler,
} from "../../shared/schemas/stay";
import { KNOWN_FIELDS } from "../../shared/stay-rules";
import { pickValues } from "../stay/fields";
import { partnerCurrency, toMinorUnits } from "./normalize";
import { toPlainText } from "./sanitize";
import { PartnerFailureError, isBookingCode, type PartnerFailure } from "./schemas";

export type OptionsGroup = "travelers" | "booking-contacts";
export const SCOPE_OF_GROUP: Readonly<Record<OptionsGroup, FieldScope>> = { travelers: "traveler", "booking-contacts": "contact" };

// A decimal amount as the partner writes it: a JSON number, or a string such as "51.70".
const AmountSchema = z.union([
  z.number(),
  z
    .string()
    .trim()
    .regex(/^-?\d{1,15}(?:\.\d{1,6})?$/)
    .transform(Number),
]);

// A shopping id goes back out as the X-Shopping-Id header: visible ASCII only, so it can always be sent.
const SHOPPING_ID = /^[\x21-\x7e]{1,256}$/;

export const PartnerCartSchema = z.object({
  shoppingId: z.string().regex(SHOPPING_ID),
  shopping: z
    .object({
      // Read leniently: an expiry the service cannot parse falls back to 30 minutes, it does not fail the hold.
      expire_at: z.unknown().optional(),
      currency_code: z.string().nullish(),
    })
    .nullish(),
  product: z
    .object({
      price_info: z
        .object({
          total_amount: AmountSchema.nullish(),
          old_amount: AmountSchema.nullish(),
          price_changed: z.boolean().nullish(),
        })
        .nullish(),
    })
    .nullish(),
});
export type PartnerCart = z.infer<typeof PartnerCartSchema>;

const HotelConditionSchema = z.object({
  enabled: z.boolean().nullish(),
  importance: z
    .unknown()
    .transform((v) => (typeof v === "string" ? v : null))
    .optional(),
});

// Display metadata and the group are read leniently: a malformed label must not drop a field the guest must fill.
const lenientString = z
  .unknown()
  .transform((v) => (typeof v === "string" ? v : null))
  .optional();

export const PartnerOptionSchema = z.object({
  key: z.string(),
  group: lenientString,
  enabled: z.boolean().nullish(),
  importance: lenientString,
  data_type: lenientString,
  translation_label: lenientString,
  product_condition: z
    .object({ products: z.object({ hotel: HotelConditionSchema.nullish() }).nullish() })
    .nullish(),
});
export type PartnerOption = z.infer<typeof PartnerOptionSchema>;

// `result` is required: an object without it is not an empty list. Entries stay unknown here so one malformed entry
// is dropped by the normalizer instead of failing the list.
export const PartnerOptionsSchema = z.object({ result: z.array(z.unknown()) });

export const PartnerPrebookSchema = z.object({
  error_items: z.array(z.unknown()).nullish(),
  // The hotel prebook documents no total; when one is present it binds (R06.10.10). Read only when there are no
  // error items, so a malformed price never hides a room that slipped away.
  total_amount: z.unknown().optional(),
  total_currency: z.unknown().optional(),
  currency_code: z.unknown().optional(),
});
export type PartnerPrebook = z.infer<typeof PartnerPrebookSchema>;

export interface CartResult {
  shoppingId: string;
  total: Money | null;
  previousTotal: Money | null;
  priceChanged: boolean;
  /** The partner's expire_at when it is a string; the service parses and clamps it (R06.10.2). */
  expiresAt: string | null;
}

export interface PrebookResult {
  errorItemCount: number;
  total: Money | null;
}

function contract(fieldPath: string): never {
  throw new PartnerFailureError({ kind: "contract", fieldPath });
}

// The stay never changes currency: an amount in any other currency cannot be compared or shown, so it is a contract
// failure rather than a silent relabel. So is an amount whose minor units are not a safe integer.
function stayMoney(amount: number | null | undefined, currency: string, fieldPath: string): Money | null {
  if (amount === null || amount === undefined) return null;
  if (!Number.isFinite(amount) || amount < 0) return contract(fieldPath);
  const minor = toMinorUnits(amount, currency);
  if (!Number.isSafeInteger(minor)) return contract(fieldPath);
  return { amount: minor, currency };
}

function currencyOf(sent: unknown, stayCurrency: string, fieldPath: string): string {
  const stay = stayCurrency.toUpperCase();
  if (sent === null || sent === undefined) return stay;
  const code = typeof sent === "string" ? partnerCurrency(sent) : undefined;
  if (code === undefined || code !== stay) return contract(fieldPath);
  return stay;
}

export function normalizeCart(cart: PartnerCart, stayCurrency: string): CartResult {
  const currency = currencyOf(cart.shopping?.currency_code, stayCurrency, "shopping.currency_code");
  const price = cart.product?.price_info;
  const total = stayMoney(price?.total_amount, currency, "product.price_info.total_amount");
  const priceChanged = price?.price_changed === true;
  // A price change without the new price cannot be shown to the guest, so it cannot be acknowledged.
  if (priceChanged && total === null) return contract("product.price_info.total_amount");
  const expireAt = cart.shopping?.expire_at;
  return {
    shoppingId: cart.shoppingId,
    total,
    previousTotal: stayMoney(price?.old_amount, currency, "product.price_info.old_amount"),
    priceChanged,
    expiresAt: typeof expireAt === "string" && expireAt.length > 0 ? expireAt : null,
  };
}

export function normalizePrebook(prebook: PartnerPrebook, stayCurrency: string): PrebookResult {
  const errorItemCount = (prebook.error_items ?? []).length;
  if (errorItemCount > 0) return { errorItemCount, total: null };
  const raw = prebook.total_amount;
  if (raw === null || raw === undefined) return { errorItemCount, total: null };
  const amount = AmountSchema.safeParse(raw);
  if (!amount.success) return contract("total_amount");
  // Every currency the partner names must be the stay's: two that disagree are a contract failure.
  currencyOf(prebook.currency_code, stayCurrency, "currency_code");
  const currency = currencyOf(prebook.total_currency, stayCurrency, "total_currency");
  return { errorItemCount, total: stayMoney(amount.data, currency, "total_amount") };
}

const lenientBookingCode = z
  .unknown()
  .transform((v) => (isBookingCode(v) ? v : null))
  .optional();

// The book response, hotel shape. Only the reference is required: everything else is read when present. The partner
// calls the status "currently always processing", so it is not read; the booking record holds the real status.
export const PartnerBookSchema = z.object({
  booking_code: z.string().refine(isBookingCode),
  transaction_id: z
    .unknown()
    .transform((v) => (typeof v === "string" && v.length > 0 && v.length <= 128 ? v : null))
    .optional(),
  replayed: z.unknown().transform((v) => v === true).optional(),
});
export type PartnerBook = z.infer<typeof PartnerBookSchema>;

// The booking record (GET /shopping/bookings and GET /bookings/{code}). Display fields and per-product detail are
// dropped: Night Desk reads the reference, the status and the recorded total.
export const PartnerBookingSchema = z.object({
  code: lenientBookingCode,
  status: z.string(),
  currency_code: z.unknown().optional(),
  total_amount: z.unknown().optional(),
});
export type PartnerBooking = z.infer<typeof PartnerBookingSchema>;

export interface BookResult {
  bookingCode: string;
  transactionId: string | null;
  /** True when the partner answered a repeat of a book that was already paid. */
  replayed: boolean;
}

/**
 * The partner's booking status. `success` and `failed` end a booking; `processing` is still being booked. `confirmed`
 * (held under pay-later), `canceled` and any status Night Desk does not know ("other") are never a finished sale.
 */
export type BookingStatus = "processing" | "confirmed" | "success" | "failed" | "canceled" | "other";

export interface BookingResult {
  code: string;
  status: BookingStatus;
  /** The total the booking recorded, in its own currency; null when absent or unreadable. */
  total: Money | null;
}

export function normalizeBook(book: PartnerBook): BookResult {
  return { bookingCode: book.booking_code, transactionId: book.transaction_id ?? null, replayed: book.replayed === true };
}

function bookingStatus(value: string): BookingStatus {
  switch (value.trim().toLowerCase()) {
    case "processing":
      return "processing";
    case "confirmed":
      return "confirmed";
    case "success":
      return "success";
    case "failed":
      return "failed";
    case "canceled":
    case "cancelled":
      return "canceled";
    default:
      return "other";
  }
}

/**
 * A booking record as the service reads it. `knownCode` is the reference the caller asked for, used when the record
 * carries none. The total is read leniently (the booking is already made, so a bad total must not hide its status):
 * a total that cannot be read is null, and one in another currency is returned in that currency for the caller to
 * compare.
 */
export function normalizeBooking(booking: PartnerBooking, knownCode: string | undefined, stayCurrency: string): BookingResult {
  const code = booking.code ?? knownCode;
  if (code === undefined) return contract("code");
  const sent = booking.currency_code;
  const currency = sent === null || sent === undefined ? stayCurrency.toUpperCase() : typeof sent === "string" ? partnerCurrency(sent) : undefined;
  const amount = AmountSchema.safeParse(booking.total_amount);
  let total: Money | null = null;
  if (currency !== undefined && amount.success && Number.isFinite(amount.data) && amount.data >= 0) {
    const minor = toMinorUnits(amount.data, currency);
    if (Number.isSafeInteger(minor)) total = { amount: minor, currency };
  }
  return { code, status: bookingStatus(booking.status), total };
}

/**
 * GET /shopping/bookings answers a 400 whose message ends in "Booking not found" when no booking exists for the cart:
 * nothing was booked or charged. The text is read to choose a branch only; it is never shown or logged.
 */
export function noBookingForCart(failure: PartnerFailure): boolean {
  return failure.kind === "http" && failure.status === 400 && (failure.partnerError?.message ?? "").trim().endsWith("Booking not found");
}

/**
 * The options entries, checked as a whole: a non-empty list in which no entry can be read is a contract failure,
 * not a form with no fields. An empty list, or entries filtered out on purpose (disabled), are fine.
 */
export function checkedOptionEntries(entries: readonly unknown[]): readonly unknown[] {
  const usable = (e: unknown) => {
    const parsed = PartnerOptionSchema.safeParse(e);
    return parsed.success && FIELD_KEY_PATTERN.test(parsed.data.key);
  };
  if (entries.length > 0 && !entries.some(usable)) return contract("result");
  return entries;
}
// ISO 3166-1 alpha-2, frozen. Labels come from Intl once, at module load, and fall back to the code.
const COUNTRY_CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );

function countryOptions(): FieldOption[] {
  let names: Intl.DisplayNames | undefined;
  try {
    names = new Intl.DisplayNames(["en-GB"], { type: "region" });
  } catch {
    names = undefined;
  }
  const label = (code: string): string => {
    try {
      const name = names?.of(code)?.trim();
      return name && name.length > 0 && name.length <= 120 ? name : code;
    } catch {
      return code;
    }
  };
  return COUNTRY_CODES.map((code) => ({ value: code, label: label(code) })).sort((a, b) => a.label.localeCompare(b.label, "en-GB"));
}

export const COUNTRY_OPTIONS: readonly FieldOption[] = Object.freeze(countryOptions());
const COUNTRY_KEYS: ReadonlySet<string> = new Set(["country_code", "nationality"]);
export const UNKNOWN_LABEL_CAP = 60;

function dataType(value: string | null | undefined): FieldType {
  switch ((value ?? "").toLowerCase()) {
    case "number":
    case "integer":
      return "number";
    case "date":
      return "date";
    case "email":
      return "email";
    default:
      // "string" and anything unknown is plain text (R06.3.4).
      return "text";
  }
}

function humanize(key: string): string {
  const words = key.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return words.length === 0 ? key : words.charAt(0).toUpperCase() + words.slice(1);
}

// Keys under which an options entry may list its accepted values. The portal documents none, so each is read
// leniently; the first that yields a usable choice wins.
const CHOICE_KEYS = ["options", "values", "allowed_values", "choices", "enum"] as const;
const MAX_CHOICES = 300;

const OPTION_VALUE_MAX = 64;
const OPTION_LABEL_MAX = 120;
const UNTRIMMED = /^\s|\s$/;

function firstString(o: Record<string, unknown>, keys: readonly string[]): string {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim().length > 0) return v;
  }
  return "";
}

/**
 * One listed choice. The value goes back to the partner exactly as listed, so a value that is empty, too long or
 * carries outer spaces (which the value contract cannot hold) is left out rather than rewritten. The label is
 * shown as plain text; one that is empty or longer than the schema allows shows the value instead.
 */
function choiceOf(item: unknown): FieldOption | null {
  let value = "";
  let rawLabel = "";
  if (typeof item === "string") value = rawLabel = item;
  else if (typeof item === "object" && item !== null) {
    const o = item as Record<string, unknown>;
    value = firstString(o, ["value", "key", "code", "id"]);
    rawLabel = firstString(o, ["label", "name", "title", "translation_label"]);
  }
  if (value.length === 0 || value.length > OPTION_VALUE_MAX || UNTRIMMED.test(value)) return null;
  const plain = rawLabel.length > 0 ? toPlainText(rawLabel, OPTION_LABEL_MAX).trim() : "";
  // The cap counts code points; the schema counts UTF-16 units, so a label near the cap may still be too long.
  const label = plain.length > 0 && plain.length <= OPTION_LABEL_MAX ? plain : value;
  return { value, label };
}

/**
 * The values an options entry lists for its key, or undefined when it lists none Night Desk can read. When the
 * partner lists values, only those are offered (a title the supplier never listed is refused at booking).
 */
export function partnerChoices(raw: unknown): FieldOption[] | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  for (const k of CHOICE_KEYS) {
    const list = (raw as Record<string, unknown>)[k];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    const out: FieldOption[] = [];
    for (const item of list) {
      const choice = choiceOf(item);
      if (choice === null || seen.has(choice.value)) continue;
      seen.add(choice.value);
      out.push(choice);
      if (out.length >= MAX_CHOICES) break;
    }
    if (out.length > 0) return out;
  }
  return undefined;
}

function unknownLabel(entry: PartnerOption): string {
  const plain = typeof entry.translation_label === "string" ? toPlainText(entry.translation_label, UNKNOWN_LABEL_CAP) : "";
  return plain.length > 0 ? plain : humanize(entry.key);
}

/**
 * One FieldDef per enabled key, in partner order (R06.3.2 to R06.3.4, R06.10.5). Dropped: disabled entries, entries
 * the hotel condition disables, traveler envelope keys, keys that cannot be a value map key, and repeats. More than
 * MAX_VALUE_KEYS fields is a contract failure. Labels, types, limits and autocomplete come from KNOWN_FIELDS; unknown
 * keys get a plain label from translation_label (or the key itself) and a type from data_type, text when unknown.
 */
export function normalizeOptions(result: readonly unknown[], scope: FieldScope): FieldDef[] {
  const out: FieldDef[] = [];
  const seen = new Set<string>();
  // Keys whose options came from a partner list rather than Night Desk's fallback.
  const listedKeys = new Set<string>();
  for (const raw of result) {
    const parsed = PartnerOptionSchema.safeParse(raw);
    if (!parsed.success) {
      // A usable key whose controls (enabled, hotel condition) cannot be read might be mandatory: caching the form
      // without it would leave the guest unable to supply it, so the list is refused instead.
      const key = typeof raw === "object" && raw !== null ? (raw as { key?: unknown }).key : undefined;
      if (typeof key === "string" && FIELD_KEY_PATTERN.test(key)) return contract("result");
      continue;
    }
    const entry = parsed.data;
    const key = entry.key;
    if (!FIELD_KEY_PATTERN.test(key)) continue;
    if (scope === "traveler" && RESERVED_TRAVELER_KEYS.includes(key)) continue;
    const hotel = entry.product_condition?.products?.hotel;
    if (entry.enabled === false || hotel?.enabled === false) continue;
    const importance = hotel?.importance ?? entry.importance;
    const required = typeof importance === "string" && importance.toLowerCase() === "mandatory";
    const known = Object.hasOwn(KNOWN_FIELDS, key) ? KNOWN_FIELDS[key] : undefined;
    // Values the partner lists win over Night Desk's own list for a select (title); a country select keeps the
    // frozen ISO list, which labels every code.
    const listed = known?.type === "select" && !COUNTRY_KEYS.has(key) ? partnerChoices(raw) : undefined;
    if (seen.has(key)) {
      // A repeated key keeps its first position; any definition that makes it mandatory makes it mandatory, and
      // the first list the partner gives replaces Night Desk's fallback list.
      const first = out.find((f) => f.key === key);
      if (first && required) first.required = true;
      if (first && listed && !listedKeys.has(key)) {
        first.options = listed.map((o) => ({ ...o }));
        listedKeys.add(key);
      }
      continue;
    }
    seen.add(key);
    if (listed) listedKeys.add(key);
    if (known) {
      const options = listed ?? known.options ?? (COUNTRY_KEYS.has(key) ? COUNTRY_OPTIONS : undefined);
      out.push({
        key,
        label: known.label,
        scope,
        required,
        type: known.type,
        ...(options ? { options: options.map((o) => ({ ...o })) } : {}),
        ...(known.maxLength === undefined ? {} : { maxLength: known.maxLength }),
        autocomplete: known.autocomplete,
      });
    } else {
      out.push({ key, label: unknownLabel(entry), scope, required, type: dataType(entry.data_type) });
    }
  }
  // More fields than one value map can carry cannot be completed; dropping some could drop a mandatory one.
  if (out.length > MAX_VALUE_KEYS) return contract("result");
  return out;
}

/** The travelers body: always `renew: true` (R06.10.4), each traveler with the stored traveler keys only. */
export function buildTravelersBody(travelers: readonly Traveler[], fields: readonly FieldDef[]) {
  return {
    renew: true,
    travelers: travelers.map((t) => ({
      ...pickValues(t.values, fields, "traveler"),
      // Envelope keys last, so no value can stand in for them.
      type: t.type,
      room: t.room,
      ...(t.type === "child" && t.age !== undefined ? { age: t.age } : {}),
    })),
  };
}

/** The contact body: the stored contact keys only (R06.5.6). */
export function buildContactBody(contact: Contact, fields: readonly FieldDef[]) {
  return { contact: pickValues(contact.values, fields, "contact") };
}
