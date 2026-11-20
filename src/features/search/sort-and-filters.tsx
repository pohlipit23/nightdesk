// Sort and filters on the search door (Requirement 8): Maximum total price with its raked echo, Stars,
// Hotel name contains, Sort by, and Clear filters while any filter is set. In place, a sort or Stars change
// applies at once, and a price or name value applies after 400 ms unchanged or on Enter (R04.8.3).
import { useEffect, useRef, useState } from "react";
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
import type { FormDraft } from "./form-draft";
import { SearchEcho } from "./search-echo";

// The mock draws these at about 40 px inside a 68 px value well; --nd-mark-2 would overflow the well.
const ECHO = Number.parseFloat(mark["--nd-mark-1"]);
/** A typed price or name applies after it has stayed unchanged this long (R04.8.3). */
export const FILTER_QUIET_MS = 400;

export interface SortAndFiltersProps {
  draft: FormDraft;
  onDraft: (next: (d: FormDraft) => FormDraft) => void;
  /** In place only: apply the draft's sort and filters to the running search. */
  onApply?: (d: FormDraft) => void;
}

/** The typed price text: empty (no filter) or a whole number in range. Anything else is refused (R04.8.12). */
const priceTextValid = (text: string): boolean => {
  const t = text.trim();
  return t === "" || (/^\d{1,7}$/.test(t) && priceValid(Number(t)));
};

/** "3 stars" split for the cell: the number large, the noun small. */
function starsParts(stars: number): [string, string] {
  const label = starsOptionLabel(stars);
  const space = label.indexOf(" ");
  return [label.slice(0, space), label.slice(space)];
}

export function SortAndFilters({ draft, onDraft, onApply }: SortAndFiltersProps) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sortCell = useRef<HTMLDivElement>(null);
  // The price as typed. The Number Input clamps a typed value into range when it commits, so the text is
  // checked first: an out-of-range entry shows the error and keeps the last valid ceiling in force.
  const priceText = useRef("");
  const [priceRefused, setPriceRefused] = useState(false);
  // An input method editor is composing the name: the draft follows, but nothing applies until it ends.
  const composing = useRef(false);
  const stopTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stopTimer, []);

  const applyNow = (next: FormDraft) => {
    stopTimer();
    onApply?.(next);
  };
  const applySoon = (next: FormDraft) => {
    stopTimer();
    if (!onApply) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      onApply(next);
    }, FILTER_QUIET_MS);
  };
  const change = (edit: (d: FormDraft) => FormDraft, when: "now" | "soon") => {
    const next = edit(draft);
    onDraft(() => next);
    if (when === "now") applyNow(next);
    else applySoon(next);
  };
  const onEnter = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    applyNow(draft);
  };
  const onPriceEnter = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    if (!priceTextValid(priceText.current)) {
      event.preventDefault();
      setPriceRefused(true);
      return;
    }
    onEnter(event);
  };

  const currency = draft.currency ?? DEFAULT_CURRENCY;
  const priceOk = priceValid(draft.priceMax) && !priceRefused;
  const nameOk = nameValid(draft.name);

  return (
    <>
      <div data-part="cell" data-field="price">
        <Field invalid={priceOk ? undefined : true}>
          <CostumeLabel costume={doorCopy.priceMax.costume} label={<FieldLabel>{doorCopy.priceMax.label}</FieldLabel>} />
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
              if (details.reason === "input-commit" && !priceTextValid(priceText.current)) {
                setPriceRefused(true);
                return;
              }
              setPriceRefused(false);
              if (v !== draft.priceMax) change((d) => ({ ...d, priceMax: v }), "soon");
            }}
          >
            <NumberInputControl
              onInput={(event) => {
                priceText.current = event.currentTarget.value;
              }}
              onKeyDown={onPriceEnter}
            />
          </NumberInput>
          {!priceOk && <FieldError match>{priceMaxError}</FieldError>}
        </Field>
      </div>

      <div data-part="cell" data-field="stars">
        <CostumeLabel costume={doorCopy.stars.costume} label={<span id="stars-label">{doorCopy.stars.label}</span>} />
        <CheckboxGroup
          data-part="stars"
          aria-labelledby="stars-label"
          value={draft.stars.map(String)}
          onValueChange={(values) =>
            change(
              (d) => ({
                ...d,
                stars: values
                  .map(Number)
                  .filter((n) => (STAR_FILTER_VALUES as readonly number[]).includes(n))
                  .sort((a, b) => a - b),
              }),
              "now",
            )
          }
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
          <CostumeLabel costume={doorCopy.name.costume} label={<FieldLabel>{doorCopy.name.label}</FieldLabel>} />
          <Input
            value={draft.name}
            maxLength={MAX_HOTEL_NAME_FILTER}
            autoComplete="off"
            onChange={(event) => {
              const name = event.currentTarget.value;
              if (composing.current) onDraft((d) => ({ ...d, name }));
              else change((d) => ({ ...d, name }), "soon");
            }}
            onCompositionStart={() => {
              composing.current = true;
              stopTimer();
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              const name = event.currentTarget.value;
              change((d) => ({ ...d, name }), "soon");
            }}
            onKeyDown={onEnter}
          />
          {!nameOk && <FieldError match>{nameFilterError}</FieldError>}
        </Field>
      </div>

      <div data-part="cell" data-field="sort" ref={sortCell}>
        <Select<SortValue>
          value={draft.sort}
          items={SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          onValueChange={(value) => {
            if (value !== null) change((d) => ({ ...d, sort: value }), "now");
          }}
        >
          <CostumeLabel costume={doorCopy.sort.costume} label={<SelectLabel>{doorCopy.sort.label}</SelectLabel>} />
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

      {hasFilters(draft) && (
        <div data-part="clear">
          <Button
            onClick={() => {
              // The button leaves once nothing is filtered, so focus moves to Sort by, the next control.
              sortCell.current?.querySelector<HTMLElement>('[data-slot="select-trigger"]')?.focus();
              setPriceRefused(false);
              change(clearFilters, "now");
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
