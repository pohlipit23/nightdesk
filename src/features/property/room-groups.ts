// Keys grouped into room plates, the plates' order, the first tab, and which plates are shown at first
// (R05.3.1, R05.3.3, R05.3.8, R05.3.10 to R05.3.12). Pure; every sort is stable.
import { formatMoney, WHOLE } from "../../../shared/money";
import type { Money } from "../../../shared/money";
import type { Offer } from "../../../shared/schemas/offer";
import { keyLabel, plateFrom, sleepsText, tabsCopy } from "./copy";
import { roomsInOrder } from "./offer-view";
import type { OfferView, RoomGroup } from "./types";

export type { RoomGroup };

/** Raked totals drawn per group; the rest are typeset after "Show more rates" (R05.3.8). */
export const RAKED_PER_GROUP = 5;
/** Drawn keys shown before any "Show more rooms" press (R05.3.8). */
export const KEY_BUDGET = 30;

// Escapes the separators used below, so different id tuples can never give the same key.
const escapePart = (s: string): string => s.replace(/[%+|,:]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * The group of an offer: its rooms' `propertyRoomId` values in `idx` order joined with "+". A room with no
 * id (null or blank) falls back to its name and beds ("n:<name>|<beds>"). Each part is escaped and tagged,
 * and the key starts with "g:", so it never equals the House_Tab value and different room tuples never
 * share a key.
 */
export function groupKeyOf(offer: Offer): string {
  const parts = roomsInOrder(offer.rooms).map((room) =>
    room.propertyRoomId !== null && room.propertyRoomId.trim() !== ""
      ? `r:${escapePart(room.propertyRoomId)}`
      : `n:${escapePart(room.name)}|${room.beds.map((bed) => `,${escapePart(bed)}`).join("")}`,
  );
  return `g:${parts.join("+")}`;
}

function lowest(views: readonly OfferView[]): Money | null {
  let min: Money | null = null;
  for (const v of views) if (min === null || v.offer.total.amount < min.amount) min = v.offer.total;
  return min;
}

/**
 * A key named after its plate (R05.3.2): offers of one room id may carry different room names, and the
 * plate shows the first one. The label's first part is the key's own group name (`offerLabel`), so it is
 * swapped for the plate's; the board, beds, terms and total stay the key's own.
 */
function withGroupName(view: OfferView, name: string): OfferView {
  if (view.groupName === name) return view;
  const prefix = `${view.groupName}, `;
  const rest = view.groupName !== "" && view.label.startsWith(prefix) ? view.label.slice(prefix.length) : view.label;
  return { ...view, groupName: name, label: keyLabel([name, rest]) };
}

/**
 * Buckets the keys by `groupKeyOf` (P05.4, P05.7). Each group keeps its first offer's rooms in `idx` order,
 * lists its keys by total ascending (ties in arrival order), and has `fromTotal`, the lowest Selectable
 * total. Groups are ordered by `fromTotal` ascending with groups that have none last; ties go to the lower
 * total of any key, then to the group that arrived first. An offer id that arrives twice keeps its first
 * arrival only, so no offer ever has two keys (P05.9).
 */
export function groupOffers(views: OfferView[]): RoomGroup[] {
  const buckets = new Map<string, OfferView[]>();
  const seen = new Set<string>();
  for (const view of views) {
    if (seen.has(view.offer.id)) continue;
    seen.add(view.offer.id);
    const key = groupKeyOf(view.offer);
    const bucket = buckets.get(key);
    if (bucket === undefined) buckets.set(key, [view]);
    else bucket.push(view);
  }
  const groups = [...buckets].map(([key, bucket]): RoomGroup => {
    const first = bucket[0] as OfferView;
    const rooms = roomsInOrder(first.offer.rooms);
    // Only whole guest counts of at least one are summed; any other value makes the occupancy unknown.
    const occupancies = rooms.map((r) => r.occupancy);
    const known = occupancies.every((o): o is number => o !== null && Number.isInteger(o) && o >= 1);
    const occupancy = rooms.length > 0 && known ? occupancies.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
    const name = first.groupName;
    const offers = bucket.map((v) => withGroupName(v, name)).sort((a, b) => a.offer.total.amount - b.offer.total.amount);
    return {
      key,
      name,
      rooms,
      occupancy,
      images: [...new Set(rooms.flatMap((r) => r.images))],
      offers,
      fromTotal: lowest(offers.filter((v) => v.selectable)),
    };
  });
  const rank = (g: RoomGroup) => g.fromTotal?.amount ?? Number.POSITIVE_INFINITY;
  const anyTotal = (g: RoomGroup) => g.offers[0]?.offer.total.amount ?? Number.POSITIVE_INFINITY;
  // Map iteration keeps first arrival, and the sort is stable, so equal groups stay in arrival order.
  return groups.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    const ta = anyTotal(a);
    const tb = anyTotal(b);
    if (ta === tb) return 0;
    return ta < tb ? -1 : 1;
  });
}

/** The tab the page opens on: the first group with a Selectable key, else the House_Tab (R05.3.12). */
export function initialTab(groups: RoomGroup[]): string {
  return groups.find((g) => g.fromTotal !== null)?.key ?? tabsCopy.houseValue;
}

/** Keys of a group that are drawn raked. */
const drawnKeys = (group: RoomGroup): number => Math.min(RAKED_PER_GROUP, group.offers.length);

/**
 * The plates in runs: each run holds consecutive groups whose drawn keys add up to at most `KEY_BUDGET`,
 * and at least one group (P05.9). The first run is shown at first; "Show more rooms" adds the next.
 */
export function revealBatches(groups: RoomGroup[]): RoomGroup[][] {
  const batches: RoomGroup[][] = [];
  let batch: RoomGroup[] = [];
  let keys = 0;
  for (const group of groups) {
    const n = drawnKeys(group);
    if (batch.length > 0 && keys + n > KEY_BUDGET) {
      batches.push(batch);
      batch = [];
      keys = 0;
    }
    batch.push(group);
    keys += n;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

/**
 * The text of a room plate (R05.3.11, P05.17): the group name, "sleeps N" when every room has an occupancy,
 * and "from <lowest Selectable total>", or "no bookable rate" when the group has no Selectable key.
 */
export function plateLabel(group: RoomGroup): string {
  return [
    group.name,
    group.occupancy === null ? null : sleepsText(group.occupancy),
    group.fromTotal === null ? tabsCopy.noBookableRate : plateFrom(formatMoney(group.fromTotal, WHOLE)),
  ]
    .filter((part): part is string => part !== null && part !== "")
    .join(", ");
}
