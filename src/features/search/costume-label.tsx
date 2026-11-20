// A label on the search door (mock `.s-lab`): the costume line in Bodoni caps over a small plain line. Both
// lines sit inside the real label element, so the accessible name begins with the visible costume words and
// then gives the plain meaning ("Where, Destination"), as WCAG 2.5.3 (label in name) asks. The comma is for
// the name only; on screen the two lines are separated by the line break.
import type { ReactNode } from "react";

export interface CostumeLabelProps {
  costume: string;
  /** The plain meaning: the field's own words ("Destination"). */
  plain: string;
  /** Renders the real label element (FieldLabel, ComboboxLabel, SelectLabel, a span with an id) around both lines. */
  as: (children: ReactNode) => ReactNode;
  /** Small plain text after the label, outside it (not part of the accessible name). */
  after?: ReactNode;
}

export function CostumeLabel({ costume, plain, as, after }: CostumeLabelProps) {
  return (
    <div data-part="label">
      {as(
        <>
          <span data-part="costume">
            {costume}
            <span className="sr-only">,</span>
          </span>{" "}
          <span data-part="plain">{plain}</span>
        </>,
      )}
      {after}
    </div>
  );
}

export default CostumeLabel;
