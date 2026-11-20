// Stand-ins for the search door (lane A) and the hall (lane C) until integration (task 5.1). Both take the
// exact props of types.ts, so wiring the real components is a one-line change in results-page.tsx, after
// which this file is deleted.
import { useEffect, useId, useRef } from "react";
import { Button } from "../../components/button";
import { doorCopy } from "./copy";
import { costumeName } from "./search-notices";
import type { HallProps, SearchDoorProps } from "./types";

export type InPlaceDoorProps = Extract<SearchDoorProps, { mode: "in-place" }>;

/** The hall's place on the page. Lane C's Hall replaces it. */
export function HallPlaceholder(props: HallProps) {
  return <div data-slot="hall-placeholder" data-doors={props.hotels.length} aria-hidden="true" />;
}

/** A minimal in-place search door: heading, count, Knock again and Walk the hall. Lane A's SearchDoor replaces it. */
export function DoorPlaceholder({ state, countText, onKnockAgain, onWalkTheHall }: InPlaceDoorProps) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLElement>(null);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onWalkTheHall();
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [onWalkTheHall]);
  return (
    <section ref={root} data-slot="search-door" data-mode="in-place" aria-labelledby={headingId}>
      <div data-part="door">
        <h2 id={headingId} ref={heading} tabIndex={-1} data-part="plate">
          {doorCopy.plate.title} <small>{doorCopy.plate.small}</small>
        </h2>
        <p data-part="count">{countText}</p>
        <div data-part="go">
          <Button aria-label={costumeName(doorCopy.knockAgain.text, doorCopy.knockAgain.small)} onClick={() => onKnockAgain(state).then(() => undefined)}>
            <span>{doorCopy.knockAgain.text}</span>
            <small>{doorCopy.knockAgain.small}</small>
          </Button>
          <Button variant="primary" aria-label={costumeName(doorCopy.walkTheHall.text, doorCopy.walkTheHall.small)} onClick={onWalkTheHall}>
            <span>{doorCopy.walkTheHall.text}</span>
            <small>{doorCopy.walkTheHall.small}</small>
          </Button>
        </div>
      </div>
    </section>
  );
}
