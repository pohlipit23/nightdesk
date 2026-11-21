import "./controls.css";
import "./popups.css";
import type { DatePickerController } from "@ui-sdk/react/date-picker";

export {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  createDatePickerController,
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerHint,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
} from "@ui-sdk/react/date-picker";
export type { DatePickerController, DatePickerOpenChangeReason } from "@ui-sdk/react/date-picker";

/**
 * Opens the calendar and leaves focus where it is, so a guest can keep typing in the date input they are in.
 *
 * Workaround: the installed SDK (0.1.0-beta.10) has no open-on-focus option, `DatePickerContent` takes no
 * `initialFocus`, and an open requested through the controller or a controlled `open` counts as imperative,
 * which moves focus to the calendar's tab stop. The popup's own opener `"hover"` is the plan that leaves
 * focus alone (docs/popups.md, Focus: "Hover - Nowhere. Focus stays where it is."); the controller passes
 * `by` through to the popup at runtime, but its public type does not list it. Drop this helper when the SDK
 * offers `initialFocus` on the date picker content or an open-on-focus option. Upstream issue: none filed yet
 * (to raise at https://github.com/vercel-labs/ui/issues); stay-dates-field.test.tsx fails if this stops working.
 */
export function openDatePickerKeepingFocus(controller: DatePickerController): void {
  const options = { by: "hover" } as NonNullable<Parameters<DatePickerController["open"]>[0]>;
  void controller.open(options);
}
