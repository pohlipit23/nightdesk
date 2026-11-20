import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiError } from "../../../shared/errors";
import type { SearchState } from "../../lib/handoff/search-url";
import { BrassPlate, searchSummary } from "./brass-plate";
import { initialRun } from "./search-run";
import { SearchNotices } from "./search-notices";
import type { SearchNoticesProps } from "./search-notices";
import { SearchProgress } from "./search-progress";
import type { SearchRun } from "./types";
import { useLiveRegion } from "./use-live-region";

const STATE: SearchState = {
  location: { id: "nd-place-brindle", type: "place_id", name: "Brindle Bay" },
  checkIn: "2026-12-10",
  checkOut: "2026-12-13",
  rooms: [{ adults: 2, children: [] }],
};

const err = (code: ApiError["code"], retryAfter?: number): ApiError => ({
  code,
  message: "m",
  correlationId: "c",
  ...(retryAfter === undefined ? {} : { retryAfter }),
});

const run = (over: Partial<SearchRun>): SearchRun => ({ ...initialRun(), status: "searching", startedAt: 1, ...over });

function notices(over: Partial<SearchNoticesProps>) {
  const props: SearchNoticesProps = {
    run: run({}),
    restored: "no",
    filtered: false,
    onKnockAgain: vi.fn(async () => ({ kind: "results" as const })),
    onAutoRetry: vi.fn(async () => ({ kind: "results" as const })),
    onChangeDates: vi.fn(),
    onClearFilters: vi.fn(),
    ...over,
  };
  return { ...render(<SearchNotices {...props} />), props };
}

afterEach(() => vi.useRealTimers());

describe("SearchNotices", () => {
  it("renders nothing while a search runs normally", () => {
    const { container } = notices({});
    expect(container).toBeEmptyDOMElement();
  });

  it("empty: Nobody answers with Change dates; Clear filters only with filters", async () => {
    const user = userEvent.setup();
    const { props, rerender } = notices({ run: run({ status: "empty", progress: 1 }) });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Nobody answers");
    expect(screen.getByText("No hotels found for these dates.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Change dates" }));
    expect(props.onChangeDates).toHaveBeenCalled();
    rerender(<SearchNotices {...props} filtered />);
    expect(screen.getByText("No hotels match these dates and filters.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(props.onClearFilters).toHaveBeenCalled();
  });

  it.each([
    ["partner_unavailable", "The switchboard is silent", "The booking system is not reachable."],
    ["partner_contract", "The switchboard is silent", "The booking system is not reachable."],
    ["internal", "The switchboard is silent", "The booking system is not reachable."],
    ["partner_timeout", "The line went quiet", "The search took too long."],
  ] as const)("error %s: costume and plain line with Knock again (Search again)", async (code, costume, plain) => {
    const user = userEvent.setup();
    const { props } = notices({ run: run({ status: "error", error: err(code) }) });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(costume);
    expect(screen.getByText(plain)).toBeInTheDocument();
    const again = screen.getByRole("button", { name: /search again/i });
    expect(again).toHaveTextContent("Knock again");
    expect(again).toHaveAccessibleName("Knock again, search again");
    await user.click(again);
    expect(props.onKnockAgain).toHaveBeenCalledTimes(1);
  });

  it("timed out and stopped have their own notices with Knock again", () => {
    const { rerender, props } = notices({ run: run({ status: "timed_out" }) });
    expect(screen.getByText("The line went quiet")).toBeInTheDocument();
    rerender(<SearchNotices {...props} run={run({ status: "stopped" })} />);
    expect(screen.getByText("The rest of the hall is dark")).toBeInTheDocument();
    expect(screen.getByText("The search stopped when you opened a door.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /search again/i })).toBeInTheDocument();
  });

  it("rate limited with a whole retryAfter: counts down once a second and retries automatically exactly once", () => {
    vi.useFakeTimers();
    let t = 0;
    const now = () => t;
    const { props } = notices({ run: run({ status: "error", error: err("rate_limited", 3) }), now });
    expect(screen.getByText("The spirits are restless")).toBeInTheDocument();
    expect(screen.getByText("Too many searches right now - try again in 3 seconds.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /search again/i })).toBeNull();
    t = 1000;
    act(() => vi.advanceTimersByTime(250));
    expect(screen.getByText("Too many searches right now - try again in 2 seconds.")).toBeInTheDocument();
    t = 3000;
    act(() => vi.advanceTimersByTime(250));
    expect(props.onAutoRetry).toHaveBeenCalledTimes(1);
    t = 9000;
    act(() => vi.advanceTimersByTime(2000));
    expect(props.onAutoRetry).toHaveBeenCalledTimes(1);
  });

  it("rate limited after the automatic retry, or without a usable retryAfter: Knock again and no countdown", () => {
    const { rerender, props } = notices({ run: run({ status: "error", error: err("rate_limited", 3), autoRetried: true }) });
    expect(screen.getByText("Too many searches right now.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /search again/i })).toBeInTheDocument();
    for (const retryAfter of [undefined, 0, 2.5]) {
      rerender(<SearchNotices {...props} run={run({ status: "error", error: err("rate_limited", retryAfter) })} />);
      expect(screen.getByText("Too many searches right now.")).toBeInTheDocument();
      expect(screen.queryByText(/try again in/)).toBeNull();
    }
    expect(props.onAutoRetry).not.toHaveBeenCalled();
  });

  it("session errors show the app shell's state", () => {
    notices({ run: run({ status: "error", error: err("session_rejected") }) });
    expect(screen.getByRole("heading", { name: "The night clerk needs to see your face" })).toBeInTheDocument();
  });

  it("names each ignored filter in plain words, and the expired restore says it is searching again", () => {
    notices({ run: run({ status: "complete", ignoredFilters: ["priceMax", "stars"] }) });
    expect(screen.getByText("The booking system ignored these filters: Maximum total price, Stars.")).toBeInTheDocument();
    notices({ run: run({}), restored: "expired" });
    expect(screen.getByText("The night has moved on")).toBeInTheDocument();
    expect(screen.getByText("These prices have expired. Searching again.")).toBeInTheDocument();
  });
});

describe("BrassPlate", () => {
  it("is a Button named Change search and filters, described by the summary and the count", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<BrassPlate state={{ ...STATE, rooms: [{ adults: 2, children: [4] }, { adults: 1, children: [] }] }} count="8 hotels found" onOpen={onOpen} />);
    const plate = screen.getByRole("button", { name: "Change search and filters" });
    expect(plate).toHaveAccessibleDescription("Brindle Bay, 10 Dec to 13 Dec, 3 adults, 1 child, 2 rooms 8 hotels found.");
    expect(plate).toHaveTextContent("Change search and filters");
    await user.click(plate);
    expect(onOpen).toHaveBeenCalled();
  });

  it("summarises one room without children", () => {
    expect(searchSummary(STATE)).toBe("Brindle Bay, 10 Dec to 13 Dec, 2 adults, 1 room");
  });
});

describe("SearchProgress", () => {
  it("is one progressbar named Search progress with the rounded value, visible as a bar", () => {
    render(<SearchProgress progress={0.426} visual="bar" />);
    const bars = screen.getAllByRole("progressbar");
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveAccessibleName("Search progress");
    expect(bars[0]).toHaveAttribute("aria-valuenow", "43");
    expect(bars[0]).toHaveAttribute("aria-valuemin", "0");
    expect(bars[0]).toHaveAttribute("aria-valuemax", "100");
  });

  it("is the same element, visually hidden, for the lamps", () => {
    const { container } = render(<SearchProgress progress={1} visual="lamps" />);
    expect(screen.getByRole("progressbar", { name: "Search progress" })).toHaveAttribute("aria-valuenow", "100");
    expect(container.firstElementChild).toHaveClass("sr-only");
  });
});

describe("useLiveRegion", () => {
  it("sets the text, and clears it for a moment before repeating the same text", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useLiveRegion(60));
    act(() => result.current.announce("Searching for hotels"));
    expect(result.current.message).toBe("Searching for hotels");
    act(() => result.current.announce("Searching for hotels"));
    expect(result.current.message).toBe("");
    act(() => vi.advanceTimersByTime(60));
    expect(result.current.message).toBe("Searching for hotels");
    act(() => result.current.announce("8 hotels found"));
    expect(result.current.message).toBe("8 hotels found");
  });
});

describe("costume Button names", () => {
  it("begin with the costume word and end with the plain meaning", async () => {
    const { costumeName } = await import("./search-notices");
    expect(costumeName("Knock again", "Search again")).toBe("Knock again, search again");
  });
});
