// The moon calendar (R07.3.4, R07.3.5): the UI SDK's range Calendar parts inside the existing Date Picker
// content, each day drawn as a moon, days inside the stay darkened. The parts keep their behaviour and names:
// arrows, Page Up and Page Down, Home and End, Enter and Space to pick, Escape to close, and every day's
// accessible name come from the SDK. The moon is an `aria-hidden` child of the day, the number stays text, and
// the nights count is typeset below. The inputs, their typing and the open-on-focus rule live in the field.
//
// It renders the same parts the SDK's empty content does (a heading row, then one grid per month), as direct
// children of the popup, so the door's calendar layout applies unchanged.
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "../../../components/date-picker";
import { nightsBetween } from "../form-draft";
import { boardCopy } from "./board-copy";
import { Moon, phaseOf } from "./moon";

export interface MoonCalendarProps {
  /** How many months show side by side: 2 on a wide screen, else 1. */
  months: number;
  /** The draft range, for the nights count; null until a stay is chosen. */
  range: [string, string] | null;
  /**
   * Draws the days as the SDK's plain numbers, with no moons and no nights line, on the same parts: the costume is
   * gone (Lights On) while the calendar is open, and the day the guest has focus on must stay mounted.
   */
  plain?: boolean;
}

export function MoonCalendar({ months, range, plain = false }: MoonCalendarProps) {
  const nights = range ? nightsBetween(range[0], range[1]) : Number.NaN;
  return (
    <>
      <div data-part="moon-head">
        <CalendarPrevious />
        <CalendarHeading />
        <CalendarNext />
      </div>
      {Array.from({ length: Math.max(1, months) }, (_, offset) => (
        <CalendarGrid key={offset} offset={offset}>
          <CalendarWeekdays>{(index) => <CalendarWeekday index={index} />}</CalendarWeekdays>
          <CalendarWeeks>
            {(cell) => (
              <CalendarDay value={cell.date}>
                {plain
                  ? undefined
                  : (day) => (
                      <span data-part="moon-day">
                        <Moon phase={phaseOf(day)} />
                        <span data-part="moon-number">{day.label}</span>
                      </span>
                    )}
              </CalendarDay>
            )}
          </CalendarWeeks>
        </CalendarGrid>
      ))}
      {!plain && Number.isFinite(nights) && nights > 0 && <p data-part="moon-nights">{boardCopy.stay(nights)}</p>}
    </>
  );
}

export default MoonCalendar;
