// Pure door maths of the hall: which hotels are doors, where the guest can walk, which doors are drawn and
// how dark each segment is. The hall is a picture of the list, so a door is exactly a list hotel (P04.9).
import type { HotelSummary } from "../../../shared/schemas/search";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { DARK_LIT_MAX, DARK_NEAR, DARK_STEP, DARK_UNLIT, DARK_WAITING_MAX, DOORS_AHEAD, DOORS_BEHIND } from "./hall-geometry";
import type { Door } from "./types";

/** One door per hotel, same ids and order; the first `lit` doors have their lamp on. */
export function toDoors(hotels: readonly HotelSummary[], lit: number): Door[] {
  return hotels.map((hotel, index) => ({ index, side: doorSideOf(index), hotel, lampLit: index < lit }));
}

const inHall = (doors: readonly unknown[], index: number) => Number.isInteger(index) && index >= 0 && index < doors.length;

/** The door after `current`, or null at the far end (or when `current` is not a door). */
export function nextDoor(doors: readonly Door[], current: number): number | null {
  return inHall(doors, current) && inHall(doors, current + 1) ? current + 1 : null;
}

/** The door before `current`, or null at door 1 (or when `current` is not a door). */
export function previousDoor(doors: readonly Door[], current: number): number | null {
  return inHall(doors, current) && inHall(doors, current - 1) ? current - 1 : null;
}

/**
 * How many doors ahead of the current door are drawn for a reach `ahead`: at most DOORS_AHEAD, never below none,
 * rounded down. A reach that is not a number draws no doors ahead (P04.11). The window of the real doors and the
 * window of the waiting slots share it, so their boundaries cannot drift apart.
 */
export function reachOf(ahead: number): number {
  return Number.isNaN(ahead) ? 0 : Math.max(0, Math.min(DOORS_AHEAD, Math.floor(ahead)));
}

/**
 * The doors drawn around `current`: from DOORS_BEHIND behind to `ahead` ahead, at most DOORS_AHEAD
 * (R04.11.16). At Witching Hour the hall passes fewer, so no door stands beyond the figure (P04.18).
 */
export function visibleDoors<T>(doors: readonly T[], current: number, ahead: number = DOORS_AHEAD): T[] {
  if (!inHall(doors, current)) return [];
  // A reach that is not a number draws no doors ahead, but keeps the current door and the one behind (P04.11).
  const reach = reachOf(ahead);
  return doors.slice(Math.max(0, current - DOORS_BEHIND), Math.min(doors.length, current + reach + 1));
}

/**
 * The slots drawn while the hall waits (R07.4.1): the same window as `visibleDoors`, but the eye may still
 * stand in the mouth (`current` is -1 before the first hotel), where the slots ahead are drawn from the first.
 */
export function visibleSlots<T>(slots: readonly T[], current: number, ahead: number = DOORS_AHEAD): T[] {
  if (current === -1) {
    return slots.slice(0, reachOf(ahead) + 1);
  }
  return visibleDoors(slots, current, ahead);
}

/**
 * Darkness laid over a segment, 0 to 1 (the mock's `--dk`). A lit door segment darkens with its distance
 * ahead of the eye; the mouth (index below 0) is lit by its sconce; an unlit door and the tail are dark.
 */
export function segmentDarkness(index: number, current: number, lit: boolean): number {
  if (index < 0) return DARK_NEAR;
  if (!lit) return DARK_UNLIT;
  return Math.min(DARK_LIT_MAX, DARK_NEAR + Math.max(0, index - current) * DARK_STEP);
}

/**
 * Darkness laid over a waiting door (R07.4.1): it darkens with its distance ahead of the eye as a lit door does,
 * but to no more than DARK_WAITING_MAX, so all six doors can be seen while the strips under them are cold.
 */
export function waitingDarkness(index: number, current: number): number {
  return Math.min(DARK_WAITING_MAX, DARK_NEAR + Math.max(0, index - current) * DARK_STEP);
}
