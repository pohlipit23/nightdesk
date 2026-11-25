// The one sentence of contract that opens the Terms of residence on the ledger and again on the payment page (UI
// redesign, amended 2026-11-22, ledger and payment layout). It is built from the held stay's own facts (the room, the
// hotel, the nights) and invents none: a name the partner did not send is left out, never replaced. Pure.
import type { StayView } from "../../../shared/schemas/stay";

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"] as const;

/** "one night", "three nights", "21 nights": small counts in words, as a contract writes them, larger ones in figures. */
export function nightsPhrase(nights: number): string {
  const count = Number.isInteger(nights) && nights >= 0 && nights < NUMBER_WORDS.length ? NUMBER_WORDS[nights] : String(nights);
  return `${count} ${nights === 1 ? "night" : "nights"}`;
}

/** "Trial Twin", "2 rooms (Trial Twin and Garden Suite)", or "a room" when the partner sent no name. */
function roomsPhrase(rooms: readonly string[]): string {
  const named = rooms.map((name) => name.trim());
  if (named.length <= 1) return named[0] ? named[0] : "a room";
  const list = named.every((name) => name !== "") ? ` (${named.slice(0, -1).join(", ")} and ${named[named.length - 1]})` : "";
  return `${named.length} rooms${list}`;
}

/**
 * "The undersigned takes Trial Twin at The Trial Rooms for two nights and agrees to the house rules, which are few and
 * are enforced." When `undersigned` is given (on the payment review page once the lead guest has signed), the guest's
 * name replaces "The undersigned".
 */
export function termsClause(view: Pick<StayView, "hotel" | "search" | "offer">, undersigned?: string | null): string {
  const hotel = view.hotel.name?.trim();
  const rooms = roomsPhrase(view.offer.rooms.map((r) => r.name));
  const at = hotel ? ` at ${hotel}` : "";
  const subject = undersigned?.trim() || "The undersigned";
  return `${subject} takes ${rooms}${at} for ${nightsPhrase(view.search.nights)} and agrees to the house rules, which are few and are enforced.`;
}
