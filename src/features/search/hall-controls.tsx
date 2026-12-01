import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "../../components/button";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { hallCopy, openDoorTag, resultsCopy } from "./copy";
import { hallControlState } from "./hall-control-state";
import type { SearchStatus } from "./types";

/** "Walk on, next hotel": the costume word, then the plain meaning from copy.ts. */
export const accessibleName = (costume: string, plain: string): string =>
  `${costume}, ${plain.charAt(0).toLowerCase()}${plain.slice(1)}`;

export interface HallControlsProps {
  /** "Door 2 of 9. ..." or "Searching for hotels"; plain text, announced by the page's live region. */
  statusLine: string;
  doorCount: number;
  /** Where the search stands; it gives the reason while the hall has no door (R04.11.4). */
  status: SearchStatus;
  /** The search had filters, so an empty hall's reason names them. */
  filtered?: boolean;
  /** 0-based current door, null while the hall has no doors. */
  current: number | null;
  canShowMore: boolean;
  onStepBack(): void;
  /** Walks on; at the last door with more to show, reveals more doors and returns that Promise. */
  onWalkOn(): void | Promise<void>;
  onOpen(): void;
  onShowMore(): Promise<void>;
  /** Adds the plain meaning as a small line inside each Button (WCAG 2.5.3 fallback, design open question). */
  plainLines?: boolean;
}

/**
 * The bar under the hall (mock `.h-bar`) and, below 48rem, the side tap target. The Buttons are the hall's
 * operable path; the scene above them is a picture and stays aria-hidden.
 */
export function HallControls({
  statusLine,
  doorCount,
  status,
  filtered = false,
  current,
  canShowMore,
  onStepBack,
  onWalkOn,
  onOpen,
  onShowMore,
  plainLines = false,
}: HallControlsProps) {
  const ids = useId();
  // The three Buttons are always here, so the tab order never changes while the hotels answer; with no door
  // they are disabled and say why from where the search stands (R04.11.4, amended 2026-12-01).
  const state = hallControlState({ status, doorCount, current, canShowMore, filtered });
  const atLast = state.hasCurrent && current === doorCount - 1;
  const reasonIds = {
    none: `${ids}-none`,
    first: `${ids}-first`,
    last: `${ids}-last`,
  } as const;
  const prevReason = state.prev.reason ? reasonIds[state.prev.reason] : undefined;
  const openReason = state.open.reason ? reasonIds[state.open.reason] : undefined;
  const nextReason = state.next.reason ? reasonIds[state.next.reason] : undefined;
  // New doors join the far end without moving the current door, so a successful "Show more hotels" removes
  // its own Button. If it still had focus, focus goes on to "Walk on" instead of falling to the page.
  const showsMore = canShowMore && atLast;
  const walkOnRef = useRef<HTMLButtonElement>(null);
  const moreHadFocus = useRef(false);
  useLayoutEffect(() => {
    if (showsMore || !moreHadFocus.current) return;
    moreHadFocus.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body) walkOnRef.current?.focus();
  }, [showsMore]);
  // WCAG 2.5.3 (coordinator decision): the accessible name begins with the visible costume word and goes on
  // with the plain meaning, "Walk on, next hotel", so all visible text is contained in the name.
  const label = (costume: string, plain: string) =>
    plainLines ? (
      <>
        {costume}{" "}
        <small data-part="plain">{plain}</small>
      </>
    ) : (
      costume
    );

  return (
    <>
      {current !== null && (
        <Button
          data-part="tap"
          data-side={doorSideOf(current)}
          tabIndex={-1}
          aria-hidden="true"
          // A press must not leave focus on this hidden duplicate of "Open the door".
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onOpen()}
        >
          <span data-part="tap-tag">{openDoorTag(current + 1)}</span>
        </Button>
      )}
      <div data-part="bar">
        <p data-part="status">{statusLine}</p>
        <Button
          data-part="step-back"
          aria-label={accessibleName(hallCopy.stepBack.text, hallCopy.stepBack.name)}
          disabled={state.prev.disabled}
          focusableWhenDisabled
          aria-describedby={prevReason}
          onClick={() => onStepBack()}
        >
          {label(hallCopy.stepBack.text, hallCopy.stepBack.name)}
        </Button>
        <Button
          data-part="open"
          variant="primary"
          aria-label={accessibleName(hallCopy.openDoor.text, hallCopy.openDoor.name)}
          disabled={state.open.disabled}
          focusableWhenDisabled
          aria-describedby={openReason}
          onClick={() => onOpen()}
        >
          {label(hallCopy.openDoor.text, hallCopy.openDoor.name)}
        </Button>
        <Button
          ref={walkOnRef}
          data-part="walk-on"
          aria-label={accessibleName(hallCopy.walkOn.text, hallCopy.walkOn.name)}
          disabled={state.next.disabled}
          focusableWhenDisabled
          aria-describedby={nextReason}
          onClick={() => onWalkOn()}
        >
          {label(hallCopy.walkOn.text, hallCopy.walkOn.name)}
        </Button>
        {showsMore && (
          <Button
            data-part="show-more"
            ref={(node: HTMLButtonElement | null) => {
              if (!node) return;
              // Detached before it leaves the DOM: note whether it still holds focus at that moment.
              return () => {
                moreHadFocus.current = document.activeElement === node;
              };
            }}
            onClick={() => onShowMore()}
          >
            {resultsCopy.showMore}
          </Button>
        )}
        {(prevReason || openReason || nextReason) && (
          <p data-part="reasons">
            {openReason && <span id={reasonIds.none}>{state.noneText}</span>}
            {prevReason === reasonIds.first && <span id={reasonIds.first}>{hallCopy.reasons.firstDoor}</span>}
            {nextReason === reasonIds.last && <span id={reasonIds.last}>{hallCopy.reasons.lastDoor}</span>}
          </p>
        )}
      </div>
    </>
  );
}

export default HallControls;
