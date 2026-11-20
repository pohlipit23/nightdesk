import type { SearchRequest } from "./schemas/search";

export type SearchRuleResult = { ok: true } | { ok: false; path: (string | number)[]; rule: string };

export const MAX_NIGHTS = 30;
export const MAX_ROOMS = 4;
export const MAX_ADULTS = 6;
export const MAX_CHILDREN = 4;
export const MAX_CHILD_AGE = 17;
export const MAX_PER_PAGE = 50;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: string): number | undefined {
  const m = ISO_DATE.exec(value);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    return undefined;
  }
  return t;
}

const DAY_MS = 86_400_000;

// UTC-12 is the westernmost offset in use, so its date is the earliest "today" any guest can have.
export const WESTERNMOST_OFFSET_MS = -12 * 60 * 60 * 1000;

// The Worker cannot trust a time zone sent by the browser, so it accepts any check-in that is today somewhere.
// The SPA passes the guest's own local date to validateSearchRequest instead.
export function earliestTodayIso(nowMs: number): string {
  return new Date(nowMs + WESTERNMOST_OFFSET_MS).toISOString().slice(0, 10);
}

function fail(path: (string | number)[], rule: string): SearchRuleResult {
  return { ok: false, path, rule };
}

type RulesInput = Pick<SearchRequest, "checkIn" | "checkOut" | "rooms" | "page" | "perPage">;

export function validateSearchRequest(req: RulesInput, todayIso: string): SearchRuleResult {
  const today = parseIsoDate(todayIso);
  const checkIn = parseIsoDate(req.checkIn);
  if (checkIn === undefined) return fail(["checkIn"], "date");
  const checkOut = parseIsoDate(req.checkOut);
  if (checkOut === undefined) return fail(["checkOut"], "date");
  if (today !== undefined && checkIn < today) return fail(["checkIn"], "past");
  if (checkOut <= checkIn) return fail(["checkOut"], "order");
  if ((checkOut - checkIn) / DAY_MS > MAX_NIGHTS) return fail(["checkOut"], "nights");

  if (req.rooms.length < 1 || req.rooms.length > MAX_ROOMS) return fail(["rooms"], "rooms");
  for (const [i, room] of req.rooms.entries()) {
    if (!Number.isInteger(room.adults) || room.adults < 1 || room.adults > MAX_ADULTS) {
      return fail(["rooms", i, "adults"], "adults");
    }
    if (room.children.length > MAX_CHILDREN) return fail(["rooms", i, "children"], "children");
    for (const [j, age] of room.children.entries()) {
      if (!Number.isInteger(age) || age < 0 || age > MAX_CHILD_AGE) {
        return fail(["rooms", i, "children", j], "age");
      }
    }
  }

  if (req.page !== undefined && (!Number.isInteger(req.page) || req.page < 1)) {
    return fail(["page"], "page");
  }
  if (
    req.perPage !== undefined &&
    (!Number.isInteger(req.perPage) || req.perPage < 1 || req.perPage > MAX_PER_PAGE)
  ) {
    return fail(["perPage"], "perPage");
  }
  return { ok: true };
}
