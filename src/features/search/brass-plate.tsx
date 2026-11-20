// The brass plate at the top of /results (R04.4.7): a Button named "Change search and filters" on a plate
// that shows the search summary and the count in plain type, both also set as the Button's description.
// The summary and the count sit beside the Button's own text rather than inside it, so the Button's visible
// text is exactly its name (WCAG 2.5.3); the Button's hit area covers the whole plate. It opens the search
// door in place.
import { useId } from "react";
import type { Ref } from "react";
import { Button } from "../../components/button";
import type { SearchState } from "../../lib/handoff/search-url";
import { partySummaryText, plateSummary, resultsCopy } from "./copy";
import { shortDate } from "./hotel-text";

export interface BrassPlateProps {
  state: SearchState;
  /** From countText. */
  count: string;
  onOpen(): void;
  ref?: Ref<HTMLButtonElement>;
}

/** "Brindle Bay, 10 Dec to 13 Dec, 2 adults, 1 room". */
export function searchSummary(state: SearchState): string {
  const adults = state.rooms.reduce((n, room) => n + room.adults, 0);
  const children = state.rooms.reduce((n, room) => n + room.children.length, 0);
  return plateSummary(
    state.location.name,
    shortDate(state.checkIn),
    shortDate(state.checkOut),
    partySummaryText(adults, children, state.rooms.length),
  );
}

export function BrassPlate({ state, count, onOpen, ref }: BrassPlateProps) {
  const id = useId();
  const summaryId = `${id}-summary`;
  const countId = `${id}-count`;
  return (
    <div data-slot="brass-plate">
      <span id={summaryId} data-part="summary">
        {searchSummary(state)}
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
