import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feeClockCopy as copy } from "../../../shared/last-free-minute/copy";
import { lampTo } from "../../components/stay/stay-test-utils";
import LastFreeMinuteDemo, { LAST_FREE_MINUTE_ID, sampleTakeKey, sampleTaken } from "./last-free-minute-demo";

const play = vi.hoisted(() => vi.fn());
vi.mock("../../sound/use-sound", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../sound/use-sound")>();
  return { ...actual, useSound: () => ({ ...actual.useSound(), play }) };
});

const NBSP = "\u00a0";
const part = (name: string) => document.querySelector(`[data-slot="fee-clock"] [data-part="${name}"]`)?.textContent;
const ink = () => document.querySelector('[data-slot="fee-ledger"] [data-part="ink"]');

beforeEach(async () => {
  play.mockClear();
  await lampTo("witching-hour");
});
afterEach(async () => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  await lampTo("witching-hour");
});

describe("the gallery's last free minute (R9)", () => {
  it("is labelled 'Sample room rate' and scrolls into view on its link", async () => {
    window.history.replaceState(null, "", `/gallery#${LAST_FREE_MINUTE_ID}`);
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<LastFreeMinuteDemo />);
    const section = screen.getByRole("region", { name: "Sample room rate" });
    expect(section).toHaveAttribute("id", "last-free-minute");
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: "start" }));
    expect(within(section).getByRole("button", { name: sampleTakeKey })).toBeInTheDocument();
  });

  it("does not scroll without its link", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    render(<LastFreeMinuteDemo />);
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(scroll).not.toHaveBeenCalled();
  });

  it("stands at 8 Dec 2026 17:59 UTC, the last free minute, with USD 162 from 18:00", () => {
    render(<LastFreeMinuteDemo />);
    expect(screen.getByText(copy.lastFree)).toBeInTheDocument();
    expect(part("time")).toBe("8 Dec 2026, 17:59 UTC");
    expect(screen.getByText(copy.feeFrom("8 Dec 2026, 18:00 UTC"))).toBeInTheDocument();
    expect(part("fee")).toBe(`USD${NBSP}162`);
  });

  it("strikes, stamps and plays one strike on its sample Take this key, and says nothing was booked", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<LastFreeMinuteDemo />);
    expect(ink()).toBeNull();
    await user.click(screen.getByRole("button", { name: sampleTakeKey }));
    expect(ink()).toHaveTextContent(copy.stamp);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith("ledger-stamp");
    expect(screen.getByRole("status")).toHaveTextContent(sampleTaken);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("at Lights On the press says nothing was booked, with no strike or stamp", async () => {
    const user = userEvent.setup();
    await lampTo("lights-on");
    render(<LastFreeMinuteDemo />);
    await user.click(screen.getByRole("button", { name: sampleTakeKey }));
    expect(screen.getByRole("status")).toHaveTextContent(sampleTaken);
    expect(play).not.toHaveBeenCalled();
    expect(ink()).toBeNull();
  });

  it("behaves the same whatever the real clock reads", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (const real of ["2026-01-15T09:00:00Z", "2027-01-29T23:00:00Z"]) {
        vi.setSystemTime(new Date(real));
        const view = render(<LastFreeMinuteDemo />);
        expect(part("time")).toBe("8 Dec 2026, 17:59 UTC");
        expect(part("fee")).toBe(`USD${NBSP}162`);
        view.unmount();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
