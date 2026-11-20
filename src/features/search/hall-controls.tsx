import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "../../components/button";
import { doorSideOf } from "../../lib/handoff/door-signal";
import { hallCopy, openDoorTag, resultsCopy } from "./copy";

export interface HallControlsProps {
  /** "Door 2 of 9. ..." or "Searching for hotels"; plain text, announced by the page's live region. */
  statusLine: string;
  doorCount: number;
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
  current,
  canShowMore,
  onStepBack,
  onWalkOn,
  onOpen,
  onShowMore,
  plainLines = false,
}: HallControlsProps) {
  const ids = useId();
  const noDoors = doorCount === 0 || current === null;
  const atFirst = !noDoors && current === 0;
  const atLast = !noDoors && current === doorCount - 1;
  const prevDisabled = noDoors || atFirst;
  const nextDisabled = noDoors || (atLast && !canShowMore);
  const reasonIds = {
    none: `${ids}-none`,
    first: `${ids}-first`,
    last: `${ids}-last`,
  };
  let prevReason = atFirst ? reasonIds.first : undefined;
  let nextReason = nextDisabled ? reasonIds.last : undefined;
  if (noDoors) {
    prevReason = reasonIds.none;
    nextReason = reasonIds.none;
  }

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
  // With plain lines, the costume word is decoration for assistive technology (the Button's name is its
  // aria-label) and the visible small line carries that same name, so speech input can say what it sees.
  const label = (costume: string, plain: string) =>
    plainLines ? (
      <>
        <span aria-hidden="true">{costume}</span>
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
          aria-label={hallCopy.stepBack.name}
          disabled={prevDisabled}
          focusableWhenDisabled
          aria-describedby={prevReason}
          onClick={() => onStepBack()}
        >
          {label(hallCopy.stepBack.text, hallCopy.stepBack.name)}
        </Button>
        <Button
          data-part="open"
          variant="primary"
          aria-label={hallCopy.openDoor.name}
          disabled={noDoors}
          focusableWhenDisabled
          aria-describedby={noDoors ? reasonIds.none : undefined}
          onClick={() => onOpen()}
        >
          {label(hallCopy.openDoor.text, hallCopy.openDoor.name)}
        </Button>
        <Button
          ref={walkOnRef}
          data-part="walk-on"
          aria-label={hallCopy.walkOn.name}
          disabled={nextDisabled}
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
        {(prevReason || nextReason) && (
          <p data-part="reasons">
            {noDoors && <span id={reasonIds.none}>{hallCopy.reasons.noDoors}</span>}
            {atFirst && <span id={reasonIds.first}>{hallCopy.reasons.firstDoor}</span>}
            {nextReason === reasonIds.last && <span id={reasonIds.last}>{hallCopy.reasons.lastDoor}</span>}
          </p>
        )}
      </div>
    </>
  );
}

export default HallControls;
