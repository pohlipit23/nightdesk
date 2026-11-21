import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignButton } from "./sign-button";
import type { SignButtonProps } from "./sign-button";
import { SIGN_HOLD_MS } from "./sign-gate";

vi.mock("../../sound/use-sound", () => ({ useSound: () => ({ play: vi.fn() }) }));

function setup(over: Partial<SignButtonProps> = {}) {
  const clock = { t: 0 };
  const onSign = vi.fn(async () => true);
  const playThumb = vi.fn();
  const props: SignButtonProps = { onSign, pending: false, held: false, hold: true, playThumb, now: () => clock.t, ...over };
  const view = render(<SignButton {...props} />);
  const button = screen.getByRole("button", { name: /^Sign/ });
  /** Moves the injected clock and the fake timers together. */
  const wait = (ms: number) =>
    act(() => {
      clock.t += ms;
      vi.advanceTimersByTime(ms);
    });
  return { ...view, button, onSign, playThumb, wait };
}

const down = (el: Element) => fireEvent.pointerDown(el, { pointerType: "touch", button: 0 });

describe("SignButton, held with a pointer (R07.8.4)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("signs once the thumb has been held SIGN_HOLD_MS, and plays the cue once", () => {
    const { button, onSign, playThumb, wait } = setup();
    down(button);
    expect(button).toHaveAttribute("data-holding");
    wait(SIGN_HOLD_MS - 20);
    expect(onSign).not.toHaveBeenCalled();
    wait(20);
    expect(onSign).toHaveBeenCalledTimes(1);
    expect(playThumb).toHaveBeenCalledTimes(1);
    // The release and the click that follow a hold sign nothing a second time.
    fireEvent.pointerUp(button);
    fireEvent.click(button, { detail: 1 });
    wait(2000);
    expect(onSign).toHaveBeenCalledTimes(1);
  });

  it("signs nothing on an early release, and the fill drains", () => {
    const { button, onSign, playThumb, wait } = setup();
    down(button);
    wait(400);
    fireEvent.pointerUp(button);
    expect(button).not.toHaveAttribute("data-holding");
    wait(3000);
    expect(onSign).not.toHaveBeenCalled();
    expect(playThumb).not.toHaveBeenCalled();
  });

  it("gives the hold up when the pointer leaves or is cancelled", () => {
    const { button, onSign, wait } = setup();
    down(button);
    wait(300);
    fireEvent.pointerLeave(button);
    wait(3000);
    down(button);
    wait(300);
    fireEvent.pointerCancel(button);
    wait(3000);
    expect(onSign).not.toHaveBeenCalled();
  });

  it("fills the thumbprint itself for the length of the hold, with a clip and never a width", () => {
    const { button } = setup();
    const fill = button.querySelector('[data-part="sign-fill"]') as HTMLElement;
    expect(fill.style.transitionDuration).toBe("");
    down(button);
    expect(fill.style.transitionDuration).toBe(`${SIGN_HOLD_MS}ms`);
    expect(fill.style.width).toBe("");
  });

  it("ignores a quick click from a pointer: it is not a signature", () => {
    const { button, onSign } = setup();
    fireEvent.click(button, { detail: 1 });
    expect(onSign).not.toHaveBeenCalled();
  });

  it("does not start a hold on a right button", () => {
    const { button, wait, onSign } = setup();
    fireEvent.pointerDown(button, { pointerType: "mouse", button: 2 });
    expect(button).not.toHaveAttribute("data-holding");
    wait(2000);
    expect(onSign).not.toHaveBeenCalled();
  });

  it("signs nothing if it is held or pending when the hold ends", () => {
    const { button, onSign, wait, rerender, playThumb } = setup();
    down(button);
    wait(300);
    rerender(<SignButton onSign={onSign} pending held={false} hold now={() => 300} playThumb={playThumb} />);
    wait(1000);
    expect(onSign).not.toHaveBeenCalled();
  });

  it("stops its timer when it unmounts", () => {
    const { button, onSign, wait, unmount } = setup();
    down(button);
    unmount();
    wait(2000);
    expect(onSign).not.toHaveBeenCalled();
  });
});

describe("SignButton, one path for every signature (R07.8.4, R07.8.5)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("shows the Button's pending state when a hold completes, as a key does", () => {
    const { button, wait } = setup({ onSign: vi.fn(() => new Promise<unknown>(() => undefined)) });
    down(button);
    wait(SIGN_HOLD_MS);
    expect(button).toHaveAttribute("data-pending");
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  it("does not sign a second time when an activation with no pointer comes during a hold and the timer fires later", () => {
    const { button, onSign, playThumb, wait } = setup();
    down(button);
    wait(300);
    fireEvent.click(button, { detail: 0 });
    expect(onSign).toHaveBeenCalledTimes(1);
    expect(button).not.toHaveAttribute("data-holding");
    wait(SIGN_HOLD_MS * 2);
    expect(onSign).toHaveBeenCalledTimes(1);
    expect(playThumb).toHaveBeenCalledTimes(1);
  });

  it("signs on the release that comes after the threshold, before its timeout runs, and only once", () => {
    const clock = { t: 0 };
    const onSign = vi.fn(async () => true);
    render(<SignButton onSign={onSign} pending={false} held={false} hold playThumb={vi.fn()} now={() => clock.t} />);
    const button = screen.getByRole("button", { name: /^Sign/ });
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1 });
    clock.t = SIGN_HOLD_MS + 5; // the clock is past the threshold; no timer has run
    fireEvent.pointerUp(button, { pointerId: 1 });
    expect(onSign).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(SIGN_HOLD_MS * 2));
    expect(onSign).toHaveBeenCalledTimes(1);
  });

  it("follows only the pointer that began the hold", () => {
    const { button, onSign, wait } = setup();
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1 });
    wait(200);
    // A second finger neither starts a second hold nor ends the first.
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 2 });
    fireEvent.pointerUp(button, { pointerId: 2 });
    fireEvent.pointerCancel(button, { pointerId: 2 });
    fireEvent.pointerLeave(button, { pointerId: 2 });
    expect(button).toHaveAttribute("data-holding");
    wait(SIGN_HOLD_MS);
    expect(onSign).toHaveBeenCalledTimes(1);
  });

  it("gives the hold up when the initiating pointer is cancelled or leaves", () => {
    const { button, onSign, wait } = setup();
    fireEvent.pointerDown(button, { pointerType: "mouse", button: 0, pointerId: 1 });
    wait(300);
    fireEvent.pointerLeave(button, { pointerId: 1 });
    expect(button).not.toHaveAttribute("data-holding");
    wait(SIGN_HOLD_MS * 2);
    expect(onSign).not.toHaveBeenCalled();
  });

  it("cancels the hold when a captured touch slides off the button", () => {
    const { button, onSign, wait } = setup();
    button.getBoundingClientRect = () => ({ left: 10, right: 110, top: 10, bottom: 50, width: 100, height: 40, x: 10, y: 10, toJSON: () => ({}) });
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1, clientX: 50, clientY: 30 });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 60, clientY: 35 });
    expect(button).toHaveAttribute("data-holding");
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 300, clientY: 35 });
    expect(button).not.toHaveAttribute("data-holding");
    wait(SIGN_HOLD_MS * 2);
    expect(onSign).not.toHaveBeenCalled();
  });

  it("cancels the hold and resets the fill when motion becomes reduced mid-hold", () => {
    const { button, onSign, wait, rerender, playThumb } = setup();
    const fill = () => button.querySelector('[data-part="sign-fill"]') as SVGElement;
    down(button);
    wait(300);
    expect(fill().style.transitionDuration).toBe(`${SIGN_HOLD_MS}ms`);
    rerender(<SignButton onSign={onSign} pending={false} held={false} hold={false} playThumb={playThumb} now={() => 300} />);
    expect(button).not.toHaveAttribute("data-holding");
    expect(fill().style.transitionDuration).toBe("");
    wait(SIGN_HOLD_MS * 2);
    expect(onSign).not.toHaveBeenCalled();
  });

  it("resets the fill when the control becomes held or pending mid-hold, and does not resume when it frees", () => {
    const { button, onSign, wait, rerender, playThumb } = setup();
    down(button);
    wait(300);
    rerender(<SignButton onSign={onSign} pending={false} held hold playThumb={playThumb} now={() => 300} />);
    expect(button).not.toHaveAttribute("data-holding");
    rerender(<SignButton onSign={onSign} pending={false} held={false} hold playThumb={playThumb} now={() => 300} />);
    expect(button).not.toHaveAttribute("data-holding");
    wait(SIGN_HOLD_MS * 2);
    expect(onSign).not.toHaveBeenCalled();
  });
});
describe("SignButton, by key and by assistive technology (R07.8.5)", () => {
  it("signs at once on Enter and on Space, with no hold", async () => {
    const { button, onSign, playThumb } = setup();
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(onSign).toHaveBeenCalledTimes(1);
    await userEvent.keyboard(" ");
    expect(onSign).toHaveBeenCalledTimes(2);
    expect(playThumb).toHaveBeenCalledTimes(2);
  });

  it("signs at once on a click with no pointer behind it (detail 0)", () => {
    const { button, onSign } = setup();
    fireEvent.click(button, { detail: 0 });
    expect(onSign).toHaveBeenCalledTimes(1);
  });

  it("is described by the hint, and by the held note while it is held", () => {
    const { button } = setup({ held: true, heldNoteId: "lock-note" });
    const ids = (button.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe("lock-note");
    expect(document.getElementById(ids[0] as string)).toHaveTextContent("Hold to sign, or press Enter or Space");
    expect(button).toHaveAttribute("aria-disabled", "true");
  });
});

describe("SignButton names (R07.8.6)", () => {
  it("shows the word Sign and its accessible name starts with it, then says what it does", () => {
    const { button } = setup();
    expect(button).toHaveAccessibleName("Sign, continue to payment");
    expect(button.querySelector('[data-part="sign-label"]')?.firstChild?.textContent).toBe("Sign");
  });

  it("is held, announced as disabled and signs nothing while pending", async () => {
    const { button, onSign } = setup({ pending: true });
    expect(button).toHaveAttribute("aria-disabled", "true");
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(onSign).not.toHaveBeenCalled();
  });
});

describe("SignButton at reduced motion (R07.8.8)", () => {
  it("has no hold: one activation signs, and the hint says so", async () => {
    const { button, onSign } = setup({ hold: false });
    expect(button).not.toHaveAttribute("data-hold");
    expect(screen.getByText("Press to sign")).toBeInTheDocument();
    await userEvent.click(button);
    expect(onSign).toHaveBeenCalledTimes(1);
  });
});
