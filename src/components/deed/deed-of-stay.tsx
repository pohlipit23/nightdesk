import { useId } from "react";
import BloodEcho from "../blood/blood-echo";
import { DeskSeal } from "../blood/desk-seal";
import { useFrightView } from "../../theme/fright";
import { deedDates, deedParty, deedTotal, deedWords } from "../../../shared/deed";
import type { DeedProps } from "../../../shared/deed";
import "./deed-of-stay.css";

export type { DeedProps };

export interface DeedOfStayProps extends DeedProps {
  /** The level of the heading, one for the page and lower where the deed sits inside another page (the gallery). */
  headingLevel?: 1 | 2 | 3;
  /**
   * A demonstration, not a booking (amended 2026-11-22, owner feedback: the demo confirmation reached by "Skip payment
   * (demo)"): the deed carries a stamp that says so and its heading's plain meaning says so too.
   */
  demo?: boolean;
}

/**
 * The Deed of stay (R07.10, redesigned Alt A): a gilded vellum certificate framed by an ornamental double-line border,
 * with a cast-brass hotel room key resting over the upper-right corner, dried finger marks along the lower-left edge,
 * and a crimson silk ribbon anchored under the dripping wax seal at the foot. The hotel, dates, total, booking code
 * and terms stay typeset in ink, never in blood; only the lead guest's signature and the night desk's countersignature
 * are drawn in blood. Still at reduced motion; at Lights On plain parchment and ink with nothing drawn.
 */
export default function DeedOfStay({ headingLevel = 1, demo = false, ...deed }: DeedOfStayProps) {
  const { presentation } = useFrightView();
  const drawn = presentation === "full";
  const stampFilterId = `nd-deed-stamp-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const Heading = `h${headingLevel}` as const;
  const party = deedParty(deed.party);

  return (
    <article
      data-slot="deed"
      data-presentation={presentation}
      data-countersigned={deed.countersigned ? "" : undefined}
      data-demo={demo ? "" : undefined}
    >
      {/* Subtle SVG ink-distress filter for the demonstration rubber stamp at Witching Hour. */}
      {drawn && demo ? (
        <svg data-part="stamp-defs" aria-hidden="true" focusable="false" width="0" height="0">
          <defs>
            <filter id={stampFilterId} x="-5%" y="-5%" width="110%" height="110%">
              <feTurbulence type="fractalNoise" baseFrequency="0.16" numOctaves={3} seed={3} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale="1.6" xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </defs>
        </svg>
      ) : null}

      {/* Cast-brass hotel room key and fob resting diagonally across the top-right corner of the vellum deed. */}
      {drawn ? (
        <div data-part="key-fob" aria-hidden="true">
          <svg data-part="key-svg" viewBox="0 0 74 36" focusable="false">
            <circle data-part="key-bow" cx="15" cy="18" r="10" />
            <circle data-part="key-inner" cx="15" cy="18" r="5" />
            <path data-part="key-bit" d="M25 18h44M55 18v9M63 18v11M63 25h-5" />
          </svg>
          <span data-part="fob-tag">
            <span data-part="fob-kicker">Night Desk</span>
            <span data-part="fob-label">Room Key</span>
          </span>
        </div>
      ) : null}

      {/* Subtle dried bloody finger-marks on the lower-left edge where the clerk slid the deed across the desk. */}
      {drawn ? (
        <svg data-part="corner-marks" viewBox="0 0 110 110" aria-hidden="true" focusable="false">
          <ellipse cx="26" cy="82" rx="18" ry="26" transform="rotate(28 26 82)" />
          <ellipse cx="52" cy="92" rx="13" ry="20" transform="rotate(35 52 92)" />
        </svg>
      ) : null}

      {/* Crimson silk ribbon tucked diagonally beneath the desk's wax seal. */}
      {drawn && deed.countersigned ? <span data-part="ribbon" aria-hidden="true" /> : null}

      <div data-part="body">
        <div data-part="head">
          {drawn ? (
            <p data-part="registry-kicker" aria-hidden="true">
              The Night Desk Registry
            </p>
          ) : null}
          <Heading tabIndex={-1} data-slot="costume-heading" data-part="title">
            <span data-slot="costume-name">{deedWords.heading.costume}</span>{" "}
            <span data-slot="costume-plain">{demo ? deedWords.demo.plain : deedWords.heading.plain}</span>
          </Heading>
          {demo ? (
            <p data-part="demo-stamp" style={drawn ? { filter: `url(#${stampFilterId})` } : undefined}>
              {deedWords.demo.stamp}
            </p>
          ) : null}
          <p data-part="intro">{deedWords.intro}</p>
        </div>

        <dl data-part="facts">
          <div>
            <dt>{deedWords.hotel}</dt>
            <dd data-part="hotel">{deed.hotelName}</dd>
          </div>
          <div>
            <dt>{deedWords.guest}</dt>
            <dd>{deed.leadGuest}</dd>
          </div>
          <div>
            <dt>{deedWords.dates}</dt>
            <dd>{deedDates(deed)}</dd>
          </div>
          {party !== "" ? (
            <div>
              <dt>{deedWords.party}</dt>
              <dd>{party}</dd>
            </div>
          ) : null}
          <div>
            <dt>{demo ? deedWords.demo.total : deedWords.total}</dt>
            <dd data-part="total">{deedTotal(deed.total)}</dd>
          </div>
          <div>
            <dt>{demo ? deedWords.demo.code : deedWords.code}</dt>
            <dd data-part="code">{deed.bookingCode}</dd>
          </div>
          <div>
            <dt>{deedWords.terms}</dt>
            <dd>{deed.cancellation}</dd>
          </div>
        </dl>

        <section data-part="signatures">
          <div data-part="signed">
            <p data-part="signed-by">{deedWords.signedBy}</p>
            {/* The name is also in the facts above, typeset: this is the signature itself, decoration. */}
            <BloodEcho value={deed.leadGuest} variant="signature" casing="none" hand="script" seed={5} />
            <span data-part="signing-rule" />
          </div>
          {deed.countersigned ? (
            <div data-part="countersigned">
              <p data-part="countersign-line">{deedWords.countersign}</p>
              <DeskSeal seed={13} />
            </div>
          ) : null}
        </section>
      </div>
    </article>
  );
}
