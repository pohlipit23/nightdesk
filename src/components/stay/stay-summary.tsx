import { useId, useRef, useState } from "react";
import { formatMoney } from "../../../shared/money";
import type { StayView } from "../../../shared/schemas/stay";
import { Button } from "../button";
import { HoldBadge } from "./hold-badge";
import { partyText, roomNames, shortDay, stayCopy, stayDates } from "./stay-copy";
import "./stay.css";

const copy = stayCopy.summary;

export interface StaySummaryProps {
  view: Pick<StayView, "hotel" | "search" | "offer" | "total" | "expiresAt">;
  now?: () => number;
}

/**
 * The stay beside the ledger (R06.4.9), the mock's `.d-sel` panel: hotel, dates, rooms, guests, the total and
 * the hold fob, all typeset. On a wide screen it is a sticky panel; on a narrow one it is a bar pinned to the
 * bottom edge (the mock's `.d-foot` phone pattern) with two lines and a "Stay details" disclosure that opens
 * the full panel in place. A landmark named "Your stay"; it never traps focus.
 */
export function StaySummary({ view, now }: StaySummaryProps) {
  const id = useId();
  const detailsId = `${id}-details`;
  const headingId = `${id}-heading`;
  const [open, setOpen] = useState(false);
  const details = useRef<HTMLElement>(null);
  const hotel = view.hotel.name ?? copy.noName;
  const rooms = roomNames(view);
  const total = formatMoney(view.total);
  const badge = <HoldBadge expiresAt={view.expiresAt} {...(now ? { now } : {})} />;

  return (
    <aside data-slot="stay-summary" aria-label={copy.heading} data-open={open ? "" : undefined}>
      <div data-part="bar">
        <p data-part="bar-lines">
          <span data-part="bar-stay">
            {hotel}, {shortDay(view.search.checkIn)} to {shortDay(view.search.checkOut)}, {rooms.join(", ")}
          </span>
          <span data-part="bar-total">
            <span data-part="amount">{total}</span> {badge}
          </span>
        </p>
        <Button
          data-part="toggle"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => {
            const next = !open;
            setOpen(next);
            // Opened on a phone, the bar lets go of the bottom edge and the details join the page; show them.
            if (next) requestAnimationFrame(() => details.current?.scrollIntoView?.({ block: "nearest" }));
          }}
        >
          {copy.details}
        </Button>
      </div>
      <section ref={details} id={detailsId} data-part="details" aria-labelledby={headingId}>
        <h2 id={headingId} data-part="heading">
          <span data-part="costume">{copy.heading}</span> <span data-part="plain">{copy.plain}</span>
        </h2>
        <dl data-part="facts">
          <div>
            <dt>{copy.hotel}</dt>
            <dd data-part="hotel">{hotel}</dd>
          </div>
          <div>
            <dt>{copy.dates}</dt>
            <dd>{stayDates(view.search)}</dd>
          </div>
          {rooms.map((name, i) => (
            <div key={i}>
              <dt>{rooms.length > 1 ? `${copy.room} ${i + 1}` : copy.room}</dt>
              <dd data-part="room">{name}</dd>
            </div>
          ))}
          <div>
            <dt>{copy.guests}</dt>
            <dd>{partyText(view.search.rooms)}</dd>
          </div>
        </dl>
        <div data-part="foot">
          <p data-part="total">
            <span>{copy.total}</span> <b data-part="amount">{total}</b>
          </p>
          {badge}
        </div>
      </section>
    </aside>
  );
}

export default StaySummary;
