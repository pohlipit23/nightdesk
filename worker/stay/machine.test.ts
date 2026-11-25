import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Money } from "../../shared/schemas/search";
import { PHASE_1_STATES, STAY_STATES, isBookingCodeText, type StayState } from "../../shared/schemas/stay";
import { moneyEquals } from "../../shared/stay-money";
import { EDGES, allows, transition, type MachineOptions, type MachineState, type StayEvent, type StayOperation } from "./machine";

const usd = (amount: number): Money => ({ amount, currency: "USD" });
const BASE = usd(30000);

function start(over: Partial<MachineState> = {}): MachineState {
  return {
    state: "created",
    total: BASE,
    acknowledgedTotal: BASE,
    priceChange: null,
    travelersSaved: false,
    contactSaved: false,
    failure: null,
    ...over,
  };
}

const EDGE_SET = new Set(EDGES.map(([a, b]) => `${a}>${b}`));
const PHASE_1: ReadonlySet<string> = new Set(PHASE_1_STATES);
const MAIN_RANK: Partial<Record<StayState, number>> = {
  created: 0,
  held: 1,
  travelers_saved: 2,
  contact_saved: 3,
  prebooked: 4,
  ready_for_payment: 5,
};

// Generated events. "ackCurrent" stands for an acknowledgement of exactly the total the guest was shown, resolved
// when it is applied, so the run reaches the resumed states often.
type GenEvent = StayEvent | { type: "ackCurrent" };

const amount = fc.constantFrom(27600, 30000, 32400, 35000);
const genEvent: fc.Arbitrary<GenEvent> = fc.oneof(
  fc.record({ type: fc.constant("HOLD_PLACED" as const), total: amount.map(usd), priceChanged: fc.boolean() }),
  fc.constant({ type: "HOLD_FAILED" as const }),
  fc.constant({ type: "TRAVELERS_ACCEPTED" as const }),
  fc.constant({ type: "CONTACT_ACCEPTED" as const }),
  fc.record({ type: fc.constant("PREBOOK_CONFIRMED" as const), total: amount.map(usd) }),
  fc.constant({ type: "PREBOOK_ERROR_ITEMS" as const }),
  fc.record({ type: fc.constant("ACKNOWLEDGE" as const), total: amount.map(usd) }),
  fc.constant({ type: "ackCurrent" as const }),
  fc.constant({ type: "ackCurrent" as const }),
  fc.constant({ type: "EXPIRE" as const }),
  fc.constant({ type: "BEGIN_PAYMENT" as const }),
);

function resolve(s: MachineState, e: GenEvent): StayEvent {
  if (e.type !== "ackCurrent") return e;
  // Lower-case code on purpose: the browser's spelling must not leak into the stored totals.
  const current = s.priceChange?.current ?? s.total;
  return { type: "ACKNOWLEDGE", total: { amount: current.amount, currency: current.currency.toLowerCase() } };
}

// The design's transition table, written independently of machine.ts, as the oracle for P06.10.
function tableAllows(s: MachineState, e: StayEvent): boolean {
  switch (e.type) {
    case "HOLD_PLACED":
    case "HOLD_FAILED":
      return s.state === "created";
    case "TRAVELERS_ACCEPTED":
      return s.state === "held" || s.state === "travelers_saved" || s.state === "contact_saved";
    case "CONTACT_ACCEPTED":
      return (s.state === "travelers_saved" && s.travelersSaved) || s.state === "contact_saved";
    case "PREBOOK_CONFIRMED":
      return s.state === "contact_saved" && s.travelersSaved && s.contactSaved;
    case "PREBOOK_ERROR_ITEMS":
      return s.state === "contact_saved";
    case "ACKNOWLEDGE":
      return s.state === "price_changed" && s.priceChange !== null && moneyEquals(e.total, s.priceChange.current);
    case "EXPIRE":
      return ["held", "travelers_saved", "contact_saved", "price_changed", "ready_for_payment"].includes(s.state);
    case "BEGIN_PAYMENT":
    case "PAYMENT_CONFIRMED":
    case "PAYMENT_FAILED":
    case "RESTART_PAYMENT":
    case "BOOK_CONFIRMED":
    case "BOOK_FAILED":
      return false; // phase 1
  }
}

const genMachineState: fc.Arbitrary<MachineState> = fc
  .record({
    state: fc.constantFrom(...STAY_STATES),
    total: amount.map(usd),
    acknowledgedTotal: amount.map(usd),
    resumeTo: fc.constantFrom("held" as const, "ready_for_payment" as const),
    travelersSaved: fc.boolean(),
    contactSaved: fc.boolean(),
  })
  .map((r) => ({
    state: r.state,
    total: r.total,
    acknowledgedTotal: r.acknowledgedTotal,
    priceChange: r.state === "price_changed" ? { previous: r.acknowledgedTotal, current: r.total, resumeTo: r.resumeTo } : null,
    travelersSaved: r.travelersSaved,
    contactSaved: r.contactSaved,
    failure: r.state === "failed" ? ("hold_failed" as const) : null,
  }));

interface Trace {
  steps: { before: MachineState; event: StayEvent; after: MachineState; path: StayState[]; ok: boolean }[];
}

function run(events: readonly GenEvent[], initial = start(), opts: MachineOptions = { phase: 1 }): Trace {
  const steps: Trace["steps"] = [];
  let s = initial;
  for (const g of events) {
    const event = resolve(s, g);
    const before = structuredClone(s);
    const r = transition(s, event, opts);
    expect(s).toEqual(before); // pure: the input is never mutated
    if (r.ok) {
      steps.push({ before, event, after: r.next, path: r.path, ok: true });
      s = r.next;
    } else {
      steps.push({ before, event, after: s, path: [], ok: false });
    }
  }
  return { steps };
}

const runs = { numRuns: 300 };

describe("transition table rows", () => {
  it("created: hold placed at the quoted price, at a changed price, and a failed hold", () => {
    expect(transition(start(), { type: "HOLD_PLACED", total: BASE, priceChanged: false })).toMatchObject({
      ok: true,
      path: ["held"],
      next: { state: "held", total: BASE },
    });
    expect(transition(start(), { type: "HOLD_PLACED", total: usd(32400), priceChanged: true })).toMatchObject({
      ok: true,
      path: ["held", "price_changed"],
      next: { state: "price_changed", total: usd(32400), acknowledgedTotal: BASE, priceChange: { previous: BASE, current: usd(32400), resumeTo: "held" } },
    });
    expect(transition(start(), { type: "HOLD_PLACED", total: usd(32400), priceChanged: false })).toMatchObject({ next: { state: "price_changed" } });
    expect(transition(start(), { type: "HOLD_FAILED" })).toMatchObject({ ok: true, path: ["failed"], next: { state: "failed", failure: "hold_failed" } });
  });

  it("travelers and contact, including the repeats that keep the state", () => {
    const held = start({ state: "held" });
    const t = transition(held, { type: "TRAVELERS_ACCEPTED" });
    expect(t).toMatchObject({ ok: true, path: ["travelers_saved"], next: { state: "travelers_saved", travelersSaved: true } });
    if (!t.ok) throw new Error("unreachable");
    expect(transition(t.next, { type: "TRAVELERS_ACCEPTED" })).toMatchObject({ ok: true, path: [], next: { state: "travelers_saved" } });
    const c = transition(t.next, { type: "CONTACT_ACCEPTED" });
    expect(c).toMatchObject({ ok: true, path: ["contact_saved"], next: { state: "contact_saved", contactSaved: true } });
    if (!c.ok) throw new Error("unreachable");
    expect(transition(c.next, { type: "CONTACT_ACCEPTED" })).toMatchObject({ ok: true, path: [] });
    expect(transition(c.next, { type: "TRAVELERS_ACCEPTED" })).toMatchObject({ ok: true, path: [] });
    expect(transition(held, { type: "CONTACT_ACCEPTED" })).toEqual({ ok: false, code: "invalid_state", state: "held" });
    expect(transition(start({ state: "travelers_saved", travelersSaved: false }), { type: "CONTACT_ACCEPTED" }).ok).toBe(false);
  });

  it("prebook: equal total passes through prebooked, a different total asks, error items fail", () => {
    const ready = start({ state: "contact_saved", travelersSaved: true, contactSaved: true });
    expect(transition(ready, { type: "PREBOOK_CONFIRMED", total: BASE })).toMatchObject({
      ok: true,
      path: ["prebooked", "ready_for_payment"],
      next: { state: "ready_for_payment", total: BASE, acknowledgedTotal: BASE },
    });
    expect(transition(ready, { type: "PREBOOK_CONFIRMED", total: usd(32400) })).toMatchObject({
      ok: true,
      path: ["price_changed"],
      next: { state: "price_changed", total: usd(32400), priceChange: { previous: BASE, current: usd(32400), resumeTo: "ready_for_payment" } },
    });
    expect(transition(ready, { type: "PREBOOK_ERROR_ITEMS" })).toMatchObject({ ok: true, next: { state: "failed", failure: "room_unavailable" } });
    expect(transition({ ...ready, contactSaved: false }, { type: "PREBOOK_CONFIRMED", total: BASE }).ok).toBe(false);
  });

  it("acknowledge resumes to the recorded state with the shown total only", () => {
    const changed = start({
      state: "price_changed",
      total: usd(32400),
      priceChange: { previous: BASE, current: usd(32400), resumeTo: "ready_for_payment" },
      travelersSaved: true,
      contactSaved: true,
    });
    expect(transition(changed, { type: "ACKNOWLEDGE", total: usd(32400) })).toMatchObject({
      ok: true,
      path: ["ready_for_payment"],
      next: { state: "ready_for_payment", total: usd(32400), acknowledgedTotal: usd(32400), priceChange: null },
    });
    expect(transition(changed, { type: "ACKNOWLEDGE", total: usd(32401) })).toEqual({ ok: false, code: "invalid_state", state: "price_changed" });
    const afterCart = { ...changed, priceChange: { previous: BASE, current: usd(32400), resumeTo: "held" as const }, travelersSaved: false, contactSaved: false };
    expect(transition(afterCart, { type: "ACKNOWLEDGE", total: { amount: 32400, currency: "usd" } })).toMatchObject({
      next: { state: "held", acknowledgedTotal: usd(32400), total: usd(32400) },
    });
  });

  it("expires from every holding state and from nowhere else", () => {
    for (const state of STAY_STATES) {
      const r = transition(start({ state, priceChange: state === "price_changed" ? { previous: BASE, current: BASE, resumeTo: "held" } : null }), { type: "EXPIRE" });
      const expected = ["held", "travelers_saved", "contact_saved", "price_changed", "ready_for_payment"].includes(state);
      expect(r.ok, state).toBe(expected);
      if (r.ok) expect(r.next.state).toBe("expired");
      expect(allows(state, "expire"), state).toBe(expected);
    }
  });

  it("declares the phase 2 edge and rejects it in phase 1", () => {
    const ready = start({ state: "ready_for_payment" });
    expect(transition(ready, { type: "BEGIN_PAYMENT" })).toEqual({ ok: false, code: "invalid_state", state: "ready_for_payment" });
    expect(transition(ready, { type: "BEGIN_PAYMENT" }, { phase: 2 })).toMatchObject({ ok: true, next: { state: "paying" } });
    expect(EDGE_SET.has("ready_for_payment>paying")).toBe(true);
  });

  it("pays and books: paying to booking to confirmed, carrying the acknowledged total", () => {
    const two = { phase: 2 } as const;
    const ready = start({ state: "ready_for_payment" });
    const paying = transition(ready, { type: "BEGIN_PAYMENT" }, two);
    if (!paying.ok) throw new Error("unreachable");
    const booking = transition(paying.next, { type: "PAYMENT_CONFIRMED" }, two);
    expect(booking).toMatchObject({ ok: true, path: ["booking"], next: { state: "booking", total: BASE, acknowledgedTotal: BASE } });
    if (!booking.ok) throw new Error("unreachable");
    expect(transition(booking.next, { type: "PAYMENT_CONFIRMED" }, two)).toEqual({ ok: true, path: [], next: booking.next });
    expect(transition(booking.next, { type: "BOOK_CONFIRMED", bookingCode: "ND-TEST-1" }, two)).toMatchObject({
      ok: true,
      path: ["confirmed"],
      next: { state: "confirmed", total: BASE },
    });
    expect(transition(booking.next, { type: "BOOK_FAILED" }, two)).toMatchObject({
      ok: true,
      path: ["booking_failed"],
      next: { state: "booking_failed", failure: "booking_failed" },
    });
    // A confirmation needs a booking code that can be read back.
    for (const bookingCode of ["", "has space", "x".repeat(65), "."]) {
      expect(transition(booking.next, { type: "BOOK_CONFIRMED", bookingCode }, two).ok, bookingCode).toBe(false);
    }
    // Only an acknowledged total can be paid.
    expect(transition(start({ state: "ready_for_payment", total: usd(32400) }), { type: "BEGIN_PAYMENT" }, two).ok).toBe(false);
  });

  it("a failed payment can restart while the hold lives, and lapses to expired when it does not", () => {
    const two = { phase: 2 } as const;
    const paying = start({ state: "paying" });
    const failed = transition(paying, { type: "PAYMENT_FAILED" }, two);
    expect(failed).toMatchObject({ ok: true, path: ["payment_failed"], next: { state: "payment_failed", failure: "payment_failed" } });
    if (!failed.ok) throw new Error("unreachable");
    expect(transition(failed.next, { type: "RESTART_PAYMENT", holdAlive: true }, two)).toMatchObject({
      ok: true,
      path: ["ready_for_payment"],
      next: { state: "ready_for_payment", failure: null, total: BASE, acknowledgedTotal: BASE },
    });
    expect(transition(failed.next, { type: "RESTART_PAYMENT", holdAlive: false }, two)).toMatchObject({
      ok: true,
      path: ["expired"],
      next: { state: "expired", failure: null },
    });
  });

  it("payment events are rejected in phase 1 and out of order, and the terminal states stay terminal", () => {
    const events: StayEvent[] = [
      { type: "PAYMENT_CONFIRMED" },
      { type: "PAYMENT_FAILED" },
      { type: "RESTART_PAYMENT", holdAlive: true },
      { type: "BOOK_CONFIRMED", bookingCode: "ND-TEST-1" },
      { type: "BOOK_FAILED" },
      { type: "BEGIN_PAYMENT" },
      { type: "EXPIRE" },
    ];
    for (const state of ["paying", "booking", "payment_failed"] as const) {
      for (const e of events) expect(transition(start({ state }), e).ok, `phase 1 ${state} ${e.type}`).toBe(false);
    }
    for (const state of ["confirmed", "booking_failed", "expired"] as const) {
      for (const e of events) expect(transition(start({ state }), e, { phase: 2 }).ok, `${state} ${e.type}`).toBe(false);
    }
    expect(transition(start({ state: "ready_for_payment" }), { type: "PAYMENT_CONFIRMED" }, { phase: 2 }).ok).toBe(false);
    expect(transition(start({ state: "paying" }), { type: "BOOK_CONFIRMED", bookingCode: "ND-TEST-1" }, { phase: 2 }).ok).toBe(false);
    expect(transition(start({ state: "booking" }), { type: "RESTART_PAYMENT", holdAlive: true }, { phase: 2 }).ok).toBe(false);
  });

  it("the hold alarm never expires a payment or booking state, and each payment edge is in EDGES", () => {
    for (const state of ["paying", "booking", "confirmed", "payment_failed", "booking_failed"] as const) {
      expect(allows(state, "expire"), state).toBe(false);
    }
    for (const edge of ["paying>booking", "paying>payment_failed", "payment_failed>ready_for_payment", "booking>confirmed", "booking>booking_failed"]) {
      expect(EDGE_SET.has(edge), edge).toBe(true);
    }
  });

  it("allows each operation only where the operation table says", () => {
    const table: Record<Exclude<StayOperation, "get" | "expire">, StayState[]> = {
      fields: ["held", "travelers_saved", "contact_saved", "price_changed"],
      saveTravelers: ["held", "travelers_saved", "contact_saved"],
      saveContact: ["travelers_saved", "contact_saved"],
      prebook: ["contact_saved", "ready_for_payment"],
      acknowledge: ["price_changed"],
    };
    for (const [op, states] of Object.entries(table)) {
      for (const state of STAY_STATES) expect(allows(state, op as StayOperation), `${op} in ${state}`).toBe(states.includes(state));
    }
    for (const state of STAY_STATES) expect(allows(state, "get")).toBe(true);
  });
});

describe("properties", () => {
  // Feature: guest-ledger-and-payment-page, Property 1: Every step is a diagram edge and every state is phase 1
  it("P06.1 every step is a diagram edge and every resulting state is a phase 1 state", () => {
    fc.assert(
      fc.property(fc.array(genEvent, { maxLength: 40 }), (events) => {
        for (const step of run(events).steps) {
          expect(PHASE_1.has(step.after.state)).toBe(true);
          const hops = [step.before.state, ...step.path];
          for (let i = 1; i < hops.length; i += 1) expect(EDGE_SET.has(`${hops[i - 1]}>${hops[i]}`), hops.join(">")).toBe(true);
          if (step.ok && step.path.length > 0) expect(step.path.at(-1)).toBe(step.after.state);
          if (step.ok && step.path.length === 0) expect(step.after.state).toBe(step.before.state);
        }
      }),
      runs,
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 2: A stay never returns to an earlier main-path state
  it("P06.2 a stay never moves backward on the main path; side moves are price_changed, expired, failed and resumeTo", () => {
    fc.assert(
      fc.property(fc.array(genEvent, { maxLength: 40 }), (events) => {
        let highest = 0;
        for (const step of run(events).steps) {
          let from = step.before.state;
          let resumeTo = step.before.priceChange?.resumeTo;
          for (const to of step.path) {
            const rank = MAIN_RANK[to];
            if (rank === undefined) {
              expect(["price_changed", "expired", "failed"]).toContain(to);
            } else {
              expect(rank, `${from}>${to}`).toBeGreaterThanOrEqual(highest);
              if (from === "price_changed") expect(to).toBe(resumeTo);
              highest = rank;
            }
            if (to === "price_changed") resumeTo = step.after.priceChange?.resumeTo;
            from = to;
          }
        }
      }),
      runs,
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 3: prebooked is reached only after travelers and contact are accepted
  it("P06.3 prebooked is reached only after travelers and contact were both accepted", () => {
    fc.assert(
      fc.property(fc.array(genEvent, { maxLength: 40 }), (events) => {
        let travelers = false;
        let contact = false;
        for (const step of run(events).steps) {
          if (step.path.includes("prebooked")) {
            expect(travelers && contact).toBe(true);
            expect(step.event.type).toBe("PREBOOK_CONFIRMED");
          }
          if (step.ok && step.event.type === "TRAVELERS_ACCEPTED") travelers = true;
          if (step.ok && step.event.type === "CONTACT_ACCEPTED") contact = true;
        }
      }),
      runs,
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 4: ready_for_payment is reached only with empty error_items
  it("P06.4 ready_for_payment is entered only from a confirmed prebook (or its acknowledged price), never with error items", () => {
    fc.assert(
      fc.property(fc.array(genEvent, { maxLength: 40 }), (events) => {
        let confirmed = false;
        let errorItems = false;
        for (const step of run(events).steps) {
          if (step.ok && step.event.type === "PREBOOK_ERROR_ITEMS") errorItems = true;
          if (step.ok && step.event.type === "PREBOOK_CONFIRMED") confirmed = true;
          const entered = step.after.state === "ready_for_payment" && step.before.state !== "ready_for_payment";
          if (entered) {
            expect(["PREBOOK_CONFIRMED", "ACKNOWLEDGE"]).toContain(step.event.type);
            expect(confirmed).toBe(true);
            expect(errorItems).toBe(false);
            if (step.event.type === "ACKNOWLEDGE") expect(step.before.priceChange?.resumeTo).toBe("ready_for_payment");
          }
        }
      }),
      runs,
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 5: In ready_for_payment, total equals acknowledgedTotal equals the last confirmed total
  it("P06.5 in ready_for_payment, total = acknowledgedTotal = the last partner-confirmed total (the charged price)", () => {
    fc.assert(
      fc.property(fc.array(genEvent, { maxLength: 40 }), (events) => {
        let lastConfirmed: Money | null = null;
        for (const step of run(events).steps) {
          if (step.ok && step.event.type === "PREBOOK_CONFIRMED") lastConfirmed = step.event.total;
          if (step.after.state === "ready_for_payment") {
            expect(lastConfirmed).not.toBeNull();
            expect(moneyEquals(step.after.total, step.after.acknowledgedTotal)).toBe(true);
            expect(moneyEquals(step.after.total, lastConfirmed as Money)).toBe(true);
            expect(step.after.total.currency).toBe("USD");
            expect(step.after.priceChange).toBeNull();
          }
          if (step.after.state === "price_changed") {
            expect(step.after.priceChange?.previous).toEqual(step.after.acknowledgedTotal);
            expect(step.after.priceChange?.current).toEqual(step.after.total);
          }
        }
      }),
      { numRuns: 300, examples: [[[{ type: "HOLD_PLACED", total: usd(32400), priceChanged: true }, { type: "ackCurrent" }, { type: "TRAVELERS_ACCEPTED" }, { type: "CONTACT_ACCEPTED" }, { type: "PREBOOK_CONFIRMED", total: usd(27600) }, { type: "ACKNOWLEDGE", total: usd(32400) }, { type: "ackCurrent" }]]] },
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 10: A disallowed event leaves the state unchanged and returns invalid_state
  it("P06.10 an event the table does not allow returns invalid_state and leaves the state unchanged", () => {
    fc.assert(
      fc.property(genMachineState, genEvent, (s, g) => {
        const e = resolve(s, g);
        const before = structuredClone(s);
        const r = transition(s, e);
        expect(s).toEqual(before);
        expect(r.ok, `${s.state} ${e.type}`).toBe(tableAllows(s, e));
        if (!r.ok) expect(r).toEqual({ ok: false, code: "invalid_state", state: s.state });
      }),
      { numRuns: 500 },
    );
  });

  // Feature: guest-ledger-and-payment-page, Property 11: expired and failed are terminal
  it("P06.11 no event moves a stay out of expired or failed", () => {
    fc.assert(
      fc.property(fc.constantFrom("expired" as const, "failed" as const), fc.array(genEvent, { maxLength: 20 }), fc.constantFrom<1 | 2>(1, 2), (state, events, phase) => {
        let s = start({ state, failure: state === "failed" ? "room_unavailable" : null });
        for (const g of events) {
          const r = transition(s, resolve(s, g), { phase });
          expect(r.ok).toBe(false);
          if (r.ok) s = r.next;
        }
        expect(s.state).toBe(state);
      }),
      runs,
    );
  });
});

describe("properties", () => {
  const two = { phase: 2 } as const;
  const TERMINAL_STATES: readonly StayState[] = ["confirmed", "booking_failed", "expired", "failed"];

  const bookingCode = fc.oneof(
    fc.stringMatching(/^[A-Za-z0-9._-]{1,64}$/),
    fc.constantFrom("", "has space", ".", "..", "x".repeat(65)),
  );
  const paymentEvent: fc.Arbitrary<StayEvent> = fc.oneof(
    fc.constant({ type: "BEGIN_PAYMENT" as const }),
    fc.constant({ type: "PAYMENT_CONFIRMED" as const }),
    fc.constant({ type: "PAYMENT_FAILED" as const }),
    fc.record({ type: fc.constant("RESTART_PAYMENT" as const), holdAlive: fc.boolean() }),
    fc.record({ type: fc.constant("BOOK_CONFIRMED" as const), bookingCode }),
    fc.constant({ type: "BOOK_FAILED" as const }),
    fc.constant({ type: "EXPIRE" as const }),
  );
  // Mostly payment events, so a run that reaches ready_for_payment spends its steps on the phase 2 edges.
  const genEvent2: fc.Arbitrary<GenEvent> = fc.oneof({ weight: 1, arbitrary: genEvent }, { weight: 4, arbitrary: paymentEvent });

  const readyState = () => start({ state: "ready_for_payment", travelersSaved: true, contactSaved: true });
  const genInitial: fc.Arbitrary<MachineState> = fc.constantFrom(start(), readyState());
  const genPayingOrBooking: fc.Arbitrary<MachineState> = fc
    .record({ state: fc.constantFrom("paying" as const, "booking" as const), total: amount.map(usd), acknowledgedTotal: amount.map(usd) })
    .map((r) => start({ ...r, travelersSaved: true, contactSaved: true }));

  // The oracle for P2: the design's table, phase 2 rows written independently of machine.ts.
  function tableAllowsPhase(s: MachineState, e: StayEvent, phase: 1 | 2): boolean {
    if (phase === 1) return tableAllows(s, e);
    switch (e.type) {
      case "BEGIN_PAYMENT":
        return s.state === "ready_for_payment" && moneyEquals(s.total, s.acknowledgedTotal);
      case "PAYMENT_CONFIRMED":
        return s.state === "paying" || s.state === "booking";
      case "PAYMENT_FAILED":
        return s.state === "paying";
      case "RESTART_PAYMENT":
        return s.state === "payment_failed";
      case "BOOK_CONFIRMED":
        return s.state === "booking" && isBookingCodeText(e.bookingCode);
      case "BOOK_FAILED":
        return s.state === "booking";
      default:
        return tableAllows(s, e);
    }
  }

  // Feature: payment, Property 1: Payment states are reachable only in order
  it("P08.1 paying, booking and confirmed are entered only in order, confirmed needs a booking code, and the terminal states stay terminal", () => {
    const walk: GenEvent[] = [{ type: "BEGIN_PAYMENT" }, { type: "PAYMENT_CONFIRMED" }, { type: "BOOK_CONFIRMED", bookingCode: "ND-TEST-1" }, { type: "BOOK_FAILED" }];
    fc.assert(
      fc.property(genInitial, fc.array(genEvent2, { maxLength: 40 }), (initial, events) => {
        const history: StayState[] = [initial.state];
        for (const step of run(events, initial, two).steps) {
          if (TERMINAL_STATES.includes(step.before.state)) {
            expect(step.ok, `${step.before.state} ${step.event.type}`).toBe(false);
            continue;
          }
          if (!step.ok) continue;
          for (const to of step.path) {
            history.push(to);
            if (to === "paying") {
              expect(step.before.state).toBe("ready_for_payment");
              expect(step.event.type).toBe("BEGIN_PAYMENT");
            }
            if (to === "payment_failed") expect(step.before.state).toBe("paying");
            if (to === "booking") {
              expect(step.before.state).toBe("paying");
              expect(step.event.type).toBe("PAYMENT_CONFIRMED");
              expect(history.slice(-3)).toEqual(["ready_for_payment", "paying", "booking"]);
            }
            if (to === "confirmed") {
              expect(step.before.state).toBe("booking");
              expect(step.event.type).toBe("BOOK_CONFIRMED");
              if (step.event.type === "BOOK_CONFIRMED") expect(isBookingCodeText(step.event.bookingCode)).toBe(true);
              expect(history.slice(-4)).toEqual(["ready_for_payment", "paying", "booking", "confirmed"]);
            }
            if (to === "booking_failed") {
              expect(step.before.state).toBe("booking");
              expect(step.event.type).toBe("BOOK_FAILED");
            }
          }
        }
      }),
      { numRuns: 300, examples: [[readyState(), walk]] },
    );
  });

  // Feature: payment, Property 2: An invalid event leaves the state unchanged and returns invalid_state
  it("P08.2 an event the table does not allow returns invalid_state and leaves the state unchanged, in both phases", () => {
    fc.assert(
      fc.property(genMachineState, genEvent2, fc.constantFrom<1 | 2>(1, 2), (s, g, phase) => {
        const e = resolve(s, g);
        const before = structuredClone(s);
        const r = transition(s, e, { phase });
        expect(s).toEqual(before);
        expect(r.ok, `phase ${phase} ${s.state} ${e.type}`).toBe(tableAllowsPhase(s, e, phase));
        if (!r.ok) expect(r).toEqual({ ok: false, code: "invalid_state", state: s.state });
      }),
      { numRuns: 500 },
    );
  });

  // Feature: payment, Property 3: Replaying PAYMENT_CONFIRMED gives the same state as applying it once
  it("P08.3 replaying PAYMENT_CONFIRMED gives the same state as applying it once", () => {
    fc.assert(
      fc.property(genPayingOrBooking, fc.integer({ min: 1, max: 4 }), (s, replays) => {
        const once = transition(s, { type: "PAYMENT_CONFIRMED" }, two);
        expect(once.ok).toBe(true);
        if (!once.ok) return;
        expect(once.next.state).toBe("booking");
        let current = once.next;
        for (let i = 0; i < replays; i += 1) {
          const again = transition(current, { type: "PAYMENT_CONFIRMED" }, two);
          expect(again).toEqual({ ok: true, path: [], next: once.next });
          if (again.ok) current = again.next;
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: payment, Property 4: The acknowledged total is the total carried into booking
  it("P08.4 the total carried into booking is the acknowledged total, which is the last total the partner confirmed", () => {
    // Created to ready_for_payment by a fixed prefix (with the acknowledgements any price change needs), then random events.
    const prefix = (hold: Money, prebook: Money): GenEvent[] => [
      { type: "HOLD_PLACED", total: hold, priceChanged: false },
      { type: "ackCurrent" },
      { type: "TRAVELERS_ACCEPTED" },
      { type: "CONTACT_ACCEPTED" },
      { type: "PREBOOK_CONFIRMED", total: prebook },
      { type: "ackCurrent" },
    ];
    fc.assert(
      fc.property(amount.map(usd), amount.map(usd), fc.array(genEvent2, { maxLength: 20 }), (hold, prebook, tail) => {
        let lastConfirmed: Money | null = null;
        let atBegin: Money | null = null;
        for (const step of run([...prefix(hold, prebook), ...tail], start(), two).steps) {
          if (step.ok && step.event.type === "PREBOOK_CONFIRMED") lastConfirmed = step.event.total;
          if (step.ok && step.path.includes("paying")) {
            expect(moneyEquals(step.before.total, step.before.acknowledgedTotal)).toBe(true);
            expect(moneyEquals(step.before.acknowledgedTotal, lastConfirmed as Money)).toBe(true);
            atBegin = step.before.acknowledgedTotal;
          }
          if (step.ok && step.path.includes("booking")) {
            expect(moneyEquals(step.after.total, atBegin as Money)).toBe(true);
            expect(moneyEquals(step.after.acknowledgedTotal, atBegin as Money)).toBe(true);
          }
          if (step.ok && ["booking", "confirmed", "booking_failed"].includes(step.after.state)) {
            expect(moneyEquals(step.after.total, step.after.acknowledgedTotal)).toBe(true);
            expect(moneyEquals(step.after.total, atBegin as Money)).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("P08.4 a paying stay whose stored total drifted still books the acknowledged total, and the booking outcome keeps it", () => {
    fc.assert(
      fc.property(genPayingOrBooking, bookingCode.filter(isBookingCodeText), (s, code) => {
        const booking = transition({ ...s, state: "paying" }, { type: "PAYMENT_CONFIRMED" }, two);
        if (!booking.ok) throw new Error("unreachable");
        expect(booking.next.total).toEqual(s.acknowledgedTotal);
        expect(booking.next.acknowledgedTotal).toEqual(s.acknowledgedTotal);
        for (const e of [{ type: "BOOK_CONFIRMED", bookingCode: code }, { type: "BOOK_FAILED" }] as const) {
          const done = transition(booking.next, e, two);
          expect(done.ok).toBe(true);
          if (done.ok) expect(done.next.total).toEqual(s.acknowledgedTotal);
        }
      }),
      { numRuns: 100 },
    );
  });
});
