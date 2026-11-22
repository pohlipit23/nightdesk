import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { pressGeometry, ThumbPress } from "../../components/blood/thumb-press";
import type { PressPhase, ThumbPressState } from "../../components/blood/thumb-press";
import { GUEST_THUMB } from "../../components/blood/thumb-ridges";
import { Thumbprint } from "../../components/blood/thumbprint";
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

/** A thumb never lands quite straight: each press turns a few degrees one way or the other, the same for the same press. */
const turnOf = (id: number) => ((id * 37) % 23) - 11;

/**
 * How long an event sat in the queue before its handler ran, so a pointer event is dated when it happened and not when
 * React got to it. A browser stamps events on the `performance.now` clock; a stamp from another clock (an epoch time)
 * reads as no wait, which falls back to the handler's own time.
 */
const waited = (event: { timeStamp: number }): number =>
  typeof performance === "undefined" ? 0 : Math.max(0, performance.now() - event.timeStamp);

/**
 * Continue to payment, as a thumb pressed to sign (R07.8.4 to R07.8.6; a real thumb press, amended 2026-11-22, owner
 * feedback). At rest the control shows a thumb pad's print, faint, with the words that say what to do beside it. On
 * pointer down a thumb presses into the sheet at the actual contact point (ThumbPress): as wide as the contact the
 * device reports and as deep as its pressure, where it reports them, and the paper dents under it. While it is held,
 * blood spreads from the ridges over SIGN_HOLD_MS. Released early, the thumb lifts, takes its print and signs nothing.
 * Signed, it lifts and leaves a smudged print in blood on the sheet. Enter, Space and a click with no pointer behind it
 * sign at once and leave the same print where the drawn one is. The visible word is "Sign"; the accessible name starts
 * with it and then says what it does.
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
  /** The thumb on the sheet: where it went down, how big and deep, and what became of it. */
  const [press, setPress] = useState<ThumbPressState | null>(null);
  const presses = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The pointer that began the hold: every other contact is ignored. */
  const contact = useRef<number | null>(null);
  /** The button the hold began on, clicked when the hold completes. */
  const target = useRef<HTMLElement | null>(null);
  /** The drawn print at rest, where a press with no pointer (a key) leaves its print. */
  const mark = useRef<HTMLSpanElement>(null);
  /** The pointer click that follows a hold which was given up while the pointer was still down is not a signature. */
  const droppedHold = useRef(false);
  /** At reduced motion a tap signs at once: where it went down, so its print lands there. */
  const tapAt = useRef<Omit<ThumbPressState, "phase" | "id" | "turn"> | null>(null);
  const play = playThumb ?? (() => sound.play("thumb-press"));

  const setPhase = (phase: PressPhase) => setPress((p) => (p === null || p.phase === phase ? p : { ...p, phase }));
  /** A new thumb on the sheet, at a point inside the button. */
  const pressAt = (where: Omit<ThumbPressState, "phase" | "id" | "turn">, phase: PressPhase) => {
    presses.current += 1;
    const id = presses.current;
    setPress({ ...where, id, turn: turnOf(id), phase });
  };
  /** Where the pointer is, inside the button, with the contact's size and pressure. */
  const placeOf = (event: PointerEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top, ...pressGeometry(event) };
  };
  /** The middle of the drawn print, for a signature with no pointer behind it. */
  const markCentre = () => {
    const el = mark.current;
    const size = pressGeometry({ width: 0, height: 0, pressure: 0.5, pointerType: "mouse" });
    return el === null ? { x: 0, y: 0, ...size } : { x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2, ...size };
  };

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
  /**
   * The one way to sign: it consumes any hold first, then plays the cue and returns the Promise to the Button. A
   * signature that went on to payment leaves this page with its print on it; one that did not (a line to put right, a
   * refusal, a step already running) fades from the sheet once the step is over, so the guest can sign again.
   */
  const sign = (): Promise<unknown> => {
    end();
    play();
    const result = onSign();
    const fade = () => {
      if (mounted.current) setPhase("faded");
    };
    void Promise.resolve(result).then(fade, fade);
    return result;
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
  // A thumb still down when the control stops taking a hold lifts without signing.
  if (press?.phase === "pressing" && idle) setPress({ ...press, phase: "lifted" });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
    };
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    // A fresh press begins a new gesture, whatever became of the last one.
    droppedHold.current = false;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // At reduced motion a tap signs on its click: note where the thumb went down, so its print lands there.
    tapAt.current = !hold && !held && !pending ? placeOf(event) : null;
    if (idle || contact.current !== null) return;
    contact.current = event.pointerId;
    target.current = event.currentTarget;
    gate.down(now() - waited(event));
    setHolding(true);
    pressAt(placeOf(event), "pressing");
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
    else setPhase("lifted");
  };
  const onPointerAbort = (event: PointerEvent<HTMLButtonElement>) => {
    if (contact.current !== event.pointerId) return;
    end();
    setPhase("lifted");
  };
  // A cancelled tap is no tap: its point is forgotten. (A leave is not: a touch tap fires its leave before its click.)
  const onPointerCancel = (event: PointerEvent<HTMLButtonElement>) => {
    tapAt.current = null;
    onPointerAbort(event);
  };
  // A finger on a touch screen is captured by the button, so sliding off it fires no pointerleave: check the bounds.
  // While it stays, a device that reports them changes the print as the contact spreads or the thumb presses harder.
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (contact.current !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) {
      end();
      setPhase("lifted");
      return;
    }
    const { size, depth } = pressGeometry(event);
    setPress((p) => (p === null || p.phase !== "pressing" || (p.size === size && p.depth === depth) ? p : { ...p, size, depth }));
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
        data-pressed={press !== null && press.phase !== "lifted" && press.phase !== "faded" ? "" : undefined}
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
        onPointerCancel={onPointerCancel}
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
          if (hold && !gate.click(event.detail)) {
            // A completed hold clicks the button with detail 0 too, and its thumb is already on the sheet: keep it.
            return undefined;
          }
          // The thumb that held is lifted and leaves its print; a tap leaves one where it pressed, and a key (or a tap
          // given up earlier, released off the button) leaves it on the drawn print.
          const tap = event.detail > 0 ? tapAt.current : null;
          tapAt.current = null;
          if (press?.phase === "pressing") setPhase("signed");
          else pressAt(tap ?? markCentre(), "signed");
          return sign();
        }}
      >
        <span ref={mark} data-part="sign-mark" aria-hidden="true">
          <Thumbprint part="sign-thumb" seed={GUEST_THUMB} />
        </span>
        <span data-part="sign-label">{ledgerCopy.sign}</span>
        {press !== null ? <ThumbPress key={press.id} press={press} holdMs={SIGN_HOLD_MS} /> : null}
      </Button>
      <div data-part="sign-text">
        <p data-part="sign-prompt">{hold ? ledgerCopy.signPrompt : ledgerCopy.signPromptTap}</p>
        <p id={hintId} data-part="sign-hint">
          {hold ? ledgerCopy.signHint : ledgerCopy.signHintTap}
        </p>
      </div>
    </>
  );
}
export default SignButton;
