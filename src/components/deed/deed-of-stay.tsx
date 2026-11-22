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
 * The Deed of stay (R07.10): the booking confirmation, drawn as a signed deed. It takes a plain props object and no
 * stay or API type, so the page, the gallery and the email share its words (shared/deed.ts). The hotel, the dates, the
 * total, the booking code and the terms are typeset in ink, never in blood; only the lead guest's name is signed in
 * blood (in the blood script, amended 2026-11-22), with the desk's countersignature under it, sealed in wax with blood
 * running from it. Still at reduced motion; at Lights On the name is plain ink and nothing is drawn.
 */
export default function DeedOfStay({ headingLevel = 1, demo = false, ...deed }: DeedOfStayProps) {
  const { presentation } = useFrightView();
  const Heading = `h${headingLevel}` as const;
  const party = deedParty(deed.party);
  return (
    <article
      data-slot="deed"
      data-presentation={presentation}
      data-countersigned={deed.countersigned ? "" : undefined}
      data-demo={demo ? "" : undefined}
    >
      <Heading tabIndex={-1} data-slot="costume-heading" data-part="title">
        <span data-slot="costume-name">{deedWords.heading.costume}</span>{" "}
        <span data-slot="costume-plain">{demo ? deedWords.demo.plain : deedWords.heading.plain}</span>
      </Heading>
      {demo ? <p data-part="demo-stamp">{deedWords.demo.stamp}</p> : null}
      <p data-part="intro">{deedWords.intro}</p>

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
    </article>
  );
}
