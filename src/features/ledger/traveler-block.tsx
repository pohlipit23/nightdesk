import type { Traveler } from "../../../shared/schemas/stay";
import { FieldLegend, FieldSet } from "../../components/field";
import { ledgerCopy } from "./ledger-copy";
import { LedgerField } from "./ledger-field";
import type { LedgerInput } from "./ledger-form";
import "./ledger.css";

export interface LineState {
  value: string;
  error: string | undefined;
  good: boolean;
}

export interface TravelerBlockProps {
  traveler: Traveler;
  /** "Lead guest", "Adult 2", "Child 1, age 7". */
  heading: string;
  inputs: readonly LedgerInput[];
  line(key: string): LineState;
  /** Scopes autofill to this guest, so the browser does not write one name into every block. Null for the lead guest. */
  autofillSection: string | null;
  disabled?: boolean;
  onChange(key: string, value: string): void;
  onCommit(key: string, value: string): void;
}

function scoped(token: string | undefined, section: string | null): string | undefined {
  if (token === undefined) return undefined;
  return section === null ? token : `section-${section} ${token}`;
}

/**
 * One guest in the ledger (R06.4.1): a field set named by its heading, the traveler fields the Worker asked for,
 * and for a child the searched age as a read-only line (it is not an input; the rules still check it).
 */
export function TravelerBlock({ traveler, heading, inputs, line, autofillSection, disabled = false, onChange, onCommit }: TravelerBlockProps) {
  return (
    <FieldSet data-part="guest" data-type={traveler.type}>
      <FieldLegend data-part="guest-heading">{heading}</FieldLegend>
      {traveler.type === "child" && traveler.age !== undefined ? <p data-part="age">{ledgerCopy.childAge(traveler.age)}</p> : null}
      <div data-part="lines">
        {inputs.map((input) => {
          const s = line(input.key);
          const autoComplete = scoped(input.field.autocomplete, autofillSection);
          return (
            <LedgerField
              key={input.key}
              input={input}
              value={s.value}
              error={s.error}
              good={s.good}
              disabled={disabled}
              {...(autoComplete ? { autoComplete } : {})}
              onChange={(v) => onChange(input.key, v)}
              onCommit={(v) => onCommit(input.key, v)}
            />
          );
        })}
      </div>
    </FieldSet>
  );
}

export default TravelerBlock;
