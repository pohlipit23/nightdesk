import { useId } from "react";
import { Button } from "../../components/button";
import { formatMoney, WHOLE } from "../../../shared/money";
import type { Money } from "../../../shared/money";
import { perNightAverageWhole } from "../../../shared/price-breakdown";
import { averagePerNight, closetCopy, reserveCopy, reservePlainLine, roomsFrom } from "./copy";
import type { ReserveBarProps } from "./types";
import "./rates.css";

/**
 * The accessible name of "Take this key": the visible costume words first, then the plain meaning, so a
 * speech user can say what they see (WCAG 2.5.3): "Take this key, reserve this room".
 */
export const takeKeyName = `${reserveCopy.take.text}, ${reserveCopy.take.name.charAt(0).toLowerCase()}${reserveCopy.take.name.slice(1)}`;

/** "Rooms from" without an amount: the label beside the typeset lowest total. */
const roomsFromLabel = roomsFrom("").trim();

/**
 * The foot of the rates column: the selected offer's total for the whole stay, typeset and never raked
 * (R05.4.1, R05.4.8), its plain line and average per night (R05.4.7), and "Take this key" (R05.6.1). While
 * nothing is selected it shows the lowest Selectable total and why the button waits.
 */
export default function ReserveBar({ selected, breakdown, fromTotal, groupName, nights, guests, disabled, onReserve }: ReserveBarProps) {
  const reasonId = useId();
  // A key that can no longer be taken is shown as no key: the summary falls back to the lowest total.
  const chosen = selected !== null && selected.selectable ? selected : null;
  const blocked = disabled || chosen === null;
  // "Choose a key first" only when there is a key to choose; any other hold is the page's to explain.
  const reason = chosen === null && fromTotal !== null;
  let average: Money | null = null;
  // The average is rounded once, from the exact total (never from the cents average), so it is the nearest
  // whole unit of total / nights (amended 2026-11-22, whole-number prices).
  const averageNights = breakdown?.nights ?? nights;
  if (chosen !== null && averageNights > 0) average = perNightAverageWhole(chosen.offer.total, averageNights);

  return (
    <div data-slot="reserve-bar">
      {chosen !== null ? (
        <>
          <p data-part="total-line">
            <span data-part="total-label">{closetCopy.totalNow}</span>
            <b data-part="total">{formatMoney(chosen.offer.total, WHOLE)}</b>
          </p>
          <p data-part="plain">
            {reservePlainLine(groupName ?? chosen.groupName, chosen.board, nights, guests)}
            {average !== null && ` ${averagePerNight(formatMoney(average, WHOLE))}.`}
          </p>
          <p data-part="accepts">{reserveCopy.acceptsTerms}</p>
        </>
      ) : (
        fromTotal !== null && (
          <>
            <p data-part="total-line">
              <span data-part="total-label">{roomsFromLabel}</span>
              <b data-part="total">{formatMoney(fromTotal, WHOLE)}</b>
            </p>
            <p data-part="plain">{reserveCopy.chooseToSee}</p>
          </>
        )
      )}
      <Button
        variant="primary"
        data-part="reserve"
        aria-label={takeKeyName}
        aria-describedby={reason ? reasonId : undefined}
        disabled={blocked}
        focusableWhenDisabled
        onClick={() => onReserve()}
      >
        {reserveCopy.take.text}
      </Button>
      {reason && (
        <p id={reasonId} data-part="reason">
          {reserveCopy.chooseFirst}
        </p>
      )}
    </div>
  );
}
