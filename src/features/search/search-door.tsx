// The search door (Requirement 10): the form as one door, close up, at the mouth of the hall. Shown at `/`
// (page) and over the hall on `/results` (in place). The brass plate is the scene heading.
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { resultsHref } from "../../lib/handoff/hotel-nav-state";
import { searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { useFrightView } from "../../theme/fright";
import { doorCopy, invalidParamsMessage } from "./copy";
import { DoorScenery } from "./door-scenery";
import { SearchForm } from "./search-form";
import { expectOutcome } from "./search-outcome";
import type { SearchDoorProps, SearchOutcome } from "./types";
import { useBoard } from "./use-board";
import { useToday } from "./use-today";
import "./search-door.css";

/** True when the Escape belongs to an open popup or list inside the door (R04.10.6). */
function popupOpen(door: HTMLElement, event: KeyboardEvent): boolean {
  return event.defaultPrevented || door.querySelector("[data-open]") !== null;
}

export function SearchDoor(props: SearchDoorProps) {
  const { presentation } = useFrightView();
  // The talking board costume: loaded after first paint at Witching Hour only (R07.3.10). The fields below
  // dress themselves from it; the door only marks that it has arrived.
  const board = useBoard();
  const today = useToday();
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const checkInRef = useRef<HTMLInputElement>(null);
  const inPlace = props.mode === "in-place";

  // In place: focus moves to the heading, or to Stay dates for "Change dates", once when the door opens.
  const initialFocus = props.mode === "in-place" ? props.focus : null;
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || initialFocus === null) return;
    focused.current = true;
    (initialFocus === "stay-dates" ? checkInRef.current : headingRef.current)?.focus();
  }, [initialFocus]);

  // In place: Escape with no popup open walks back to the hall (R04.10.5).
  const walk = props.mode === "in-place" ? props.onWalkTheHall : null;
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || !walk) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // A held key repeats: the repeat that follows a popup closing must not also close the door. An input
      // method editor uses Escape to cancel its own composition.
      if (event.key !== "Escape" || event.repeat || event.isComposing || popupOpen(section, event)) return;
      event.preventDefault();
      walk();
    };
    // On the document: a click on the overlay's background can leave focus on the body, and Escape must
    // still walk back. Keys aimed at anything outside the door are left alone.
    const doc = section.ownerDocument;
    const onDocKeyDown = (event: KeyboardEvent) => {
      const target = event.target as Node | null;
      if (target === doc.body || (target !== null && section.contains(target))) onKeyDown(event);
    };
    doc.addEventListener("keydown", onDocKeyDown);
    return () => doc.removeEventListener("keydown", onDocKeyDown);
  }, [walk]);

  const Heading = inPlace ? "h2" : "h1";
  const notice = props.mode === "page" && props.invalid.length > 0 ? invalidParamsMessage(props.invalid) : null;

  const onKnock = (state: SearchState): Promise<SearchOutcome> => {
    // Wait first, so the engine's report cannot arrive before the waiter (search-outcome.ts).
    const outcome = expectOutcome(searchKey(state));
    navigate(resultsHref(state));
    return outcome;
  };

  return (
    <section
      ref={sectionRef}
      data-slot="search-door"
      data-mode={props.mode}
      data-presentation={presentation}
      data-board={board ? "" : undefined}
      aria-labelledby="door-h"
    >
      <div data-part="door">
        <Heading
          ref={headingRef}
          id="door-h"
          tabIndex={-1}
          data-part="plate"
          // The plate shows the two lines with no stop between them; the name reads them as two phrases.
          aria-label={doorCopy.plate.name}
          aria-describedby={notice ? "door-notice" : undefined}
        >
          {doorCopy.plate.title} <small>{doorCopy.plate.small}</small>
        </Heading>
        {notice && (
          <p data-part="notice" id="door-notice">
            {notice}
          </p>
        )}
        {props.mode === "page" ? (
          <SearchForm mode="page" initial={props.initial} today={today} checkInRef={checkInRef} onKnock={onKnock} />
        ) : (
          <SearchForm
            mode="in-place"
            initial={props.state}
            current={props.state}
            today={today}
            checkInRef={checkInRef}
            countText={props.countText}
            onKnockAgain={props.onKnockAgain}
            onSortOrFilterChange={props.onSortOrFilterChange}
            onWalkTheHall={props.onWalkTheHall}
          />
        )}
        <DoorScenery />
      </div>
    </section>
  );
}

export default SearchDoor;
