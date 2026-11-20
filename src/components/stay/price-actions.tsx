import { useId, type Ref } from "react";
import { useCountdown } from "../../app/use-countdown";
import { Button } from "../button";
import { stayCopy } from "./stay-copy";
import "./stay.css";

const copy = stayCopy.price;

/** Why the last "Accept new price" did not go through. `id` is new for every failure, so its countdown restarts. */
export type PriceAcceptError = { id: number; kind: "rate_limited"; retryAfter: number } | { id: number; kind: "quiet" };

export interface PriceActionsProps {
  onAccept(): Promise<void>;
  onChoose(): void;
  error: PriceAcceptError | null;
  now?: () => number;
  acceptRef?: Ref<HTMLButtonElement>;
}

/**
 * The two answers to a changed price, and nothing else (R06.7.2): "Accept new price" (primary, returns the
 * acknowledgePrice Promise) and "Choose another room". A failed accept is said in plain words under them; a rate
 * limit holds Accept until its countdown reaches zero (R06.10.12).
 */
export function PriceActions({ error, ...rest }: PriceActionsProps) {
  // A new failure remounts the row, so the countdown starts from that failure's retryAfter.
  return <PriceActionRow key={error?.id ?? 0} error={error} {...rest} />;
}

function PriceActionRow({ onAccept, onChoose, error, now, acceptRef }: PriceActionsProps) {
  const noteId = useId();
  const left = useCountdown(error?.kind === "rate_limited" ? error.retryAfter : 0, now);
  const waiting = error?.kind === "rate_limited" && left > 0;
  return (
    <div data-slot="price-actions">
      <div data-part="row">
        <Button
          ref={acceptRef}
          variant="primary"
          data-part="accept"
          disabled={waiting}
          focusableWhenDisabled
          aria-describedby={error ? noteId : undefined}
          onClick={() => onAccept()}
        >
          {copy.accept}
        </Button>
        <Button data-part="choose" onClick={onChoose}>
          {copy.choose}
        </Button>
      </div>
      {error ? (
        <p id={noteId} data-part="note">
          {error.kind === "rate_limited" ? copy.restless(left) : copy.quiet}
        </p>
      ) : null}
      {/* The visible count ticks; screen readers hear the failure and the end of the wait only. */}
      <p role="alert" className="sr-only">
        {error === null ? "" : error.kind === "quiet" ? copy.quiet : waiting ? copy.restless(error.retryAfter) : copy.restless(0)}
      </p>
    </div>
  );
}

export default PriceActions;
