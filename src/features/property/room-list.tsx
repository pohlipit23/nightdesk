// The rooms and their rates beside the photographs on the house overview (amended 2026-11-22, hotel overview).
// One entry per room plate shown: the room's name, its occupancy when known, how many rates its plate holds
// and its lowest bookable total, and its first rates, cheapest first. A rate that can be taken is a button
// that opens the room's plate with that key in hand; one that cannot is struck, with its reason. "Open this
// room" opens the plate on all its keys. Nothing here is raked or themed past the heading: money, boards and
// cancellation terms are plain type, whole units as everywhere off the payment page. At Witching Hour each entry
// hangs on the door as a brass tag on a hook, its rates on fobs under it (overview.css).
//
// Only the first rooms are listed (amended 2026-11-22, owner: a long list pushed the photographs and the hotel's
// text down); a control under them shows the rest in place and folds them away again. A room that must be seen,
// the one whose key is in hand or whose plate is open, is never left folded away: when it lies past the first
// rooms the list starts open, and opens when such a room is chosen elsewhere (its plate, the tabs).
import { useEffect, useId, useRef, useState } from "react";
import { formatMoney, WHOLE } from "../../../shared/money";
import { Button } from "../../components/button";
import CostumeHeading from "../../components/costume-heading";
import { moreRatesInRoom, moreRoomsSmall, openRoomName, plateFrom, ratesCopy, ratesCount, roomListCopy, roomsFrom, sleepsText, tabsCopy } from "./copy";
import { fobText } from "./rate-option";
import type { Money } from "../../../shared/money";
import type { RoomGroup } from "./types";

/** How many rates of a room the overview lists; the rest are one press away on the room's plate. */
export const RATES_ON_OVERVIEW = 3;

/** How many rooms the overview lists before "More behind this door"; with this many or fewer there is no control. */
export const ROOMS_ON_OVERVIEW = 4;

/** True when the room `key` is one of `groups` and lies past the first rooms (folded away until the list opens). */
const isFolded = (groups: readonly RoomGroup[], key: string | null): boolean =>
  key !== null && groups.findIndex((g) => g.key === key) >= ROOMS_ON_OVERVIEW;

export interface RoomListProps {
  /** The rooms of the revealed runs, in plate order. */
  groups: RoomGroup[];
  /** The lowest bookable total of the door, or null. */
  lowest: Money | null;
  /** Opens a room's plate. */
  onOpenRoom(groupKey: string): void;
  /** Opens a room's plate with one of its keys in hand. Only ever called for a key that can be taken. */
  onTakeRate(groupKey: string, offerId: string): void;
  /** The room that must be shown (the key in hand, or the plate open), or null; past the first rooms it opens the list. */
  keepShown?: string | null;
}

export function RoomList({ groups, lowest, onOpenRoom, onTakeRate, keepShown = null }: RoomListProps) {
  const listId = useId();
  // The room to keep shown, while it lies past the first rooms; null otherwise.
  const mustShow = isFolded(groups, keepShown) ? keepShown : null;
  const [expanded, setExpanded] = useState(mustShow !== null);
  // Such a room opens the list once each time it changes, so the guest can still fold the list again afterwards.
  // Applied while rendering (React's pattern for state that follows a prop), so no frame hides it.
  const [seenMustShow, setSeenMustShow] = useState(mustShow);
  if (mustShow !== seenMustShow) {
    setSeenMustShow(mustShow);
    if (mustShow !== null) setExpanded(true);
  }
  // After "More behind this door" focus moves to the first room it showed; after folding, it stays on the control.
  const focusFirstShown = useRef(false);
  const firstShown = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!focusFirstShown.current) return;
    focusFirstShown.current = false;
    firstShown.current?.focus();
  }, [expanded]);
  const folded = groups.length - ROOMS_ON_OVERVIEW;
  const shown = expanded || folded <= 0 ? groups : groups.slice(0, ROOMS_ON_OVERVIEW);
  const toggle = () => {
    focusFirstShown.current = !expanded;
    setExpanded(!expanded);
  };
  return (
    <section data-slot="room-list" aria-label={roomListCopy.heading.plain}>
      <div data-part="head">
        <CostumeHeading level={2} costume={roomListCopy.heading.costume} plain={roomListCopy.heading.plain} />
        {lowest !== null && <p data-part="rooms-from">{roomsFrom(formatMoney(lowest, WHOLE))}</p>}
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari and VoiceOver drop list semantics from a list with list-style: none unless the role is explicit. */}
      <ol id={listId} data-part="rooms" role="list">
        {shown.map((group, index) => {
          const listed = group.offers.slice(0, RATES_ON_OVERVIEW);
          const rest = group.offers.length - listed.length;
          return (
            <li
              key={group.key}
              ref={index === ROOMS_ON_OVERVIEW ? firstShown : undefined}
              // The first room the control shows takes focus (programmatic only, never a Tab stop).
              tabIndex={index === ROOMS_ON_OVERVIEW ? -1 : undefined}
              data-part="room"
              data-bookable={group.fromTotal !== null ? "true" : "false"}
            >
              <div data-part="room-head">
                <h3 data-part="room-name">{group.name}</h3>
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
      {folded > 0 && (
        <Button data-part="more-rooms" aria-expanded={expanded} aria-controls={listId} onClick={toggle}>
          {/* The space keeps the costume words and the plain meaning apart in the accessible name. */}
          <span data-part="costume">{expanded ? roomListCopy.fewerRooms.text : roomListCopy.moreRooms}</span>{" "}
          <small data-part="plain">{expanded ? roomListCopy.fewerRooms.small : moreRoomsSmall(folded)}</small>
        </Button>
      )}
    </section>
  );
}

export default RoomList;
