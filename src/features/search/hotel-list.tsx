// The hotels as a UI SDK Listbox: the operable view at every fright level (R04.7.1, R04.7.8). Manual
// activation, so arrow keys only move the highlight and never open a hotel, and they stop at the ends
// (R04.7.4; the SDK wraps by default, so loop is off). Enter, Space or a press opens it through
// onActivate. The value stays null so no selection ever sticks.
import { useEffect, useMemo, useRef, useState } from "react";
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
  at,
}: HotelListProps & {
  /** Epoch ms for the cancellation lines: the run's start, so each new search reads the clock again. */
  at?: number | null;
}) {
  // Without a run time, one reading per mount, so a render never reads the clock.
  const [mounted] = useState(() => Date.now());
  const when = at ?? mounted;
  const visible = presentation === "visible";
  // The same element objects across a highlight change, so React skips every row and label: only a new
  // page, clock reading or presentation rebuilds them.
  const items = useMemo(
    () =>
      hotels.map((hotel) => (
        <ListboxItem key={hotel.id} value={hotel.id} aria-label={optionLabel(hotel, when)}>
          <HotelRow hotel={hotel} now={when} visual={visible} />
        </ListboxItem>
      )),
    [hotels, when, visible],
  );
  const indexOf = (value: unknown) => hotels.findIndex((h) => h.id === value);
  const skeletons = visible && arriving ? Math.max(0, Math.min(MAX_SKELETONS, PAGE_SIZE - hotels.length)) : 0;

  // After "Show more hotels" pressed from the keyboard, focus goes to the first new hotel, so it is not
  // lost when the Button goes away with the last page.
  const focusFrom = useRef<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null || hotels.length <= from) return;
    focusFrom.current = null;
    const first = hotels[from];
    // Only when focus is still with the list (or was dropped with the Button): never pull it back from
    // wherever the guest has moved it meanwhile.
    const active = document.activeElement;
    const withList = active === null || active === document.body || (root.current?.contains(active) ?? false);
    if (!first || !withList) return;
    controller.highlight(first.id);
    controller.focus();
  }, [hotels, controller]);

  return (
    <div ref={root} data-slot="hotel-list" data-presentation={presentation} className={visible ? undefined : "sr-only"}>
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
          {items}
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
        <Button
          data-part="show-more"
          onClick={async (event) => {
            // Armed while the request runs; the effect above takes it when the new hotels render. A request
            // that adds nothing leaves no armed focus behind.
            if (event.currentTarget === document.activeElement) focusFrom.current = hotels.length;
            try {
              await onShowMore();
            } finally {
              setTimeout(() => {
                focusFrom.current = null;
              }, 0);
            }
          }}
        >
          {resultsCopy.showMore}
        </Button>
      ) : null}
      {visible && moreError ? <p data-part="more-error">{resultsCopy.moreFailed}</p> : null}
    </div>
  );
}
