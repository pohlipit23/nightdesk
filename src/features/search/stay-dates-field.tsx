// Stay dates (Requirement 2): one Date Picker range for check-in and check-out, the night count in plain
// type, and each chosen day and month raked above its input (R04.2.6).
import { useEffect } from "react";
import type { Ref } from "react";
import { MAX_NIGHTS } from "../../../shared/search-request-rules";
import { DatePicker, DatePickerContent, DatePickerInput, DatePickerTrigger } from "../../components/date-picker";
import { mark } from "../../theme/tokens";
import { doorCopy, nightsText, stayDatesError } from "./copy";
import { CostumeLabel } from "./costume-label";
import { addDays, BOOKING_HORIZON_DAYS, lastCheckInText, nightsBetween } from "./form-draft";
import { echoDate } from "./hotel-text";
import { SearchEcho } from "./search-echo";
import { useWide } from "./use-wide";

const copy = doorCopy.stayDates;
// The mock draws these at about 40 px inside a 68 px value well; --nd-mark-2 would overflow the well.
const ECHO = Number.parseFloat(mark["--nd-mark-1"]);
/** A stay of 1 to 30 nights: the Date Picker counts both ends (R04.2.2). */
export const MIN_RANGE_DAYS = 2;
export const MAX_RANGE_DAYS = MAX_NIGHTS + 1;

export interface StayDatesFieldProps {
  range: [string, string] | null;
  /** True when the dates break the stay rule (typed text that is not allowed, or a stay the rules refuse). */
  showError: boolean;
  today: string;
  onRangeChange: (range: [string, string] | null) => void;
  onInvalidChange: (invalid: boolean) => void;
  checkInRef?: Ref<HTMLInputElement>;
}

/** Reports the picker's own `invalid` state upward after render. */
function InvalidReport({ invalid, onChange }: { invalid: boolean; onChange: (invalid: boolean) => void }) {
  useEffect(() => onChange(invalid), [invalid, onChange]);
  return null;
}

export function StayDatesField({ range, showError, today, onRangeChange, onInvalidChange, checkInRef }: StayDatesFieldProps) {
  const wide = useWide();
  const nights = range ? nightsBetween(range[0], range[1]) : Number.NaN;
  const describedBy = showError ? "stay-error" : undefined;
  return (
    <div data-part="cell" data-field="stay-dates">
      <CostumeLabel costume={copy.costume} plain={copy.label} as={(children) => <span id="stay-label">{children}</span>} />
      <DatePicker
        mode="range"
        role="group"
        aria-labelledby="stay-label"
        data-part="picker"
        locale="en-GB"
        value={range}
        onValueChange={(value) => onRangeChange(Array.isArray(value) ? [value[0], value[1]] : null)}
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
            <div data-part="dates">
              <DatePickerInput ref={checkInRef} aria-label={copy.checkIn} placeholder={copy.checkIn} aria-describedby={describedBy} />
              <DatePickerInput end aria-label={copy.checkOut} placeholder={copy.checkOut} aria-describedby={describedBy} />
              <DatePickerTrigger />
            </div>
            <DatePickerContent />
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
