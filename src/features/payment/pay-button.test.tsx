import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import PayButton from "./pay-button";

const total = { amount: 48600, currency: "USD" };
const NAME = "Pay the ferryman, pay USD 486 and book";
const UNAVAILABLE = "The ferryman takes no fares yet. Card payment opens in the next release. Nothing is charged and nothing is booked.";

const TERMS = "Pressing Pay accepts the cancellation terms shown above.";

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

  it("starts payment once when a provider is available", async () => {
    const onPay = vi.fn(() => Promise.resolve());
    render(<PayButton total={total} available onPay={onPay} />);
    expect(pay()).not.toHaveAttribute("aria-disabled");
    await userEvent.click(pay());
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it("says that pressing Pay accepts the cancellation terms, as the control's description (R08.6.2)", () => {
    render(<PayButton total={total} available onPay={() => Promise.resolve()} />);
    const note = screen.getByText(TERMS);
    expect(pay().getAttribute("aria-describedby")).toBe(note.id);
    expect(pay()).toHaveAccessibleDescription(TERMS);
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  });

  it("does not say the terms are accepted while the press does nothing", () => {
    const { rerender } = render(<PayButton total={total} available={false} onPay={() => Promise.resolve()} />);
    expect(screen.queryByText(TERMS)).not.toBeInTheDocument();
    rerender(<PayButton total={total} available blocked onPay={() => Promise.resolve()} />);
    expect(screen.queryByText(TERMS)).not.toBeInTheDocument();
  });
});
