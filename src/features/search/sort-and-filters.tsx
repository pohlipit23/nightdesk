// Sort and filters on the search door (Requirement 8): Stars, Sort by, and Clear filters while a Stars value
// is checked. In place, a sort or Stars change applies at once (R04.8.3). The price ceiling and the hotel
// name filter were removed (owner UAT 2026-11-21, R04.8.2).
import { useRef } from "react";
import { Button } from "../../components/button";
import { Checkbox, CheckboxGroup, CheckboxIndicator } from "../../components/checkbox";
import { Select, SelectContent, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "../../components/select";
import { STAR_FILTER_VALUES } from "../../lib/handoff/search-url";
import type { SortValue } from "../../lib/handoff/search-url";
import { doorCopy, SORT_OPTIONS, starsOptionLabel } from "./copy";
import { CostumeLabel } from "./costume-label";
import { clearFilters, hasFilters } from "./form-draft";
import type { FilterFields, FormDraft } from "./form-draft";
import { useBoardStatus } from "./use-board";

export interface SortAndFiltersProps {
  draft: FormDraft;
  onDraft: (next: (d: FormDraft) => FormDraft) => void;
  /** In place only: apply one field's new value to the running search. */
  onApply?: (patch: Partial<FilterFields>) => void;
  /** In place: the running search has a filter, so Clear filters stays while the draft has none. */
  applied?: boolean;
}

/** "3 stars" split for the cell: the number large, the noun small. */
function starsParts(stars: number): [string, string] {
  const label = starsOptionLabel(stars);
  const space = label.indexOf(" ");
  return [label.slice(0, space), label.slice(space)];
}

export function SortAndFilters({ draft, onDraft, onApply, applied = false }: SortAndFiltersProps) {
  const sortCell = useRef<HTMLDivElement>(null);
  const { board, pending } = useBoardStatus();

  return (
    <>
      <div data-part="cell" data-field="stars">
        {/* Stars pricked into the corner of the door for the checked values (decoration). */}
        {board && <board.Stars options={STAR_FILTER_VALUES} checked={draft.stars} />}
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
            onApply?.({ stars });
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

      <div data-part="cell" data-field="sort" ref={sortCell}>
        <Select<SortValue>
          value={draft.sort}
          items={SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          onValueChange={(value) => {
            if (value === null) return;
            onDraft((d) => ({ ...d, sort: value }));
            onApply?.({ sort: value });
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
        {/* The corner words' line is held from the first Witching Hour paint (search-door.css), so the row does not
            change height when the chunk arrives. */}
        {(board || pending) && (
          <div data-part="corner-room">
            {board && <board.CornerWords words={SORT_OPTIONS.find((o) => o.value === draft.sort)?.label.toLowerCase() ?? ""} />}
          </div>
        )}
      </div>

      {(hasFilters(draft) || applied) && (
        <div data-part="clear">
          <Button
            onClick={() => {
              // The button leaves once nothing is filtered, so focus moves to Sort by, the next control.
              sortCell.current?.querySelector<HTMLElement>('[data-slot="select-trigger"]')?.focus();
              onDraft(clearFilters);
              onApply?.({ stars: [] });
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
