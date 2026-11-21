import BloodEcho from "../blood/blood-echo";
import { DeskMark } from "../blood/blood-marks";
import { useFrightView } from "../../theme/fright";
import { deedDates, deedParty, deedTotal, deedWords } from "../../../shared/deed";
import type { DeedProps } from "../../../shared/deed";
import "./deed-of-stay.css";

export type { DeedProps };

export interface DeedOfStayProps extends DeedProps {
  /** The level of the heading, one for the page and lower where the deed sits inside another page (the gallery). */
  headingLevel?: 1 | 2 | 3;
}

/**
 * The Deed of stay (R07.10): the booking confirmation, drawn as a signed deed. It takes a plain props object and no
 * stay or API type, so the page, the gallery and the email share its words (shared/deed.ts). The hotel, the dates, the
 * total, the booking code and the terms are typeset in ink, never in blood; only the lead guest's name is signed in
 * blood, with the desk's countersignature under it. Still at reduced motion; at Lights On the name is plain ink.
 */
export default function DeedOfStay({ headingLevel = 1, ...deed }: DeedOfStayProps) {
  const { presentation, motion } = useFrightView();
  const Heading = `h${headingLevel}` as const;
  const party = deedParty(deed.party);
  return (
    <article data-slot="deed" data-presentation={presentation} data-countersigned={deed.countersigned ? "" : undefined}>
      <Heading tabIndex={-1} data-slot="costume-heading" data-part="title">
        <span data-slot="costume-name">{deedWords.heading.costume}</span> <span data-slot="costume-plain">{deedWords.heading.plain}</span>
      </Heading>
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
          <dt>{deedWords.total}</dt>
          <dd data-part="total">{deedTotal(deed.total)}</dd>
        </div>
        <div>
          <dt>{deedWords.code}</dt>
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
          <BloodEcho value={deed.leadGuest} variant="signature" casing="none" seed={5} />
          <span data-part="signing-rule" />
        </div>
        {deed.countersigned ? (
          <div data-part="countersigned">
            <p data-part="countersign-line">{deedWords.countersign}</p>
            <DeskMark motion={motion} />
          </div>
        ) : null}
      </section>
    </article>
  );
}
