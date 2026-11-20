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

// A search id is only usable by the session that ran the search. The partner id stays readable at the front,
// followed by a truncated HMAC over the session id and the partner id. No state is stored.
export async function bindSearchId(partnerId: string, sid: string, secret: string): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), message(sid, partnerId)));
  return `${partnerId}${SEPARATOR}${b64urlEncode(mac.slice(0, MAC_BYTES))}`;
}

// Returns the partner search id, or undefined when the value was not issued to this session.
export async function unbindSearchId(bound: string, sid: string, secret: string): Promise<string | undefined> {
  const cut = bound.lastIndexOf(SEPARATOR);
  if (cut < 1) return undefined;
  const partnerId = bound.slice(0, cut);
  const mac = tryB64urlDecode(bound.slice(cut + 1));
  if (!mac || mac.length !== MAC_BYTES) return undefined;
  const full = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), message(sid, partnerId)));
  // Compare the truncated MAC with verify-style constant time work: XOR every byte, no early exit.
  let diff = 0;
  for (let i = 0; i < MAC_BYTES; i += 1) diff |= (full[i] ?? 0) ^ (mac[i] ?? 0);
  return diff === 0 ? partnerId : undefined;
}
