// Destination (Requirement 1): a Combobox fed by the debounced places lookup, with the typed text raked
// above it. The places response has no hotel rows, so only the "Places" group is ever shown (R04.1.3).
import { useState } from "react";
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
import { useFrightView } from "../../theme/fright";
import { mark } from "../../theme/tokens";
import { doorCopy } from "./copy";
import { CostumeLabel } from "./costume-label";
import type { FormDraft } from "./form-draft";
import { SearchEcho } from "./search-echo";
import { canLookUp, usePlaces } from "./use-places";
import type { PlacesDeps } from "./use-places";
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

export function DestinationField({ text, location, onChange, placesDeps }: DestinationFieldProps) {
  const { presentation } = useFrightView();
  const wide = useWide();
  // The text the lookup runs on: only what the guest typed, never the label written in by a selection.
  const [lookup, setLookup] = useState(location ? "" : text);
  const [open, setOpen] = useState(false);
  const places = usePlaces(lookup, placesDeps);
  const listable = canLookUp(lookup);
  const rows: PlaceItem[] = places.places.map((p) => ({ value: p.id, label: p.name }));
  const items = rows.length > 0 ? [{ type: "group" as const, label: copy.placesGroup, items: rows }] : [];
  const byId = (id: string): Place | undefined => places.places.find((p) => p.id === id);

  return (
    <div data-part="where">
      <div data-part="word">
        <SearchEcho kind="text" text={text} height={wide ? WORD_WIDE : WORD_NARROW} />
      </div>
      <Combobox<string>
        items={items}
        filter={false}
        allowCustomValue
        status={places.status}
        value={location?.id ?? null}
        itemToLabel={(id) => (location && id === location.id ? location.name : (byId(id)?.name ?? id))}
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
        onValueChange={(id, details) => {
          if (id === null) {
            if (details.reason !== "item-press") onChange({ location: null });
            return;
          }
          if (details.reason !== "item-press") return;
          const place = byId(id);
          if (!place) return;
          onChange({ text: place.name, location: { id: place.id, type: place.locationType, name: place.name } });
          setOpen(false);
        }}
      >
        <CostumeLabel
          costume={copy.costume}
          label={<ComboboxLabel>{copy.label}</ComboboxLabel>}
          after={presentation === "full" ? <span data-part="helper">. {copy.helper}</span> : null}
        />
        <ComboboxInput autoComplete="off" spellCheck={false} aria-describedby={places.status === "error" ? "destination-error" : undefined} />
        <ComboboxContent>
          <ComboboxStatus>{() => (places.status === "error" ? copy.error : places.status === "loading" ? copy.loading : "")}</ComboboxStatus>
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
          <Button onClick={() => places.retry()}>{copy.retry}</Button>
        </p>
      )}
    </div>
  );
}

export default DestinationField;
