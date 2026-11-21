import { useEffect, useId, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { Button } from "../../components/button";
import { useSound } from "../../sound/use-sound";
import { ledgerCopy } from "./ledger-copy";
import { createSignGate, SIGN_HOLD_MS } from "./sign-gate";
import "./sign.css";

export interface SignButtonProps {
  /** The existing continue handler: checks the lead guest's lines, saves, prebooks. Its Promise is returned to the Button. */
  onSign: () => Promise<unknown>;
  /** The step is on its way: the control says so and takes no second press. */
  pending: boolean;
  /** Held by a changed price or a rate limit: focusable, announced as disabled, signs nothing. */
  held: boolean;
  /** The id of the note that says why it is held, for `aria-describedby`. */
  heldNoteId?: string | undefined;
  /** True at full motion: the thumb is held to sign. False at reduced motion: one activation signs. */
  hold: boolean;
  /** Plays the signing cue; injected for tests. */
  playThumb?: () => void;
  /** The clock, in milliseconds; injected for tests. */
  now?: () => number;
}

const clock = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/** A timer can fire a hair before the clock says the hold is over; this much is forgiven at the end of the fill. */
const TIMER_SLACK_MS = 16;

function Thumbprint() {
  return (
    <svg data-part="sign-thumb" aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M12 3.5c-3.6 0-6.5 2.9-6.5 6.5v3.2" />
      <path d="M12 3.5c3.6 0 6.5 2.9 6.5 6.5v1.4c0 3.2-.6 5.6-1.6 7.6" />
      <path d="M8.2 20.5c.9-1.6 1.3-3.3 1.3-5.5V10a2.5 2.5 0 0 1 5 0v4c0 2.3-.4 4-1.1 5.6" />
      <path d="M12 10v5.2c0 1.7-.2 3-.7 4.2" />
    </svg>
  );
}

/**
 * Continue to payment, as a thumbprint held to sign (R07.8.4 to R07.8.6). The visible word is "Sign"; the accessible
 * name starts with it and then says what it does. A pointer or touch hold of SIGN_HOLD_MS fills the thumb and signs,
 * an early release signs nothing; Enter, Space and a click with no pointer behind it sign at once.
 */
export function SignButton({ onSign, pending, held, heldNoteId, hold, playThumb, now = clock }: SignButtonProps) {
  const sound = useSound();
  const hintId = useId();
  const [gate] = useState(() => createSignGate());
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const play = playThumb ?? (() => sound.play("thumb-press"));

  const sign = (): Promise<unknown> => {
    play();
    return onSign();
  };

  // Read by the timer at the end of the fill: a hold that was blocked meanwhile signs nothing.
  const blocked = useRef(false);
  useEffect(() => {
    blocked.current = held || pending;
  }, [held, pending]);

  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const release = () => {
    stop();
    gate.cancel();
    setHolding(false);
  };
  useEffect(() => stop, []);
  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (!hold || held || pending) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    gate.down(now());
    setHolding(true);
    stop();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (blocked.current || !gate.held(now() + TIMER_SLACK_MS)) return;
      setHolding(false);
      void sign();
    }, SIGN_HOLD_MS);
  };

  const describedBy = [hintId, heldNoteId].filter(Boolean).join(" ");
  return (
    <>
      <Button
        variant="primary"
        data-part="continue"
        data-sign=""
        data-hold={hold ? "" : undefined}
        data-holding={holding ? "" : undefined}
        data-signing={pending ? "" : undefined}
        disabled={held || pending}
        focusableWhenDisabled
        // The visible word first, then what it does (WCAG 2.5.3). An aria-label, not hidden text: a browser puts a space
        // before a block-level hidden span, which would read "Sign , continue".
        aria-label={ledgerCopy.signName}
        aria-describedby={describedBy}
        pendingAnnouncement={ledgerCopy.pending}
        onPointerDown={onPointerDown}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={release}
        onContextMenu={(event) => {
          // A long press on a touch screen would open the menu in the middle of the hold.
          if (hold) event.preventDefault();
        }}
        onClick={(event) => {
          if (hold && !gate.click(event.detail)) return undefined;
          return sign();
        }}
      >
        <span data-part="sign-fill" aria-hidden="true" style={holding ? { transitionDuration: `${SIGN_HOLD_MS}ms` } : undefined} />
        <Thumbprint />
        <span data-part="sign-label">
          {ledgerCopy.sign}
        </span>
      </Button>
      <p id={hintId} data-part="sign-hint">
        {hold ? ledgerCopy.signHint : ledgerCopy.signHintTap}
      </p>
    </>
  );
}

export default SignButton;
