// The form body of the search door, shared by `/` and the door shown in place on `/results`: Destination,
// Stay dates, Guests, the filters, the count (in place), the actions and the reasons Knock is disabled.
import { useEffect, useRef, useState } from "react";
import type { FormEvent, Ref } from "react";
import { Button } from "../../components/button";
import CostumeHeading from "../../components/costume-heading";
import { searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { doorCopy } from "./copy";
import type { CostumeButton } from "./copy";
import { DestinationField } from "./destination-field";
import { draftFrom, filterFieldsOf, toState, withSortAndFilters } from "./form-draft";
import type { FilterFields, FormDraft } from "./form-draft";
import { GuestsField } from "./guests-field";
import { SortAndFilters } from "./sort-and-filters";
import { StayDatesField } from "./stay-dates-field";
import type { SearchOutcome } from "./types";
import { localTodayIso } from "./use-today";

export type SearchFormProps = {
  initial: Partial<SearchState>;
  today: string;
  checkInRef?: Ref<HTMLInputElement>;
} & (
  | { mode: "page"; onKnock: (state: SearchState) => Promise<SearchOutcome> }
  | {
      mode: "in-place";
      /** The search shown in the hall: sort and filter changes apply to it, not to unsent edits. */
      current: SearchState;
      countText: string;
      onKnockAgain: (state: SearchState) => Promise<SearchOutcome>;
      onSortOrFilterChange: (state: SearchState) => void;
      onWalkTheHall: () => void;
    }
);

function ButtonText({ text }: { text: CostumeButton }) {
  return (
    <>
      {/* The space keeps the visible words apart for name matching ("Knock Search hotels"); flex hides it. */}
      <span data-part="text">{text.text}</span> <small>{text.small}</small>
    </>
  );
}
export function SearchForm(props: SearchFormProps) {
  const [draft, setDraft] = useState<FormDraft>(() => draftFrom(props.initial));
  const onDraft = (edit: (d: FormDraft) => FormDraft) => setDraft(edit);
  const result = toState(draft, props.today);
  const blocked = !result.ok;
  const reasons = result.ok ? [] : result.reasons;
  const datesBroken = !result.ok && result.datesInvalid;

  const inPlace = props.mode === "in-place";
  // The search shown in the hall, as of the latest render: a sort or filter change merges into this, never
  // into a search that has since been replaced.
  const current = useRef(props.mode === "in-place" ? props.current : null);
  useEffect(() => {
    if (props.mode === "in-place") current.current = props.current;
  });
  const onSortOrFilterChange = props.mode === "in-place" ? props.onSortOrFilterChange : null;
  const applyFilters = onSortOrFilterChange
    ? (patch: Partial<FilterFields>) => {
        const base = current.current;
        if (!base) return;
        const next = withSortAndFilters(base, { ...filterFieldsOf(base), ...patch });
        if (searchKey(next) === searchKey(base)) return;
        // Two changes can land before the hall renders again: the second merges into the first.
        current.current = next;
        onSortOrFilterChange(next);
      }
    : undefined;

  const knock = () => {
    // Checked again against the clock now: the date shown may be a minute old at midnight.
    const fresh = toState(draft, localTodayIso(Date.now()));
    if (!fresh.ok) return undefined;
    return props.mode === "page" ? props.onKnock(fresh.state) : props.onKnockAgain(fresh.state);
  };
  const knockText = inPlace ? doorCopy.knockAgain : doorCopy.knock;
  // In place, an edited destination, dates or party make Knock again the main action: "Walk the hall" goes
  // back to the search already shown, and pressing it after picking a new place looked like a search that
  // kept returning the old one.
  const edited = props.mode === "in-place" && result.ok && searchKey(result.state) !== searchKey(props.current);
  const knockVariant = !inPlace || edited ? "primary" : "plain";

  return (
    <form data-part="form" noValidate onSubmit={(event: FormEvent) => event.preventDefault()}>
      <DestinationField
        text={draft.text}
        location={draft.location}
        onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
      />
      <div data-part="grid">
        <StayDatesField
          range={draft.range}
          showError={datesBroken}
          today={props.today}
          checkInRef={props.checkInRef}
          onRangeChange={(range) => setDraft((d) => ({ ...d, range }))}
          onInvalidChange={(rangeInvalid) => setDraft((d) => (d.rangeInvalid === rangeInvalid ? d : { ...d, rangeInvalid }))}
        />
        <GuestsField draft={draft} onDraft={onDraft} />
      </div>
      <div data-part="filters-heading">
        <CostumeHeading level={inPlace ? 3 : 2} costume={doorCopy.filters.costume} plain={doorCopy.filters.plain} />
      </div>
      <div data-part="grid" data-grid="filters">
        <SortAndFilters
          draft={draft}
          onDraft={onDraft}
          onApply={applyFilters}
          applied={props.mode === "in-place" && props.current.filter !== undefined}
        />
      </div>
      {inPlace && <p data-part="count">{props.countText}</p>}
      <div data-part="go">
        <Button
          variant={knockVariant}
          // The name begins with the visible costume words, then the plain meaning (WCAG 2.5.3).
          aria-label={knockText.name}
          disabled={blocked}
          focusableWhenDisabled
          aria-describedby={blocked ? "knock-reasons" : undefined}
          onClick={knock}
        >
          <ButtonText text={knockText} />
        </Button>
        {inPlace && (
          <Button variant={edited ? "plain" : "primary"} aria-label={doorCopy.walkTheHall.name} onClick={() => props.onWalkTheHall()}>
            <ButtonText text={doorCopy.walkTheHall} />
          </Button>
        )}
      </div>
      {blocked && (
        <ul data-part="reasons" id="knock-reasons">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
    </form>
  );
}

export default SearchForm;
