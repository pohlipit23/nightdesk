import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lampTo } from "../../components/stay/stay-test-utils";
import LastFreeMinuteDemo, { LAST_FREE_MINUTE_ID } from "./last-free-minute-demo";

const play = vi.hoisted(() => vi.fn());
vi.mock("../../sound/use-sound", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../sound/use-sound")>();
  return { ...actual, useSound: () => ({ ...actual.useSound(), play }) };
});

const NBSP = "\u00a0";
const part = (name: string) => document.querySelector(`[data-slot="fee-clock"] [data-part="${name}"]`)?.textContent;
const press = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(screen.getByRole("button", { name }));
};

beforeEach(async () => {
  play.mockClear();
  await lampTo("witching-hour");
});
afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe("the gallery's last free minute (R9)", () => {
  it("is labelled 'Sample room rate' and scrolls into view on its link", async () => {
    window.history.replaceState(null, "", `/gallery#${LAST_FREE_MINUTE_ID}`);
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<LastFreeMinuteDemo />);
    const section = screen.getByRole("region", { name: "Sample room rate" });
    expect(section).toHaveAttribute("id", "last-free-minute");
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: "start" }));
    expect(within(section).getByRole("button", { name: "At deadline" })).toBeInTheDocument();
  });

  it("does not scroll without its link", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<LastFreeMinuteDemo />);
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(scroll).not.toHaveBeenCalled();
  });

  it("opens at 8 Dec 2026 17:59 UTC with USD 0, one press from the USD 162 stamp", async () => {
    const user = userEvent.setup();
    render(<LastFreeMinuteDemo />);
    expect(part("time")).toBe("8 Dec 2026, 17:59 UTC");
    expect(part("fee")).toBe(`USD${NBSP}0`);
    await press(user, "At deadline");
    expect(part("time")).toBe("8 Dec 2026, 18:00 UTC");
    expect(part("fee")).toBe(`USD${NBSP}162`);
    expect(play).toHaveBeenCalledWith("ledger-stamp");
    expect(document.querySelector('[data-part="ink"]')).toHaveAttribute("data-mode", "stamp");
  });

  it("gives USD 162 the minute before the next deadline and USD 486 at it, and USD 0 on a rewind to the start", async () => {
    const user = userEvent.setup();
    render(<LastFreeMinuteDemo />);
    await press(user, "Next deadline");
    await press(user, "Before deadline");
    expect(part("time")).toBe("9 Dec 2026, 17:59 UTC");
    expect(part("fee")).toBe(`USD${NBSP}162`);
    await press(user, "At deadline");
    expect(part("time")).toBe("9 Dec 2026, 18:00 UTC");
    expect(part("fee")).toBe(`USD${NBSP}486`);
    await press(user, "Previous deadline");
    await press(user, "Before deadline");
    expect(part("time")).toBe("8 Dec 2026, 17:59 UTC");
    expect(part("fee")).toBe(`USD${NBSP}0`);
    expect(document.querySelector('[data-part="ink"]')).toHaveAttribute("data-mode", "lift");
  });

  it("never moves past 10 Dec 2026 15:00 UTC, the end of the terms", async () => {
    const user = userEvent.setup();
    render(<LastFreeMinuteDemo />);
    await press(user, "Next deadline");
    await press(user, "Next deadline");
    expect(screen.getByRole("button", { name: "Next deadline" })).toHaveAttribute("aria-disabled", "true");
    await press(user, "At deadline");
    expect(part("time")).toBe("9 Dec 2026, 18:00 UTC");
    // A drag far past the end settles on the end of the terms.
    const face = document.querySelector<SVGSVGElement>('[data-slot="clock-face"]')!;
    face.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {} });
    const at = (x: number, y: number, type: string) => face.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1 }));
    act(() => {
      at(50, 0, "pointerdown");
    });
    // Ninety quarter turns clockwise: over twenty hours on.
    for (let i = 0; i < 90; i++) {
      const [x, y] = [
        [100, 50],
        [50, 100],
        [0, 50],
        [50, 0],
      ][i % 4] as [number, number];
      act(() => {
        at(x, y, "pointermove");
      });
    }
    act(() => {
      at(50, 0, "pointerup");
    });
    expect(part("time")).toBe("10 Dec 2026, 15:00 UTC");
  });

  it("behaves the same whatever the real clock reads", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (const real of ["2026-01-15T09:00:00Z", "2027-01-29T23:00:00Z"]) {
        vi.setSystemTime(new Date(real));
        const view = render(<LastFreeMinuteDemo />);
        expect(part("time")).toBe("8 Dec 2026, 17:59 UTC");
        expect(part("fee")).toBe(`USD${NBSP}0`);
        view.unmount();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
