import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StayView } from "../../../shared/schemas/stay";
import { createClock, createFakeTimers } from "../../../shared/testing/helpers";
import { SAMPLE_STAY_ID, sampleStayView } from "../../../shared/testing/stay-view";
import { ApiClientError } from "../api/client";
import { HOLD_CHECK_MS, POLL_MS, POLL_SLOW_AFTER_MS, POLL_SLOW_MS, RECONCILE_MS, useStay, type UseStayDeps } from "./use-stay";

const T0 = Date.UTC(2026, 10, 20, 12);
const IN_30_MIN = new Date(T0 + 30 * 60_000).toISOString();

function apiError(status: number, code: string, retryAfter?: number): ApiClientError {
  return new ApiClientError({ code: code as never, message: "m", correlationId: "c", ...(retryAfter === undefined ? {} : { retryAfter }) }, status);
}

function setup(responses: Array<StayView | Error>, id = SAMPLE_STAY_ID) {
  const clock = createClock(T0);
  const timers = createFakeTimers(clock);
  const queue = [...responses];
  const getStay = vi.fn(async (...args: [string, AbortSignal?]) => {
    void args;
    const next = queue.shift();
    if (next === undefined) throw new Error("unexpected getStay");
    if (next instanceof Error) throw next;
    return next;
  });
  const deps: UseStayDeps = { now: clock.now, getStay, timers };
  const hook = renderHook(({ stayId }) => useStay(stayId, deps), { initialProps: { stayId: id } });
  return { clock, timers, getStay, hook, queue };
}

afterEach(() => vi.restoreAllMocks());

describe("useStay", () => {
  it("starts loading, then routes by state", async () => {
    const { hook, getStay } = setup([sampleStayView({ state: "travelers_saved", expiresAt: IN_30_MIN })]);
    expect(hook.result.current.status).toBe("loading");
    expect(hook.result.current.view).toBeNull();
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    expect(hook.result.current.view?.state).toBe("travelers_saved");
    expect(getStay).toHaveBeenCalledWith(SAMPLE_STAY_ID, expect.any(AbortSignal));
  });

  it.each([
    ["ready_for_payment", "payment"],
    ["price_changed", "price"],
    ["expired", "lapse"],
    ["failed", "lapse"],
  ] as const)("routes %s to %s", async (state, route) => {
    const { hook } = setup([sampleStayView({ state, expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe(route));
  });

  it("treats a 404 as not_found", async () => {
    const { hook } = setup([apiError(404, "not_found")]);
    await waitFor(() => expect(hook.result.current.status).toBe("not_found"));
    expect(hook.result.current.view).toBeNull();
  });

  it("reports other failures with their kind, and refresh recovers", async () => {
    const { hook } = setup([apiError(429, "rate_limited", 8), sampleStayView({ expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("error"));
    expect(hook.result.current.error).toEqual({ kind: "rate_limited", retryAfter: 8 });
    await act(() => hook.result.current.refresh());
    expect(hook.result.current.status).toBe("ledger");
    expect(hook.result.current.error).toBeNull();
  });

  it("lapses at expiresAt on the injected clock and re-reads the stay", async () => {
    const { hook, timers, getStay } = setup([
      sampleStayView({ state: "ready_for_payment", expiresAt: IN_30_MIN }),
      sampleStayView({ state: "expired", expiresAt: IN_30_MIN }),
    ]);
    await waitFor(() => expect(hook.result.current.status).toBe("payment"));
    act(() => timers.advance(30 * 60_000 - 1));
    expect(hook.result.current.status).toBe("payment");
    act(() => timers.advance(1));
    expect(hook.result.current.status).toBe("lapse");
    await waitFor(() => expect(hook.result.current.view?.state).toBe("expired"));
    expect(hook.result.current.status).toBe("lapse");
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(timers.pending()).toBe(0);
  });

  it("stays lapsed when the server has not caught up, asks once more, and does not poll", async () => {
    const { hook, timers, getStay } = setup([
      sampleStayView({ expiresAt: IN_30_MIN }),
      sampleStayView({ expiresAt: IN_30_MIN }),
      sampleStayView({ expiresAt: IN_30_MIN }),
    ]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    act(() => timers.advance(30 * 60_000));
    await act(async () => {});
    expect(hook.result.current.status).toBe("lapse");
    expect(getStay).toHaveBeenCalledTimes(2);
    act(() => timers.advance(RECONCILE_MS));
    await act(async () => {});
    expect(getStay).toHaveBeenCalledTimes(3);
    expect(hook.result.current.status).toBe("lapse");
    expect(timers.pending()).toBe(0);
  });

  it("reconciles a stay that is already overdue on first load", async () => {
    const past = new Date(T0 - 1).toISOString();
    const { hook, timers, getStay } = setup([sampleStayView({ expiresAt: past }), sampleStayView({ state: "expired", expiresAt: past })]);
    await waitFor(() => expect(hook.result.current.status).toBe("lapse"));
    act(() => timers.advance(RECONCILE_MS));
    await waitFor(() => expect(hook.result.current.view?.state).toBe("expired"));
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(timers.pending()).toBe(0);
  });

  it("notices a wall clock that jumps forward within a minute", async () => {
    const { hook, timers, clock } = setup([sampleStayView({ expiresAt: IN_30_MIN }), sampleStayView({ state: "expired", expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    clock.advance(40 * 60_000);
    act(() => timers.advance(HOLD_CHECK_MS));
    expect(hook.result.current.status).toBe("lapse");
  });

  it("keeps a retryAfter above two minutes for the countdown", async () => {
    const { hook } = setup([apiError(429, "rate_limited", 300)]);
    await waitFor(() => expect(hook.result.current.status).toBe("error"));
    expect(hook.result.current.error).toEqual({ kind: "rate_limited", retryAfter: 300 });
  });

  it("never shows an earlier visit's snapshot when coming back to a stay", async () => {
    const other = "ffffffff-2222-4333-8444-555555555555";
    const { hook, getStay } = setup([sampleStayView({ state: "ready_for_payment", expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("payment"));
    getStay.mockImplementation(() => new Promise<StayView>(() => {}));
    hook.rerender({ stayId: other });
    hook.rerender({ stayId: SAMPLE_STAY_ID });
    expect(hook.result.current.status).toBe("loading");
    expect(hook.result.current.view).toBeNull();
  });

  it("a captured refresh for the previous stay does not stall the current one", async () => {
    const other = "ffffffff-2222-4333-8444-555555555555";
    const { hook, getStay } = setup([sampleStayView({ expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    const refreshFirst = hook.result.current.refresh;
    let release: (v: StayView) => void = () => {};
    getStay.mockImplementationOnce(() => new Promise<StayView>((resolve) => (release = resolve)));
    hook.rerender({ stayId: other });
    await act(() => refreshFirst());
    await act(async () => {
      release(sampleStayView({ stayId: other, state: "contact_saved", expiresAt: IN_30_MIN }));
    });
    expect(hook.result.current.status).toBe("ledger");
    expect(hook.result.current.view?.stayId).toBe(other);
    expect(getStay).toHaveBeenCalledTimes(2);
  });

  it("keeps the lapse when the re-read at expiry fails", async () => {
    const { hook, timers } = setup([sampleStayView({ expiresAt: IN_30_MIN }), apiError(502, "partner_unavailable")]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    act(() => timers.advance(30 * 60_000));
    await act(async () => {});
    expect(hook.result.current.status).toBe("lapse");
    expect(hook.result.current.view).not.toBeNull();
  });

  it("still lapses on time after an earlier read failed", async () => {
    const { hook, timers } = setup([sampleStayView({ expiresAt: IN_30_MIN }), apiError(502, "partner_unavailable"), sampleStayView({ state: "expired", expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    await act(() => hook.result.current.refresh());
    expect(hook.result.current.status).toBe("error");
    act(() => timers.advance(30 * 60_000));
    expect(hook.result.current.status).toBe("lapse");
    await waitFor(() => expect(hook.result.current.view?.state).toBe("expired"));
  });

  it("re-reads the stay when a mutation result arrives after the hold ran out", async () => {
    const { hook, clock, getStay } = setup([sampleStayView({ expiresAt: IN_30_MIN }), sampleStayView({ state: "expired", expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    clock.advance(31 * 60_000);
    act(() => hook.result.current.apply(sampleStayView({ state: "travelers_saved", expiresAt: IN_30_MIN })));
    expect(hook.result.current.status).toBe("lapse");
    await waitFor(() => expect(hook.result.current.view?.state).toBe("expired"));
    expect(getStay).toHaveBeenCalledTimes(2);
  });

  it("reports a getStay that throws synchronously as an error", async () => {
    const clock = createClock(T0);
    const hook = renderHook(() =>
      useStay(SAMPLE_STAY_ID, {
        now: clock.now,
        timers: createFakeTimers(clock),
        getStay: () => {
          throw apiError(500, "internal");
        },
      }),
    );
    await waitFor(() => expect(hook.result.current.status).toBe("error"));
    await expect(hook.result.current.refresh()).resolves.toBeUndefined();
  });

  it("a late mutation result for the previous stay does not disturb the current one", async () => {
    const other = "ffffffff-2222-4333-8444-555555555555";
    const { hook, getStay } = setup([sampleStayView({ expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    const applyFirst = hook.result.current.apply;
    let release: (v: StayView) => void = () => {};
    getStay.mockImplementationOnce(() => new Promise<StayView>((resolve) => (release = resolve)));
    hook.rerender({ stayId: other });
    act(() => applyFirst(sampleStayView({ state: "ready_for_payment", expiresAt: IN_30_MIN })));
    await act(async () => {
      release(sampleStayView({ stayId: other, state: "contact_saved", expiresAt: IN_30_MIN }));
    });
    expect(hook.result.current.status).toBe("ledger");
    expect(hook.result.current.view?.stayId).toBe(other);
  });

  it("is lapsed at once when the hold already passed on load", async () => {
    const { hook, timers } = setup([sampleStayView({ expiresAt: new Date(T0 - 1).toISOString() })]);
    await waitFor(() => expect(hook.result.current.status).toBe("lapse"));
    // Only the one reconciling read is pending, no lapse timer.
    expect(timers.pending()).toBe(1);
  });

  it("sets no lapse timer for terminal states", async () => {
    const { hook, timers } = setup([sampleStayView({ state: "failed", failure: "room_unavailable", expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("lapse"));
    expect(timers.pending()).toBe(0);
  });

  it("apply takes a mutation result and wins over a read still in flight", async () => {
    const { hook, getStay } = setup([sampleStayView({ expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    let release: (v: StayView) => void = () => {};
    getStay.mockImplementationOnce(() => new Promise<StayView>((resolve) => (release = resolve)));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = hook.result.current.refresh();
    });
    act(() => hook.result.current.apply(sampleStayView({ state: "ready_for_payment", expiresAt: IN_30_MIN })));
    expect(hook.result.current.status).toBe("payment");
    await act(async () => {
      release(sampleStayView({ state: "held", expiresAt: IN_30_MIN }));
      await pending;
    });
    expect(hook.result.current.status).toBe("payment");
  });

  it("ignores a view for another stay", async () => {
    const { hook } = setup([sampleStayView({ expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    act(() => hook.result.current.apply(sampleStayView({ stayId: "ffffffff-2222-4333-8444-555555555555", state: "expired" })));
    expect(hook.result.current.status).toBe("ledger");
  });

  it("aborts the old read and loads the new stay when the id changes", async () => {
    const other = "ffffffff-2222-4333-8444-555555555555";
    const { hook, getStay, queue } = setup([sampleStayView({ expiresAt: IN_30_MIN })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    queue.push(sampleStayView({ stayId: other, state: "ready_for_payment", expiresAt: IN_30_MIN }));
    hook.rerender({ stayId: other });
    expect(hook.result.current.status).toBe("loading");
    await waitFor(() => expect(hook.result.current.status).toBe("payment"));
    const firstSignal = getStay.mock.calls[0]?.[1];
    expect(firstSignal?.aborted).toBe(true);
  });

  it("writes nothing to storage or history", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const { hook } = setup([sampleStayView({ expiresAt: IN_30_MIN, travelers: [{ room: 0, type: "adult", values: { first_name: "Ada" } }] })]);
    await waitFor(() => expect(hook.result.current.status).toBe("ledger"));
    expect(setItem).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("useStay for the phase 2 states (R08.6.3)", () => {
  const booking = (over: Partial<StayView> = {}) =>
    sampleStayView({ state: "booking", payment: { mode: "test-balance", status: "paid" }, expiresAt: IN_30_MIN, ...over });
  const confirmed = () =>
    booking({ state: "confirmed", booking: { code: "ND-TEST-0001", status: "confirmed" } });
  const settle = () => act(async () => {});

  it.each([
    ["paying", "confirmation"],
    ["booking", "confirmation"],
    ["confirmed", "confirmation"],
    ["booking_failed", "confirmation"],
    ["payment_failed", "payment"],
  ] as const)("routes %s to %s", async (state, route) => {
    const { hook } = setup([booking({ state, failure: state === "booking_failed" || state === "payment_failed" ? state : null })]);
    await waitFor(() => expect(hook.result.current.status).toBe(route));
  });

  it("reads a booking again every POLL_MS until the desk answers, then stops", async () => {
    const { hook, timers, getStay } = setup([booking(), booking(), confirmed()]);
    await waitFor(() => expect(hook.result.current.status).toBe("confirmation"));
    expect(getStay).toHaveBeenCalledTimes(1);
    act(() => timers.advance(POLL_MS - 1));
    expect(getStay).toHaveBeenCalledTimes(1);
    act(() => timers.advance(1));
    await settle();
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(hook.result.current.view?.state).toBe("booking");
    act(() => timers.advance(POLL_MS));
    await settle();
    expect(hook.result.current.view?.state).toBe("confirmed");
    expect(hook.result.current.view?.booking?.code).toBe("ND-TEST-0001");
    expect(timers.pending()).toBe(0);
    act(() => timers.advance(10 * POLL_SLOW_MS));
    await settle();
    expect(getStay).toHaveBeenCalledTimes(3);
  });

  it("stops on a refusal, and never polls a stay that is not waiting", async () => {
    const { hook, timers, getStay } = setup([booking(), booking({ state: "booking_failed", failure: "booking_failed" })]);
    await waitFor(() => expect(hook.result.current.status).toBe("confirmation"));
    act(() => timers.advance(POLL_MS));
    await settle();
    expect(hook.result.current.view?.state).toBe("booking_failed");
    expect(timers.pending()).toBe(0);
    expect(getStay).toHaveBeenCalledTimes(2);
    for (const state of ["confirmed", "payment_failed", "ready_for_payment", "expired"] as const) {
      const other = setup([booking({ state, failure: state === "payment_failed" ? state : null, booking: state === "confirmed" ? { code: "ND-TEST-0001", status: "confirmed" } : null })]);
      await waitFor(() => expect(other.hook.result.current.view?.state).toBe(state));
      expect(other.timers.pending()).toBe(state === "ready_for_payment" ? 1 : 0);
    }
  });

  it("slows to POLL_SLOW_MS once the wait passes POLL_SLOW_AFTER_MS", async () => {
    const { hook, timers, getStay } = setup(Array.from({ length: 60 }, () => booking()));
    await waitFor(() => expect(hook.result.current.status).toBe("confirmation"));
    const fast = POLL_SLOW_AFTER_MS / POLL_MS;
    for (let i = 0; i < fast; i += 1) {
      act(() => timers.advance(POLL_MS));
      await settle();
    }
    expect(getStay).toHaveBeenCalledTimes(1 + fast);
    act(() => timers.advance(POLL_MS));
    await settle();
    expect(getStay).toHaveBeenCalledTimes(1 + fast);
    act(() => timers.advance(POLL_SLOW_MS - POLL_MS));
    await settle();
    expect(getStay).toHaveBeenCalledTimes(2 + fast);
  });

  it("keeps the waiting page when a poll fails, waits the slow pause, and carries on", async () => {
    const { hook, timers, getStay } = setup([booking(), apiError(502, "partner_unavailable"), booking(), confirmed()]);
    await waitFor(() => expect(hook.result.current.status).toBe("confirmation"));
    act(() => timers.advance(POLL_MS));
    await settle();
    expect(getStay).toHaveBeenCalledTimes(2);
    expect(hook.result.current.status).toBe("confirmation");
    expect(hook.result.current.error).toBeNull();
    act(() => timers.advance(POLL_MS));
    await settle();
    expect(getStay).toHaveBeenCalledTimes(2);
    act(() => timers.advance(POLL_SLOW_MS - POLL_MS));
    await settle();
    expect(getStay).toHaveBeenCalledTimes(3);
    // The read after a good one is fast again.
    act(() => timers.advance(POLL_MS));
    await settle();
    expect(hook.result.current.view?.state).toBe("confirmed");
  });

  it("a poll that finds no such stay says so", async () => {
    const { hook, timers } = setup([booking(), apiError(404, "not_found")]);
    await waitFor(() => expect(hook.result.current.status).toBe("confirmation"));
    act(() => timers.advance(POLL_MS));
    await settle();
    expect(hook.result.current.status).toBe("not_found");
  });

  it("stops reading when the page goes away", async () => {
    const { hook, timers, getStay } = setup([booking()]);
    await waitFor(() => expect(hook.result.current.status).toBe("confirmation"));
    expect(timers.pending()).toBe(1);
    hook.unmount();
    expect(timers.pending()).toBe(0);
    act(() => timers.advance(10 * POLL_SLOW_MS));
    expect(getStay).toHaveBeenCalledTimes(1);
  });

  it("does not set a hold timer for a stay that is being booked", async () => {
    // Only the poll is pending: a booking has no hold to lapse, however old expiresAt is.
    const { hook, timers } = setup([booking({ expiresAt: new Date(T0 - 60_000).toISOString() })]);
    await waitFor(() => expect(hook.result.current.status).toBe("confirmation"));
    expect(timers.pending()).toBe(1);
  });
});
