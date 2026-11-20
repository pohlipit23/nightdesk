// The content of one hotel option (R04.7.3). The option's accessible name is its full label
// (optionLabel); this is what a sighted guest reads. Partner text renders as text only.
import { useState } from "react";
import type { HotelSummary } from "../../../shared/schemas/search";
import { hotelCopy } from "./copy";
import { formatTotal, rowText } from "./hotel-text";

export interface HotelRowProps {
  hotel: HotelSummary;
  /** Epoch ms, for the cancellation line. */
  now: number;
  /** True at Lights On: the thumbnail is shown. False in the hall: text only, no image request. */
  visual: boolean;
}

/** md first, then sm, each once (the partner may send the same address for both). */
function thumbnails(hotel: HotelSummary): string[] {
  const t = hotel.thumbnail;
  const sources = [t?.md, t?.sm].filter((src): src is string => typeof src === "string" && src !== "");
  return [...new Set(sources)];
}

/** The thumbnail, falling back to the next source and then to a placeholder; the row stays usable (R04.7.7). */
function Thumbnail({ hotel }: { hotel: HotelSummary }) {
  const [failed, setFailed] = useState(0);
  const src = thumbnails(hotel)[failed];
  if (src === undefined) return <span data-part="thumb" data-empty="" aria-hidden="true" />;
  return (
    <img
      key={src}
      data-part="thumb"
      src={src}
      alt={hotel.name}
      loading="lazy"
      decoding="async"
      onError={() => setFailed((n) => n + 1)}
    />
  );
}

export function HotelRow({ hotel, now, visual }: HotelRowProps) {
  const text = rowText(hotel, now);
  const hasMeta = text.stars !== null || text.rating !== null;
  return (
    <span data-slot="hotel-row">
      {visual ? <Thumbnail hotel={hotel} /> : null}
      {/* The visible parts in the order and words of the option's label (optionLabel), so the visible text
          is part of the accessible name (WCAG 2.5.3); spaces keep the words apart for assistive tools. */}
      <span data-part="text">
        <span data-part="name">{text.name}</span>{" "}
        {hasMeta ? (
          <span data-part="meta">
            {text.stars !== null ? <span data-part="stars">{text.stars}</span> : null}{" "}
            {text.rating !== null ? <span data-part="rating">{text.rating}</span> : null}
          </span>
        ) : null}{" "}
        <span data-part="total">{hotelCopy.totalFor(formatTotal(hotel.total), hotel.nights)}</span>{" "}
        <span data-part="cancellation">{text.cancellation}</span>
      </span>
    </span>
  );
}
