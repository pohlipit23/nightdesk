// The one open function (R04.12.1). The list's item press, the hall's "Open the door" Button, a click on
// the current door and the narrow tap target all call `open` and nothing else. In this order and without
// awaiting anything (R04.12.2): hold the run (stopping a running search), emit the Door_Signal, navigate to
// /hotel/:id with the HotelNavState. A second open is ignored (R04.12.3).
import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { DEFAULT_CURRENCY } from "../../../shared/currency";
import type { HotelSummary } from "../../../shared/schemas/search";
import { emitDoorOpened } from "../../lib/handoff/door-signal";
import { hotelHref } from "../../lib/handoff/hotel-nav-state";
import type { HotelNavState } from "../../lib/handoff/hotel-nav-state";
import type { SearchState } from "../../lib/handoff/search-url";
import type { HotelSearch } from "./types";

export interface OpenDoor {
  open(index: number): void;
  /** The opened door, or null. Freezes the hall's input. */
  opened: number | null;
}

export function useOpenDoor({
  state,
  search,
  hotels,
}: {
  state: SearchState;
  /** `searchIdOf` gives the id of the page a hotel came from (Show more pages are their own searches). */
  search: Pick<HotelSearch, "run" | "hold"> & {
    searchIdOf?(hotelId: string): string | null;
    searchStartOf?(hotelId: string): number | null;
  };
  hotels: readonly HotelSummary[];
}): OpenDoor {
  const navigate = useNavigate();
  const [opened, setOpened] = useState<number | null>(null);
  // The guard is a ref so two presses in one frame still open one door.
  const openedRef = useRef<number | null>(null);

  const open = useCallback(
    (index: number) => {
      if (openedRef.current !== null) return;
      const hotel = hotels[index];
      if (!hotel) return;
      // A hotel that arrived before the stream's search id cannot be handed on yet: opening it now would
      // stop the stream before the id comes. The next press, a moment later, opens it.
      if (search.run.searchId === null && search.run.status === "searching") return;
      openedRef.current = index;
      setOpened(index);
      // Read before hold: the search id and start time of the run being held.
      const startedAt = search.searchStartOf ? search.searchStartOf(hotel.id) : search.run.startedAt;
      const searchId = search.searchIdOf ? search.searchIdOf(hotel.id) : search.run.searchId;
      search.hold(index);
      const href = hotelHref(hotel.id, state);
      if (searchId === null || startedAt === null) {
        // No search id yet (no meta frame): 05 falls back to its own form, as for a shared link.
        navigate(href);
        return;
      }
      emitDoorOpened({
        propertyId: hotel.id,
        searchId,
        hotelName: hotel.name,
        doorIndex: index,
        currency: state.currency ?? DEFAULT_CURRENCY,
      });
      const nav: HotelNavState = { v: 1, searchId, searchStartedAt: startedAt, hotelName: hotel.name, doorIndex: index };
      navigate(href, { state: nav });
    },
    [hotels, navigate, search, state],
  );

  return { open, opened };
}
