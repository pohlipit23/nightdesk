// Destination (Requirement 1): a Combobox fed by the debounced places lookup, with the typed text raked
// above it. The places response has no hotel rows, so only the "Places" group is ever shown (R04.1.3).
import { useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Place } from "../../../shared/schemas/place";
import { Button } from "../../components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxStatus,
} from "../../components/combobox";
import { placeKey } from "../../lib/api/places";
import { useFrightView } from "../../theme/fright";
import { mark } from "../../theme/tokens";
import { doorCopy } from "./copy";
import { CostumeLabel } from "./costume-label";
import type { FormDraft } from "./form-draft";
import { SearchEcho } from "./search-echo";
import { BOARD_VIEW } from "./board/board-path";
import { useBoardStatus } from "./use-board";
import { canLookUp, usePlaces } from "./use-places";
import type { PlacesDeps, PlacesStatus } from "./use-places";
import { useWide } from "./use-wide";

const copy = doorCopy.destination;
// Glyph heights inside the reserved word box (--nd-mark-4 wide, --nd-mark-3 narrow): the drawing reaches
// past the glyph by its padding, so one mark step down keeps it inside the box, as in the mock.
const WORD_WIDE = Number.parseFloat(mark["--nd-mark-3"]);
const WORD_NARROW = Number.parseFloat(mark["--nd-mark-2"]);

export interface DestinationFieldProps {
  text: string;
  location: FormDraft["location"];
  onChange: (patch: { text?: string; location?: FormDraft["location"] }) => void;
  /** Injected in tests; the real lookup otherwise. */
  placesDeps?: PlacesDeps;
}

type PlaceItem = { value: string; label: string };

/** What the list announces for each lookup status. */
const STATUS_TEXT: Readonly<Record<PlacesStatus, string>> = { idle: "", loading: copy.loading, error: copy.error };

export function DestinationField({ text, location, onChange, placesDeps }: DestinationFieldProps) {
  const { presentation, motion } = useFrightView();
  const { board, pending: boardComing } = useBoardStatus();
  const wide = useWide();
  // The text the lookup runs on: only what the guest typed, never the label written in by a selection.
  const [lookup, setLookup] = useState(location ? "" : text);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const places = usePlaces(lookup, placesDeps);
  const listable = canLookUp(lookup);
  // Only the answer for the current text can be chosen: rows of an older text never stay selectable.
  const rows: PlaceItem[] = places.answered ? places.places.map((p) => ({ value: placeKey(p), label: p.name })) : [];
  const boardSize = { "--board-w": BOARD_VIEW.width, "--board-h": BOARD_VIEW.height } as CSSProperties;
  const items = rows.length > 0 ? [{ type: "group" as const, label: copy.placesGroup, items: rows }] : [];
  const byKey = (key: string): Place | undefined => places.places.find((p) => placeKey(p) === key);
  const chosenKey = location ? placeKey({ id: location.id, locationType: location.type }) : null;
  // Past the slow mark the status says so, once, in the list's polite status region (R04.1.12).
  const statusText = places.status === "loading" && places.slow ? copy.slow : STATUS_TEXT[places.status];

  return (
    <div data-part="where">
      {/* The talking board (decoration): it spells what is typed and lays the matches along its bottom edge. Its room is
          held from the first Witching Hour paint (search-door.css), so the input and the form do not move when the
          chunk arrives; matches carry the place key, since two places can share a name. */}
      {(board || boardComing) && (
        <div data-part="board-room" aria-hidden="true" style={boardSize}>
          {board && <board.TalkingBoard text={text} matches={rows.map((row) => ({ key: row.value, label: row.label }))} motion={motion} />}
        </div>
      )}
      <div data-part="word">
        <SearchEcho kind="text" text={text} height={wide ? WORD_WIDE : WORD_NARROW} />
      </div>
      <Combobox<string>
        items={items}
        filter={false}
        allowCustomValue
        status={places.status}
        value={chosenKey}
        itemToLabel={(key) => (location && key === chosenKey ? location.name : (byKey(key)?.name ?? key))}
        query={text}
        open={open && listable}
        onOpenChange={(next) => setOpen(next)}
        onQueryChange={(query, details) => {
          if (details.reason === "input-change") {
            setLookup(query);
            // Typing after a selection clears it, so a search cannot start on a stale place (R04.1.11).
            onChange({ text: query, location: location && query === location.name ? location : null });
          } else {
            onChange({ text: query });
          }
        }}
        onValueChange={(key, details) => {
          if (key === null) {
            if (details.reason !== "item-press") onChange({ location: null });
            return;
          }
          if (details.reason !== "item-press") return;
          const place = byKey(key);
          if (!place) return;
          onChange({ text: place.name, location: { id: place.id, type: place.locationType, name: place.name } });
          // The choice ends the lookup: its timer and request stop, and no later error can show for it.
          setLookup("");
          setOpen(false);
        }}
      >
        <CostumeLabel
          costume={copy.costume}
          plain={copy.label}
          as={(children) => <ComboboxLabel>{children}</ComboboxLabel>}
          after={presentation === "full" ? <span data-part="helper">. {copy.helper}</span> : null}
        />
        <ComboboxInput ref={input} autoComplete="off" spellCheck={false} aria-describedby={places.status === "error" ? "destination-error" : undefined} />
        <ComboboxContent>
          <ComboboxStatus>{() => statusText}</ComboboxStatus>
          <ComboboxEmpty>{(state) => (state.empty && places.answered ? copy.empty : null)}</ComboboxEmpty>
          <ComboboxList>
            {(state) =>
              state.items.map((entry) =>
                typeof entry === "object" && entry !== null && "type" in entry && entry.type === "group" ? (
                  <ComboboxGroup key={entry.label ?? "group"}>
                    <ComboboxGroupLabel>{entry.label}</ComboboxGroupLabel>
                    {(entry.items as PlaceItem[]).map((item) => (
                      <ComboboxItem key={item.value} value={item.value} label={item.label}>
                        {item.label}
                      </ComboboxItem>
                    ))}
                  </ComboboxGroup>
                ) : null,
              )
            }
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {places.status === "error" && (
        <p data-part="field-error" id="destination-error">
          <span>{copy.error}</span>
          <Button
            onClick={() => {
              // The button leaves with the error, so focus goes back to the field, with its list open.
              input.current?.focus();
              setOpen(true);
              places.retry();
            }}
          >
            {copy.retry}
          </Button>
        </p>
      )}
    </div>
  );
}

export default DestinationField;
