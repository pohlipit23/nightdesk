import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ADULTS, MAX_CHILD_AGE, MAX_CHILDREN, MAX_ROOMS } from "../../../shared/search-request-rules";
import { CheckRatesForm, checkRatesResult, lastCheckInText, localTodayIso, rangeFrom, roomsFrom } from "./check-rates-form";
import { adultsLabel, ageError, ageLabel, checkRatesCopy, childrenLabel, enterAgeReason, rangeError, stayDatesError } from "./copy";

const TODAY = "2026-11-21";
const prefill = { checkIn: "2026-12-14", checkOut: "2026-12-16", rooms: [{ adults: 2, children: [] }] };
const submitButton = () => screen.getByRole("button", { name: checkRatesCopy.submit });

beforeEach(() => {
  vi.useRealTimers();
});

describe("checkRatesResult", () => {
  it("asks for dates first, then names the field that is wrong", () => {
    const one = [{ adults: 2, ages: [] }];
    expect(checkRatesResult(null, false, one, TODAY)).toEqual({ ok: false, reason: checkRatesCopy.chooseDates });
    expect(checkRatesResult(["2026-12-14", "2026-12-16"], true, one, TODAY)).toEqual({ ok: false, reason: stayDatesError(lastCheckInText(TODAY)) });
    expect(checkRatesResult(["2026-11-20", "2026-11-22"], false, one, TODAY)).toEqual({ ok: false, reason: stayDatesError("20 Nov 2027") });
    expect(checkRatesResult(["2026-12-01", "2027-01-05"], false, one, TODAY).ok).toBe(false);
    // The last check-in day allows one night only: the picker ends at today + 365.
    expect(checkRatesResult(["2027-11-20", "2027-11-21"], false, one, TODAY).ok).toBe(true);
    expect(checkRatesResult(["2027-11-20", "2027-11-22"], false, one, TODAY).ok).toBe(false);
    expect(rangeFrom({ checkIn: "2027-11-20", checkOut: "2027-11-22" }, TODAY)).toBeNull();
    expect(checkRatesResult(["2026-12-14", "2026-12-16"], false, one, TODAY, "Rooms - enter a whole number from 1 to 4.")).toEqual({
      ok: false,
      reason: "Rooms - enter a whole number from 1 to 4.",
    });
    expect(checkRatesResult(["2026-12-14", "2026-12-16"], false, [{ adults: null, ages: [] }], TODAY)).toEqual({
      ok: false,
      reason: rangeError(adultsLabel(1), 1, MAX_ADULTS),
    });
    expect(checkRatesResult(["2026-12-14", "2026-12-16"], false, [one[0]!, { adults: 1, ages: [4, null] }], TODAY)).toEqual({
      ok: false,
      reason: enterAgeReason(2, 2),
    });
  });

  it("gives the dates and party exactly as entered when everything is valid", () => {
    expect(checkRatesResult(["2026-12-14", "2026-12-16"], false, [{ adults: 2, ages: [0, 17] }, { adults: 1, ages: [] }], TODAY)).toEqual({
      ok: true,
      values: { checkIn: "2026-12-14", checkOut: "2026-12-16", rooms: [{ adults: 2, children: [0, 17] }, { adults: 1, children: [] }] },
    });
  });

  it("prefills from the decoded query and drops what the rules refuse", () => {
    expect(rangeFrom(prefill, TODAY)).toEqual(["2026-12-14", "2026-12-16"]);
    expect(rangeFrom({ checkIn: "2026-11-01", checkOut: "2026-11-03" }, TODAY)).toBeNull();
    expect(rangeFrom({ checkIn: "2026-12-14" }, TODAY)).toBeNull();
    expect(rangeFrom(null, TODAY)).toBeNull();
    expect(roomsFrom(null)).toEqual([{ adults: 2, ages: [] }]);
    expect(roomsFrom({ rooms: [{ adults: 3, children: [5, 40] }] })).toEqual([{ adults: 3, ages: [5, null] }]);
    expect(roomsFrom({ rooms: Array.from({ length: MAX_ROOMS + 1 }, () => ({ adults: 1, children: [] })) })).toEqual([{ adults: 2, ages: [] }]);
  });

  it("uses the guest's own calendar date", () => {
    expect(localTodayIso(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});

describe("CheckRatesForm", () => {
  it("keeps Check rates disabled with its reason as text until the dates are chosen", async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(<CheckRatesForm initial={null} onSubmit={onSubmit} today={TODAY} />);
    expect(screen.getByRole("heading", { level: 2, name: checkRatesCopy.heading })).toBeInTheDocument();
    const button = submitButton();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(checkRatesCopy.chooseDates);
    await userEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("prefills from the query and returns the submit Promise from the button", async () => {
    let finish = () => {};
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<CheckRatesForm initial={prefill} onSubmit={onSubmit} today={TODAY} />);
    expect(screen.getByRole("textbox", { name: checkRatesCopy.checkIn })).toHaveValue("14/12/2026");
    expect(screen.getByRole("textbox", { name: checkRatesCopy.checkOut })).toHaveValue("16/12/2026");
    expect(screen.getByText("2 nights")).toBeInTheDocument();
    const button = submitButton();
    expect(button).not.toHaveAttribute("aria-disabled");
    await userEvent.click(button);
    expect(onSubmit).toHaveBeenCalledWith({ checkIn: "2026-12-14", checkOut: "2026-12-16", rooms: [{ adults: 2, children: [] }] });
    // The SDK Button holds its pending state while the returned Promise runs.
    expect(button).toHaveAttribute("aria-busy", "true");
    finish();
    await vi.waitFor(() => expect(button).not.toHaveAttribute("aria-busy", "true"));
  });

  it("asks for each child's age, naming the field, and holds the button until it is given", async () => {
    const user = userEvent.setup();
    render(<CheckRatesForm initial={prefill} onSubmit={async () => undefined} today={TODAY} />);
    await user.click(screen.getByRole("button", { name: `Increase ${childrenLabel(1).toLowerCase()}` }));
    const age = screen.getByRole("textbox", { name: ageLabel(1, 1) });
    expect(age).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(ageError(1, 1))).toBeInTheDocument();
    expect(submitButton()).toHaveAccessibleDescription(enterAgeReason(1, 1));
    await user.type(age, "7");
    await user.tab();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it("refuses a value out of range with a message that names the input and the range", async () => {
    const user = userEvent.setup();
    render(<CheckRatesForm initial={prefill} onSubmit={async () => undefined} today={TODAY} />);
    await user.click(screen.getByRole("button", { name: `Increase ${childrenLabel(1).toLowerCase()}` }));
    const age = screen.getByRole("textbox", { name: ageLabel(1, 1) });
    await user.type(age, String(MAX_CHILD_AGE + 1));
    await user.tab();
    // Shown under the field and as the button's reason.
    expect(screen.getAllByText(ageError(1, 1))).toHaveLength(2);
    expect(submitButton()).toHaveAttribute("aria-disabled", "true");
  });

  it("keeps rooms, adults and children inside the front desk's limits", async () => {
    const user = userEvent.setup();
    render(<CheckRatesForm initial={prefill} onSubmit={async () => undefined} today={TODAY} />);
    const moreRooms = screen.getByRole("button", { name: `Increase ${checkRatesCopy.rooms.toLowerCase()}` });
    for (let i = 0; i < MAX_ROOMS + 2; i++) await user.click(moreRooms);
    expect(screen.getByRole("textbox", { name: checkRatesCopy.rooms })).toHaveValue(String(MAX_ROOMS));
    expect(screen.getAllByRole("group", { name: /^Room \d$/ })).toHaveLength(MAX_ROOMS);
    const moreAdults = screen.getByRole("button", { name: `Increase ${adultsLabel(1).toLowerCase()}` });
    for (let i = 0; i < MAX_ADULTS + 2; i++) await user.click(moreAdults);
    expect(screen.getByRole("textbox", { name: adultsLabel(1) })).toHaveValue(String(MAX_ADULTS));
    const moreChildren = screen.getByRole("button", { name: `Increase ${childrenLabel(1).toLowerCase()}` });
    for (let i = 0; i < MAX_CHILDREN + 2; i++) await user.click(moreChildren);
    expect(screen.getAllByRole("textbox", { name: /^Age of child \d in room 1$/ })).toHaveLength(MAX_CHILDREN);
    const fewerAdults = screen.getByRole("button", { name: `Decrease ${adultsLabel(2).toLowerCase()}` });
    for (let i = 0; i < 4; i++) await user.click(fewerAdults);
    expect(screen.getByRole("textbox", { name: adultsLabel(2) })).toHaveValue("1");
  });

  it("refuses typed adults out of range, naming the field", async () => {
    const user = userEvent.setup();
    render(<CheckRatesForm initial={prefill} onSubmit={async () => undefined} today={TODAY} />);
    const adults = screen.getByRole("textbox", { name: adultsLabel(1) });
    await user.clear(adults);
    await user.type(adults, "9");
    await user.tab();
    expect(screen.getAllByText(rangeError(adultsLabel(1), 1, MAX_ADULTS))).toHaveLength(2);
    // The last accepted count is still held, but the button waits for the field to be fixed.
    expect(submitButton()).toHaveAttribute("aria-disabled", "true");
    expect(submitButton()).toHaveAccessibleDescription(rangeError(adultsLabel(1), 1, MAX_ADULTS));
    await user.clear(adults);
    await user.type(adults, "3");
    await user.tab();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it("holds the button while a count out of range is still being typed", async () => {
    const user = userEvent.setup();
    render(<CheckRatesForm initial={prefill} onSubmit={async () => undefined} today={TODAY} />);
    const adults = screen.getByRole("textbox", { name: adultsLabel(1) });
    await user.clear(adults);
    await user.type(adults, "9");
    expect(adults).toHaveFocus();
    expect(submitButton()).toHaveAttribute("aria-disabled", "true");
    expect(submitButton()).toHaveAccessibleDescription(rangeError(adultsLabel(1), 1, MAX_ADULTS));
  });

  it("commits a count still being typed before it submits", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => undefined);
    render(<CheckRatesForm initial={prefill} onSubmit={onSubmit} today={TODAY} />);
    const adults = screen.getByRole("textbox", { name: adultsLabel(1) });
    await user.clear(adults);
    await user.type(adults, "3");
    // A virtual click that does not move focus out of the field first.
    await act(async () => submitButton().click());
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ checkIn: "2026-12-14", checkOut: "2026-12-16", rooms: [{ adults: 3, children: [] }] });
    expect(submitButton()).toHaveFocus();
  });

  it("keeps the rooms and their guests while a refused room count is typed", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => undefined);
    render(<CheckRatesForm initial={{ ...prefill, rooms: [{ adults: 2, children: [] }, { adults: 1, children: [6] }] }} onSubmit={onSubmit} today={TODAY} />);
    const count = screen.getByRole("textbox", { name: checkRatesCopy.rooms });
    await user.clear(count);
    await user.type(count, "10");
    await user.tab();
    expect(screen.getAllByText(rangeError(checkRatesCopy.rooms, 1, MAX_ROOMS))).toHaveLength(2);
    expect(screen.getByRole("textbox", { name: ageLabel(1, 2) })).toHaveValue("6");
    await user.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
