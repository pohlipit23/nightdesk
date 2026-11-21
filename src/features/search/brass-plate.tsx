// The brass plate at the top of /results (R04.4.7): a Button named "Change search and filters" on a plate
// that shows the search summary and the count in plain type, both also set as the Button's description.
// The summary and the count sit beside the Button's own text rather than inside it, so the Button's visible
// text is exactly its name (WCAG 2.5.3); the Button's hit area covers the whole plate. It opens the search
// door in place.
import { Fragment, useId } from "react";
import type { Ref } from "react";
import { Button } from "../../components/button";
import type { SearchState } from "../../lib/handoff/search-url";
import { PLATE_SEPARATOR, partySummaryText, plateSummaryParts, resultsCopy } from "./copy";
import { shortDate } from "./hotel-text";

export interface BrassPlateProps {
  state: SearchState;
  /** From countText. */
  count: string;
  onOpen(): void;
  ref?: Ref<HTMLButtonElement>;
}

/** "2 adults, 1 child, 1 room" for the whole search. */
function partyText(state: SearchState): string {
  const adults = state.rooms.reduce((n, room) => n + room.adults, 0);
  const children = state.rooms.reduce((n, room) => n + room.children.length, 0);
  return partySummaryText(adults, children, state.rooms.length);
}

/** The summary's parts: place, stay dates, party. */
function summaryParts(state: SearchState): string[] {
  return plateSummaryParts(state.location.name, shortDate(state.checkIn), shortDate(state.checkOut), partyText(state));
}

/** "Brindle Bay, 10 Dec to 13 Dec, 2 adults, 1 room". */
export function searchSummary(state: SearchState): string {
  return summaryParts(state).join(PLATE_SEPARATOR);
}

export function BrassPlate({ state, count, onOpen, ref }: BrassPlateProps) {
  const id = useId();
  const summaryId = `${id}-summary`;
  const countId = `${id}-count`;
  // The same text as searchSummary. The dates and the party each stay together when they fit, so a
  // wrapping plate reads "Brindle Bay, 11 Dec to 14 Dec," then "2 adults, 1 room", never "2" alone.
  // Each group carries its own comma, so a line never starts with one; only the space between may break.
  const parts = summaryParts(state);
  const comma = PLATE_SEPARATOR.trimEnd();
  const space = PLATE_SEPARATOR.slice(comma.length);
  return (
    <div data-slot="brass-plate">
      <span id={summaryId} data-part="summary">
        {parts.map((part, index) => {
          const text = index < parts.length - 1 ? `${part}${comma}` : part;
          return (
            <Fragment key={index}>
              {index > 0 ? space : null}
              {index === 0 ? (
                // The name reads in its own direction (bdi); its comma stays outside, after it.
                <span data-part="place">
                  <bdi>{part}</bdi>
                  {index < parts.length - 1 ? comma : null}
                </span>
              ) : (
                <span data-part="keep">{text}</span>
              )}
            </Fragment>
          );
        })}
      </span>
      <span data-part="action">
        <span id={countId}>{count}.</span>{" "}
        <Button ref={ref} data-part="open" aria-describedby={`${summaryId} ${countId}`} onClick={onOpen}>
          {resultsCopy.plateName}
        </Button>
      </span>
    </div>
  );
}
