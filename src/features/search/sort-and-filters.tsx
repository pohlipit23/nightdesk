// Sort and filters on the search door (Requirement 8): Maximum total price with its raked echo, Stars,
// Hotel name contains, Sort by, and Clear filters while any filter is set. In place, a sort or Stars change
// applies at once, and a price or name value applies after 400 ms unchanged or on Enter (R04.8.3).
import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import { DEFAULT_CURRENCY } from "../../../shared/currency";
import { Button } from "../../components/button";
import { Checkbox, CheckboxGroup, CheckboxIndicator } from "../../components/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/field";
import { Input } from "../../components/input";
import { NumberInput, NumberInputControl } from "../../components/number-input";
import { Select, SelectContent, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "../../components/select";
import { MAX_HOTEL_NAME_FILTER, MAX_PRICE_FILTER, STAR_FILTER_VALUES } from "../../lib/handoff/search-url";
import type { SortValue } from "../../lib/handoff/search-url";
import { mark } from "../../theme/tokens";
import { doorCopy, nameFilterError, priceCaption, priceMaxError, SORT_OPTIONS, starsOptionLabel } from "./copy";
import { CostumeLabel } from "./costume-label";
import { clearFilters, hasFilters, nameValid, priceValid } from "./form-draft";
import type { FilterFields, FormDraft } from "./form-draft";
import { SearchEcho } from "./search-echo";

// The mock draws these at about 40 px inside a 68 px value well; --nd-mark-2 would overflow the well.
const ECHO = Number.parseFloat(mark["--nd-mark-1"]);
/** A typed price or name applies after it has stayed unchanged this long (R04.8.3). */
export const FILTER_QUIET_MS = 400;

export interface SortAndFiltersProps {
  draft: FormDraft;
  onDraft: (next: (d: FormDraft) => FormDraft) => void;
  /**
   * In place only: apply one field's new value to the running search. Each field applies on its own, so a
   * Stars click never publishes a name still being typed.
   */
  onApply?: (patch: Partial<FilterFields>) => void;
  /** In place: the running search has a filter, so Clear filters stays while an edit is pending or refused. */
  applied?: boolean;
}

/** The typed price text: empty (no filter) or a whole number in range. Anything else is refused (R04.8.12). */
const priceTextValid = (text: string): boolean => {
  const t = text.trim();
  return t === "" || (/^\d+$/.test(t) && priceValid(Number(t)));
};
const priceOfText = (text: string): number | null => (text.trim() === "" ? null : Number(text.trim()));

/** "3 stars" split for the cell: the number large, the noun small. */
function starsParts(stars: number): [string, string] {
  const label = starsOptionLabel(stars);
  const space = label.indexOf(" ");
  return [label.slice(0, space), label.slice(space)];
}

type Timer = ReturnType<typeof setTimeout> | null;

export function SortAndFilters({ draft, onDraft, onApply, applied = false }: SortAndFiltersProps) {
  // Price and name each wait for their own quiet period.
  const priceTimer = useRef<Timer>(null);
  const nameTimer = useRef<Timer>(null);
  const sortCell = useRef<HTMLDivElement>(null);
  // The price as typed. The Number Input clamps a typed value into range when it commits, so the text is
  // checked first: an out-of-range entry shows the error, blocks Knock and keeps the last ceiling in force.
  const priceText = useRef(draft.priceMax === null ? "" : String(draft.priceMax));
  // An input method editor is composing the name or the price: the draft follows, but nothing applies
  // until it ends.
  const composing = useRef(false);
  const composingPrice = useRef(false);
  const stop = (timer: { current: Timer }) => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(
    () => () => {
      stop(priceTimer);
      stop(nameTimer);
    },
    [],
  );

  const soon = (timer: { current: Timer }, patch: Partial<FilterFields>) => {
    stop(timer);
    if (!onApply) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      onApply(patch);
    }, FILTER_QUIET_MS);
  };
  const now = (timer: { current: Timer } | null, patch: Partial<FilterFields>) => {
    if (timer) stop(timer);
    onApply?.(patch);
  };

  const setPrice = (text: string) => {
    priceText.current = text;
    if (!priceTextValid(text)) {
      stop(priceTimer);
      onDraft((d) => ({ ...d, priceInvalid: true }));
      return;
    }
    const priceMax = priceOfText(text);
    onDraft((d) => ({ ...d, priceMax, priceInvalid: false }));
    if (!composingPrice.current && (priceMax !== draft.priceMax || draft.priceInvalid)) soon(priceTimer, { priceMax });
  };
  const onPriceEnter = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!priceTextValid(priceText.current)) {
      onDraft((d) => ({ ...d, priceInvalid: true }));
      return;
    }
    now(priceTimer, { priceMax: priceOfText(priceText.current) });
  };
  const setName = (name: string) => {
    onDraft((d) => ({ ...d, name }));
    if (!composing.current) soon(nameTimer, { name });
  };
  const onNameEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (nameValid(event.currentTarget.value)) now(nameTimer, { name: event.currentTarget.value });
  };
  const currency = draft.currency ?? DEFAULT_CURRENCY;
  const priceOk = priceValid(draft.priceMax) && !draft.priceInvalid;
  const nameOk = nameValid(draft.name);

  return (
    <>
      <div data-part="cell" data-field="price">
        <Field invalid={priceOk ? undefined : true}>
          <CostumeLabel
            costume={doorCopy.priceMax.costume}
            plain={doorCopy.priceMax.label}
            as={(children) => <FieldLabel>{children}</FieldLabel>}
          />
          <div data-part="value">
            <span data-part="price-echo">
              {draft.priceMax !== null && priceOk && (
                <SearchEcho kind="text" text={String(draft.priceMax)} height={ECHO} chosen />
              )}
            </span>
            <FieldDescription data-part="caption">{priceCaption(currency)}</FieldDescription>
          </div>
          <NumberInput
            value={draft.priceMax}
            min={1}
            max={MAX_PRICE_FILTER}
            step={1}
            format={{ useGrouping: false, maximumFractionDigits: 0 }}
            onValueChange={(v, details) => {
              // Typed text is checked and applied by setPrice on each input; the SDK's own typing and commit
              // events (a commit may hold a clamped value) are ignored. Any other change goes through setPrice.
              if (details.reason === "input-change" || details.reason === "input-commit") return;
              setPrice(v === null ? "" : String(v));
            }}
          >
            <NumberInputControl
              onInput={(event) => setPrice(event.currentTarget.value)}
              onKeyDown={onPriceEnter}
              onCompositionStart={() => {
                composingPrice.current = true;
                stop(priceTimer);
              }}
              onCompositionEnd={(event) => {
                composingPrice.current = false;
                setPrice(event.currentTarget.value);
              }}
            />
          </NumberInput>
          {!priceOk && <FieldError match>{priceMaxError}</FieldError>}
        </Field>
      </div>

      <div data-part="cell" data-field="stars">
        <CostumeLabel
          costume={doorCopy.stars.costume}
          plain={doorCopy.stars.label}
          as={(children) => <span id="stars-label">{children}</span>}
        />
        <CheckboxGroup
          data-part="stars"
          aria-labelledby="stars-label"
          value={draft.stars.map(String)}
          onValueChange={(values) => {
            const stars = values
              .map(Number)
              .filter((n) => (STAR_FILTER_VALUES as readonly number[]).includes(n))
              .sort((a, b) => a - b);
            onDraft((d) => ({ ...d, stars }));
            now(null, { stars });
          }}
        >
          {STAR_FILTER_VALUES.map((stars) => {
            const [big, small] = starsParts(stars);
            return (
              // The name is set outright: the number and the noun are separate grid items, and some name
              // computations join them without the space ("3stars").
              <Checkbox key={stars} value={String(stars)} aria-label={starsOptionLabel(stars)}>
                <CheckboxIndicator keepMounted />
                <span data-part="big">{big}</span>
                <span data-part="small">{small.trim()}</span>
              </Checkbox>
            );
          })}
        </CheckboxGroup>
      </div>

      <div data-part="cell" data-field="name">
        <Field invalid={nameOk ? undefined : true}>
          <CostumeLabel
            costume={doorCopy.name.costume}
            plain={doorCopy.name.label}
            as={(children) => <FieldLabel>{children}</FieldLabel>}
          />
          <Input
            value={draft.name}
            maxLength={MAX_HOTEL_NAME_FILTER}
            autoComplete="off"
            onChange={(event) => setName(event.currentTarget.value)}
            onCompositionStart={() => {
              composing.current = true;
              stop(nameTimer);
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              setName(event.currentTarget.value);
            }}
            onKeyDown={onNameEnter}
          />
          {!nameOk && <FieldError match>{nameFilterError}</FieldError>}
        </Field>
      </div>

      <div data-part="cell" data-field="sort" ref={sortCell}>
        <Select<SortValue>
          value={draft.sort}
          items={SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          onValueChange={(value) => {
            if (value === null) return;
            onDraft((d) => ({ ...d, sort: value }));
            now(null, { sort: value });
          }}
        >
          <CostumeLabel
            costume={doorCopy.sort.costume}
            plain={doorCopy.sort.label}
            as={(children) => <SelectLabel>{children}</SelectLabel>}
          />
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {(hasFilters(draft) || draft.priceInvalid || applied) && (
        <div data-part="clear">
          <Button
            onClick={() => {
              // The button leaves once nothing is filtered, so focus moves to Sort by, the next control.
              sortCell.current?.querySelector<HTMLElement>('[data-slot="select-trigger"]')?.focus();
              priceText.current = "";
              stop(priceTimer);
              stop(nameTimer);
              onDraft(clearFilters);
              now(null, { stars: [], priceMax: null, name: "" });
            }}
          >
            {doorCopy.clearFilters}
          </Button>
        </div>
      )}
    </>
  );
}

export default SortAndFilters;
