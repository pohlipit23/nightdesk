// The rooms and their rates beside the photographs on the house overview (amended 2026-11-22, hotel overview).
// One entry per room plate shown: the room's name, its occupancy when known, how many rates its plate holds
// and its lowest bookable total, and its first rates, cheapest first. A rate that can be taken is a button
// that opens the room's plate with that key in hand; one that cannot is struck, with its reason. "Open this
// room" opens the plate on all its keys. Nothing here is raked or themed past the heading: money, boards and
// cancellation terms are plain type, whole units as everywhere off the payment page. The look (overview.css)
// decides how the entries hang: tags on hooks, scraps on a papered wall, or the lines of a register.
import { formatMoney, WHOLE } from "../../../shared/money";
import { Button } from "../../components/button";
import CostumeHeading from "../../components/costume-heading";
import { moreRatesInRoom, openRoomName, plateFrom, ratesCopy, ratesCount, roomListCopy, roomsFrom, sleepsText, tabsCopy } from "./copy";
import { fobText } from "./rate-option";
import type { Money } from "../../../shared/money";
import type { RoomGroup } from "./types";

/** The most rates a room's scratched tally counts; past it the tally is not drawn (the words still say how many). */
const TALLY_MAX = 10;

/**
 * The room's rates scratched into the wall as a tally (the papered wall's look shows it; overview.css hides it
 * elsewhere): the true count of its keys, gates of five, decoration beside the words that say it.
 */
function TallyScratch({ count }: { count: number }) {
  if (count < 1 || count > TALLY_MAX) return null;
  const gates = Math.ceil(count / 5);
  const strokes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const gate = Math.floor(i / 5);
    const x0 = gate * 46;
    const k = i % 5;
    strokes.push(k < 4 ? `M${x0 + 8 + k * 7} ${4 + (k % 2)}l${k % 2 === 0 ? 1 : -1} 24` : `M${x0 + 3} 22L${x0 + 35} 8`);
  }
  return (
    <svg data-part="tally" viewBox={`0 0 ${gates * 46} 32`} aria-hidden="true" focusable="false">
      <path d={strokes.join("")} />
    </svg>
  );
}

/** How many rates of a room the overview lists; the rest are one press away on the room's plate. */
export const RATES_ON_OVERVIEW = 3;

export interface RoomListProps {
  /** The rooms of the revealed runs, in plate order. */
  groups: RoomGroup[];
  /** The lowest bookable total of the door, or null. */
  lowest: Money | null;
  /** Opens a room's plate. */
  onOpenRoom(groupKey: string): void;
  /** Opens a room's plate with one of its keys in hand. Only ever called for a key that can be taken. */
  onTakeRate(groupKey: string, offerId: string): void;
}

export function RoomList({ groups, lowest, onOpenRoom, onTakeRate }: RoomListProps) {
  return (
    <section data-slot="room-list" aria-label={roomListCopy.heading.plain}>
      <div data-part="head">
        <CostumeHeading level={2} costume={roomListCopy.heading.costume} plain={roomListCopy.heading.plain} />
        {lowest !== null && <p data-part="rooms-from">{roomsFrom(formatMoney(lowest, WHOLE))}</p>}
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari and VoiceOver drop list semantics from a list with list-style: none unless the role is explicit. */}
      <ol data-part="rooms" role="list">
        {groups.map((group) => {
          const listed = group.offers.slice(0, RATES_ON_OVERVIEW);
          const rest = group.offers.length - listed.length;
          return (
            <li key={group.key} data-part="room" data-bookable={group.fromTotal !== null ? "true" : "false"}>
              <div data-part="room-head">
                <h3 data-part="room-name">{group.name}</h3>
                <TallyScratch count={group.offers.length} />
                <p data-part="room-facts">
                  {group.occupancy !== null && <span>{sleepsText(group.occupancy)}</span>}
                  <span>{ratesCount(group.offers.length)}</span>
                  <span data-part="room-from">
                    {group.fromTotal === null ? tabsCopy.noBookableRate : plateFrom(formatMoney(group.fromTotal, WHOLE))}
                  </span>
                </p>
              </div>
              {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- as the rooms' list above. */}
              <ul data-part="rates" role="list">
                {listed.map((view) => {
                  const fob = fobText(view);
                  // A rate with no cancellation terms names that first (its fob); one that is also non-refundable
                  // still says so, as its key's label on the plate does.
                  const nonRefundable = !view.offer.refundable && fob !== ratesCopy.nonRefundable;
                  const words = (
                    <>
                      <b data-part="rate-total">{formatMoney(view.offer.total, WHOLE)}</b>{" "}
                      <span data-part="rate-state">{roomListCopy.total}</span>
                      {view.board !== null && (
                        <>
                          {" "}
                          <span data-part="rate-board">{view.board}</span>
                        </>
                      )}
                      {fob !== "" && (
                        <>
                          {" "}
                          <span data-part="rate-fob">{fob}</span>
                        </>
                      )}
                      {nonRefundable && (
                        <>
                          {" "}
                          <span data-part="rate-fob">{ratesCopy.nonRefundable}</span>
                        </>
                      )}
                    </>
                  );
                  return (
                    <li key={view.offer.id}>
                      {view.selectable ? (
                        <button type="button" data-part="rate" onClick={() => onTakeRate(group.key, view.offer.id)}>
                          {words}
                        </button>
                      ) : (
                        <p data-part="rate" data-struck="true">
                          {words}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div data-part="room-foot">
                {rest > 0 && <p data-part="more-rates">{moreRatesInRoom(rest)}</p>}
                <Button data-part="open-room" aria-label={openRoomName(group.name)} onClick={() => onOpenRoom(group.key)}>
                  {roomListCopy.openRoom}
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default RoomList;
