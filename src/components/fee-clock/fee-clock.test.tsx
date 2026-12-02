import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feeClockCopy as copy } from "../../../shared/last-free-minute/copy";
import { SAMPLE_NOW_MS, SAMPLE_OFFER } from "../../../shared/last-free-minute/sample";
import { offerTermsCopy } from "../../../shared/offer-terms";
import type { Offer } from "../../../shared/schemas/offer";
import type { AudioContextLike } from "../../sound/audio-types";
import { createSoundEngine } from "../../sound/engine";
import type { SoundEngine } from "../../sound/engine";
import { lampTo, seriousViolations } from "../stay/stay-test-utils";
import FeeClock, { DARKEN_WINDOW_MS } from "./fee-clock";

const sound = vi.hoisted(() => ({ play: vi.fn(), engine: null as SoundEngine | null }));
vi.mock("../../sound/use-sound", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../sound/use-sound")>();
  return {
    ...actual,
    useSound: () => ({
      ...actual.useSound(),
      play: (cue: Parameters<SoundEngine["play"]>[0]) => {
        sound.play(cue);
        sound.engine?.play(cue);
      },
    }),
  };
});

const NBSP = "\u00a0";
const usd = (amount: number) => ({ amount, currency: "USD" });

beforeEach(async () => {
  sound.play.mockClear();
  sound.engine = null;
  await lampTo("witching-hour");
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await lampTo("witching-hour");
});

const time = () => document.querySelector('[data-slot="fee-clock"] [data-part="time"]')?.textContent;
const fee = () => document.querySelector('[data-slot="fee-clock"] [data-part="fee"]')?.textContent;
const live = () => document.querySelector('[data-slot="fee-clock"] [data-part="live"]') as HTMLElement;
const button = (name: string) => screen.getByRole("button", { name });

/** The rates panel of the room door, with the photographs and the reserve bar outside it. */
function inRoomDoor(ui: React.ReactNode) {
  return render(
    <div data-slot="door-panel">
      <section data-area="view" aria-label="Photographs" />
      <section data-slot="room-rates" data-area="offers">
        <section data-slot="offer-terms">{ui}</section>
      </section>
      <div data-area="foot">
        <button type="button">Take this key, reserve this room</button>
      </div>
    </div>,
  );
}

describe("FeeClock", () => {
  it("labels the readout and the controls, and draws the clock and the ledger at Witching Hour only", async () => {
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    expect(screen.getByRole("heading", { level: 3, name: `${copy.heading}${copy.subheading}` })).toBeInTheDocument();
    expect(screen.getByText("Preview time")).toBeInTheDocument();
    expect(screen.getByText("Cancellation fee")).toBeInTheDocument();
    expect(time()).toBe("8 Dec 2026, 17:59 UTC");
    expect(fee()).toBe(`USD${NBSP}0`);
    for (const name of ["Before deadline", "At deadline", "Previous deadline", "Next deadline"]) {
      expect(button(name)).toBeInTheDocument();
    }
    expect(document.querySelector('[data-part="target"]')).toHaveTextContent("Deadline 1 of 2: 8 Dec 2026, 18:00 UTC");
    const face = document.querySelector('[data-slot="clock-face"]');
    const ledger = document.querySelector('[data-slot="fee-ledger"]');
    expect(face).toHaveAttribute("aria-hidden", "true");
    expect(ledger).toHaveAttribute("aria-hidden", "true");
    expect(live()).toHaveAttribute("aria-live", "polite");
    expect(live()).toBeEmptyDOMElement();
    expect(await seriousViolations()).toEqual([]);

    await lampTo("lights-on");
    expect(document.querySelector('[data-slot="clock-face"]')).toBeNull();
    expect(document.querySelector('[data-slot="fee-ledger"]')).toBeNull();
    expect(button("Before deadline")).toBeInTheDocument();
    expect(button("At deadline")).toBeInTheDocument();
    expect(fee()).toBe(`USD${NBSP}0`);
    expect(await seriousViolations()).toEqual([]);
  });

  it("moves to the deadline and the minute before it, with the new fee in the same render and one announcement per settle", async () => {
    const user = userEvent.setup();
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(button("At deadline"));
    expect(time()).toBe("8 Dec 2026, 18:00 UTC");
    expect(fee()).toBe(`USD${NBSP}162`);
    expect(live()).toHaveTextContent(`Preview time 8 Dec 2026, 18:00 UTC. Cancellation fee USD 162`);
    await user.click(button("Next deadline"));
    await user.click(button("Before deadline"));
    expect(time()).toBe("9 Dec 2026, 17:59 UTC");
    expect(fee()).toBe(`USD${NBSP}162`);
    expect(live()).toHaveTextContent(`Preview time 9 Dec 2026, 17:59 UTC. Cancellation fee USD 162`);
    await user.click(button("At deadline"));
    expect(fee()).toBe(`USD${NBSP}486`);
    expect(button("Next deadline")).toHaveAttribute("aria-disabled", "true");
    await user.click(button("Previous deadline"));
    await user.click(button("Before deadline"));
    expect(time()).toBe("8 Dec 2026, 17:59 UTC");
    expect(fee()).toBe(`USD${NBSP}0`);
  });

  it("keeps the preview and the fee when the guest switches the level", async () => {
    const user = userEvent.setup();
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(button("At deadline"));
    await lampTo("lights-on");
    expect(time()).toBe("8 Dec 2026, 18:00 UTC");
    expect(fee()).toBe(`USD${NBSP}162`);
    await lampTo("witching-hour");
    expect(time()).toBe("8 Dec 2026, 18:00 UTC");
    expect(fee()).toBe(`USD${NBSP}162`);
  });

  it("starts again for another key, and for refreshed terms, with no stamp and no strike", async () => {
    const user = userEvent.setup();
    const other: Offer = {
      ...SAMPLE_OFFER,
      id: "nd-offer-2",
      freeCancellationDeadline: "2026-12-09T12:00:00Z",
      cancellations: [
        { from: "2026-11-20T00:00:00Z", to: "2026-12-09T12:00:00Z", fee: usd(0) },
        { from: "2026-12-09T12:00:00Z", to: null, fee: usd(18400) },
      ],
    };
    const { rerender } = render(<FeeClock key={SAMPLE_OFFER.id} offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(button("At deadline"));
    sound.play.mockClear();
    rerender(<FeeClock key={other.id} offer={other} nowMs={SAMPLE_NOW_MS} checkInMs={Date.parse("2026-12-12T00:00:00Z")} />);
    expect(time()).toBe("9 Dec 2026, 11:59 UTC");
    expect(fee()).toBe(`USD${NBSP}0`);
    expect(document.querySelector('[data-part="ink"]')).toBeNull();
    expect(sound.play).not.toHaveBeenCalled();
    // The same key with refreshed terms: a later deadline.
    const refreshed: Offer = {
      ...other,
      freeCancellationDeadline: "2026-12-10T12:00:00Z",
      cancellations: [
        { from: "2026-11-20T00:00:00Z", to: "2026-12-10T12:00:00Z", fee: usd(0) },
        { from: "2026-12-10T12:00:00Z", to: null, fee: usd(18400) },
      ],
    };
    rerender(<FeeClock key={other.id} offer={refreshed} nowMs={SAMPLE_NOW_MS} checkInMs={Date.parse("2026-12-12T00:00:00Z")} />);
    expect(time()).toBe("10 Dec 2026, 11:59 UTC");
    expect(sound.play).not.toHaveBeenCalled();
    // A new object with the same terms changes nothing.
    await user.click(button("At deadline"));
    rerender(<FeeClock key={other.id} offer={{ ...refreshed }} nowMs={SAMPLE_NOW_MS + 5000} checkInMs={Date.parse("2026-12-12T00:00:00Z")} />);
    expect(time()).toBe("10 Dec 2026, 12:00 UTC");
  });

  it("shows a flat fee at now with no deadline, and keeps the deadline buttons focusable with a reason", async () => {
    const user = userEvent.setup();
    const flat: Offer = { ...SAMPLE_OFFER, freeCancellationDeadline: null, cancellations: [{ from: "2026-11-20T00:00:00Z", to: null, fee: usd(2500) }] };
    render(<FeeClock offer={flat} nowMs={SAMPLE_NOW_MS} checkInMs={Date.parse("2026-12-20T00:00:00Z")} />);
    expect(time()).toBe("8 Dec 2026, 17:59 UTC");
    expect(fee()).toBe(`USD${NBSP}25`);
    const before = button("Before deadline");
    expect(before).toHaveAttribute("aria-disabled", "true");
    expect(before).toHaveAccessibleDescription(copy.noDeadline);
    expect(screen.queryByRole("button", { name: "Next deadline" })).toBeNull();
    await user.tab();
    expect(before).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(live()).toBeEmptyDOMElement();
  });

  it("says the fee could not be confirmed, and keeps the existing note, for terms that disagree", () => {
    const contradicted: Offer = {
      ...SAMPLE_OFFER,
      cancellations: [{ from: "2026-12-07T00:00:00Z", to: "2026-12-10T00:00:00Z", fee: usd(900) }],
    };
    render(<FeeClock offer={contradicted} nowMs={Date.parse("2026-12-07T12:00:00Z")} />);
    expect(fee()).toBe(copy.unconfirmed);
    expect(screen.getByText(offerTermsCopy.curseClause.unconfirmed.contradicted)).toBeInTheDocument();
  });

  it("plays one strike for a stamp and none for an ink lift", async () => {
    const user = userEvent.setup();
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(button("At deadline"));
    expect(sound.play).toHaveBeenCalledTimes(1);
    expect(sound.play).toHaveBeenCalledWith("ledger-stamp");
    const ink = document.querySelector('[data-part="ink"]')!;
    expect(ink).toHaveAttribute("data-mode", "stamp");
    expect(ink).toHaveTextContent("USD 162");
    await user.click(button("Before deadline"));
    expect(sound.play).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-part="ink"]')).toHaveAttribute("data-mode", "lift");
  });

  it("plays nothing when the sound is muted", async () => {
    const user = userEvent.setup();
    let made = 0;
    const node = () => ({ connect() {}, disconnect() {} });
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
    const source = () => {
      made += 1;
      return { ...node(), buffer: null, loop: false, type: "sine", frequency: param(), detune: param(), start() {}, stop() {}, onended: null };
    };
    const ctx = {
      currentTime: 0,
      sampleRate: 100,
      state: "running",
      destination: node(),
      createGain: () => ({ ...node(), gain: param() }),
      createOscillator: source,
      createBufferSource: source,
      createBiquadFilter: () => ({ ...node(), type: "lowpass", frequency: param(), Q: param() }),
      createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
      resume: () => Promise.resolve(),
      suspend: () => Promise.resolve(),
    } as unknown as AudioContextLike;
    const engine = createSoundEngine({ createContext: () => ctx, now: () => 0, doc: { hidden: false, addEventListener() {} } });
    engine.unlock();
    engine.setLevel("witching-hour");
    engine.setMuted(true);
    sound.engine = engine;
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const before = made;
    await user.click(button("At deadline"));
    expect(sound.play).toHaveBeenCalledWith("ledger-stamp");
    expect(made).toBe(before);
    // The same press with the sound on does make the strike, so the muted silence is the engine's.
    engine.setMuted(false);
    await user.click(button("Before deadline"));
    await user.click(button("At deadline"));
    expect(made).toBeGreaterThan(before);
  });

  it("makes no request while the clock is wound", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    for (const name of ["At deadline", "Next deadline", "Before deadline", "At deadline", "Previous deadline", "Before deadline"]) {
      await user.click(button(name));
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("darkens and shakes only the rates panel, and lets it rest within a second", async () => {
    vi.useFakeTimers();
    inRoomDoor(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const panel = document.querySelector('[data-slot="room-rates"]')!;
    act(() => button("At deadline").click());
    expect(panel).toHaveAttribute("data-fee-stamp");
    expect(document.querySelector('[data-area="view"]')).not.toHaveAttribute("data-fee-stamp");
    expect(document.querySelector('[data-area="foot"]')).not.toHaveAttribute("data-fee-stamp");
    expect(document.querySelectorAll("[data-fee-stamp]")).toHaveLength(1);
    act(() => vi.advanceTimersByTime(DARKEN_WINDOW_MS));
    expect(DARKEN_WINDOW_MS).toBeLessThanOrEqual(1000);
    expect(panel).not.toHaveAttribute("data-fee-stamp");
  });

  it("darkens the panel at most once for five forward stamps inside one second", () => {
    vi.useFakeTimers();
    inRoomDoor(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const panel = document.querySelector('[data-slot="room-rates"]')!;
    const set = vi.spyOn(panel, "setAttribute");
    for (let i = 0; i < 5; i++) {
      act(() => button("At deadline").click());
      act(() => button("Before deadline").click());
      act(() => vi.advanceTimersByTime(150));
    }
    expect(set.mock.calls.filter(([name]) => name === "data-fee-stamp")).toHaveLength(1);
    expect(document.querySelector('[data-part="ink"]')).toHaveAttribute("data-mode", "lift");
  });

  it("stops the darken and its timer when it unmounts", () => {
    vi.useFakeTimers();
    const view = inRoomDoor(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    act(() => button("At deadline").click());
    const panel = document.querySelector('[data-slot="room-rates"]')!;
    expect(panel).toHaveAttribute("data-fee-stamp");
    view.unmount();
    expect(panel).not.toHaveAttribute("data-fee-stamp");
    panel.setAttribute("data-probe", "");
    act(() => vi.advanceTimersByTime(DARKEN_WINDOW_MS));
    expect(panel).toHaveAttribute("data-probe");
  });

  it("draws the stamped fee in ink and brass, never a blood token", () => {
    const css = readFileSync(resolve(process.cwd(), "src/components/fee-clock/fee-clock.css"), "utf8");
    expect(css).not.toMatch(/--nd-blood/);
    for (const file of ["fee-clock.tsx", "ledger.tsx", "clock-face.tsx"]) {
      expect(readFileSync(resolve(process.cwd(), "src/components/fee-clock", file), "utf8")).not.toMatch(/--nd-blood|blood-/);
    }
  });

  it("works by keyboard alone, with every control in the tab order", async () => {
    const user = userEvent.setup();
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const order = ["Before deadline", "At deadline", "Previous deadline", "Next deadline"];
    for (const name of order) {
      await user.tab();
      expect(button(name)).toHaveFocus();
    }
    await user.keyboard("{Enter}");
    expect(document.querySelector('[data-part="target"]')).toHaveTextContent("Deadline 2 of 2: 9 Dec 2026, 18:00 UTC");
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(button("At deadline")).toHaveFocus();
    await user.keyboard(" ");
    expect(fee()).toBe(`USD${NBSP}486`);
    // Disabled controls stay focusable and say so, with no hand-rolled roles.
    expect(button("Previous deadline")).not.toHaveAttribute("aria-disabled");
    expect(button("Next deadline")).toHaveAttribute("aria-disabled", "true");
    expect(button("Next deadline")).toHaveAccessibleDescription(copy.lastDeadline);
    const root = document.querySelector('[data-slot="fee-clock"]')!;
    expect(within(root as HTMLElement).queryAllByRole("slider")).toHaveLength(0);
  });

  it("runs no effect, strike or darken at Lights On", async () => {
    const user = userEvent.setup();
    await lampTo("lights-on");
    inRoomDoor(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(button("At deadline"));
    expect(fee()).toBe(`USD${NBSP}162`);
    expect(sound.play).not.toHaveBeenCalled();
    expect(document.querySelector("[data-fee-stamp]")).toBeNull();
    expect(document.querySelector('[data-part="ink"]')).toBeNull();
    expect(document.querySelector('[data-slot="clock-face"]')).toBeNull();
  });

  it("settles a dragged minute hand on the nearest snap point", () => {
    render(<FeeClock offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const face = document.querySelector<SVGSVGElement>('[data-slot="clock-face"]')!;
    face.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {} });
    // From twelve o'clock to three o'clock: a quarter turn, fifteen minutes on; the nearest stop is 18:00.
    act(() => {
      face.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 50, clientY: 0, pointerId: 1 }));
    });
    act(() => {
      face.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 100, clientY: 50, pointerId: 1 }));
    });
    act(() => {
      face.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 100, clientY: 50, pointerId: 1 }));
    });
    expect(time()).toBe("8 Dec 2026, 18:00 UTC");
    expect(fee()).toBe(`USD${NBSP}162`);
    expect(sound.play).toHaveBeenCalledWith("ledger-stamp");
  });
});
