import { useId } from "react";
import { FieldDescription, FieldLegend, FieldSet } from "../../components/field";
import { ledgerCopy } from "./ledger-copy";
import { LedgerField } from "./ledger-field";
import type { LedgerInput } from "./ledger-form";
import type { LineState } from "./traveler-block";
import "./ledger.css";

export interface ContactBlockProps {
  inputs: readonly LedgerInput[];
  line(key: string): LineState;
  /** True until the guests are saved: the Worker takes a contact only from travelers_saved (R06.4 reconciliation). */
  locked: boolean;
  /** A message for the whole section, in a role="alert" note at its top. */
  sectionError: string | null;
  onChange(key: string, value: string): void;
  onCommit(key: string, value: string): void;
}

/**
 * "Booking contact" (R06.4.7): where the booking provider writes. The email line carries the notice that the
 * confirmation goes to that address. Disabled, with the note "Save the guests first", until the guests are saved.
 */
export function ContactBlock({ inputs, line, locked, sectionError, onChange, onCommit }: ContactBlockProps) {
  const noteId = useId();
  return (
    <FieldSet data-part="section" data-section="contact" disabled={locked}>
      <FieldLegend data-part="section-legend">
        <span data-part="costume">{ledgerCopy.contact.legend}</span>{" "}
        <span data-part="plain">{ledgerCopy.contact.plain}</span>
      </FieldLegend>
      {locked ? (
        <FieldDescription id={noteId} data-part="locked">
          {ledgerCopy.contactLocked}
        </FieldDescription>
      ) : null}
      {sectionError !== null ? (
        <p role="alert" data-part="section-error">
          {sectionError}
        </p>
      ) : null}
      <div data-part="lines">
        {inputs.map((input) => {
          const s = line(input.key);
          return (
            <LedgerField
              key={input.key}
              input={input}
              value={s.value}
              error={s.error}
              good={s.good}
              disabled={locked}
              {...(input.field.autocomplete ? { autoComplete: input.field.autocomplete } : {})}
              {...(input.field.type === "email" ? { description: ledgerCopy.emailNotice } : {})}
              onChange={(v) => onChange(input.key, v)}
              onCommit={(v) => onCommit(input.key, v)}
            />
          );
        })}
      </div>
    </FieldSet>
  );
}

export default ContactBlock;
