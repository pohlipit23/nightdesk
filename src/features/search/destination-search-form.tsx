// The search door of a city page (.kiro/specs/destination-pages-seo, Requirement 5, design component 6): the door at
// `/` with Destination and the filters left out. The plate names the city in place of the Destination field; Stay
// dates, Guests, Knock, its reasons and the door's scenery are the door's own, styled by search-door.css alone. It
// renders the inside of `[data-slot="search-door"]`; the page owns that element (it is in the static article).
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router";
import type { City } from "../../../shared/destinations/cities";
import { Button } from "../../components/button";
import { ensureSession as defaultEnsureSession } from "../../lib/api/client";
import { searchKey } from "../../lib/handoff/search-url";
import type { SearchState } from "../../lib/handoff/search-url";
import { destinationCopy, doorCopy } from "./copy";
import { destinationDraft, stayForCards } from "./destination-search";
import { DoorScenery } from "./door-scenery";
import { toState } from "./form-draft";
import type { FormDraft } from "./form-draft";
import { GuestsField } from "./guests-field";
import { resultsHref } from "../../lib/handoff/hotel-nav-state";
import { expectOutcome } from "./search-outcome";
import { StayDatesField } from "./stay-dates-field";
import { localTodayIso, useToday } from "./use-today";

export interface DestinationSearchFormProps {
  city: Pick<City, "placeId" | "name">;
  /** Today for the fields' rules; the press checks again against the clock at that moment. */
  today?: string;
  /** The stay the sample hotel links carry, each time it changes (null while the dates are not valid). */
  onStayChange?: (stay: Partial<SearchState> | null) => void;
  ensureSession?: () => Promise<void>;
}

export function DestinationSearchForm({ city, today: fixedToday, onStayChange, ensureSession = defaultEnsureSession }: DestinationSearchFormProps) {
  const liveToday = useToday();
  const today = fixedToday ?? liveToday;
  const navigate = useNavigate();
  const [draft, setDraft] = useState<FormDraft>(() => destinationDraft(city));
  const onDraft = (edit: (d: FormDraft) => FormDraft) => setDraft(edit);
  const result = toState(draft, today);
  const blocked = !result.ok;
  const reasons = result.ok ? [] : result.reasons;
  const datesBroken = !result.ok && result.datesInvalid;
  const plate = destinationCopy.plate(city.name);

  // The Turnstile wait overlaps with filling in the form (R5.5). A failure is left to the first search's own retry.
  const sessionStarted = useRef(false);
  const startSession = () => {
    if (sessionStarted.current) return;
    sessionStarted.current = true;
    ensureSession().catch(() => undefined);
  };

  const stay = stayForCards(draft, today);
  const stayKey = JSON.stringify(stay);
  useEffect(() => {
    onStayChange?.(JSON.parse(stayKey) as Partial<SearchState> | null);
  }, [stayKey, onStayChange]);

  const knock = () => {
    // Checked again against the clock now: the date shown may be a minute old at midnight.
    const fresh = toState(draft, localTodayIso(Date.now()));
    if (!fresh.ok) return;
    // Wait first, so the engine's report cannot arrive before the waiter (search-outcome.ts).
    void expectOutcome(searchKey(fresh.state));
    navigate(resultsHref(fresh.state));
  };

  return (
    <div data-part="door" onFocusCapture={startSession}>
      <h2 id="door-h" tabIndex={-1} data-part="plate" aria-label={plate.name}>
        {plate.title} <small>{plate.small}</small>
      </h2>
      <form data-part="form" noValidate aria-labelledby="door-h" onSubmit={(event: FormEvent) => event.preventDefault()}>
        <div data-part="grid">
          <StayDatesField
            range={draft.range}
            showError={datesBroken}
            today={today}
            onRangeChange={(range) => setDraft((d) => ({ ...d, range }))}
            onInvalidChange={(rangeInvalid) => setDraft((d) => (d.rangeInvalid === rangeInvalid ? d : { ...d, rangeInvalid }))}
          />
          <GuestsField draft={draft} onDraft={onDraft} />
        </div>
        <div data-part="go">
          <Button
            variant="primary"
            aria-label={doorCopy.knock.name}
            disabled={blocked}
            focusableWhenDisabled
            aria-describedby={blocked ? "destination-reasons" : undefined}
            onClick={knock}
          >
            {/* The space keeps the visible words apart for name matching ("Knock Search hotels"); flex hides it. */}
            <span data-part="text">{doorCopy.knock.text}</span> <small>{doorCopy.knock.small}</small>
          </Button>
        </div>
        {blocked && (
          <ul data-part="reasons" id="destination-reasons">
            {reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </form>
      <DoorScenery />
    </div>
  );
}

export default DestinationSearchForm;
