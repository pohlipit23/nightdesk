// The short address of a sample hotel (destination-pages-seo, amended 2026-12-02, owner: "just a short
// address"). The staging search gives one string in a few shapes, for example
//   "2-24 Kensington High Street, London, England, W8 4PT, GB"
//   "215 Chrystie St, New York, NY, New York, 10002, US"
//   "48 Bencoolen Street, Singapore, 189627, SG"
// The locality is the first part after the street that is the city's own name; the street is every part
// before it; the postcode is the part before a trailing country code. Regions and states are dropped.
// Only the short form is kept: { street, locality, postalCode }, shown as
// "2-24 Kensington High Street, London W8 4PT" by `addressText` in shared/destinations/render.ts.
// A string that does not split that way falls back to its first part as the street, with no locality or
// postcode, so nothing doubtful reaches a card or the JSON-LD.

const COUNTRY = /^[A-Z]{2}$/;
const POSTCODE = /^(?=.*\d)[A-Z0-9][A-Z0-9 -]{1,9}$/i;
const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * @param {string | null | undefined} raw
 * @param {string} cityName
 * @returns {{ street: string, locality: string | null, postalCode: string | null } | null}
 */
export function shortAddress(raw, cityName) {
  if (typeof raw !== "string") return null;
  const parts = raw
    .split(",")
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p !== "");
  if (parts.length === 0) return null;
  const fallback = { street: parts[0], locality: null, postalCode: null };
  const at = parts.findIndex((p, i) => i > 0 && fold(p) === fold(cityName));
  if (at < 1) return fallback;
  const tail = parts.slice(at + 1);
  if (COUNTRY.test(tail[tail.length - 1] ?? "")) tail.pop();
  const last = tail[tail.length - 1];
  const postalCode = last !== undefined && POSTCODE.test(last) ? last : null;
  return { street: parts.slice(0, at).join(", "), locality: parts[at], postalCode };
}
