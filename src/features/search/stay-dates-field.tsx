// Stay dates (Requirement 2): one Date Picker range for check-in and check-out, the night count in plain
// type, and each chosen day and month raked above its input (R04.2.6). Focus or a click on either input
// opens the calendar with focus left in the input, so the guest can type or pick (R04.2.8).
import { useEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, Ref, RefObject } from "react";
import { MAX_NIGHTS } from "../../../shared/search-request-rules";
import {
  createDatePickerController,
  DatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
  openDatePickerKeepingFocus,
} from "../../components/date-picker";
import { mark } from "../../theme/tokens";
import { doorCopy, nightsText, stayDatesError } from "./copy";
import { CostumeLabel } from "./costume-label";
import { addDays, BOOKING_HORIZON_DAYS, lastCheckInText, nightsBetween } from "./form-draft";
import { echoDate } from "./hotel-text";
import { SearchEcho } from "./search-echo";
import { useBoard } from "./use-board";
import type { Board } from "./use-board";
import { useWide } from "./use-wide";

const copy = doorCopy.stayDates;
// The mock draws these at about 40 px inside a 68 px value well; --nd-mark-2 would overflow the well.
const ECHO = Number.parseFloat(mark["--nd-mark-1"]);
/** A stay of 1 to 30 nights: the Date Picker counts both ends (R04.2.2). */
export const MIN_RANGE_DAYS = 2;
export const MAX_RANGE_DAYS = MAX_NIGHTS + 1;
/** The calendar's anchor: this field's picker. One search door is on the page at a time. */
const PICKER_ANCHOR = '[data-field="stay-dates"] [data-part="picker"]';

export interface StayDatesFieldProps {
  range: [string, string] | null;
  /** True when the dates break the stay rule (typed text that is not allowed, or a stay the rules refuse). */
  showError: boolean;
  today: string;
  onRangeChange: (range: [string, string] | null) => void;
  onInvalidChange: (invalid: boolean) => void;
  checkInRef?: Ref<HTMLInputElement>;
}

/**
 * The calendar the popup draws: the SDK's own days, or the moon days once the costume has loaded. The costume can
 * arrive while the popup is open, and swapping the calendar then would unmount the day the guest has focus on. So
 * the variant is fixed for as long as the popup stays open: it follows the costume while closed, and a popup that
 * opened plain stays plain until it closes (the moons are there the next time it opens).
 *
 * Only an addition is held back. When the costume goes away while the popup is open (the theme turned to Lights On),
 * the moons must not stay: the same calendar parts keep rendering, so the focused day is not unmounted, but drawn
 * plain (`plain`), and the next open is the SDK's own calendar.
 */
function StayCalendar({ open, board, months, range }: { open: boolean; board: Board | null; months: number; range: [string, string] | null }) {
  const [shown, setShown] = useState(board);
  if (!open && shown !== board) setShown(board);
  const costume = open ? shown : board;
  return (
    <DatePickerContent anchor={PICKER_ANCHOR}>
      {costume ? <costume.MoonCalendar months={months} range={range} plain={board === null} /> : undefined}
    </DatePickerContent>
  );
}

/** Reports the picker's own `invalid` state upward after render. */
function InvalidReport({ invalid, onChange }: { invalid: boolean; onChange: (invalid: boolean) => void }) {
  useEffect(() => onChange(invalid), [invalid, onChange]);
  return null;
}

/**
 * Opens the calendar on focus or a click of a date input, keeping focus in the input (R04.2.8). Escape, a
 * picked end date, an outside press and focus leaving the field (Tab or Shift+Tab out) close it as the SDK
 * does; the SDK's focus-out rule treats this field's own inputs as outside, so a move between them is kept.
 */
function useOpenOnFocus(field: RefObject<HTMLElement | null>) {
  const [controller] = useState(createDatePickerController);
  // Set by every close and spent by the next focus of a date input, so focus the popup hands back to an
  // input after closing (the SDK's own Alt+Down open returns there) never reopens it. Cleared as soon as
  // focus moves anywhere else, so it never swallows a later, deliberate focus.
  const skipFocus = useRef(false);

  const ownInput = (target: EventTarget | null | undefined): boolean =>
    target instanceof Element &&
    target.closest('[data-slot="date-picker-input"]') !== null &&
    field.current?.contains(target) === true;

  const open = () => {
    if (!controller.isOpen()) openDatePickerKeepingFocus(controller);
  };

  return {
    controller,
    onOpenChange: (next: boolean, details: { reason: string; event?: Event; cancel: () => void }) => {
      if (next) return;
      // A press on, or focus moving to, one of this field's inputs is not outside the field: keep the calendar
      // open instead of closing it (and opening it again on the click or focus).
      if ((details.reason === "outside-press" || details.reason === "focus-out") && ownInput(details.event?.target)) {
        details.cancel();
        return;
      }
      // Focus that went elsewhere (another field, another window) is never handed back to an input.
      skipFocus.current = !["focus-out", "outside-press", "window-blur"].includes(details.reason);
    },
    // On the picker root: React's focus events bubble, so these see the inputs, the trigger and the calendar.
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (!ownInput(event.target)) {
        skipFocus.current = false;
        return;
      }
      if (skipFocus.current) {
        skipFocus.current = false;
        return;
      }
      open();
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      const next = event.relatedTarget;
      const leaving = !(next instanceof Node && event.currentTarget.contains(next));
      if (leaving || ownInput(event.target)) skipFocus.current = false;
    },
    onClick: (event: { target: EventTarget }) => {
      if (ownInput(event.target)) open();
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      // Alt+Down in an input moves into the open calendar; when it is closed the SDK's own Alt+Down opens it.
      if (event.key === "ArrowDown" && event.altKey && ownInput(event.target) && controller.isOpen()) {
        event.preventDefault();
        controller.focus();
      }
    },
  };
}

export function StayDatesField({ range, showError, today, onRangeChange, onInvalidChange, checkInRef }: StayDatesFieldProps) {
  const wide = useWide();
  const board = useBoard();
  const nights = range ? nightsBetween(range[0], range[1]) : Number.NaN;
  const describedBy = showError ? "stay-error" : undefined;
  const fieldRef = useRef<HTMLDivElement>(null);
  const checkOutRef = useRef<HTMLInputElement>(null);
  const { controller, onOpenChange, onFocus, onBlur, onClick, onKeyDown } = useOpenOnFocus(fieldRef);
  return (
    <div data-part="cell" data-field="stay-dates" ref={fieldRef}>
      <DatePicker
        mode="range"
        role="group"
        aria-labelledby="stay-label"
        data-part="picker"
        controller={controller}
        onOpenChange={onOpenChange}
        onFocus={onFocus}
        onBlur={onBlur}
        onClick={onClick}
        onKeyDown={onKeyDown}
        locale="en-GB"
        value={range}
        onValueChange={(value, details) => {
          onRangeChange(Array.isArray(value) ? [value[0], value[1]] : null);
          // A range finished by typing Check-out closes the calendar, as a picked end date does, so it does not
          // stay over the rest of the door. A new Check-in committed beside an old Check-out (editing a search)
          // keeps it open for the guest on the way to Check-out. After the SDK's own commit, not during it.
          const fromCheckOut = details.event?.target instanceof Node && details.event.target === checkOutRef.current;
          if (Array.isArray(value) && details.reason === "input-commit" && fromCheckOut) queueMicrotask(() => controller.close());
        }}
        min={today}
        max={addDays(today, BOOKING_HORIZON_DAYS)}
        today={today}
        minDays={MIN_RANGE_DAYS}
        maxDays={MAX_RANGE_DAYS}
        months={wide ? 2 : 1}
        startName="checkin"
        endName="checkout"
      >
        {(state) => (
          <>
            <InvalidReport invalid={state.invalid} onChange={onInvalidChange} />
            <div data-part="value" aria-hidden="true">
              <span data-part="date-echo">{range && <SearchEcho kind="text" text={echoDate(range[0])} height={ECHO} />}</span>
              <span data-part="date-echo">{range && <SearchEcho kind="text" text={echoDate(range[1])} height={ECHO} />}</span>
            </div>
            {/* The label sits between the raked echoes and the inputs, as WHERE sits under its raked word; the
                echoes are aria-hidden, so the group still reads label first, then Check-in and Check-out. */}
            <CostumeLabel costume={copy.costume} plain={copy.label} as={(children) => <span id="stay-label">{children}</span>} />
            <div data-part="dates">
              <DatePickerInput ref={checkInRef} aria-label={copy.checkIn} placeholder={copy.checkIn} aria-describedby={describedBy} />
              <DatePickerInput ref={checkOutRef} end aria-label={copy.checkOut} placeholder={copy.checkOut} aria-describedby={describedBy} />
              <DatePickerTrigger />
            </div>
            {/* Below the whole field, not the Check-in input: on a narrow screen Check-out sits under Check-in,
                and a calendar opened on focus must not cover the input the guest goes to next. */}
            {/* Empty content is the SDK's plain calendar; once the costume has loaded each day is a moon. */}
            <StayCalendar open={state.open} board={board} months={wide ? 2 : 1} range={range} />
          </>
        )}
      </DatePicker>
      {Number.isFinite(nights) && nights > 0 && !showError && <p data-part="nights">{nightsText(nights)}</p>}
      {showError && (
        <p data-part="field-error" id="stay-error">
          {stayDatesError(lastCheckInText(today))}
        </p>
      )}
    </div>
  );
}

export default StayDatesField;
