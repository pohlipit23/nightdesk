import { useEffect, useRef } from "react";
import { Button } from "../../components/button";
import CostumeHeading from "../../components/costume-heading";
import { Listbox } from "../../components/listbox";
import { useSound } from "../../sound/use-sound";
import { ratesCopy, ratesFor } from "./copy";
import RateOption from "./rate-option";
import { RAKED_PER_GROUP } from "./room-groups";
import type { RoomRatesProps } from "./types";
import "./rates.css";

/**
 * The keys of one room group: one single-select Listbox with manual activation, so arrows only browse
 * (R05.3.5). The first RAKED_PER_GROUP keys are drawn; the rest join the same Listbox with typeset totals
 * after "Show more rates" (R05.3.8). Only Selectable keys can be chosen, and each new choice jingles once.
 */
export default function RoomRates({ group, selectedOfferId, expanded, onSelect, onShowMore, terms, markHeight }: RoomRatesProps) {
  const { play } = useSound();
  const listRef = useRef<HTMLDivElement>(null);
  const focusAfterReveal = useRef(false);
  const selectable = new Set(group.offers.filter((v) => v.selectable).map((v) => v.offer.id));
  const selectedIndex = selectedOfferId === null ? -1 : group.offers.findIndex((v) => v.offer.id === selectedOfferId);
  const inGroup = selectedIndex >= 0;
  // A selection that a reload moved past the first keys stays on show, so the list never hides its own value.
  const open = expanded || selectedIndex >= RAKED_PER_GROUP;
  const shown = open ? group.offers : group.offers.slice(0, RAKED_PER_GROUP);

  // Make that opening stick, so choosing one of the first keys afterwards does not fold the list again.
  useEffect(() => {
    if (!expanded && selectedIndex >= RAKED_PER_GROUP) onShowMore();
  }, [expanded, selectedIndex, onShowMore]);
  const hasMore = !open && group.offers.length > RAKED_PER_GROUP;

  // The "Show more rates" Button leaves with the press, so focus goes to the first key it revealed that can
  // be taken (arrow keys skip the others), else the first revealed key, which still says why it cannot.
  useEffect(() => {
    if (!expanded || !focusAfterReveal.current) return;
    focusAfterReveal.current = false;
    const revealed = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].slice(RAKED_PER_GROUP);
    (revealed.find((o) => o.getAttribute("aria-disabled") !== "true") ?? revealed[0])?.focus();
  }, [expanded]);

  const choose = (value: string | null) => {
    if (value === null || value === selectedOfferId || !selectable.has(value)) return;
    onSelect(value);
    play("key-jingle");
  };

  return (
    <section data-area="offers" data-slot="room-rates">
      <CostumeHeading costume={ratesCopy.heading.costume} plain={ratesCopy.heading.plain} level={2} />
      <div ref={listRef} data-part="keys-wrap">
        <Listbox
          aria-label={ratesFor(group.name)}
          activation="manual"
          value={inGroup ? selectedOfferId : null}
          onValueChange={(value: string | null) => choose(value)}
          data-part="keys"
        >
          {shown.map((view, i) => (
            <RateOption
              key={view.offer.id}
              view={view}
              selected={view.offer.id === selectedOfferId}
              drawn={i < RAKED_PER_GROUP}
              markHeight={markHeight}
            />
          ))}
        </Listbox>
      </div>
      {hasMore && (
        <Button
          data-part="more-rates"
          onClick={() => {
            focusAfterReveal.current = true;
            onShowMore();
          }}
        >
          {ratesCopy.showMoreRates}
        </Button>
      )}
      {inGroup && <section data-slot="offer-terms">{terms}</section>}
    </section>
  );
}
