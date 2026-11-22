import type { ReactNode } from "react";
import type { LeadRole } from "../../../shared/stay-rules";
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

const NAME_ROLES: readonly LeadRole[] = ["title", "given", "family"];

/** One row of the sheet: its label in the left column, and its lines written on the rules to the right of it. */
function Entry({ kind, label, children }: { kind: string; label: string; children: ReactNode }) {
  return (
    <div data-part="entry" data-entry={kind}>
      <span data-part="entry-label" aria-hidden="true">
        {label}
      </span>
      <div data-part="entry-value">{children}</div>
    </div>
  );
}

/**
 * The lead guest (R06.4.1, amended 2026-11-21, owner UAT; laid out as entries on the contract sheet, amended
 * 2026-11-22): one field set of at most four lines. Title, given name and family name make up the Name entry; the
 * email is "Letters to". The same lines are the booking contact, so the email carries the notice that the
 * confirmation goes to that address (R06.4.7). The field set's legend is for assistive technology: the sheet shows
 * the guest as entries, not as a headed block.
 */
export function LeadBlock({ inputs, line, disabled = false, onChange, onCommit }: LeadBlockProps) {
  const field = (input: LedgerInput, group: string) => {
    const s = line(input.key);
    return (
      <LedgerField
        key={input.key}
        input={input}
        group={group}
        value={s.value}
        error={s.error}
        good={s.good}
        disabled={disabled}
        {...(input.field.autocomplete ? { autoComplete: input.field.autocomplete } : {})}
        {...(input.role === "email" ? { notice: ledgerCopy.emailNotice } : {})}
        // The guest's name is written in the blood script; the email stays in the display face (amended 2026-11-22).
        hand={NAME_ROLES.includes(input.role) ? "script" : "display"}
        onChange={(v) => onChange(input.key, v)}
        onCommit={(v) => onCommit(input.key, v)}
      />
    );
  };
  const name = inputs.filter((i) => NAME_ROLES.includes(i.role));
  const email = inputs.filter((i) => i.role === "email");
  return (
    <FieldSet data-part="guest" data-type="adult">
      <FieldLegend data-part="guest-heading" className="sr-only">
        {ledgerCopy.leadGuest}, {ledgerCopy.leadPlain.toLowerCase()}
      </FieldLegend>
      {name.length > 0 ? (
        <Entry kind="name" label={ledgerCopy.rows.name}>
          {name.map((input) => field(input, ledgerCopy.rows.name))}
        </Entry>
      ) : null}
      {email.length > 0 ? (
        <Entry kind="email" label={ledgerCopy.rows.email}>
          {email.map((input) => field(input, ledgerCopy.rows.email))}
        </Entry>
      ) : null}
    </FieldSet>
  );
}

export default LeadBlock;
