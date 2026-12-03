import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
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
import type { FeeClockProps } from "./fee-clock";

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
const TAKE = "Take this key, reserve this room";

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

const q = (part: string) => document.querySelector(`[data-slot="fee-clock"] [data-part="${part}"]`);
const time = () => q("time")?.textContent;
const fee = () => q("fee")?.textContent;
const ink = () => document.querySelector('[data-slot="fee-ledger"] [data-part="ink"]');
const minuteHand = () => document.querySelector<SVGGElement>('[data-slot="clock-face"] [data-part="minute-hand"]')?.style.rotate;

/** The room door's panel: photographs, keys, the terms with the clock, and the reserve bar whose press accepts. */
function Door(props: Omit<FeeClockProps, "accepted">) {
  const [accepted, setAccepted] = useState(0);
  return (
    <div data-slot="door-panel">
      <section data-area="view" aria-label="Photographs" />
      <section data-slot="room-rates" data-area="offers" />
      <section data-area="terms" data-slot="offer-terms">
        <FeeClock {...props} accepted={accepted} />
      </section>
      <div data-area="foot">
        <button type="button" onClick={() => setAccepted((n) => n + 1)}>
          {TAKE}
        </button>
      </div>
    </div>
  );
}
const take = () => screen.getByRole("button", { name: TAKE });

describe("FeeClock", () => {
  it("names the last free minute and the fee after it, with no controls, and draws the clock and ledger at Witching Hour only", async () => {
    render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    expect(screen.getByRole("heading", { level: 3, name: `${copy.heading}${copy.subheading}` })).toBeInTheDocument();
    expect(screen.getByText(copy.lastFree)).toBeInTheDocument();
    expect(time()).toBe("8 Dec 2026, 17:59 UTC");
    expect(screen.getByText(copy.feeFrom("8 Dec 2026, 18:00 UTC"))).toBeInTheDocument();
    expect(fee()).toBe(`USD${NBSP}162`);
    const root = document.querySelector<HTMLElement>('[data-slot="fee-clock"]')!;
    expect(root.querySelectorAll("button, input, [role=slider], [tabindex]")).toHaveLength(0);
    expect(document.querySelector('[data-slot="clock-face"]')).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector('[data-slot="fee-ledger"]')).toHaveAttribute("aria-hidden", "true");
    expect(ink()).toBeNull();
    expect(minuteHand()).toBe("354deg");
    expect(await seriousViolations()).toEqual([]);

    await lampTo("lights-on");
    expect(document.querySelector('[data-slot="clock-face"]')).toBeNull();
    expect(document.querySelector('[data-slot="fee-ledger"]')).toBeNull();
    expect(time()).toBe("8 Dec 2026, 17:59 UTC");
    expect(fee()).toBe(`USD${NBSP}162`);
    expect(await seriousViolations()).toEqual([]);
  });

  it("strikes the change, stamps Accepted and plays one strike when the key is taken", async () => {
    const user = userEvent.setup();
    render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(take());
    expect(minuteHand()).toBe("360deg");
    expect(ink()).toHaveAttribute("data-mode", "stamp");
    expect(ink()).toHaveTextContent(copy.stamp);
    expect(sound.play).toHaveBeenCalledTimes(1);
    expect(sound.play).toHaveBeenCalledWith("ledger-stamp");
    // The terms in type do not move: the press accepts them, it does not change them.
    expect(time()).toBe("8 Dec 2026, 17:59 UTC");
    expect(fee()).toBe(`USD${NBSP}162`);
  });

  it("never strikes on first show, for another key, or for refreshed terms", () => {
    const other: Offer = {
      ...SAMPLE_OFFER,
      id: "nd-offer-2",
      freeCancellationDeadline: "2026-12-09T12:00:00Z",
      cancellations: [
        { from: "2026-11-20T00:00:00Z", to: "2026-12-09T12:00:00Z", fee: usd(0) },
        { from: "2026-12-09T12:00:00Z", to: null, fee: usd(18400) },
      ],
    };
    const checkInMs = Date.parse("2026-12-12T00:00:00Z");
    // Mounted after earlier presses: the count it starts with is not a press.
    const { rerender } = render(<FeeClock key={SAMPLE_OFFER.id} offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} accepted={3} />);
    expect(ink()).toBeNull();
    rerender(<FeeClock key={other.id} offer={other} nowMs={SAMPLE_NOW_MS} checkInMs={checkInMs} accepted={3} />);
    expect(time()).toBe("9 Dec 2026, 11:59 UTC");
    expect(fee()).toBe(`USD${NBSP}184`);
    expect(ink()).toBeNull();
    rerender(<FeeClock key={other.id} offer={other} nowMs={SAMPLE_NOW_MS} checkInMs={checkInMs} accepted={4} />);
    expect(ink()).not.toBeNull();
    const refreshed: Offer = {
      ...other,
      freeCancellationDeadline: "2026-12-10T12:00:00Z",
      cancellations: [
        { from: "2026-11-20T00:00:00Z", to: "2026-12-10T12:00:00Z", fee: usd(0) },
        { from: "2026-12-10T12:00:00Z", to: null, fee: usd(18400) },
      ],
    };
    sound.play.mockClear();
    rerender(<FeeClock key={other.id} offer={refreshed} nowMs={SAMPLE_NOW_MS} checkInMs={checkInMs} accepted={4} />);
    expect(time()).toBe("10 Dec 2026, 11:59 UTC");
    expect(ink()).toBeNull();
    expect(sound.play).not.toHaveBeenCalled();
  });

  it("says the fee does not change for a flat fee, and still stamps on a press", async () => {
    const user = userEvent.setup();
    const flat: Offer = { ...SAMPLE_OFFER, freeCancellationDeadline: null, cancellations: [{ from: "2026-11-20T00:00:00Z", to: null, fee: usd(2500) }] };
    render(<Door offer={flat} nowMs={SAMPLE_NOW_MS} checkInMs={Date.parse("2026-12-20T00:00:00Z")} />);
    expect(time()).toBeUndefined();
    expect(screen.getByText(copy.feeNow)).toBeInTheDocument();
    expect(fee()).toBe(`USD${NBSP}25`);
    expect(screen.getByText(copy.noChange)).toBeInTheDocument();
    await user.click(take());
    expect(ink()).not.toBeNull();
  });

  it("names the last minute plainly when cancelling in it already costs something", () => {
    const rising: Offer = {
      ...SAMPLE_OFFER,
      freeCancellationDeadline: null,
      cancellations: [
        { from: "2026-11-20T00:00:00Z", to: "2026-12-09T18:00:00Z", fee: usd(5000) },
        { from: "2026-12-09T18:00:00Z", to: "2026-12-10T15:00:00Z", fee: usd(48600) },
      ],
    };
    render(<FeeClock offer={rising} nowMs={SAMPLE_NOW_MS} />);
    expect(screen.getByText(copy.lastAtFee)).toBeInTheDocument();
    expect(time()).toBe("9 Dec 2026, 17:59 UTC");
    expect(fee()).toBe(`USD${NBSP}486`);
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
    render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const before = made;
    await user.click(take());
    expect(sound.play).toHaveBeenCalledWith("ledger-stamp");
    expect(made).toBe(before);
    // The same press with the sound on does make the strike, so the muted silence is the engine's.
    engine.setMuted(false);
    await user.click(take());
    expect(made).toBeGreaterThan(before);
  });

  it("makes no request of its own", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(take());
    await user.click(take());
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("darkens and shakes only the terms panel, and lets it rest within a second", () => {
    vi.useFakeTimers();
    render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const panel = document.querySelector('[data-slot="offer-terms"]')!;
    act(() => take().click());
    expect(panel).toHaveAttribute("data-fee-stamp");
    for (const other of ['[data-area="view"]', '[data-slot="room-rates"]', '[data-area="foot"]']) {
      expect(document.querySelector(other)).not.toHaveAttribute("data-fee-stamp");
    }
    expect(document.querySelectorAll("[data-fee-stamp]")).toHaveLength(1);
    act(() => vi.advanceTimersByTime(DARKEN_WINDOW_MS));
    expect(DARKEN_WINDOW_MS).toBeLessThanOrEqual(1000);
    expect(panel).not.toHaveAttribute("data-fee-stamp");
  });

  it("darkens the panel at most once for five presses inside one second", () => {
    vi.useFakeTimers();
    render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    const panel = document.querySelector('[data-slot="offer-terms"]')!;
    const set = vi.spyOn(panel, "setAttribute");
    for (let i = 0; i < 5; i++) {
      act(() => take().click());
      act(() => vi.advanceTimersByTime(150));
    }
    expect(set.mock.calls.filter(([name]) => name === "data-fee-stamp")).toHaveLength(1);
  });

  it("stops the darken and its timer when it unmounts", () => {
    vi.useFakeTimers();
    const view = render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    act(() => take().click());
    const panel = document.querySelector('[data-slot="offer-terms"]')!;
    expect(panel).toHaveAttribute("data-fee-stamp");
    view.unmount();
    expect(panel).not.toHaveAttribute("data-fee-stamp");
    panel.setAttribute("data-probe", "");
    act(() => vi.advanceTimersByTime(DARKEN_WINDOW_MS));
    expect(panel).toHaveAttribute("data-probe");
  });

  it("draws the stamp in ink and brass, never a blood token", () => {
    const css = readFileSync(resolve(process.cwd(), "src/components/fee-clock/fee-clock.css"), "utf8");
    expect(css).not.toMatch(/--nd-blood/);
    for (const file of ["fee-clock.tsx", "ledger.tsx", "clock-face.tsx"]) {
      expect(readFileSync(resolve(process.cwd(), "src/components/fee-clock", file), "utf8")).not.toMatch(/--nd-blood|blood-/);
    }
  });

  it("runs no strike, stamp or darken at Lights On", async () => {
    const user = userEvent.setup();
    await lampTo("lights-on");
    render(<Door offer={SAMPLE_OFFER} nowMs={SAMPLE_NOW_MS} />);
    await user.click(take());
    expect(sound.play).not.toHaveBeenCalled();
    expect(document.querySelector("[data-fee-stamp]")).toBeNull();
    expect(ink()).toBeNull();
    expect(document.querySelector('[data-slot="clock-face"]')).toBeNull();
  });
});
