import { useId } from "react";
import { formatMoney, WHOLE } from "../../shared/money";
import type { Money } from "../../shared/money";
import { offerTermsCopy } from "../../shared/offer-terms";
import type { ClosetBreakdownProps } from "../../shared/offer-terms";
import { wholeClosetLines } from "../../shared/price-breakdown";
import { Button } from "./button";
import "./offer-terms.css";

const copy = offerTermsCopy.closet;

/**
 * "Skeletons in the closet": a disclosure over the price breakdown of one offer and what is due at the
 * hotel (R05.4). Everything is typeset; nothing here is raked (R05.4.8). Controlled, so the page keeps the
 * open state when another key is selected. Brief 06 renders it on the payment page.
 */
export function ClosetBreakdown({ breakdown, open, onOpenChange, id, whole = false }: ClosetBreakdownProps) {
  const generated = useId();
  const panelId = `${id ?? generated}-panel`;
  // Exact on the payment page; whole units elsewhere, rounded so the three lines still add up.
  const { beforeTax, tax, total } = whole ? wholeClosetLines(breakdown) : breakdown;
  const show = (m: Money) => (whole ? formatMoney(m, WHOLE) : formatMoney(m));

  return (
    <div data-slot="closet">
      <Button
        data-part="closet-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onOpenChange(!open)}
      >
        <span data-part="closet-name">{copy.heading.costume}</span>{" "}
        <span data-part="closet-plain">{copy.heading.plain}</span>
      </Button>
      <div id={panelId} data-part="closet-panel" hidden={!open}>
        <dl data-part="bill">
          {beforeTax !== null && tax !== null && (
            <>
              <div>
                <dt>{copy.beforeTax}</dt>
                <dd>{show(beforeTax)}</dd>
              </div>
              <div>
                <dt>{copy.taxes}</dt>
                <dd>{show(tax)}</dd>
              </div>
            </>
          )}
          <div>
            <dt>{copy.totalNow}</dt>
            <dd>{show(total)}</dd>
          </div>
        </dl>
        {tax === null && <p data-part="no-breakdown">{copy.noBreakdown}</p>}
        <p data-part="due-heading">{copy.dueHeading}</p>
        <DueAtHotel breakdown={breakdown} />
      </div>
    </div>
  );
}

/** What is due at the hotel. Unavailable wins over empty, so an unread property never says "None reported". */
function DueAtHotel({ breakdown }: Pick<ClosetBreakdownProps, "breakdown">) {
  if (breakdown.dueAtHotelUnavailable) return <p data-part="due-note">{copy.unavailable}</p>;
  if (breakdown.dueAtHotelEmpty || breakdown.dueAtHotel.length === 0) return <p data-part="due-note">{copy.noneReported}</p>;
  return (
    <ul data-part="due-lines">
      {breakdown.dueAtHotel.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
}

export default ClosetBreakdown;
