// The hotels as a UI SDK Listbox: the operable view at every fright level (R04.7.1, R04.7.8). Manual
// activation, so arrow keys only move the highlight and never open a hotel, and they stop at the ends
// (R04.7.4; the SDK wraps by default, so loop is off). Enter, Space or a press opens it through
// onActivate. The value stays null so no selection ever sticks.
import { useState } from "react";
import { Button } from "../../components/button";
import { Listbox, ListboxItem } from "../../components/listbox";
import { resultsCopy } from "./copy";
import { HotelRow } from "./hotel-row";
import { optionLabel } from "./hotel-text";
import { PAGE_SIZE } from "./search-request";
import type { HotelListProps } from "./types";

/** At most this many skeleton rows while hotels arrive (R04.7.6). */
export const MAX_SKELETONS = 4;

export function HotelList({
  hotels,
  presentation,
  controller,
  arriving,
  canShowMore,
  onShowMore,
  moreError,
  onHighlight,
  onActivate,
  now = Date.now,
}: HotelListProps & { now?: () => number }) {
  // One time per mount for the cancellation lines, so a render never reads the clock.
  const [at] = useState(now);
  const visible = presentation === "visible";
  const indexOf = (value: unknown) => hotels.findIndex((h) => h.id === value);
  const skeletons = visible && arriving ? Math.max(0, Math.min(MAX_SKELETONS, PAGE_SIZE - hotels.length)) : 0;

  return (
    <div data-slot="hotel-list" data-presentation={presentation} className={visible ? undefined : "sr-only"}>
      {hotels.length > 0 ? (
        <Listbox
          aria-label={resultsCopy.listName}
          activation="manual"
          loop={false}
          value={null}
          controller={controller}
          onValueChange={(value: unknown, details: { reason: string }) => {
            if (details.reason !== "item-press") return;
            const index = indexOf(value);
            if (index >= 0) onActivate(index);
          }}
          onHighlight={(value: unknown) => {
            const index = indexOf(value);
            if (index >= 0) onHighlight(index);
          }}
        >
          {hotels.map((hotel) => (
            <ListboxItem key={hotel.id} value={hotel.id} aria-label={optionLabel(hotel, at)}>
              <HotelRow hotel={hotel} now={at} visual={visible} />
            </ListboxItem>
          ))}
        </Listbox>
      ) : null}
      {skeletons > 0 ? (
        <div data-part="skeletons" aria-hidden="true">
          {Array.from({ length: skeletons }, (_, i) => (
            <div key={i} data-part="skeleton" />
          ))}
        </div>
      ) : null}
      {/* In the hall the list is visually hidden; the hall bar carries its own "Show more hotels". */}
      {visible && canShowMore ? (
        <Button data-part="show-more" onClick={onShowMore}>
          {resultsCopy.showMore}
        </Button>
      ) : null}
      {visible && moreError ? <p data-part="more-error">{resultsCopy.moreFailed}</p> : null}
    </div>
  );
}
