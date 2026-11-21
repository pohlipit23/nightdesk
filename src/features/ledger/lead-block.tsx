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

export interface LeadBlockProps {
  inputs: readonly LedgerInput[];
  line(key: string): LineState;
  /** True while a save or the price check is on its way: the lines wait, so what is sent is what is shown. */
  disabled?: boolean;
  onChange(key: string, value: string): void;
  onCommit(key: string, value: string): void;
}

/**
 * The lead guest (R06.4.1, amended 2026-11-21, owner UAT): one field set of at most four lines, title, given name,
 * family name and email. The same lines are the booking contact, so the email carries the notice that the
 * confirmation goes to that address (R06.4.7).
 */
export function LeadBlock({ inputs, line, disabled = false, onChange, onCommit }: LeadBlockProps) {
  return (
    <FieldSet data-part="guest" data-type="adult">
      <FieldLegend data-part="guest-heading">
        <span data-part="costume">{ledgerCopy.leadGuest}</span> <span data-part="plain">{ledgerCopy.leadPlain}</span>
      </FieldLegend>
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
              disabled={disabled}
              {...(input.field.autocomplete ? { autoComplete: input.field.autocomplete } : {})}
              {...(input.role === "email" ? { notice: ledgerCopy.emailNotice } : {})}
              onChange={(v) => onChange(input.key, v)}
              onCommit={(v) => onCommit(input.key, v)}
            />
          );
        })}
      </div>
    </FieldSet>
  );
}

export default LeadBlock;
