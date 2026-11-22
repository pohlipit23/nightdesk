// The three looks of the hotel overview (owner review 2026-11-22), so the owner can choose one with real data.
// Each look has two links: into the hall of the fixture search (the look is kept for the browser session, so
// any door opened from the hall shows it, after the walk-in), and straight to the fixture hotel with `?look=`
// (no hall search behind it, so the page asks for dates first: press Check rates). The dates are 20 to 23
// nights from today, as the e2e suite searches.
import { DEFAULT_LOOK, LOOK_LETTER, LOOKS, rememberLook } from "../property/look";
import type { Look } from "../property/look";

/** The fixture partner's first hotel (worker/partner/fixtures.ts). */
export const LOOK_HOTEL_ID = "nd-h-1001";

const ABOUT: Readonly<Record<Look, { name: string; about: string }>> = {
  door: {
    name: "The claw-marked door",
    about: "Photographs cut through the wood behind claw gashes and torn holes; the rooms hang beside them as brass tags with their rates on fobs; the text is a parchment notice nailed under both.",
  },
  wall: {
    name: "The papered wall",
    about: "Damask wallpaper over the door; the rooms on torn scraps of paper with their rates scratched up as tallies; the photographs behind rips in the paper, a dragged handprint, the text on a torn strip.",
  },
  register: {
    name: "The night register",
    about: "One parchment sheet, as the ledger and payment pages are: the photographs pasted under it and scratched through, the rooms as numbered entries on dotted leaders, the text as the house particulars.",
  },
};

function iso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const search = () => ({ loc: "nd-place-brindle", lt: "place_id", ln: "Brindle Bay", in: iso(20), out: iso(23), rooms: "2" });

/** The hotel page in a look, for the fixture hotel. */
export function lookHref(look: Look): string {
  return `/hotel/${LOOK_HOTEL_ID}?${new URLSearchParams({ ...search(), look: LOOK_LETTER[look] }).toString()}`;
}

/** The hall of the fixture search; the look is kept when the link is followed. */
export function hallHref(look: Look): string {
  return `/results?${new URLSearchParams({ ...search(), look: LOOK_LETTER[look] }).toString()}`;
}

export function HotelLooks() {
  return (
    <ol data-slot="gallery-looks">
      {LOOKS.map((look) => (
        <li key={look}>
          <h3>
            Look {LOOK_LETTER[look].toUpperCase()}: {ABOUT[look].name}
            {look === DEFAULT_LOOK ? " (the default)" : ""}
          </h3>
          <p>{ABOUT[look].about}</p>
          <p data-part="links">
            <a href={hallHref(look)} onClick={() => rememberLook(look)}>
              Walk the hall in look {LOOK_LETTER[look].toUpperCase()}
            </a>
            <a href={lookHref(look)}>Open the hotel in look {LOOK_LETTER[look].toUpperCase()}</a>
          </p>
        </li>
      ))}
    </ol>
  );
}

export default HotelLooks;
