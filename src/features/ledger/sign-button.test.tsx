import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THUMB_PRESS_SIZE } from "../../components/blood/thumb-press";
import { SignButton } from "./sign-button";
import type { SignButtonProps } from "./sign-button";
import { SIGN_HOLD_MS } from "./sign-gate";
import { color } from "../../theme/tokens";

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

  it("presses a thumb in at the contact point and spreads the blood from its ridges for the length of the hold, with a clip and never a width (amended 2026-11-22)", () => {
    const { button } = setup();
    expect(button.querySelector('[data-slot="thumb-press"]')).toBeNull();
    button.getBoundingClientRect = () => ({ left: 100, right: 260, top: 50, bottom: 170, width: 160, height: 120, x: 100, y: 50, toJSON: () => ({}) });
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1, clientX: 140, clientY: 95 });
    const press = button.querySelector('[data-slot="thumb-press"]') as HTMLElement;
    expect(press).toHaveAttribute("data-phase", "pressing");
    expect(press).toHaveAttribute("aria-hidden", "true");
    // Where the thumb went down, inside the button.
    expect(press.style.insetInlineStart).toBe("40px");
    expect(press.style.insetBlockStart).toBe("45px");
    const blood = press.querySelector('[data-part="press-blood"]') as SVGElement;
    expect(blood.style.transitionDuration).toBe(`${SIGN_HOLD_MS}ms`);
    expect(blood.style.width).toBe("");
    // The drawn print at rest steps back while a thumb is on it.
    expect(button).toHaveAttribute("data-pressed");
  });

  it("sizes the print from the contact the device reports and presses it as deep as the pressure", () => {
    const { button } = setup();
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1, width: 40, height: 50, pressure: 0.8 });
    const press = () => button.querySelector('[data-slot="thumb-press"]') as HTMLElement;
    expect(press().style.getPropertyValue("--press-size")).toBe("65px");
    expect(press().style.getPropertyValue("--press-depth")).toBe("0.8");
    // Pressing harder, or lighter, while it is held changes the print.
    fireEvent.pointerMove(button, { pointerId: 1, width: 40, height: 50, pressure: 0.3 });
    expect(press().style.getPropertyValue("--press-depth")).toBe("0.3");
  });

  it("gives a mouse, which reports no contact or pressure, an average thumb pressed evenly", () => {
    const { button } = setup();
    fireEvent.pointerDown(button, { pointerType: "mouse", button: 0, pointerId: 1, width: 1, height: 1, pressure: 0.5 });
    const press = button.querySelector('[data-slot="thumb-press"]') as HTMLElement;
    expect(press.style.getPropertyValue("--press-size")).toBe(`${THUMB_PRESS_SIZE}px`);
    expect(press.style.getPropertyValue("--press-depth")).toBe("0.5");
  });

  it("lifts the thumb and its print on an early release, and leaves the print, smudged, when the hold signs", async () => {
    const { button, wait } = setup();
    const press = () => button.querySelector('[data-slot="thumb-press"]');
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1 });
    wait(300);
    fireEvent.pointerUp(button, { pointerId: 1 });
    expect(press()).toHaveAttribute("data-phase", "lifted");
    expect(button).not.toHaveAttribute("data-pressed");
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 2 });
    expect(press()).toHaveAttribute("data-phase", "pressing");
    wait(SIGN_HOLD_MS);
    expect(press()).toHaveAttribute("data-phase", "signed");
    expect(press()?.querySelector('[data-part="press-smudge"]')).not.toBeNull();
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

  it("cancels the hold and lifts the thumb when motion becomes reduced mid-hold", () => {
    const { button, onSign, wait, rerender, playThumb } = setup();
    const press = () => button.querySelector('[data-slot="thumb-press"]') as HTMLElement;
    const blood = () => press().querySelector('[data-part="press-blood"]') as SVGElement;
    down(button);
    wait(300);
    expect(blood().style.transitionDuration).toBe(`${SIGN_HOLD_MS}ms`);
    rerender(<SignButton onSign={onSign} pending={false} held={false} hold={false} playThumb={playThumb} now={() => 300} />);
    expect(button).not.toHaveAttribute("data-holding");
    expect(press()).toHaveAttribute("data-phase", "lifted");
    expect(blood().style.transitionDuration).toBe("");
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
describe("SignButton, a release that waited in the queue (R07.8.4)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  /** A pointer event stamped as the browser stamps it, `ago` ms before now on the performance clock. */
  const stamped = (type: "pointerUp" | "pointerDown", target: Element, ago: number, init: object) => {
    const event = createEvent[type](target, init);
    Object.defineProperty(event, "timeStamp", { value: performance.now() - ago });
    fireEvent(target, event);
  };

  it("signs nothing for an early release that the main thread delivered after the deadline", () => {
    const clock = { t: 0 };
    const onSign = vi.fn(async () => true);
    render(<SignButton onSign={onSign} pending={false} held={false} hold playThumb={vi.fn()} now={() => clock.t} />);
    const button = screen.getByRole("button", { name: /^Sign/ });
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1 });
    // The guest let go at 880 ms; the handler runs at 905 ms, 25 ms later, with no timer yet fired.
    clock.t = SIGN_HOLD_MS + 5;
    stamped("pointerUp", button, 25, { pointerId: 1 });
    expect(onSign).not.toHaveBeenCalled();
    expect(button).not.toHaveAttribute("data-holding");
    act(() => void vi.advanceTimersByTime(SIGN_HOLD_MS * 2));
    expect(onSign).not.toHaveBeenCalled();
  });

  it("still signs a release that really came after the deadline, however late it was handled", () => {
    const clock = { t: 0 };
    const onSign = vi.fn(async () => true);
    render(<SignButton onSign={onSign} pending={false} held={false} hold playThumb={vi.fn()} now={() => clock.t} />);
    const button = screen.getByRole("button", { name: /^Sign/ });
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1 });
    clock.t = SIGN_HOLD_MS + 40;
    stamped("pointerUp", button, 10, { pointerId: 1 });
    expect(onSign).toHaveBeenCalledTimes(1);
  });

  it("dates the press by when it happened too, so a press handled late does not look longer than it was", () => {
    const clock = { t: 100 };
    const onSign = vi.fn(async () => true);
    render(<SignButton onSign={onSign} pending={false} held={false} hold playThumb={vi.fn()} now={() => clock.t} />);
    const button = screen.getByRole("button", { name: /^Sign/ });
    // The press began 30 ms before its handler ran (at 100 ms on the injected clock): it began at 70 ms.
    stamped("pointerDown", button, 30, { pointerType: "touch", button: 0, pointerId: 1 });
    clock.t = 70 + SIGN_HOLD_MS - 5;
    fireEvent.pointerUp(button, { pointerId: 1 });
    expect(onSign).not.toHaveBeenCalled();
  });
});

describe("SignButton, a click from a dropped hold (R07.8.8)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  const reduce = (utils: ReturnType<typeof setup>) =>
    utils.rerender(<SignButton onSign={utils.onSign} pending={false} held={false} hold={false} playThumb={utils.playThumb} now={() => 300} />);

  it("signs nothing when reduced motion switches on mid-hold and the guest releases over Sign", () => {
    const utils = setup();
    fireEvent.pointerDown(utils.button, { pointerType: "touch", button: 0, pointerId: 1 });
    utils.wait(300);
    reduce(utils);
    fireEvent.pointerUp(utils.button, { pointerId: 1 });
    fireEvent.click(utils.button, { detail: 1 });
    expect(utils.onSign).not.toHaveBeenCalled();
    utils.wait(SIGN_HOLD_MS * 2);
    expect(utils.onSign).not.toHaveBeenCalled();
  });

  it("signs a fresh press at reduced motion afterwards, even when the dropped hold's click never came", () => {
    const utils = setup();
    fireEvent.pointerDown(utils.button, { pointerType: "touch", button: 0, pointerId: 1 });
    utils.wait(300);
    reduce(utils);
    // The guest slid off: no click came, so the flag is still set until the next press.
    fireEvent.pointerUp(utils.button, { pointerId: 1 });
    expect(utils.onSign).not.toHaveBeenCalled();
    fireEvent.pointerDown(utils.button, { pointerType: "touch", button: 0, pointerId: 2 });
    fireEvent.pointerUp(utils.button, { pointerId: 2 });
    fireEvent.click(utils.button, { detail: 1 });
    expect(utils.onSign).toHaveBeenCalledTimes(1);
  });

  it("signs by key at once after a dropped hold, and the next pointer click after the dropped one signs", async () => {
    const utils = setup();
    fireEvent.pointerDown(utils.button, { pointerType: "touch", button: 0, pointerId: 1 });
    utils.wait(300);
    reduce(utils);
    fireEvent.click(utils.button, { detail: 0 });
    expect(utils.onSign).toHaveBeenCalledTimes(1);
    await act(async () => undefined);
    fireEvent.click(utils.button, { detail: 1 });
    expect(utils.onSign).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(utils.button, { pointerType: "mouse", button: 0, pointerId: 3 });
    fireEvent.click(utils.button, { detail: 1 });
    expect(utils.onSign).toHaveBeenCalledTimes(2);
  });

  it("does not suppress a plain reduced motion tap that was never a hold", () => {
    const utils = setup({ hold: false });
    fireEvent.pointerDown(utils.button, { pointerType: "touch", button: 0, pointerId: 1 });
    fireEvent.pointerUp(utils.button, { pointerId: 1 });
    fireEvent.click(utils.button, { detail: 1 });
    expect(utils.onSign).toHaveBeenCalledTimes(1);
  });
});

describe("the fill's contrast (R07.8.11)", () => {
  type Rgb = [number, number, number];
  const parse = (hex: string): Rgb => {
    const n = Number.parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const luminance = ([r, g, b]: Rgb) => {
    const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const contrast = (a: Rgb, b: Rgb) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };
  const mix = (a: Rgb, b: Rgb, share: number): Rgb => a.map((v, i) => v * (1 - share) + (b[i] as number) * share) as Rgb;
  const parchment = parse(color["--nd-parchment"]);
  const css = readFileSync(join(process.cwd(), "src/features/ledger/sign.css"), "utf8");
  const pressCss = readFileSync(join(process.cwd(), "src/components/blood/thumb-press.css"), "utf8");

  it("draws a thumb pad's ridges at rest, and the pressed thumb is the same thumb: its ink and its blood follow those ridges", () => {
    const { button } = setup();
    const ridges = (part: string) => [...(button.querySelector(`[data-part="${part}"]`) as SVGElement).querySelectorAll("path")].map((p) => p.getAttribute("d"));
    const rest = ridges("sign-thumb");
    // A whorl, its arches and its worn places: many ridges, not a few rings.
    expect(rest.length).toBeGreaterThanOrEqual(12);
    down(button);
    expect(ridges("press-ridges")).toEqual(rest);
    expect(ridges("press-blood")).toEqual(rest);
    // The print sits on the parchment itself (amended 2026-11-22), so no ridge needs an edge of its own.
    expect(button.querySelector("[data-edge]")).toBeNull();
    expect(button.querySelector('[data-part="sign-mark"]')).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps the progress (wet blood) at least 3:1 against the parchment it is drawn on", () => {
    expect(contrast(parse(color["--nd-blood-wet"]), parchment)).toBeGreaterThanOrEqual(3);
    expect(pressCss).toMatch(/\[data-slot="thumb-press"\] \[data-part="press-blood"\] \{[^}]*stroke: var\(--nd-blood-wet\);/);
  });

  it("keeps the bare print at least 3:1 against the parchment at its struck weight, so the control is seen before it is held", () => {
    const tokens = readFileSync(join(process.cwd(), "src/theme/tokens.css"), "utf8");
    const struck = Number(/--nd-opacity-struck:\s*([\d.]+)/.exec(tokens)?.[1]);
    expect(struck).toBeGreaterThan(0);
    const ridge = mix(parchment, parse(color["--nd-ink"]), struck);
    expect(contrast(ridge, parchment)).toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/\[data-part="sign-thumb"\] \{[^}]*opacity: var\(--nd-opacity-struck\);/);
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

  it("leaves the same print, signed, where the drawn one is when signed by key (amended 2026-11-22)", async () => {
    const { button } = setup({ onSign: vi.fn(() => new Promise<unknown>(() => undefined)) });
    button.focus();
    await userEvent.keyboard("{Enter}");
    const press = button.querySelector('[data-slot="thumb-press"]');
    expect(press).toHaveAttribute("data-phase", "signed");
    expect(press?.querySelector('[data-part="press-blood"]')).not.toBeNull();
  });

  it("fades the print from the sheet when the step did not go on, so the guest can sign again", async () => {
    let finish: (value: unknown) => void = () => undefined;
    const { button } = setup({ onSign: vi.fn(() => new Promise<unknown>((resolve) => (finish = resolve))) });
    fireEvent.click(button, { detail: 0 });
    const press = () => button.querySelector('[data-slot="thumb-press"]');
    expect(press()).toHaveAttribute("data-phase", "signed");
    await act(async () => finish(false));
    expect(press()).toHaveAttribute("data-phase", "faded");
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
    expect(screen.getByText("Press your thumb here to sign and go to payment")).toBeInTheDocument();
    await userEvent.click(button);
    expect(onSign).toHaveBeenCalledTimes(1);
  });

  it("leaves the print where the tap went down, signed at once and still", () => {
    const { button } = setup({ hold: false });
    button.getBoundingClientRect = () => ({ left: 0, right: 160, top: 0, bottom: 120, width: 160, height: 120, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1, clientX: 30, clientY: 20 });
    // No hold at reduced motion: nothing presses in until the tap signs.
    expect(button.querySelector('[data-slot="thumb-press"]')).toBeNull();
    fireEvent.pointerUp(button, { pointerId: 1 });
    fireEvent.click(button, { detail: 1 });
    const press = button.querySelector('[data-slot="thumb-press"]') as HTMLElement;
    expect(press).toHaveAttribute("data-phase", "signed");
    expect(press.style.insetInlineStart).toBe("30px");
    expect(press.style.insetBlockStart).toBe("20px");
  });

  it("forgets a tap that was cancelled or released off the button: a later key leaves the print on the drawn one", () => {
    const { button } = setup({ hold: false, onSign: vi.fn(() => new Promise<unknown>(() => undefined)) });
    button.getBoundingClientRect = () => ({ left: 0, right: 160, top: 0, bottom: 120, width: 160, height: 120, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(button, { pointerType: "touch", button: 0, pointerId: 1, clientX: 30, clientY: 20 });
    fireEvent.pointerCancel(button, { pointerId: 1 });
    // A tap released off the button has no click of its own either: the next click is a key's (detail 0).
    fireEvent.pointerDown(button, { pointerType: "mouse", button: 0, pointerId: 2, clientX: 50, clientY: 40 });
    fireEvent.pointerUp(document.body, { pointerId: 2 });
    fireEvent.click(button, { detail: 0 });
    const press = button.querySelector('[data-slot="thumb-press"]') as HTMLElement;
    expect(press).toHaveAttribute("data-phase", "signed");
    // jsdom lays nothing out, so the drawn print's centre is the origin.
    expect(press.style.insetInlineStart).toBe("0px");
    expect(press.style.insetBlockStart).toBe("0px");
  });
});

describe("SignButton's stacking and states (stylesheet)", () => {
  const css = readFileSync(join(process.cwd(), "src/features/ledger/sign.css"), "utf8");

  it("does not bring the drawn print back on hover or focus while a thumb is pressed", () => {
    expect(css).toMatch(/:is\(:hover, :focus-visible\):not\(\[data-disabled\], \[data-pressed\]\) \[data-part="sign-thumb"\] \{\s*opacity: 1;/);
  });

  it("steps the drawn print back under a press only where the press is drawn: not in forced colours, which hide it", () => {
    expect(css).toMatch(/@media \(forced-colors: none\) \{\s*\[data-slot="ledger"\] \[data-slot="button"\]\[data-sign\]\[data-pressed\] \[data-part="sign-thumb"\] \{\s*opacity: 0;/);
  });

  it("keeps the words beside the print above a broad press that reaches past the button", () => {
    expect(css).toMatch(/\[data-slot="ledger"\] \[data-part="sign-text"\] \{[^}]*position: relative;[^}]*z-index: var\(--nd-z-raised\);/);
  });
});

describe("SignButton's words beside the print (amended 2026-11-22)", () => {
  it("says to press and hold the thumb here to sign and go to payment, beside the button and outside it", () => {
    const { button } = setup();
    const prompt = screen.getByText("Press and hold your thumb here to sign and go to payment");
    expect(button.contains(prompt)).toBe(false);
    expect(button.parentElement).toBe(prompt.closest('[data-part="sign-text"]')?.parentElement);
    // The control's description stays the keyboard hint alone, so the prompt does not change what is announced.
    expect(button).toHaveAccessibleDescription("Hold to sign, or press Enter or Space");
  });
});
