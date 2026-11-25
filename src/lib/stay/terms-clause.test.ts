import { describe, expect, it } from "vitest";
import { sampleOffer, sampleStayView } from "../../../shared/testing/stay-view";
import { nightsPhrase, termsClause } from "./terms-clause";

const TAIL = "and agrees to the house rules, which are few and are enforced.";

describe("termsClause (the Terms of residence's sentence of contract)", () => {
  it("is built from the stay's own room, hotel and nights", () => {
    const view = sampleStayView();
    expect(termsClause(view)).toBe(`The undersigned takes ${view.offer.rooms[0]!.name} at ${view.hotel.name} for two nights ${TAIL}`);
  });

  it("leaves the hotel out when the stay holds no name for it, and invents none", () => {
    const view = sampleStayView();
    expect(termsClause({ ...view, hotel: { ...view.hotel, name: null } })).toBe(`The undersigned takes ${view.offer.rooms[0]!.name} for two nights ${TAIL}`);
    expect(termsClause({ ...view, hotel: { ...view.hotel, name: "   " } })).not.toContain(" at ");
  });

  it("says 'a room' when the partner sent no room name", () => {
    const view = sampleStayView({ offer: sampleOffer({ rooms: [{ ...sampleOffer().rooms[0]!, name: "  " }] }) });
    expect(termsClause(view)).toContain("takes a room at");
  });

  it("counts the rooms and names them when there are several", () => {
    const first = sampleOffer().rooms[0]!;
    const view = sampleStayView({ offer: sampleOffer({ rooms: [first, { ...first, idx: 1, name: "Lamp Room" }] }) });
    expect(termsClause(view)).toContain(`takes 2 rooms (${first.name} and Lamp Room) at`);
  });

  it("does not list rooms when any of them has no name", () => {
    const first = sampleOffer().rooms[0]!;
    const view = sampleStayView({ offer: sampleOffer({ rooms: [first, { ...first, idx: 1, name: "" }] }) });
    expect(termsClause(view)).toContain("takes 2 rooms at");
  });

  it("reads the nights from the search", () => {
    const view = sampleStayView();
    expect(termsClause({ ...view, search: { ...view.search, nights: 1 } })).toContain("for one night and");
    expect(termsClause({ ...view, search: { ...view.search, nights: 21 } })).toContain("for 21 nights and");
  });

  it("uses the lead guest's name in place of 'The undersigned' when provided", () => {
    const view = sampleStayView();
    expect(termsClause(view, "Ada Thornfield")).toBe(`Ada Thornfield takes ${view.offer.rooms[0]!.name} at ${view.hotel.name} for two nights ${TAIL}`);
    expect(termsClause(view, "   ")).toMatch(/^The undersigned takes /);
    expect(termsClause(view, null)).toMatch(/^The undersigned takes /);
  });
});

describe("nightsPhrase", () => {
  it.each([
    [1, "one night"],
    [2, "two nights"],
    [12, "twelve nights"],
    [13, "13 nights"],
  ])("writes %i as %s", (n, text) => expect(nightsPhrase(n)).toBe(text));
});
