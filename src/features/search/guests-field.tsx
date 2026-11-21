// Guests and rooms (Requirement 3): the party drawn as a tally with its summary in plain type (the mock's
// guests cell), then the room inputs as a full-width row. Edits go through the pure form-draft functions.
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "../../components/field";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "../../components/number-input";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_ROOMS } from "../../../shared/search-request-rules";
import { useFrightView } from "../../theme/fright";
import { MAX_TALLY_MARKS } from "../../components/raked-strokes";
import { mark } from "../../theme/tokens";
import { useRef, useState } from "react";
import { adultsLabel, ageError, ageLabel, childrenLabel, doorCopy, rangeError, roomLegend, stepDown, stepUp } from "./copy";
import { CostumeLabel } from "./costume-label";
import { guestCount, partySummary, setAdults, setAge, setChildren, setRoomCount } from "./form-draft";
import type { FormDraft } from "./form-draft";
import { SearchEcho } from "./search-echo";
import { useBoardStatus } from "./use-board";

const copy = doorCopy.guests;
// The mock draws these at about 40 px inside a 68 px value well; --nd-mark-2 would overflow the well.
const ECHO = Number.parseFloat(mark["--nd-mark-1"]);

interface CountInputProps {
  label: string;
  value: number | null;
  min: number;
  max: number;
  required?: boolean;
  error?: string | null;
  onValue: (value: number | null) => void;
}

const wholeText = (text: string, min: number, max: number): boolean =>
  /^\d{1,2}$/.test(text.trim()) && Number(text.trim()) >= min && Number(text.trim()) <= max;

/**
 * One whole-number input with the brass studs either side (the mock's `.s-st`). The Number Input clamps typed
 * text into range when it commits, so the text is checked first: text out of range is refused with the error
 * naming the input and its range (R04.3.4). A refused age is emptied, so Knock waits for a valid one.
 */
function CountInput({ label, value, min, max, required, error, onValue }: CountInputProps) {
  const text = useRef(value === null ? "" : String(value));
  const [refused, setRefused] = useState(false);
  const shown = error ?? (refused ? rangeError(label, min, max) : null);
  return (
    <Field data-part="count-field" invalid={shown ? true : undefined}>
      <FieldLabel>{label}</FieldLabel>
      <NumberInput
        value={value}
        min={min}
        max={max}
        step={1}
        required={required}
        onValueChange={(v, details) => {
          if (details.reason === "input-commit" && !wholeText(text.current, min, max) && !(required && text.current.trim() === "")) {
            setRefused(true);
            if (required) onValue(null);
            return;
          }
          text.current = v === null ? "" : String(v);
          setRefused(false);
          onValue(v);
        }}
      >
        <NumberInputGroup data-part="stepper">
          <NumberInputDecrement aria-label={stepDown(label)}>-</NumberInputDecrement>
          <NumberInputControl
            onInput={(event) => {
              text.current = event.currentTarget.value;
            }}
          />
          <NumberInputIncrement aria-label={stepUp(label)}>+</NumberInputIncrement>
        </NumberInputGroup>
      </NumberInput>
      {shown && <FieldError match>{shown}</FieldError>}
    </Field>
  );
}

export interface GuestsFieldProps {
  draft: FormDraft;
  onDraft: (next: (d: FormDraft) => FormDraft) => void;
}

/** The guests cell: the tally echo and the party summary (R04.3.3, R04.3.5). */
function GuestsCell({ draft }: Pick<GuestsFieldProps, "draft">) {
  const guests = guestCount(draft.rooms);
  const { presentation } = useFrightView();
  return (
    <div data-part="cell" data-field="guests">
      {/* "One mark each" explains the tally, so it is shown only where marks are drawn (Tally writes a
          party over 20 as a number). */}
      <CostumeLabel
        costume={copy.costume}
        plain={presentation === "full" && guests <= MAX_TALLY_MARKS ? copy.small : copy.legend}
        as={(children) => <span>{children}</span>}
      />
      <div data-part="value">
        <SearchEcho kind="tally" count={guests} height={ECHO} />
        <p data-part="summary" id="party-summary">
          {partySummary(draft.rooms)}
        </p>
      </div>
    </div>
  );
}

/** The room inputs: Rooms, then per room Adults, Children and one Age per child (R04.3.1, R04.3.2). */
function RoomInputs({ draft, onDraft }: GuestsFieldProps) {
  const { board, pending } = useBoardStatus();
  return (
    <FieldSet data-part="rooms" aria-describedby="party-summary">
      <FieldLegend className="sr-only">{copy.legend}</FieldLegend>
      <CountInput
        label={copy.rooms}
        value={draft.rooms.length}
        min={1}
        max={MAX_ROOMS}
        onValue={(n) => n !== null && onDraft((d) => setRoomCount(d, n))}
      />
      {draft.rooms.map((room, r) => (
        <FieldSet key={r} data-part="room">
          <FieldLegend>{roomLegend(r + 1)}</FieldLegend>
          {/* The room's candelabra (decoration): a tall candle per adult, a taper per child. Its row is held from the
              first Witching Hour paint (search-door.css), so the inputs below do not move when the chunk arrives. */}
          {(board || pending) && (
            <div data-part="candles">
              {board && <board.Candelabra room={r + 1} adults={room.adults ?? 0} children={room.children ?? 0} />}
            </div>
          )}
          <CountInput
            label={adultsLabel(r + 1)}
            value={room.adults}
            min={1}
            max={MAX_ADULTS}
            onValue={(n) => n !== null && onDraft((d) => setAdults(d, r, n))}
          />
          <CountInput
            label={childrenLabel(r + 1)}
            value={room.children}
            min={0}
            max={MAX_CHILDREN}
            onValue={(n) => n !== null && onDraft((d) => setChildren(d, r, n))}
          />
          {room.ages.map((age, c) => (
            <CountInput
              key={c}
              label={ageLabel(c + 1, r + 1)}
              value={age}
              min={0}
              max={MAX_CHILD_AGE}
              required
              error={age === null ? ageError(c + 1, r + 1) : null}
              onValue={(n) => onDraft((d) => setAge(d, r, c, n))}
            />
          ))}
        </FieldSet>
      ))}
    </FieldSet>
  );
}

/** The guests cell (a grid cell) followed by the room inputs (a full-width grid row). */
export function GuestsField(props: GuestsFieldProps) {
  return (
    <>
      <GuestsCell draft={props.draft} />
      <RoomInputs {...props} />
    </>
  );
}

export default GuestsField;
