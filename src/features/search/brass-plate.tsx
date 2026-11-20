// The brass plate at the top of /results (R04.4.7): a Button named "Change search and filters" on a plate
// that shows the search summary and the count in plain type, both also set as the Button's description.
// The summary and the count sit beside the Button's own text rather than inside it, so the Button's visible
// text is exactly its name (WCAG 2.5.3); the Button's hit area covers the whole plate. It opens the search
// door in place.
import { useId } from "react";
import type { Ref } from "react";
import { Button } from "../../components/button";
import type { SearchState } from "../../lib/handoff/search-url";
import { PLATE_SEPARATOR, partySummaryText, plateSummary, resultsCopy, stayRange } from "./copy";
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

/** "Brindle Bay, 10 Dec to 13 Dec, 2 adults, 1 room". */
export function searchSummary(state: SearchState): string {
  return plateSummary(state.location.name, shortDate(state.checkIn), shortDate(state.checkOut), partyText(state));
}

export function BrassPlate({ state, count, onOpen, ref }: BrassPlateProps) {
  const id = useId();
  const summaryId = `${id}-summary`;
  const countId = `${id}-count`;
  // The same text as searchSummary, with the dates and the party each kept on one line when the plate
  // wraps ("Brindle Bay, 11 Dec to 14 Dec," then "2 adults, 1 room", never "2" alone at a line end).
  const party = partyText(state);
  const dates = stayRange(shortDate(state.checkIn), shortDate(state.checkOut));
  return (
    <div data-slot="brass-plate">
      <span id={summaryId} data-part="summary">
        {state.location.name}
        {PLATE_SEPARATOR}
        <span data-part="keep">{dates}</span>
        {PLATE_SEPARATOR}
        <span data-part="keep">{party}</span>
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
