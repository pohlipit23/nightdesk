import { b64urlEncode, tryB64urlDecode, utf8 } from "./base64url";

const SEPARATOR = ".";
const MAC_BYTES = 16;
const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    keyCache.set(secret, key);
  }
  return key;
}

// The label keeps this signature from being valid anywhere else the session secret signs something.
function message(sid: string, partnerId: string): Uint8Array<ArrayBuffer> {
  return utf8(`night-desk/search-id\n${sid}\n${partnerId}`);
}

/** The criteria a search ran with, as a stay must repeat them (dates, party per room, currency). */
export interface SearchCriteria {
  checkIn: string;
  checkOut: string;
  rooms: readonly { adults: number; children: readonly number[] }[];
  currency: string;
}

const CRITERIA_MAC_BYTES = 12;

// One canonical text per criteria: rooms keep their order (room i is booked as offer room i), child ages within a
// room do not, the currency code is upper case.
export function canonicalCriteria(c: SearchCriteria): string {
  const rooms = c.rooms.map((r) => `${r.adults}:${[...r.children].sort((a, b) => a - b).join(",")}`).join("|");
  return `${c.checkIn}\n${c.checkOut}\n${rooms}\n${c.currency.toUpperCase()}`;
}

function criteriaMessage(sid: string, partnerId: string, criteria: SearchCriteria): Uint8Array<ArrayBuffer> {
  return utf8(`night-desk/search-criteria\n${sid}\n${partnerId}\n${canonicalCriteria(criteria)}`);
}

async function mac(message: Uint8Array<ArrayBuffer>, secret: string, bytes: number): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), message)).slice(0, bytes);
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

// A search id is only usable by the session that ran the search. The partner id stays readable at the front,
// followed by a truncated HMAC over the session id and the partner id. With criteria, a second, shorter HMAC binds
// the search's dates, party and currency too, so a stay can prove it repeats them. No state is stored.
export async function bindSearchId(partnerId: string, sid: string, secret: string, criteria?: SearchCriteria): Promise<string> {
  const base = `${partnerId}${SEPARATOR}${b64urlEncode(await mac(message(sid, partnerId), secret, MAC_BYTES))}`;
  if (criteria === undefined) return base;
  return `${base}${SEPARATOR}${b64urlEncode(await mac(criteriaMessage(sid, partnerId, criteria), secret, CRITERIA_MAC_BYTES))}`;
}

// The plain form: partner id and the session MAC.
async function unbindPlain(bound: string, sid: string, secret: string): Promise<string | undefined> {
  const cut = bound.lastIndexOf(SEPARATOR);
  if (cut < 1) return undefined;
  const partnerId = bound.slice(0, cut);
  const sent = tryB64urlDecode(bound.slice(cut + 1));
  if (!sent || sent.length !== MAC_BYTES) return undefined;
  return equalBytes(await mac(message(sid, partnerId), secret, MAC_BYTES), sent) ? partnerId : undefined;
}

// Splits off a trailing criteria MAC, when the value has one of the right size.
function splitCriteria(bound: string): { base: string; criteriaMac: Uint8Array } | undefined {
  const cut = bound.lastIndexOf(SEPARATOR);
  if (cut < 1) return undefined;
  const criteriaMac = tryB64urlDecode(bound.slice(cut + 1));
  if (!criteriaMac || criteriaMac.length !== CRITERIA_MAC_BYTES) return undefined;
  return { base: bound.slice(0, cut), criteriaMac };
}

// Returns the partner search id, or undefined when the value was not issued to this session. Accepts both forms.
export async function unbindSearchId(bound: string, sid: string, secret: string): Promise<string | undefined> {
  const plain = await unbindPlain(bound, sid, secret);
  if (plain !== undefined) return plain;
  const split = splitCriteria(bound);
  return split === undefined ? undefined : unbindPlain(split.base, sid, secret);
}

/**
 * The partner search id when the value was issued to this session for exactly these criteria; undefined when it was
 * not, or when it carries no criteria at all (issued before criteria were bound).
 */
export async function unbindSearchIdFor(bound: string, sid: string, secret: string, criteria: SearchCriteria): Promise<string | undefined> {
  const split = splitCriteria(bound);
  if (split === undefined) return undefined;
  const partnerId = await unbindPlain(split.base, sid, secret);
  if (partnerId === undefined) return undefined;
  const expected = await mac(criteriaMessage(sid, partnerId, criteria), secret, CRITERIA_MAC_BYTES);
  return equalBytes(expected, split.criteriaMac) ? partnerId : undefined;
}