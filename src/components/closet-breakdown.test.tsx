import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { PriceBreakdown } from "../../shared/offer-terms";
import ClosetBreakdown from "./closet-breakdown";

const usd = (amount: number) => ({ amount, currency: "USD" });

const withTax: PriceBreakdown = {
  beforeTax: usd(36000),
  tax: usd(5237),
  total: usd(41237),
  perNightAverage: usd(13746),
  nights: 3,
  dueAtHotel: ["City tax USD 4 per guest per night", "Optional: Parking USD 15 per night", "Payable at the hotel in USD by: Credit card, Cash"],
  dueAtHotelEmpty: false,
  dueAtHotelUnavailable: false,
};

function Controlled({ breakdown, onChange }: { breakdown: PriceBreakdown; onChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <ClosetBreakdown
      breakdown={breakdown}
      open={open}
      onOpenChange={(next) => {
        onChange?.(next);
        setOpen(next);
      }}
    />
  );
}

const toggle = () => screen.getByRole("button", { name: "Skeletons in the closet Taxes and fees" });

describe("ClosetBreakdown", () => {
  it("is a closed disclosure by default, named with its costume and plain words, controlling its panel", () => {
    render(<Controlled breakdown={withTax} />);
    const button = toggle();
    expect(button).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(button.getAttribute("aria-controls") ?? "");
    expect(panel).not.toBeNull();
    expect(panel).not.toBeVisible();
  });

  it("opens and closes with Enter and Space", async () => {
    const onChange = vi.fn();
    render(<Controlled breakdown={withTax} onChange={onChange} />);
    toggle().focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Room price before tax")).toBeVisible();
    await userEvent.keyboard(" ");
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it("lists before tax, taxes and the total, then every due-at-hotel line in order", () => {
    render(<ClosetBreakdown breakdown={withTax} open onOpenChange={() => {}} />);
    const bill = document.querySelector("dl");
    expect(bill).not.toBeNull();
    const rows = within(bill as HTMLElement)
      .getAllByRole("term")
      .map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`);
    expect(rows).toEqual(["Room price before tax: USD\u00a0360", "Taxes: USD\u00a052.37", "Total charged now: USD\u00a0412.37"]);
    expect(screen.getByText("Due at the hotel (not included in the total)")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(withTax.dueAtHotel);
    expect(screen.queryByText("None reported")).not.toBeInTheDocument();
  });

  it("with whole shows no cents, rounded from the exact total, and the three lines add up (amended 2026-11-22)", () => {
    // 412.37 = 360.00 + 52.37 exactly; shown whole: 412 total, 52 taxes, so the room price is 360.
    render(<ClosetBreakdown breakdown={withTax} open onOpenChange={() => {}} whole />);
    const rows = within(document.querySelector("dl") as HTMLElement)
      .getAllByRole("term")
      .map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`);
    expect(rows).toEqual(["Room price before tax: USD\u00a0360", "Taxes: USD\u00a052", "Total charged now: USD\u00a0412"]);
  });

  it("with whole, shows the room price as the shown total minus the shown taxes, never two halves rounded up", () => {
    // 21.00 total, 10.50 taxes, 10.50 room price: rounded alone both show 11 and the lines read 11 + 11 = 21.
    const half: PriceBreakdown = { ...withTax, beforeTax: usd(1050), tax: usd(1050), total: usd(2100) };
    render(<ClosetBreakdown breakdown={half} open onOpenChange={() => {}} whole />);
    const rows = within(document.querySelector("dl") as HTMLElement)
      .getAllByRole("term")
      .map((dt) => `${dt.textContent}: ${dt.nextElementSibling?.textContent}`);
    expect(rows).toEqual(["Room price before tax: USD\u00a010", "Taxes: USD\u00a011", "Total charged now: USD\u00a021"]);
  });

  it("without whole keeps exact cents (the payment page)", () => {
    const half: PriceBreakdown = { ...withTax, beforeTax: usd(1050), tax: usd(1050), total: usd(2100) };
    render(<ClosetBreakdown breakdown={half} open onOpenChange={() => {}} />);
    expect(document.querySelector("dl")?.textContent).toContain("USD\u00a010.50");
  });

  it("without a tax amount shows the total and the no-breakdown line, and no computed tax row", () => {
    render(<ClosetBreakdown breakdown={{ ...withTax, beforeTax: null, tax: null }} open onOpenChange={() => {}} />);
    expect(screen.queryByText("Room price before tax")).not.toBeInTheDocument();
    expect(screen.queryByText("Taxes")).not.toBeInTheDocument();
    expect(screen.getByText("Total charged now")).toBeInTheDocument();
    expect(screen.getByText("Taxes are included; the provider gave no breakdown")).toBeInTheDocument();
  });

  it("says None reported when the content lists nothing due at the hotel", () => {
    render(<ClosetBreakdown breakdown={{ ...withTax, dueAtHotel: [], dueAtHotelEmpty: true }} open onOpenChange={() => {}} />);
    expect(screen.getByText("None reported")).toBeInTheDocument();
  });

  it("when the due-at-hotel lines are unavailable says so and never None reported", () => {
    render(
      <ClosetBreakdown
        breakdown={{ ...withTax, dueAtHotel: [], dueAtHotelEmpty: false, dueAtHotelUnavailable: true }}
        open
        onOpenChange={() => {}}
      />,
    );
    expect(screen.getByText("Hotel fees could not be loaded. Ask the hotel before you travel.")).toBeInTheDocument();
    expect(screen.queryByText("None reported")).not.toBeInTheDocument();
  });

  it("names its panel from the id it is given", () => {
    render(<ClosetBreakdown breakdown={withTax} open onOpenChange={() => {}} id="pay-closet" />);
    expect(toggle()).toHaveAttribute("aria-controls", "pay-closet-panel");
    expect(document.getElementById("pay-closet-panel")).toBeVisible();
  });

  it("draws nothing raked", () => {
    const { container } = render(<ClosetBreakdown breakdown={withTax} open onOpenChange={() => {}} />);
    expect(container.querySelector('[data-slot="raked"]')).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });
});
