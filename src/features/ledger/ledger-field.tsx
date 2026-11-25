import { useRef, useState, type FocusEvent, type ReactNode } from "react";
import type { FieldDef } from "../../../shared/schemas/stay";
import BloodEcho from "../../components/blood/blood-echo";
import { BloodUnderline } from "../../components/blood/blood-marks";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/field";
import { Input } from "../../components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/select";
import { useFrightView } from "../../theme/fright";
import type { LedgerInput } from "./ledger-form";
import { ledgerCopy } from "./ledger-copy";
import "./ledger.css";

export interface LedgerFieldProps {
  input: LedgerInput;
  value: string;
  error: string | undefined;
  /** The line holds a value the rules accept: the box is inked and, at Witching Hour, underlined in blood. */
  good: boolean;
  disabled?: boolean;
  /** The row this line belongs to ("Name", "Letters to"): said first in the control's name, so its visible words are in it (WCAG 2.5.3). */
  group?: string;
  /** The autocomplete token, already scoped to its guest where needed. */
  autoComplete?: string;
  /** Said under the field's own description, for the email notice (R06.4.7). */
  notice?: ReactNode;
  /** The hand the blood echo writes in: the Name row is signed in the script (amended 2026-11-22, owner feedback). */
  hand?: "display" | "script";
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

function lineState(invalid: boolean, good: boolean): "invalid" | "good" | "blank" {
  if (invalid) return "invalid";
  return good ? "good" : "blank";
}

/** What the entry shows: the option's label for a list, the trimmed text otherwise. */
function shownText(field: FieldDef, value: string): string {
  if (field.type !== "select") return value.trim();
  return field.options?.find((o) => o.value === value)?.label ?? value;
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
 * One ledger line (R06.4.2) as an entry on the contract sheet (amended 2026-11-22, ledger and payment layout): the
 * real `Input` or `Select` sits on an ink rule, and at Witching Hour its text is drawn by the blood echo over the same
 * place (the control keeps focus, the caret and every attribute; only the control's own glyphs are made clear).
 * The row's own label (Name, Letters to) is in the sheet's left column; each control keeps a full name for assistive
 * technology, the row first. The field's own label and the word "required" show as a faint caption while the line is
 * empty. An error is a dried-brown margin note under the rule, linked by aria-describedby, with the words carrying it.
 */
export function LedgerField({ input, value, error, good, disabled = false, group, autoComplete, notice, hand = "display", onChange, onCommit }: LedgerFieldProps) {
  const { field } = input;
  const invalid = error !== undefined;
  const state = lineState(invalid, good);
  const { motion } = useFrightView();
  const entry = shownText(field, value);
  const [scrollLeft, setScrollLeft] = useState(0);
  const syncScroll = (el: HTMLInputElement) => {
    const next = el.scrollLeft;
    setScrollLeft((prev) => (prev === next ? prev : next));
  };
  return (
    <Field data-part="line" data-key={input.key} data-type={field.type} data-state={state} invalid={invalid} disabled={disabled} name={input.key}>
      <FieldLabel data-part="label" className="sr-only">
        {group ? `${group}: ${field.label}` : field.label}
        {field.required ? (
          <>
            {" "}
            <span data-part="required">{ledgerCopy.required}</span>
          </>
        ) : null}
      </FieldLabel>
      <span data-part="ink">
        {/* What stands on the empty rule: the line's own name, a caption and not a value (an example date is the control's own placeholder). */}
        {entry === "" && field.type !== "date" ? (
          <span data-part="caption" aria-hidden="true">
            {field.label}
            {field.required ? ` (${ledgerCopy.required})` : ""}
          </span>
        ) : null}
        {/* What was written, written again in blood on the rule, with drips from its letters: decoration, hidden from assistive technology (R07.8.2). */}
        <BloodEcho value={entry} casing="none" hand={hand} scrollLeft={entry === "" ? 0 : scrollLeft} />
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
            onInput={(e) => syncScroll(e.currentTarget)}
            onScroll={(e) => syncScroll(e.currentTarget)}
            onKeyUp={(e) => syncScroll(e.currentTarget)}
            onClick={(e) => syncScroll(e.currentTarget)}
            onBlur={(e) => {
              syncScroll(e.currentTarget);
              onCommit(e.currentTarget.value);
            }}
          />
        )}
        {state === "good" ? <BloodUnderline length={entry.length} motion={motion} /> : null}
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
          {error}
        </FieldError>
      ) : null}
    </Field>
  );
}

export default LedgerField;
