import { useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from "react";
import type { FieldDef } from "../../../shared/schemas/stay";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/field";
import { Input } from "../../components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/select";
import type { LedgerInput } from "./ledger-form";
import { ledgerCopy } from "./ledger-copy";
import "./ledger.css";

export interface LedgerFieldProps {
  input: LedgerInput;
  value: string;
  error: string | undefined;
  /** The line holds a value the rules accept: the box is inked and, at Dusk and Witching Hour, penned. */
  good: boolean;
  disabled?: boolean;
  /** The autocomplete token, already scoped to its guest where needed. */
  autoComplete?: string;
  /** Said under the field's own description, for the email notice (R06.4.7). */
  notice?: ReactNode;
  onChange(value: string): void;
  /** The line is done with for now: blur, or a choice on a list. Carries the value at that moment. */
  onCommit(value: string): void;
}

// Dates are typed as text in the form the rules ask for ("1990-04-21"): a native date control can hold a partial
// date it reports as empty, which would be saved as nothing without a word.
const INPUT_TYPE = { text: "text", email: "email", tel: "tel", date: "text", number: "text", select: "text" } as const;

// An optional list can be set back to nothing; this item stands for that choice. It is longer than any partner
// option value may be (64), so it can never be mistaken for one.
const NONE = `nd-not-given:${"_".repeat(64)}`;

/** A short pen stroke under an accepted line (decoration only), as long as the entry. */
function PenStroke({ length }: { length: number }) {
  // The mono face makes one character one ch, so the stroke underlines what was written.
  const style = { "--nd-pen-length": `${Math.min(Math.max(length, 2), 40)}ch` } as CSSProperties;
  return (
    <svg data-part="pen" aria-hidden="true" focusable="false" viewBox="0 0 120 6" preserveAspectRatio="none" style={style}>
      <path d="M2 4.2C18 2.6 31 3.4 46 3.1S78 1.9 93 2.8 111 3.9 118 2.2" />
    </svg>
  );
}

/** A small ink blot before an error (decoration only); the words carry the error. */
function InkBlot() {
  return (
    <svg data-part="blot" aria-hidden="true" focusable="false" viewBox="0 0 16 16">
      <path d="M8.3 1.6c1.4.2 1.7 1.9 2.9 2.4 1.4.6 3.4-.3 3.6 1.3.2 1.4-1.5 2-1.4 3.4.1 1.5 1.9 2.6 1 3.9-.9 1.2-2.6.3-3.9.9-1.2.6-1.6 2.4-3 2.2-1.4-.2-1.5-2-2.7-2.7-1.2-.7-3.1-.1-3.6-1.4-.5-1.4 1.1-2.3 1.1-3.7 0-1.4-1.6-2.5-.9-3.7.8-1.3 2.6-.4 3.9-1 1.3-.7 1.6-1.8 3-1.6Z" />
      <circle cx="14.6" cy="2.4" r="0.9" />
    </svg>
  );
}

function lineState(invalid: boolean, good: boolean): "invalid" | "good" | "blank" {
  if (invalid) return "invalid";
  return good ? "good" : "blank";
}

/** How many characters the entry shows: the option's label for a list, the trimmed text otherwise. */
function shownLength(field: FieldDef, value: string): number {
  if (field.type !== "select") return value.trim().length;
  return field.options?.find((o) => o.value === value)?.label.length ?? value.length;
}

/** True when focus moved into the list the trigger opened, which does not mean the guest left the line. */
function intoPopup(e: FocusEvent): boolean {
  const next = e.relatedTarget;
  return next instanceof Element && next.closest('[data-slot="select-content"]') !== null;
}

type ListProps = Pick<LedgerFieldProps, "value" | "autoComplete" | "onChange" | "onCommit"> & { field: FieldDef };

function ListControl({ field, value, autoComplete, onChange, onCommit }: ListProps) {
  const [open, setOpen] = useState(false);
  // Whether the guest chose something while the list was open; closing it without a choice checks the line.
  const chose = useRef(false);
  const options = (field.options ?? []).map((o) => ({ value: o.value, label: o.label }));
  const items = field.required ? options : [{ value: NONE, label: ledgerCopy.notGiven }, ...options];
  return (
    <Select<string>
      value={value === "" ? null : value}
      items={items}
      placeholder={ledgerCopy.choose}
      {...(autoComplete ? { autoComplete } : {})}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) chose.current = false;
        else if (!chose.current) onCommit(value);
      }}
      onValueChange={(next) => {
        chose.current = true;
        const v = next === null || next === NONE ? "" : next;
        onChange(v);
        onCommit(v);
      }}
    >
      <SelectTrigger
        aria-required={field.required ? "true" : undefined}
        onBlur={(e) => {
          // Leaving the line without a choice checks it, as blur does for typed lines (R06.4.3).
          if (!open && !intoPopup(e)) onCommit(value);
        }}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * One ledger line (R06.4.2): the Field wrapper with a visible label, the word "required" where it applies, the
 * field's description, the plain error under the control linked by aria-describedby, and the autocomplete token.
 * The control is a box ruled in brass on the paper (owner UAT 2026-11-21); entries are typed in the mono face.
 */
export function LedgerField({ input, value, error, good, disabled = false, autoComplete, notice, onChange, onCommit }: LedgerFieldProps) {
  const { field } = input;
  const invalid = error !== undefined;
  const state = lineState(invalid, good);
  return (
    <Field data-part="line" data-key={input.key} data-type={field.type} data-state={state} invalid={invalid} disabled={disabled} name={input.key}>
      <FieldLabel data-part="label">
        {field.label}
        {field.required ? (
          <>
            {" "}
            <span data-part="required">{ledgerCopy.required}</span>
          </>
        ) : null}
      </FieldLabel>
      <span data-part="ink">
        {field.type === "select" ? (
          <ListControl field={field} value={value} {...(autoComplete ? { autoComplete } : {})} onChange={onChange} onCommit={onCommit} />
        ) : (
          <Input
            type={INPUT_TYPE[field.type]}
            {...(field.type === "date" ? { placeholder: ledgerCopy.datePattern } : {})}
            {...(autoComplete ? { autoComplete } : {})}
            spellCheck={false}
            aria-required={field.required ? "true" : undefined}
            value={value}
            onValueChange={(v) => onChange(v)}
            onBlur={(e) => onCommit(e.currentTarget.value)}
          />
        )}
        {state === "good" ? <PenStroke length={shownLength(field, value)} /> : null}
      </span>
      {field.description ? <FieldDescription data-part="help">{field.description}</FieldDescription> : null}
      {notice ? <FieldDescription data-part="help">{notice}</FieldDescription> : null}
      {field.type === "date" ? (
        <FieldDescription data-part="help">
          {ledgerCopy.dateHint} <span data-part="example">{ledgerCopy.datePattern}</span>
        </FieldDescription>
      ) : null}
      {invalid ? (
        <FieldError match data-part="error">
          <InkBlot />
          {error}
        </FieldError>
      ) : null}
    </Field>
  );
}

export default LedgerField;
