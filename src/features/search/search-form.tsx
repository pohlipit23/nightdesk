// The form body of the search door, shared by `/` and the door shown in place on `/results`: Destination,
// Stay dates, Guests, the filters, the count (in place), the actions and the reasons Knock is disabled.
import { useState } from "react";
import type { FormEvent, Ref } from "react";
import { Button } from "../../components/button";
import CostumeHeading from "../../components/costume-heading";
import { searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { doorCopy } from "./copy";
import type { CostumeButton } from "./copy";
import { DestinationField } from "./destination-field";
import { draftFrom, toState, withSortAndFilters } from "./form-draft";
import type { FormDraft } from "./form-draft";
import { GuestsField } from "./guests-field";
import { SortAndFilters } from "./sort-and-filters";
import { StayDatesField } from "./stay-dates-field";
import type { SearchOutcome } from "./types";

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
      {/* The costume word is shown, not named: the accessible name is the plain line under it, which copy.ts
          keeps equal to the Button's name ("Search hotels"), so the name is visible text (WCAG 2.5.3). */}
      <span data-part="text" aria-hidden="true">
        {text.text}
      </span>
      <small>{text.small}</small>
    </>
  );
}

export function SearchForm(props: SearchFormProps) {
  const [draft, setDraft] = useState<FormDraft>(() => draftFrom(props.initial));
  const onDraft = (edit: (d: FormDraft) => FormDraft) => setDraft(edit);
  const result = toState(draft, props.today);
  const blocked = !result.ok;
  const reasons = result.ok ? [] : result.reasons;
  const datesBroken = draft.rangeInvalid || reasons.some((r) => r.startsWith(`${doorCopy.stayDates.label} -`));

  const inPlace = props.mode === "in-place";
  const applyFilters = inPlace
    ? (d: FormDraft) => {
        const next = withSortAndFilters(props.current, d);
        if (next && searchKey(next) !== searchKey(props.current)) props.onSortOrFilterChange(next);
      }
    : undefined;

  const knock = () => {
    if (!result.ok) return undefined;
    return props.mode === "page" ? props.onKnock(result.state) : props.onKnockAgain(result.state);
  };
  const knockText = inPlace ? doorCopy.knockAgain : doorCopy.knock;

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
        <SortAndFilters draft={draft} onDraft={onDraft} onApply={applyFilters} />
      </div>
      {inPlace && <p data-part="count">{props.countText}</p>}
      <div data-part="go">
        <Button
          variant={inPlace ? "plain" : "primary"}
          disabled={blocked}
          focusableWhenDisabled
          aria-describedby={blocked ? "knock-reasons" : undefined}
          onClick={knock}
        >
          <ButtonText text={knockText} />
        </Button>
        {inPlace && (
          <Button variant="primary" onClick={() => props.onWalkTheHall()}>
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
