import { offerTermsCopy } from "../../shared/offer-terms";
import type { CurseClauseProps } from "../../shared/offer-terms";
import CostumeHeading from "./costume-heading";
import "./offer-terms.css";

const copy = offerTermsCopy.curseClause;

/**
 * "The curse clause": the cancellation timeline of one offer as an ordered list (R05.5). The rail and the
 * dots are CSS on the list itself, with no content of their own (R05.5.4). Steps arrive already ordered and
 * worded by `toTimeline`; nothing here is raked. Brief 06 renders it on the payment page.
 */
export function CurseClause({ steps, headingLevel = 3, note = null }: CurseClauseProps) {
  return (
    <section data-slot="curse-clause">
      <CostumeHeading costume={copy.heading.costume} plain={copy.heading.plain} level={headingLevel} />
      {note === null ? null : <p data-part="unconfirmed">{note}</p>}
      {steps.length === 0 ? (
        <p data-part="no-terms">{copy.noTerms}</p>
      ) : (
        <ol data-part="steps">
          {steps.map((step, i) => (
            <li key={i} data-kind={step.kind}>
              {step.text}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default CurseClause;
