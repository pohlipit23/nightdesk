import { describe, expect, it } from "vitest";
import { decodeSearch } from "../../lib/handoff/search-url";
import { askedLook, LOOKS } from "../property/look";
import { hallHref, LOOK_HOTEL_ID, lookHref } from "./hotel-looks";

const today = new Date().toISOString().slice(0, 10);

describe("the gallery's links to the hotel overview's looks", () => {
  for (const look of LOOKS) {
    it(`the hall and hotel links for ${look} decode as a search through the app's own codec, and carry the look`, () => {
      for (const href of [hallHref(look), lookHref(look)]) {
        const url = new URL(href, "https://nightdesk.example");
        const decoded = decodeSearch(url.searchParams, today);
        expect(decoded).toMatchObject({ ok: true });
        if (!decoded.ok) continue;
        expect(decoded.state.location).toEqual({ id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" });
        // One room for two adults.
        expect(decoded.state.rooms).toEqual([{ adults: 2, children: [] }]);
        expect(askedLook(url.searchParams)).toBe(look);
      }
      expect(new URL(hallHref(look), "https://nightdesk.example").pathname).toBe("/results");
      expect(new URL(lookHref(look), "https://nightdesk.example").pathname).toBe(`/hotel/${LOOK_HOTEL_ID}`);
    });
  }
});
