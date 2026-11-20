import { useEffect, useId, useState, type Ref } from "react";
import { Button } from "../button";
import { stayCopy } from "./stay-copy";
import "./stay.css";

const copy = stayCopy.price;

/**
 * Why the last "Accept new price" did not go through. A rate limit carries the moment it ends, so the dialog and
 * the banner count down to the same deadline and Escape never restarts the wait.
 */
export type PriceAcceptError = { id: number; kind: "rate_limited"; until: number; seconds: number } | { id: number; kind: "quiet" };

export interface PriceActionsProps {
  onAccept(): Promise<void>;
  onChoose(): void;
  error: PriceAcceptError | null;
  /** True while an answer is on its way: both answers wait for it. */
  busy?: boolean;
  /** Ids that describe Accept, such as the new total, so the amount is heard on focus. */
  describedBy?: string;
  now?: () => number;
  acceptRef?: Ref<HTMLButtonElement>;
}

const TICK_MS = 250;

/** Whole seconds until `until` (epoch ms), read from the injected clock and kept fresh while it is above zero. */
export function useSecondsUntil(until: number | null, now: () => number): number {
  const [clock, setClock] = useState(() => ({ until, at: now() }));
  // A new deadline reads the clock at once, so the first figure shown is already right.
  // This render uses the fresh reading too, so a surface that records the wait now records the right figure.
  const at = clock.until === until ? clock.at : now();
  if (clock.until !== until) setClock({ until, at });
  const left = until === null ? 0 : Math.max(0, Math.ceil((until - at) / 1000));
  useEffect(() => {
    if (left === 0) return;
    const id = setInterval(() => setClock((c) => ({ ...c, at: now() })), TICK_MS);
    return () => clearInterval(id);
  }, [left, now]);
  return left;
}

function announcement(error: PriceAcceptError | null, waiting: boolean, total: number): string {
  if (error === null) return "";
  if (error.kind === "quiet") return copy.quiet;
  return waiting ? copy.restless(total) : copy.restless(0);
}

/**
 * The two answers to a changed price, and nothing else (R06.7.2): "Accept new price" (primary, returns the
 * acknowledgePrice Promise) and "Choose another room". The buttons stay mounted through failures so focus stays
 * put; a failed accept is said in plain words under them, and a rate limit holds Accept until its countdown
 * reaches zero (R06.10.12).
 */
export function PriceActions({ onAccept, onChoose, error, busy = false, describedBy, now = Date.now, acceptRef }: PriceActionsProps) {
  const noteId = useId();
  const until = error?.kind === "rate_limited" ? error.until : null;
  const left = useSecondsUntil(until, now);
  const waiting = until !== null && left > 0;
  // The wait as this surface first saw it (the banner may first see it part way through), said once.
  const [heard, setHeard] = useState<{ id: number; seconds: number } | null>(null);
  if (error?.kind === "rate_limited" && heard?.id !== error.id) setHeard({ id: error.id, seconds: left });
  const described = [describedBy, error ? noteId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div data-slot="price-actions">
      <div data-part="row">
        <Button
          ref={acceptRef}
          variant="primary"
          data-part="accept"
          disabled={waiting || busy}
          focusableWhenDisabled
          aria-describedby={described}
          onClick={() => onAccept()}
        >
          {copy.accept}
        </Button>
        <Button data-part="choose" disabled={busy} focusableWhenDisabled onClick={onChoose}>
          {copy.choose}
        </Button>
      </div>
      {error ? (
        <p id={noteId} data-part="note">
          {error.kind === "rate_limited" ? copy.restless(left) : copy.quiet}
        </p>
      ) : null}
      {/* The visible count ticks; screen readers hear the whole wait once and then its end. */}
      <p role="alert" className="sr-only">
        {/* Keyed by the failure, so a second failure with the same words is still announced. */}
        <span key={error?.id ?? 0}>{announcement(error, waiting, heard?.seconds ?? 0)}</span>
      </p>
    </div>
  );
}

export default PriceActions;
