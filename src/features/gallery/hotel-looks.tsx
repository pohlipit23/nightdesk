// The three looks of the hotel overview (owner review 2026-11-22), so the owner can choose one with real data.
// Each look has two links, both carrying `?look=`: into the hall of the fixture search (the hall keeps the look for
// the browser session, so any door opened from it shows the look after the walk-in, also when the link is pasted
// into a new tab), and straight to the fixture hotel (no hall search behind it, so the page asks for dates first:
// press Check rates). The dates are 20 to 23 nights from today, as the e2e suite searches. Both links are built
// with the app's own search codec, so they decode exactly as a guest's search does.
import { useEffect, useState } from "react";
import { hotelHref, resultsHref } from "../../lib/handoff/hotel-nav-state";
import type { SearchState } from "../../lib/handoff/search-url";
import { DEFAULT_LOOK, LOOK_LETTER, LOOKS } from "../property/look";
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

/** The fixture search: Brindle Bay, one room for two adults. */
const search = (): SearchState => ({
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: iso(20),
  checkOut: iso(23),
  rooms: [{ adults: 2, children: [] }],
});

/** A link of the app's own, with the look added to its query. */
function withLook(href: string, look: Look): string {
  return `${href}${href.includes("?") ? "&" : "?"}look=${LOOK_LETTER[look]}`;
}

/** The hotel page in a look, for the fixture hotel. */
export function lookHref(look: Look): string {
  return withLook(hotelHref(LOOK_HOTEL_ID, search()), look);
}

/** The hall of the fixture search; the hall keeps the look for the session. */
export function hallHref(look: Look): string {
  return withLook(resultsHref(search()), look);
}

/** Asks the Worker whether it serves the fixture partner (`GET /api/health`, no session needed). */
async function askFixtureMode(): Promise<boolean> {
  const res = await fetch("/api/health", { headers: { accept: "application/json" } });
  if (!res.ok) return false;
  const body: unknown = await res.json();
  return typeof body === "object" && body !== null && (body as { fixtureMode?: unknown }).fixtureMode === true;
}

type Partner = "checking" | "fixture" | "live";

/** Whether this deployment serves the fixture partner; anything but a clear yes counts as live. */
function usePartner(ask: () => Promise<boolean>): Partner {
  const [partner, setPartner] = useState<Partner>("checking");
  useEffect(() => {
    let live = true;
    ask().then(
      (fixture) => {
        if (live) setPartner(fixture ? "fixture" : "live");
      },
      () => {
        if (live) setPartner("live");
      },
    );
    return () => {
      live = false;
    };
  }, [ask]);
  return partner;
}

/**
 * The looks and their links, shown only where the Worker serves the fixture partner: the links name the fixture
 * hotel and place, which the live partner does not know, so on a live deployment they could show nothing.
 */
export function HotelLooks({ askFixture = askFixtureMode }: { askFixture?: () => Promise<boolean> } = {}) {
  const partner = usePartner(askFixture);
  if (partner === "checking") return null;
  if (partner === "live") {
    return (
      <p data-slot="gallery-looks-off">
        {"The three looks open a hotel of the fixture partner, so their links are offered only where the site runs on the fixture partner."}
      </p>
    );
  }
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
            <a href={hallHref(look)}>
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
