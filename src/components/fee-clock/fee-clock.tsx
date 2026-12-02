import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  atDeadline,
  beforeDeadline,
  clockModel,
  crossing,
  feeDisplay,
  formatPreviewTime,
  settleDrag,
  stepTarget,
  targetIndexFor,
} from "../../../shared/last-free-minute/clock-model";
import { feeClockCopy as copy } from "../../../shared/last-free-minute/copy";
import { feeAt } from "../../../shared/last-free-minute/fee-at-time";
import type { Offer } from "../../../shared/schemas/offer";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import { Button } from "../button";
import CostumeHeading from "../costume-heading";
import ClockFace from "./clock-face";
import FeeLedger from "./ledger";
import type { Ink } from "./ledger";
import "./fee-clock.css";

/** WCAG 2.3.1 allows three flashes a second; one darken per second keeps well inside it. */
export const DARKEN_WINDOW_MS = 1000;
/** The element the stamp darkens and shakes: the rates panel on the room door, else the clock itself. */
const EFFECT_TARGET = '[data-slot="room-rates"]';

export interface FeeClockProps {
  offer: Offer;
  nowMs: number;
  checkInMs?: number | null;
  headingLevel?: 2 | 3 | 4;
  /** Scroll the clock into view on mount when the page's hash names it (the gallery). */
  scrollOnHash?: string;
}

interface Preview {
  at: number;
  target: number;
}

/**
 * The last free minute: a read-only preview of what cancelling the offer would cost at a chosen time.
 * It fetches nothing and changes nothing outside itself. At Witching Hour a brass clock face and a ledger
 * sit around the same buttons and readout; a rise in the fee is stamped into the ledger with one strike.
 */
export default function FeeClock({ offer, nowMs, checkInMs = null, headingLevel = 3, scrollOnHash }: FeeClockProps) {
  // "Now" is read once per offer, so the preview never drifts with the wall clock.
  const [now] = useState(nowMs);
  // The page may hand a new object for the same terms on every render; only a change of terms recomputes.
  const terms = JSON.stringify([offer.total, offer.freeCancellationDeadline, offer.cancellations]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the terms, not the object
  const model = useMemo(() => clockModel(offer, now, checkInMs), [terms, now, checkInMs]);
  const [preview, setPreview] = useState<Preview>(() => ({ at: model.start, target: targetIndexFor(model, model.start) }));
  const [announcement, setAnnouncement] = useState("");
  const [ink, setInk] = useState<Ink | null>(null);
  const { presentation } = useFrightView();
  const haunted = presentation === "full";
  const { play } = useSound();
  const rootRef = useRef<HTMLElement>(null);
  const darkenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stampTarget = useRef<Element | null>(null);
  const inkCount = useRef(0);
  const ids = useId();

  // Refreshed terms for the same key: start again from the new terms, with no stamp.
  const [seenModel, setSeenModel] = useState(model);
  if (seenModel !== model) {
    setSeenModel(model);
    setPreview({ at: model.start, target: targetIndexFor(model, model.start) });
    setInk(null);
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

  const settle = (next: number, target: number) => {
    const from = preview.at;
    setPreview({ at: next, target });
    const shown = feeDisplay(feeAt(offer, next));
    setAnnouncement(copy.announce(formatPreviewTime(next, model.zone), shown.text));
    if (!haunted) return;
    const move = crossing(offer, from, next);
    if (move === "stamp") {
      inkCount.current += 1;
      setInk({ text: shown.text, when: formatPreviewTime(next, model.zone), mode: "stamp", n: inkCount.current });
      play("ledger-stamp");
      darken();
    } else if (move === "lift") {
      inkCount.current += 1;
      setInk((current) => (current === null ? null : { ...current, mode: "lift", n: inkCount.current }));
    }
  };

  const answer = feeAt(offer, preview.at);
  const shown = feeDisplay(answer);
  const when = formatPreviewTime(preview.at, model.zone);
  const count = model.changes.length;
  const targetAt = model.changes[preview.target];
  const before = beforeDeadline(model, preview.target);
  const atChange = atDeadline(model, preview.target);
  const hintId = `${ids}-hint`;
  const firstId = `${ids}-first`;
  const lastId = `${ids}-last`;

  const step = (delta: number) => {
    const target = stepTarget(model, preview.target, delta);
    setPreview((p) => ({ ...p, target }));
    const c = model.changes[target];
    if (c !== undefined) setAnnouncement(copy.deadlineOf(target + 1, count, formatPreviewTime(c, model.zone)));
  };

  return (
    <section ref={rootRef} data-slot="fee-clock" data-haunted={haunted ? "" : undefined}>
      <CostumeHeading costume={copy.heading} plain={copy.subheading} level={headingLevel} />
      <div data-part="body">
        {haunted && (
          <ClockFace
            at={preview.at}
            zoneOffsetMinutes={model.zone.offsetMinutes}
            onRelease={(t) => {
              const next = settleDrag(model, t);
              settle(next, targetIndexFor(model, next));
            }}
          />
        )}
        <dl data-part="readout">
          <div data-part="row">
            <dt>{copy.previewTime}</dt>
            <dd data-part="time">{when}</dd>
          </div>
          <div data-part="row">
            <dt>{copy.cancellationFee}</dt>
            <dd data-part="fee">{shown.text}</dd>
            {shown.note !== null && (
              <dd data-part="note">
                {shown.note}
              </dd>
            )}
          </div>
        </dl>
      </div>
      <div data-part="controls">
        <Button
          disabled={before === null}
          focusableWhenDisabled
          aria-describedby={before === null ? hintId : undefined}
          onClick={() => {
            if (before !== null) settle(before, preview.target);
          }}
        >
          {copy.beforeDeadline}
        </Button>
        <Button
          disabled={atChange === null}
          focusableWhenDisabled
          aria-describedby={atChange === null ? hintId : undefined}
          onClick={() => {
            if (atChange !== null) settle(atChange, preview.target);
          }}
        >
          {copy.atDeadline}
        </Button>
        {count > 1 && (
          <>
            <Button
              disabled={preview.target === 0}
              focusableWhenDisabled
              aria-describedby={preview.target === 0 ? firstId : undefined}
              onClick={() => step(-1)}
            >
              {copy.previousDeadline}
            </Button>
            <Button
              disabled={preview.target === count - 1}
              focusableWhenDisabled
              aria-describedby={preview.target === count - 1 ? lastId : undefined}
              onClick={() => step(1)}
            >
              {copy.nextDeadline}
            </Button>
          </>
        )}
      </div>
      {targetAt === undefined ? (
        <p data-part="hint" id={hintId}>
          {copy.noDeadline}
        </p>
      ) : (
        <p data-part="target">
          {count > 1 ? copy.deadlineOf(preview.target + 1, count, formatPreviewTime(targetAt, model.zone)) : copy.deadline(formatPreviewTime(targetAt, model.zone))}
          {count > 1 && preview.target === 0 && (
            <span data-part="hint" id={firstId}>
              {" "}
              {copy.firstDeadline}
            </span>
          )}
          {count > 1 && preview.target === count - 1 && (
            <span data-part="hint" id={lastId}>
              {" "}
              {copy.lastDeadline}
            </span>
          )}
        </p>
      )}
      <p data-part="read-only">{copy.readOnly}</p>
      {haunted && <FeeLedger opening={formatPreviewTime(model.start, model.zone)} openingFee={feeDisplay(feeAt(offer, model.start)).text} ink={ink} />}
      <p data-part="live" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
