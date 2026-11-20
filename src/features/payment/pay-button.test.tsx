import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import PayButton from "./pay-button";

const total = { amount: 48600, currency: "USD" };
const NAME = "Pay the ferryman, pay USD 486 and book";
const UNAVAILABLE = "The ferryman takes no fares yet. Card payment opens in the next release. Nothing is charged and nothing is booked.";

const pay = () => screen.getByRole("button", { name: NAME });

describe("PayButton", () => {
  it("shows the costume words and names itself with them, then the plain meaning and the total (R06.8.3, WCAG 2.5.3)", () => {
    render(<PayButton total={total} available={false} onPay={() => Promise.resolve()} />);
    const button = pay();
    expect(button).toHaveTextContent(/^Pay the ferryman$/);
    expect(button.getAttribute("aria-label")?.startsWith(button.textContent ?? "-")).toBe(true);
    expect(button).toHaveAttribute("data-agent-confirm", "Charges the card and books the room");
  });

  it("is aria-disabled, still focusable, with the reason linked, while the provider is unavailable (R06.8.4)", async () => {
    render(<PayButton total={total} available={false} onPay={() => Promise.resolve()} />);
    const button = pay();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toHaveAttribute("disabled");
    const note = screen.getByText(UNAVAILABLE);
    expect(note).toHaveTextContent("Card payment opens in the next release");
    expect(button.getAttribute("aria-describedby")).toBe(note.id);
    await userEvent.tab();
    expect(button).toHaveFocus();
  });

  it("does nothing at all when pressed while unavailable, by click or key", async () => {
    const onPay = vi.fn(() => Promise.resolve());
    render(<PayButton total={total} available={false} onPay={onPay} />);
    await userEvent.click(pay());
    pay().focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onPay).not.toHaveBeenCalled();
  });

  it("while a price change waits, says what to do first and does nothing (R06.7.2)", async () => {
    const onPay = vi.fn(() => Promise.resolve());
    render(<PayButton total={total} available blocked onPay={onPay} />);
    expect(pay()).toHaveAttribute("aria-disabled", "true");
    expect(pay()).toHaveAccessibleDescription("Accept the new price or choose another room first");
    await userEvent.click(pay());
    expect(onPay).not.toHaveBeenCalled();
  });

  it("starts payment once, returning its Promise, when a provider is available (phase 2 seam)", async () => {
    const onPay = vi.fn(() => Promise.resolve());
    render(<PayButton total={total} available onPay={onPay} />);
    expect(pay()).not.toHaveAttribute("aria-disabled");
    expect(pay()).not.toHaveAttribute("aria-describedby");
    await userEvent.click(pay());
    expect(onPay).toHaveBeenCalledTimes(1);
  });
});
