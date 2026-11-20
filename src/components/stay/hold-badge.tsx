import { useEffect, useState } from "react";
import { holdBadgeText } from "../../lib/stay/hold-clock";
import "./stay.css";

export interface HoldBadgeProps {
  expiresAt: string;
  /** Epoch ms; injected so tests control the clock. */
  now?: () => number;
}

// The words change once a minute at most; reading the clock four times a minute keeps them right.
export const HOLD_TICK_MS = 15_000;

/**
 * The hold as a key fob (mock `.d-fob.ok`): "Held until 21:40", and under five minutes "Held until 21:40,
 * 4 minutes left". A count the data contains; no ticking seconds and no colour alarm (R06.8.2).
 */
export function HoldBadge({ expiresAt, now = Date.now }: HoldBadgeProps) {
  const [at, setAt] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setAt(now()), HOLD_TICK_MS);
    return () => clearInterval(id);
  }, [now]);
  return <span data-slot="hold-badge">{holdBadgeText(expiresAt, at)}</span>;
}

export default HoldBadge;
