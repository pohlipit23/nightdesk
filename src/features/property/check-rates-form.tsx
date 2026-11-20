// The Check rates form (R05.8): stay dates, rooms, adults per room and child ages, for a guest who reached
// the door without a search (a shared link, a new tab) or wants other dates. The rules, limits and messages
// are the front desk's (R04.2, R04.3), validated with `validateSearchRequest` against the guest's local
// date. The button stays disabled with its reason as text until every value is valid, and its onClick
// returns the submit Promise.
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/button";
import { DatePicker, DatePickerContent, DatePickerInput, DatePickerTrigger } from "../../components/date-picker";
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "../../components/field";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "../../components/number-input";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_NIGHTS, MAX_ROOMS, parseIsoDate, validateSearchRequest } from "../../../shared/search-request-rules";
import type { SearchState } from "../../lib/handoff/search-url";
import {
  adultsLabel,
  ageError,
  ageLabel,
  checkRatesCopy,
  childrenLabel,
  enterAgeReason,
  nightsText,
  rangeError,
  roomLegend,
  stayDatesError,
} from "./copy";
import type { CheckRatesFormProps, CheckRatesValues } from "./types";
import "./house.css";

const DAY_MS = 86_400_000;
/** The Date Picker's max is today plus this many days, inclusive (R04.2.2, as on the search door). */
export const BOOKING_HORIZON_DAYS = 365;
/** A stay of 1 to 30 nights: the Date Picker counts both ends. */
export const MIN_RANGE_DAYS = 2;
export const MAX_RANGE_DAYS = MAX_NIGHTS + 1;
export const DEFAULT_ADULTS = 2;

export interface RoomDraft {
  adults: number | null;
  /** One entry per child; null until the guest enters an age. */
  ages: (number | null)[];
}

/** The guest's own calendar date, as YYYY-MM-DD. */
export function localTodayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(iso: string, days: number): string {
  const t = parseIsoDate(iso);
  return t === undefined ? iso : new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The last check-in the picker allows, as "20 Nov 2027". */
export function lastCheckInText(todayIso: string): string {
  const t = parseIsoDate(addDays(todayIso, BOOKING_HORIZON_DAYS - 1));
  return t === undefined ? todayIso : shortDate.format(new Date(t));
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  const a = parseIsoDate(checkIn);
  const b = parseIsoDate(checkOut);
  return a === undefined || b === undefined ? Number.NaN : Math.round((b - a) / DAY_MS);
}

const whole = (n: unknown, min: number, max: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

/** The rooms of the prefill, or one room for two adults. */
export function roomsFrom(initial: Partial<SearchState> | null): RoomDraft[] {
  const rooms = initial?.rooms;
  if (!rooms || rooms.length < 1 || rooms.length > MAX_ROOMS) return [{ adults: DEFAULT_ADULTS, ages: [] }];
  return rooms.map((room) => ({
    adults: whole(room.adults, 1, MAX_ADULTS) ? room.adults : DEFAULT_ADULTS,
    ages: room.children.slice(0, MAX_CHILDREN).map((age) => (whole(age, 0, MAX_CHILD_AGE) ? age : null)),
  }));
}

/** The prefilled dates, when both are there and still allowed today; else none. */
export function rangeFrom(initial: Partial<SearchState> | null, todayIso: string): [string, string] | null {
  const checkIn = initial?.checkIn;
  const checkOut = initial?.checkOut;
  if (checkIn === undefined || checkOut === undefined) return null;
  const ok = validateSearchRequest({ checkIn, checkOut, rooms: [{ adults: 1, children: [] }] }, todayIso).ok;
  return ok && withinHorizon(checkIn, checkOut, todayIso) ? [checkIn, checkOut] : null;
}

/** The picker's own bounds: check-in up to today + 364 days, check-out up to today + 365 days. */
export function withinHorizon(checkIn: string, checkOut: string, todayIso: string): boolean {
  return checkIn <= addDays(todayIso, BOOKING_HORIZON_DAYS - 1) && checkOut <= addDays(todayIso, BOOKING_HORIZON_DAYS);
}

export type CheckRatesResult = { ok: true; values: CheckRatesValues } | { ok: false; reason: string };

/** The values to submit, or the first reason the button stays disabled. */
export function checkRatesResult(
  range: [string, string] | null,
  datesInvalid: boolean,
  rooms: readonly RoomDraft[],
  todayIso: string,
  refused: string | null = null,
): CheckRatesResult {
  const datesError = stayDatesError(lastCheckInText(todayIso));
  if (datesInvalid) return { ok: false, reason: datesError };
  if (range === null) return { ok: false, reason: checkRatesCopy.chooseDates };
  // A count the guest typed out of range keeps its message until it is fixed, even though the last
  // accepted value is still held.
  if (refused !== null) return { ok: false, reason: refused };
  for (const [r, room] of rooms.entries()) {
    if (!whole(room.adults, 1, MAX_ADULTS)) return { ok: false, reason: rangeError(adultsLabel(r + 1), 1, MAX_ADULTS) };
    const missing = room.ages.findIndex((age) => age === null);
    if (missing !== -1) return { ok: false, reason: enterAgeReason(missing + 1, r + 1) };
  }
  const values: CheckRatesValues = {
    checkIn: range[0],
    checkOut: range[1],
    rooms: rooms.map((room) => ({ adults: room.adults as number, children: room.ages.map((age) => age as number) })),
  };
  const checked = validateSearchRequest(values, todayIso);
  if (!checked.ok) {
    if (checked.path[0] === "checkIn" || checked.path[0] === "checkOut") return { ok: false, reason: datesError };
    return { ok: false, reason: checked.rule === "age" ? ageError(Number(checked.path[3]) + 1, Number(checked.path[1]) + 1) : datesError };
  }
  if (!withinHorizon(range[0], range[1], todayIso)) return { ok: false, reason: datesError };
  return { ok: true, values };
}

interface CountInputProps {
  label: string;
  value: number | null;
  min: number;
  max: number;
  required?: boolean;
  error?: string | null;
  onValue: (value: number | null) => void;
  /** The range message while typed text is refused, else null. */
  onRefused: (message: string | null) => void;
}

const wholeText = (text: string, min: number, max: number): boolean =>
  /^\d{1,2}$/.test(text.trim()) && Number(text.trim()) >= min && Number(text.trim()) <= max;

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/**
 * One whole-number Number Input with steppers. The input clamps typed text into range when it commits, so
 * the typed text is checked first: text out of range is refused with an error that names the input and
 * its range (R04.3.4). A refused required value (a child's age) is emptied, so the button waits for it.
 */
function CountInput({ label, value, min, max, required, error, onValue, onRefused }: CountInputProps) {
  const text = useRef(value === null ? "" : String(value));
  const [refused, setRefused] = useState(false);
  const report = useRef(onRefused);
  useEffect(() => {
    report.current = onRefused;
  }, [onRefused]);
  useEffect(() => {
    report.current(refused ? rangeError(label, min, max) : null);
  }, [refused, label, min, max]);
  useEffect(() => () => report.current(null), []);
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
          // Typed text is applied when it commits, never keystroke by keystroke, so replacing "2" with
          // "10" rooms does not pass through 1 room and drop the second room's guests.
          if (details.reason === "input-change") return;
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
          <NumberInputDecrement aria-label={`Decrease ${lowerFirst(label)}`}>-</NumberInputDecrement>
          <NumberInputControl
            onInput={(event) => {
              text.current = event.currentTarget.value;
              // Out-of-range text holds the button while it is typed; it is applied or refused on commit.
              const raw = text.current.trim();
              report.current(raw !== "" && !wholeText(raw, min, max) ? rangeError(label, min, max) : refused ? rangeError(label, min, max) : null);
            }}
          />
          <NumberInputIncrement aria-label={`Increase ${lowerFirst(label)}`}>+</NumberInputIncrement>
        </NumberInputGroup>
      </NumberInput>
      {shown && <FieldError match>{shown}</FieldError>}
    </Field>
  );
}

/** Reports the picker's own `invalid` state upward after render. */
function InvalidReport({ invalid, onChange }: { invalid: boolean; onChange: (invalid: boolean) => void }) {
  useEffect(() => onChange(invalid), [invalid, onChange]);
  return null;
}

export function CheckRatesForm({ initial, onSubmit, today }: CheckRatesFormProps & { today?: string }) {
  // Read on every render (cheap), so the bounds follow the guest's date across midnight.
  const todayIso = today ?? localTodayIso();
  const [, setTick] = useState(0);
  const section = useRef<HTMLElement>(null);
  const [range, setRange] = useState<[string, string] | null>(() => rangeFrom(initial, todayIso));
  const [datesInvalid, setDatesInvalid] = useState(false);
  const [rooms, setRooms] = useState<RoomDraft[]>(() => roomsFrom(initial));
  const [refusals, setRefusals] = useState<ReadonlyMap<string, string>>(new Map());
  const ids = { heading: useId(), dates: useId(), datesError: useId(), reason: useId() };
  const refused = refusals.values().next().value ?? null;
  const result = checkRatesResult(range, datesInvalid, rooms, todayIso, refused);
  const nights = range ? nightsBetween(range[0], range[1]) : Number.NaN;
  const datesReason = stayDatesError(lastCheckInText(todayIso));
  const showDatesError = !result.ok && result.reason === datesReason;

  const setRoomCount = (n: number | null) => {
    if (!whole(n, 1, MAX_ROOMS)) return;
    setRooms((rs) => {
      const next = rs.slice(0, n);
      while (next.length < n) next.push({ adults: DEFAULT_ADULTS, ages: [] });
      return next;
    });
  };
  const editRoom = (r: number, edit: (room: RoomDraft) => RoomDraft) => setRooms((rs) => rs.map((room, i) => (i === r ? edit(room) : room)));

  /** One callback per labelled field, so a field's refusal is kept until that field clears it. */
  const refusalFor = (label: string) => (message: string | null) =>
    setRefusals((m) => {
      if ((m.get(label) ?? null) === message) return m;
      const next = new Map(m);
      if (message === null) next.delete(label);
      else next.set(label, message);
      return next;
    });

  // The latest values, for a submit that first commits a field still being typed in.
  const latest = useRef({ range, datesInvalid, rooms, refused });
  useEffect(() => {
    latest.current = { range, datesInvalid, rooms, refused };
  });

  const submit = async () => {
    // A press that did not move focus (a screen reader's virtual click) leaves typed text uncommitted:
    // commit it first, so the values sent are the ones on screen.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && section.current?.contains(active)) {
      active.blur();
      // Keep the guest's place: focus moves to the button that was pressed.
      section.current?.querySelector<HTMLElement>('[data-part="check"]')?.focus();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
    const v = latest.current;
    // Checked again against the guest's date now, in case the form stayed open past midnight; the
    // re-render then shows the reason.
    const now = checkRatesResult(v.range, v.datesInvalid, v.rooms, today ?? localTodayIso(), v.refused);
    if (!now.ok) {
      setTick((n) => n + 1);
      return;
    }
    await onSubmit(now.values);
  };

  return (
    <section ref={section} data-slot="check-rates" aria-labelledby={ids.heading}>
      <h2 id={ids.heading}>{checkRatesCopy.heading}</h2>
      <div data-part="stay-dates">
        <span id={ids.dates} data-part="label">
          {checkRatesCopy.stayDates}
        </span>
        <DatePicker
          mode="range"
          role="group"
          aria-labelledby={ids.dates}
          data-part="picker"
          locale="en-GB"
          value={range}
          onValueChange={(value) => setRange(Array.isArray(value) ? [value[0], value[1]] : null)}
          min={todayIso}
          max={addDays(todayIso, BOOKING_HORIZON_DAYS)}
          today={todayIso}
          minDays={MIN_RANGE_DAYS}
          maxDays={MAX_RANGE_DAYS}
          startName="checkin"
          endName="checkout"
        >
          {(state) => (
            <>
              <InvalidReport invalid={state.invalid} onChange={setDatesInvalid} />
              <div data-part="dates">
                <DatePickerInput aria-label={checkRatesCopy.checkIn} placeholder={checkRatesCopy.checkIn} aria-describedby={showDatesError ? ids.datesError : undefined} />
                <DatePickerInput end aria-label={checkRatesCopy.checkOut} placeholder={checkRatesCopy.checkOut} aria-describedby={showDatesError ? ids.datesError : undefined} />
                <DatePickerTrigger />
              </div>
              <DatePickerContent />
            </>
          )}
        </DatePicker>
        {showDatesError ? (
          <p data-part="field-error" id={ids.datesError}>
            {datesReason}
          </p>
        ) : (
          Number.isFinite(nights) && nights > 0 && <p data-part="nights">{nightsText(nights)}</p>
        )}
      </div>
      <FieldSet data-part="rooms">
        <FieldLegend>{checkRatesCopy.guests}</FieldLegend>
        <CountInput label={checkRatesCopy.rooms} value={rooms.length} min={1} max={MAX_ROOMS} onValue={setRoomCount} onRefused={refusalFor(checkRatesCopy.rooms)} />
        {rooms.map((room, r) => (
          <FieldSet key={r} data-part="room">
            <FieldLegend>{roomLegend(r + 1)}</FieldLegend>
            <CountInput
              label={adultsLabel(r + 1)}
              onRefused={refusalFor(adultsLabel(r + 1))}
              value={room.adults}
              min={1}
              max={MAX_ADULTS}
              onValue={(n) => n !== null && editRoom(r, (d) => ({ ...d, adults: n }))}
            />
            <CountInput
              label={childrenLabel(r + 1)}
              onRefused={refusalFor(childrenLabel(r + 1))}
              value={room.ages.length}
              min={0}
              max={MAX_CHILDREN}
              onValue={(n) => {
                if (!whole(n, 0, MAX_CHILDREN)) return;
                editRoom(r, (d) => {
                  const ages = d.ages.slice(0, n);
                  while (ages.length < n) ages.push(null);
                  return { ...d, ages };
                });
              }}
            />
            {room.ages.map((age, c) => (
              <CountInput
                key={c}
                label={ageLabel(c + 1, r + 1)}
                onRefused={refusalFor(ageLabel(c + 1, r + 1))}
                value={age}
                min={0}
                max={MAX_CHILD_AGE}
                required
                error={age === null ? ageError(c + 1, r + 1) : null}
                onValue={(n) => editRoom(r, (d) => ({ ...d, ages: d.ages.map((a, i) => (i === c ? n : a)) }))}
              />
            ))}
          </FieldSet>
        ))}
      </FieldSet>
      <div data-part="submit">
        <Button
          variant="primary"
          data-part="check"
          disabled={!result.ok}
          focusableWhenDisabled
          aria-describedby={result.ok ? undefined : ids.reason}
          onClick={submit}
        >
          {checkRatesCopy.submit}
        </Button>
        {!result.ok && (
          <p data-part="reason" id={ids.reason}>
            {result.reason}
          </p>
        )}
      </div>
    </section>
  );
}

export default CheckRatesForm;
