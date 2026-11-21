import { parseIsoDate } from "../../../shared/search-request-rules";
import type { SearchState } from "../../lib/handoff/search-url";

const DAY_MS = 86_400_000;

/** Nights of the stay as calendar days (UTC dates), for the hall's wall tallies. */
export function stayNights(state: Pick<SearchState, "checkIn" | "checkOut">): number {
  const a = parseIsoDate(state.checkIn);
  const b = parseIsoDate(state.checkOut);
  return a === undefined || b === undefined ? 0 : Math.round((b - a) / DAY_MS);
}
