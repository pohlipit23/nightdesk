import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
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

const THUMB_PATHS = [
  "M12 3.5c-3.6 0-6.5 2.9-6.5 6.5v3.2",
  "M12 3.5c3.6 0 6.5 2.9 6.5 6.5v1.4c0 3.2-.6 5.6-1.6 7.6",
  "M8.2 20.5c.9-1.6 1.3-3.3 1.3-5.5V10a2.5 2.5 0 0 1 5 0v4c0 2.3-.4 4-1.1 5.6",
  "M12 10v5.2c0 1.7-.2 3-.7 4.2",
];

/**
 * How long an event sat in the queue before its handler ran, so a pointer event is dated when it happened and not when
 * React got to it. A browser stamps events on the `performance.now` clock; a stamp from another clock (an epoch time)
 * reads as no wait, which falls back to the handler's own time.
 */
const waited = (event: { timeStamp: number }): number =>
  typeof performance === "undefined" ? 0 : Math.max(0, performance.now() - event.timeStamp);

/**
 * The thumbprint's strokes. The `sign-fill` copy is the same drawing in blood, clipped to the hold's progress, and
 * each of its strokes sits on a bone edge of its own (`data-edge`), so the progress shows against the button's own
 * blood colour: wet blood on that red is only about 2:1.
 */
function Thumbprint({ part, style }: { part: "sign-thumb" | "sign-fill"; style?: CSSProperties | undefined }) {
  return (
    <svg data-part={part} style={style} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      {THUMB_PATHS.map((d) => (
        <Fragment key={d}>
          {part === "sign-fill" ? <path data-edge="" d={d} /> : null}
          <path d={d} />
        </Fragment>
      ))}
    </svg>
  );
}

/**
 * Continue to payment, as a thumbprint held to sign (R07.8.4 to R07.8.6). The visible word is "Sign"; the accessible
 * name starts with it and then says what it does. A pointer or touch hold of SIGN_HOLD_MS fills the thumb and signs,
 * an early release signs nothing; Enter, Space and a click with no pointer behind it sign at once.
 *
 * Every signature goes through the Button's own press: a hold that completes (at the end of its timer, or on a release
 * that comes at or after SIGN_HOLD_MS) clicks the button, so the Promise reaches the Button (its pending state and
 * announcement) and a key, a click and a hold are one path. That path consumes the hold, so the timer can never sign
 * a second time.
 */
export function SignButton({ onSign, pending, held, heldNoteId, hold, playThumb, now = clock }: SignButtonProps) {
  const sound = useSound();
  const hintId = useId();
  const [gate] = useState(() => createSignGate());
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The pointer that began the hold: every other contact is ignored. */
  const contact = useRef<number | null>(null);
  /** The button the hold began on, clicked when the hold completes. */
  const target = useRef<HTMLElement | null>(null);
  /** The pointer click that follows a hold which was given up while the pointer was still down is not a signature. */
  const droppedHold = useRef(false);
  const play = playThumb ?? (() => sound.play("thumb-press"));

  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  /** Gives the hold up (or finishes it): the timer, the gate, the pointer and the fill. */
  const end = () => {
    stop();
    gate.cancel();
    contact.current = null;
    setHolding(false);
  };
  /** The one way to sign: it consumes any hold first, then plays the cue and returns the Promise to the Button. */
  const sign = (): Promise<unknown> => {
    end();
    play();
    return onSign();
  };

  // A control that cannot sign now (reduced motion, held, pending) has no hold running and no fill showing.
  const idle = !hold || held || pending;
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = !idle;
    if (!idle) return;
    stop();
    gate.cancel();
    // A hold cut off with the pointer still down (reduced motion switched on, say) leaves a release that the browser
    // follows with a click: that click belongs to the dropped hold and signs nothing.
    if (contact.current !== null) droppedHold.current = true;
    contact.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stop and gate are stable for the control's life
  }, [idle]);
  if (holding && idle) setHolding(false);
  useEffect(() => stop, []);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    // A fresh press begins a new gesture, whatever became of the last one.
    droppedHold.current = false;
    if (idle || contact.current !== null) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    contact.current = event.pointerId;
    target.current = event.currentTarget;
    gate.down(now() - waited(event));
    setHolding(true);
    stop();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!live.current || !gate.held(now() + TIMER_SLACK_MS)) return;
      target.current?.click();
    }, SIGN_HOLD_MS);
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    if (contact.current !== event.pointerId) return;
    // A release at or after SIGN_HOLD_MS completes the hold even if its timer has not run yet. It is dated by when the
    // guest let go: a release that waited in a busy queue until after the deadline is still an early release.
    const completed = gate.up(now() - waited(event));
    end();
    if (completed && live.current) event.currentTarget.click();
  };
  const onPointerAbort = (event: PointerEvent<HTMLButtonElement>) => {
    if (contact.current === event.pointerId) end();
  };
  // A finger on a touch screen is captured by the button, so sliding off it fires no pointerleave: check the bounds.
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (contact.current !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) end();
  };

  const describedBy = [hintId, heldNoteId].filter(Boolean).join(" ");
  return (
    <>
      <Button
        variant="primary"
        data-part="continue"
        data-sign=""
        data-hold={hold ? "" : undefined}
        data-holding={holding && !idle ? "" : undefined}
        data-signing={pending ? "" : undefined}
        disabled={held || pending}
        focusableWhenDisabled
        // The visible word first, then what it does (WCAG 2.5.3). An aria-label, not hidden text: a browser puts a space
        // before a block-level hidden span, which would read "Sign , continue".
        aria-label={ledgerCopy.signName}
        aria-describedby={describedBy}
        pendingAnnouncement={ledgerCopy.pending}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerAbort}
        onPointerLeave={onPointerAbort}
        onContextMenu={(event) => {
          // A long press on a touch screen would open the menu in the middle of the hold.
          if (hold) event.preventDefault();
        }}
        onClick={(event) => {
          // A pointer click ends the gesture; one from a dropped hold signs nothing. A key (detail 0) always signs.
          if (droppedHold.current && event.detail > 0) {
            droppedHold.current = false;
            return undefined;
          }
          if (hold && !gate.click(event.detail)) return undefined;
          return sign();
        }}
      >
        <span data-part="sign-mark" aria-hidden="true">
          <Thumbprint part="sign-thumb" />
          <Thumbprint part="sign-fill" style={holding && !idle ? { transitionDuration: `${SIGN_HOLD_MS}ms` } : undefined} />
        </span>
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
