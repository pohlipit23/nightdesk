import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clockModel, feeDisplay, formatPreviewTime, lastMinute } from "../../../shared/last-free-minute/clock-model";
import { feeClockCopy as copy } from "../../../shared/last-free-minute/copy";
import { feeAt } from "../../../shared/last-free-minute/fee-at-time";
import type { FeeAnswer } from "../../../shared/last-free-minute/fee-at-time";
import type { Offer } from "../../../shared/schemas/offer";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import CostumeHeading from "../costume-heading";
import ClockFace from "./clock-face";
import FeeLedger from "./ledger";
import "./fee-clock.css";

/** WCAG 2.3.1 allows three flashes a second; one darken per second keeps well inside it. */
export const DARKEN_WINDOW_MS = 1000;
/** The element the strike darkens and shakes: the terms panel on the room door, else the clock itself. */
const EFFECT_TARGET = '[data-slot="offer-terms"]';

export interface FeeClockProps {
  offer: Offer;
  nowMs: number;
  checkInMs?: number | null;
  headingLevel?: 2 | 3 | 4;
  /**
   * How many times the guest has pressed "Take this key" (which accepts these terms). Each rise after the
   * clock first shows strikes the clock once at Witching Hour; the value it mounts with never does.
   */
  accepted?: number;
  /** Scroll the clock into view on mount when the page's hash names it (the gallery). */
  scrollOnHash?: string;
}

const ledgerFee = (answer: FeeAnswer): string => (answer.kind === "confirmed" ? feeDisplay(answer).text : copy.ledgerUnconfirmed);

/**
 * The last free minute (amended 2026-12-03, owner): a read-only plate beside the cancellation terms that
 * names the last minute before the fee rises and what cancelling costs from the minute after. It has no
 * controls and fetches nothing. At Witching Hour a brass clock stands at that minute; when the guest takes
 * the key, the hands strike the change, one brass strike sounds, the clerk stamps "Accepted" into the
 * ledger, and the terms panel darkens and shakes for under a second. The press itself is never delayed.
 */
export default function FeeClock({ offer, nowMs, checkInMs = null, headingLevel = 3, accepted = 0, scrollOnHash }: FeeClockProps) {
  // "Now" is read once per offer, so the plate never drifts with the wall clock.
  const [now] = useState(nowMs);
  // The page may hand a new object for the same terms on every render; only a change of terms recomputes.
  const terms = JSON.stringify([offer.total, offer.freeCancellationDeadline, offer.cancellations]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the terms, not the object
  const model = useMemo(() => clockModel(offer, now, checkInMs), [terms, now, checkInMs]);
  const minute = lastMinute(model);
  const { presentation } = useFrightView();
  const haunted = presentation === "full";
  const { play } = useSound();
  const rootRef = useRef<HTMLElement>(null);
  const darkenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stampTarget = useRef<Element | null>(null);
  // The press count the clock has already answered; the count it mounts with is never struck. Lights On
  // answers a press with nothing: the press goes on as always, with no strike, stamp or sound.
  const [seenAccepted, setSeenAccepted] = useState(accepted);
  const [struck, setStruck] = useState(0);
  if (accepted !== seenAccepted) {
    setSeenAccepted(accepted);
    if (accepted > seenAccepted && haunted) setStruck(accepted);
  }
  const played = useRef(0);

  // Refreshed terms for the same key start the plate again, unstruck.
  const [seenModel, setSeenModel] = useState(model);
  if (seenModel !== model) {
    setSeenModel(model);
    setStruck(0);
  }

  useEffect(
    () => () => {
      if (darkenTimer.current !== null) clearTimeout(darkenTimer.current);
      darkenTimer.current = null;
      stampTarget.current?.removeAttribute("data-fee-stamp");
    },
    [],
  );

  useEffect(() => {
    if (scrollOnHash === undefined || window.location.hash !== `#${scrollOnHash}`) return;
    // After the page's own mount effects: the route announcer focuses the h1, which scrolls to the top.
    const timer = setTimeout(() => rootRef.current?.scrollIntoView({ block: "start" }), 0);
    return () => clearTimeout(timer);
  }, [scrollOnHash]);

  const darken = useCallback(() => {
    const root = rootRef.current;
    if (root === null || darkenTimer.current !== null) return;
    const target = root.closest(EFFECT_TARGET) ?? root;
    stampTarget.current = target;
    target.setAttribute("data-fee-stamp", "");
    darkenTimer.current = setTimeout(() => {
      darkenTimer.current = null;
      target.removeAttribute("data-fee-stamp");
    }, DARKEN_WINDOW_MS);
  }, []);

  // One strike and one blow per new stamp, never again for the same one.
  useEffect(() => {
    if (struck === 0 || struck === played.current) return;
    played.current = struck;
    play("ledger-stamp");
    darken();
  }, [struck, play, darken]);

  const zone = model.zone;
  const lastAnswer = minute === null ? feeAt(offer, model.start) : feeAt(offer, minute.lastAt);
  const lastFree = lastAnswer.kind === "confirmed" && lastAnswer.fee.amount === 0;
  const after = minute === null ? null : feeAt(offer, minute.strikeAt);
  const shown = feeDisplay(after ?? lastAnswer);
  const handAt = minute === null ? model.start : struck > 0 ? minute.strikeAt : minute.lastAt;
  const rows =
    minute === null
      ? []
      : [
          { when: copy.ledgerUntil(formatPreviewTime(minute.strikeAt, zone)), fee: ledgerFee(lastAnswer) },
          { when: copy.ledgerFrom(formatPreviewTime(minute.strikeAt, zone)), fee: ledgerFee(after as FeeAnswer) },
        ];

  return (
    <section ref={rootRef} data-slot="fee-clock" data-haunted={haunted ? "" : undefined} data-struck={struck > 0 ? "" : undefined}>
      <CostumeHeading costume={copy.heading} plain={copy.subheading} level={headingLevel} />
      <div data-part="body">
        {haunted && <ClockFace at={handAt} zoneOffsetMinutes={zone.offsetMinutes} />}
        <dl data-part="readout">
          {minute !== null ? (
            <>
              <div data-part="row">
                <dt>{lastFree ? copy.lastFree : copy.lastAtFee}</dt>
                <dd data-part="time">{formatPreviewTime(minute.lastAt, zone)}</dd>
              </div>
              <div data-part="row">
                <dt>{copy.feeFrom(formatPreviewTime(minute.strikeAt, zone))}</dt>
                <dd data-part="fee">{shown.text}</dd>
                {shown.note !== null && <dd data-part="note">{shown.note}</dd>}
              </div>
            </>
          ) : (
            <div data-part="row">
              <dt>{copy.feeNow}</dt>
              <dd data-part="fee">{shown.text}</dd>
              {shown.note !== null && <dd data-part="note">{shown.note}</dd>}
            </div>
          )}
        </dl>
      </div>
      {minute === null && <p data-part="hint">{copy.noChange}</p>}
      {haunted && <FeeLedger rows={rows} stamped={struck} />}
    </section>
  );
}
