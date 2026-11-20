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

// The session MAC of the criteria form covers the criteria tag as well, so a changed tag is refused by every route.
function taggedMessage(sid: string, partnerId: string, tag: string): Uint8Array<ArrayBuffer> {
  return utf8(`night-desk/search-id-tagged\n${sid}\n${partnerId}\n${tag}`);
}

// A search id is only usable by the session that ran the search. The partner id stays readable at the front,
// followed by a truncated HMAC over the session id and the partner id. With criteria the form is
// `<partner id>.<criteria tag>.<session MAC>`: the tag is a short HMAC over the dates, party and currency, and the
// session MAC covers the partner id and the tag, so a stay can prove it repeats the search. No state is stored.
export async function bindSearchId(partnerId: string, sid: string, secret: string, criteria?: SearchCriteria): Promise<string> {
  if (criteria === undefined) {
    return `${partnerId}${SEPARATOR}${b64urlEncode(await mac(message(sid, partnerId), secret, MAC_BYTES))}`;
  }
  const tag = b64urlEncode(await mac(criteriaMessage(sid, partnerId, criteria), secret, CRITERIA_MAC_BYTES));
  const session = b64urlEncode(await mac(taggedMessage(sid, partnerId, tag), secret, MAC_BYTES));
  return `${partnerId}${SEPARATOR}${tag}${SEPARATOR}${session}`;
}

interface Parsed {
  partnerId: string;
  tag?: string;
}

// Verifies either form; returns the partner id and, for the criteria form, its tag.
async function parse(bound: string, sid: string, secret: string): Promise<Parsed | undefined> {
  const last = bound.lastIndexOf(SEPARATOR);
  if (last < 1) return undefined;
  const sent = tryB64urlDecode(bound.slice(last + 1));
  if (!sent || sent.length !== MAC_BYTES) return undefined;
  const head = bound.slice(0, last);
  // Criteria form first: <partner id>.<tag>.<session MAC>.
  const cut = head.lastIndexOf(SEPARATOR);
  if (cut >= 1) {
    const tag = head.slice(cut + 1);
    const tagBytes = tryB64urlDecode(tag);
    if (tagBytes && tagBytes.length === CRITERIA_MAC_BYTES) {
      const partnerId = head.slice(0, cut);
      if (equalBytes(await mac(taggedMessage(sid, partnerId, tag), secret, MAC_BYTES), sent)) return { partnerId, tag };
    }
  }
  // Plain form: <partner id>.<session MAC>.
  return equalBytes(await mac(message(sid, head), secret, MAC_BYTES), sent) ? { partnerId: head } : undefined;
}

// Returns the partner search id, or undefined when the value was not issued to this session. Accepts both forms.
export async function unbindSearchId(bound: string, sid: string, secret: string): Promise<string | undefined> {
  return (await parse(bound, sid, secret))?.partnerId;
}

/**
 * The partner search id when the value was issued to this session for exactly these criteria; undefined when it was
 * not, or when it carries no criteria at all (issued before criteria were bound).
 */
export async function unbindSearchIdFor(bound: string, sid: string, secret: string, criteria: SearchCriteria): Promise<string | undefined> {
  const parsed = await parse(bound, sid, secret);
  if (parsed?.tag === undefined) return undefined;
  const expected = b64urlEncode(await mac(criteriaMessage(sid, parsed.partnerId, criteria), secret, CRITERIA_MAC_BYTES));
  return equalBytes(utf8(expected), utf8(parsed.tag)) ? parsed.partnerId : undefined;
}