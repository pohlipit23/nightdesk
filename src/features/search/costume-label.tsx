// A label on the search door (mock `.s-lab`): the costume line in Bodoni caps, hidden from assistive
// technology, over the plain line whose first words are the real label. The accessible name is exactly the
// plain label (copy-voice rule 1).
import type { ReactNode } from "react";

export interface CostumeLabelProps {
  costume: string;
  /** The real label element (FieldLabel, ComboboxLabel, SelectLabel) or its text. */
  label: ReactNode;
  /** Small plain text after the label, outside it (not part of the accessible name). */
  after?: ReactNode;
}

export function CostumeLabel({ costume, label, after }: CostumeLabelProps) {
  return (
    <div data-part="label">
      <span data-part="costume" aria-hidden="true">
        {costume}
      </span>
      <span data-part="plain">
        {label}
        {after}
      </span>
    </div>
  );
}

export default CostumeLabel;
