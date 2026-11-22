import { describe, expect, it } from "vitest";
import { API_ERROR_CODES } from "../../../shared/errors";
import * as copy from "./copy";
import {
  SORT_OPTIONS,
  ageError,
  countText,
  errorNotice,
  foundText,
  ignoredFiltersText,
  invalidParamsMessage,
  nightsText,
  notices,
  partySummaryText,
  rangeError,
  rateLimitedCountdown,
  sessionAnnouncement,
  sessionAnnouncements,
  stayDatesError,
  waitingStatus,
} from "./copy";

// Every string the module can produce: constants, and each text function called with sample arguments.
function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (typeof value === "function") {
    const samples: unknown[][] = [[1, 1, 1, 1], [3, 2, 4, 2], ["USD 412", 3, 2], ["8.6", "412", 412]];
    for (const args of samples) {
      try {
        allStrings((value as (...a: unknown[]) => unknown)(...args), out);
      } catch {
        // A function that needs other argument types is covered by its own test.
      }
    }
  } else if (Array.isArray(value)) value.forEach((v) => allStrings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => allStrings(v, out));
  return out;
}

describe("copy", () => {
  it("uses plain hyphens only, no exclamation marks and no banned words", () => {
    const strings = [
      ...allStrings(copy),
      invalidParamsMessage(["loc", "in", "rooms"]),
      ignoredFiltersText(["priceMax", "stars"]),
      ...API_ERROR_CODES.map((code) => errorNotice({ code })?.plain ?? ""),
    ];
    expect(strings.length).toBeGreaterThan(60);
    for (const s of strings) {
      expect(s, s).not.toMatch(/[‒-―−]/);
      expect(s, s).not.toContain("!");
      expect(s, s).not.toMatch(/\b(sold out|unavailable|souls?)\b/i);
    }
  });

  it("states the count while running and once complete, with the filter suffix", () => {
    expect(countText(8, false, false)).toBe("8 hotels so far");
    expect(countText(1, false, false)).toBe("1 hotel so far");
    expect(countText(8, true, false)).toBe("8 hotels found");
    expect(countText(1, true, true)).toBe("1 hotel found with your filters");
    expect(countText(3, false, true)).toBe("3 hotels so far with your filters");
    expect(countText(0, false, false)).toBe("0 hotels so far");
    expect(countText(0, true, true)).toBe("0 hotels found with your filters");
    expect(foundText(8)).toBe("8 hotels found");
    expect(foundText(0)).toBe("No hotels found");
  });

  it("uses the singular noun for 1", () => {
    expect(nightsText(1)).toBe("1 night");
    expect(nightsText(3)).toBe("3 nights");
    expect(partySummaryText(2, 1, 1)).toBe("2 adults, 1 child, 1 room");
    expect(partySummaryText(1, 0, 2)).toBe("1 adult, 2 rooms");
    expect(partySummaryText(4, 3, 2)).toBe("4 adults, 3 children, 2 rooms");
    expect(rateLimitedCountdown(1)).toBe("Too many searches right now - try again in 1 second.");
    expect(rateLimitedCountdown(8)).toBe("Too many searches right now - try again in 8 seconds.");
  });

  it("names the field and the fix in every validation message", () => {
    expect(rangeError("Adults in room 2", 1, 6)).toBe("Adults in room 2 - enter a whole number from 1 to 6.");
    expect(ageError(1, 2)).toBe("Age of child 1 in room 2 - enter a whole number from 0 to 17.");
    expect(stayDatesError("20 Nov 2027")).toBe(
      "Stay dates - choose a check-in from today to 20 Nov 2027 and a stay of 1 to 30 nights.",
    );
  });

  it("names each missing or invalid field once, in plain words", () => {
    expect(invalidParamsMessage(["loc", "lt", "ln", "in", "out", "rooms"])).toBe(
      "Some details were missing or not valid: Destination, Stay dates, Guests.",
    );
    expect(invalidParamsMessage(["stars"])).toBe("Some details were missing or not valid: Stars.");
  });

  it("has no copy for the removed price ceiling and hotel name filters (R04.8.2)", () => {
    const strings = allStrings(copy).join("\n");
    expect(strings).not.toContain("Cost under");
    expect(strings).not.toContain("Are called");
    expect(strings).not.toContain("whole stay");
    expect(Object.keys(copy.PARAM_NAMES)).not.toContain("pmax");
    expect(Object.keys(copy.PARAM_NAMES)).not.toContain("name");
  });

  it("maps every error code to its notice, leaving the session errors to the app shell", () => {
    expect(errorNotice({ code: "rate_limited" })).toBe(notices.rateLimited);
    expect(errorNotice({ code: "partner_unavailable" })).toBe(notices.switchboard);
    expect(errorNotice({ code: "partner_contract" })).toBe(notices.switchboard);
    expect(errorNotice({ code: "internal" })).toBe(notices.switchboard);
    expect(errorNotice({ code: "partner_timeout" })).toBe(notices.lineQuiet);
    expect(errorNotice({ code: "invalid_request" })).toBe(notices.cannotRead);
    expect(errorNotice({ code: "session_required" })).toBeNull();
    expect(errorNotice({ code: "session_rejected" })).toBeNull();
    for (const code of API_ERROR_CODES) {
      const notice = errorNotice({ code });
      if (notice) expect(notice.plain.endsWith(".")).toBe(true);
    }
  });

  it("gives every error code something to announce: its notice, or the session line", () => {
    for (const code of API_ERROR_CODES) {
      const said = errorNotice({ code })?.plain ?? sessionAnnouncement({ code });
      expect(said, code).toEqual(expect.stringMatching(/\.$/));
    }
    expect(sessionAnnouncement({ code: "rate_limited" })).toBeNull();
    // The fact, then the next step (copy-voice.md rule 2).
    expect(sessionAnnouncements.session_rejected).toMatch(/ - press Try again\.$/);
    expect(sessionAnnouncements.session_rejected_door_open).toMatch(/ - press Knock to return to the results, then press Try again\.$/);
    expect(sessionAnnouncements.session_required_door_open).toMatch(/ - press Knock to return to the results, then press Reload\.$/);
    expect(sessionAnnouncements.session_required).toMatch(/ - reload the page to get one\.$/);
    expect(sessionAnnouncement({ code: "session_rejected" }, true)).toBe(sessionAnnouncements.session_rejected_door_open);
    expect(copy.doorCopy.plate.name).toBe(`${copy.doorCopy.plate.title}, ${copy.doorCopy.plate.small}`);
  });

  it("names the stepper studs after their input", () => {
    expect(copy.stepDown(copy.adultsLabel(1))).toBe("Decrease adults in room 1");
    expect(copy.stepUp(copy.doorCopy.guests.rooms)).toBe("Increase rooms");
    expect(copy.stepUp(copy.ageLabel(2, 1))).toBe("Increase age of child 2 in room 1");
  });

  it("keeps the plate summary as one string with its parts", () => {
    expect(copy.plateSummary("Brindle Bay", "10 Dec", "13 Dec", "2 adults, 1 room")).toBe(
      ["Brindle Bay", copy.stayRange("10 Dec", "13 Dec"), "2 adults, 1 room"].join(copy.PLATE_SEPARATOR),
    );
    expect(copy.plateSummary("Brindle Bay", "10 Dec", "13 Dec", "2 adults, 1 room")).toBe(
      "Brindle Bay, 10 Dec to 13 Dec, 2 adults, 1 room",
    );
  });

  it("names ignored filters in plain words", () => {
    expect(ignoredFiltersText(["priceMax", "stars"])).toBe(
      "The booking system ignored these filters: Maximum total price, Stars.",
    );
    expect(ignoredFiltersText(["name"])).toBe("The booking system ignored this filter: Hotel name contains.");
    expect(ignoredFiltersText([" stars ", "", "  "])).toBe("The booking system ignored this filter: Stars.");
    expect(ignoredFiltersText([""])).toBe("The booking system ignored some filters.");
    expect(ignoredFiltersText(["breakfast"])).toBe("The booking system ignored this filter: breakfast.");
    expect(ignoredFiltersText(["constructor", "toString"])).toBe(
      "The booking system ignored these filters: constructor, toString.",
    );
  });

  it("says how many hotels have answered while the hall waits (R07.4.4)", () => {
    expect(waitingStatus(0)).toBe("Checking the rooms. No hotels have answered.");
    expect(waitingStatus(1)).toBe("Checking the rooms. 1 hotel has answered.");
    expect(waitingStatus(2)).toBe("Checking the rooms. 2 hotels have answered.");
    expect(waitingStatus(14)).toBe("Checking the rooms. 14 hotels have answered.");
    // Never a negative, a fraction or a non-number.
    expect(waitingStatus(-3)).toBe("Checking the rooms. No hotels have answered.");
    expect(waitingStatus(2.9)).toBe("Checking the rooms. 2 hotels have answered.");
    expect(waitingStatus(Number.NaN)).toBe("Checking the rooms. No hotels have answered.");
  });

  it("lists the five sort options in order", () => {
    expect(SORT_OPTIONS.map((o) => o.value)).toEqual(["recommended", "price_asc", "price_desc", "stars_desc", "rating_desc"]);
    expect(SORT_OPTIONS.map((o) => o.label)).toEqual(["Recommended", "Price low to high", "Price high to low", "Stars", "Guest rating"]);
  });

  it("keeps the accessible names of the themed Buttons", () => {
    expect(copy.doorCopy.knock).toEqual({ text: "Knock", small: "Search hotels", name: "Knock, search hotels" });
    expect(copy.resultsCopy.knockAgain.name).toBe("Knock again, search again");
    // One Knock in place too: no second "Walk the hall" Button (owner ruling 2026-11-22).
    expect(copy.doorCopy).not.toHaveProperty("walkTheHall");
    expect(copy.doorCopy).not.toHaveProperty("knockAgain");
    expect(copy.hallCopy.walkOn.name).toBe("Next hotel");
    expect(copy.hallCopy.stepBack.name).toBe("Previous hotel");
    expect(copy.hallCopy.openDoor.name).toBe("View this hotel");
    expect(copy.resultsCopy.plateName).toBe("Change search and filters");
  });
});
