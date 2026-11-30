// Spec 08, task 3.1: hosted payment (stripe-test) through the stay service, over the fixture gateway and the fixture
// partner. Every external call is a fixture; the clock is injected.
import { describe, expect, it } from "vitest";
import type { Money } from "../../shared/schemas/search";
import { StayViewSchema, isCheckoutUrl, type Contact, type StayView, type Traveler } from "../../shared/schemas/stay";
import { createClock, createIdGenerator, createSleep, type TestClock } from "../../shared/testing/helpers";
import { SAMPLE_STAY_ID } from "../../shared/testing/stay-view";
import { createFixtureGateway, type PaymentScenario } from "../payment/fixture-gateway";
import { PaymentGatewayError, type CreateSessionInput, type PaymentGateway } from "../payment/gateway";
import type { LogEntry } from "../partner/errors";
import { TRIALS_HOTEL_ID, bundledFixtureLoader, createFixtureClient } from "../partner/fixtures";
import type { PartnerClient } from "../partner/partner-client";
import type { CreateStayCommand, StayResult } from "./api";
import { createSerial } from "./serial";
import {
  CHECKOUT_EXPIRY_MARGIN_MS,
  CHECKOUT_LIFETIME_MS,
  PAYMENT_CHECK_FAILED_MESSAGE,
  PAYMENT_REFUND_PENDING_MESSAGE,
  PAYING_POLL_MS,
  PAYMENT_START_FAILED_MESSAGE,
  REFUND_RETRY_MS,
  SETTLE_POLL_MS,
  createStayService,
  nextAlarmAt,
  type StayDeps,
  type TransitionLog,
} from "./stay-service";
import { createMemoryStore } from "./store";
import { OWNER, T0 } from "./test-support";

const ORIGIN = "https://nightdesk.example";
const usd = (amount: number): Money => ({ amount, currency: "USD" });
// A key and a provider message that must never reach a response or a log. Composed so no key-shaped literal is in source.
const KEY = "sk_" + "test_" + "FAKEFAKEFAKE1234";
const RAW_STRIPE_TEXT = "Your card was declined: do_not_honor";

async function sha256(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

const TRAVELERS: Traveler[] = [
  { room: 1, type: "adult", values: { title: "Ms", first_name: "Ada", last_name: "Lantern" } },
  { room: 1, type: "adult", values: {} },
];
const CONTACT: Contact = { values: { title: "Ms", first_name: "Ada", last_name: "Lantern", email: "ada@example.test" } };

type GatewayCall = "create" | "retrieve" | "expire" | "refund";

// The fixture gateway with every call counted, and any call replaceable.
function recordingGateway(scenario: PaymentScenario | ((i: CreateSessionInput) => PaymentScenario) = "paid", over: Partial<PaymentGateway> = {}) {
  const inner = createFixtureGateway({ scenario });
  const calls: GatewayCall[] = [];
  const created: CreateSessionInput[] = [];
  const refunds: string[] = [];
  const gateway: PaymentGateway = {
    createCheckoutSession: (input) => {
      calls.push("create");
      created.push(input);
      return (over.createCheckoutSession ?? inner.createCheckoutSession)(input);
    },
    retrieveSession: (id) => {
      calls.push("retrieve");
      return (over.retrieveSession ?? inner.retrieveSession)(id);
    },
    expireSession: (id) => {
      calls.push("expire");
      return (over.expireSession ?? inner.expireSession)(id);
    },
    refund: (input) => {
      calls.push("refund");
      refunds.push(input.idempotencyKey);
      return (over.refund ?? inner.refund)(input);
    },
  };
  return { gateway, calls, created, refunds, count: (c: GatewayCall) => calls.filter((x) => x === c).length };
}

function setup(options: { scenario?: PaymentScenario; gateway?: Partial<PaymentGateway>; partner?: Partial<Pick<PartnerClient, "book">>; deps?: Partial<StayDeps>; clock?: TestClock } = {}) {
  const clock = options.clock ?? createClock(T0);
  const store = createMemoryStore(null);
  const inner = createFixtureClient(bundledFixtureLoader, clock, createSleep(clock));
  const bookCalls: string[] = [];
  const partner: PartnerClient = {
    ...inner,
    rooms: inner.rooms.bind(inner),
    property: inner.property.bind(inner),
    openCart: inner.openCart.bind(inner),
    shoppingOptions: inner.shoppingOptions.bind(inner),
    setTravelers: inner.setTravelers.bind(inner),
    setContact: inner.setContact.bind(inner),
    prebook: inner.prebook.bind(inner),
    book: (input, ctx) => {
      bookCalls.push("book");
      return (options.partner?.book ?? inner.book.bind(inner))(input, ctx);
    },
    bookingByShopping: inner.bookingByShopping.bind(inner),
    getBooking: inner.getBooking.bind(inner),
  };
  const gw = recordingGateway(options.scenario ?? "paid", options.gateway);
  const logs: TransitionLog[] = [];
  const partnerLogs: LogEntry[] = [];
  const alarms: number[] = [];
  const registry = { close: 0 };
  const build = () =>
    createStayService({
      store,
      partner,
      now: () => clock.now(),
      genId: createIdGenerator("gen"),
      digest: sha256,
      scheduleAlarm: (at) => {
        alarms.push(at);
      },
      log: (e) => logs.push(e),
      partnerLog: (e) => partnerLogs.push(e),
      registry: {
        setExpiry: async () => true,
        close: async () => {
          registry.close += 1;
        },
      },
      readHotel: async () => ({ name: "The Trial Rooms", dueAtHotel: ["Resort fee"] }),
      paymentProvider: "stripe-test",
      payment: gw.gateway,
      ...options.deps,
    });
  return { clock, store, service: build(), rebuild: build, gw, bookCalls, logs, partnerLogs, alarms, registry };
}
type Harness = ReturnType<typeof setup>;

function command(offerId: string): CreateStayCommand {
  return {
    stayId: SAMPLE_STAY_ID,
    ownerDigest: OWNER,
    partnerSearchId: "nd-search-trials",
    request: {
      propertyId: TRIALS_HOTEL_ID,
      searchId: "nd-search-trials.c2lnbmF0dXJl",
      offerId,
      search: { checkIn: "2026-12-10", checkOut: "2026-12-13", rooms: [{ adults: 2, children: [] }], currency: "USD" },
    },
    correlationId: "cid-create",
  };
}

function view(result: StayResult): StayView {
  if (!result.ok) throw new Error(`expected success, got ${result.status} ${result.error.code}`);
  expect(StayViewSchema.safeParse(result.data).success).toBe(true);
  return result.data;
}

function refused(result: StayResult) {
  if (result.ok) throw new Error("expected a failure");
  return result;
}

async function ready(h: Harness, offerId = "nd-trials-offer-1"): Promise<StayView> {
  await h.service.create(command(offerId));
  await h.service.fields(OWNER, "cid-fields");
  await h.service.saveTravelers(OWNER, { travelers: TRAVELERS }, "cid-t");
  await h.service.saveContact(OWNER, CONTACT, "cid-c");
  const v = view(await h.service.prebook(OWNER, "cid-p"));
  expect(v.state).toBe("ready_for_payment");
  return v;
}

const press = (h: Harness, cid = "cid-pay", origin: string | undefined = ORIGIN) => h.service.beginPayment(OWNER, { acceptTerms: true }, cid, origin);
const check = (h: Harness, cid = "cid-check") => h.service.checkPayment(OWNER, cid);
const restart = (h: Harness, cid = "cid-restart") => h.service.restartPayment(OWNER, cid);

// Pays through the hosted page (the fixture's session reads as the scenario says) and returns to the check.
async function payAndReturn(h: Harness, offerId?: string): Promise<StayView> {
  await ready(h, offerId);
  expect((await press(h)).ok).toBe(true);
  return view(await check(h));
}

describe("beginPayment with stripe-test", () => {
  it("creates one session for the acknowledged total, moves to paying and answers with the checkout URL beside the view", async () => {
    const h = setup();
    await ready(h);
    const result = await press(h);
    const v = view(result);
    expect(v).toMatchObject({ state: "paying", payment: { mode: "stripe-test", status: "pending" }, booking: null, total: usd(30000), acknowledgedTotal: usd(30000) });
    expect(result.ok && result.redirect).toMatchObject({ kind: "redirect" });
    const url = result.ok ? result.redirect?.url : undefined;
    expect(isCheckoutUrl(url)).toBe(true);
    expect(h.gw.count("create")).toBe(1);
    expect(h.logs.at(-1)).toMatchObject({ from: "ready_for_payment", to: "paying" });
    expect(h.store.load()?.payment).toMatchObject({ mode: "stripe-test", status: "pending", attempts: 1 });
    expect(h.store.load()?.payment?.stripeSessionId).toMatch(/^cs_test_/);
    // The view itself carries no provider value and no URL.
    const shown = JSON.stringify(v);
    for (const text of ["cs_test", "pi_test", "checkout.stripe.com", "stripeSessionId"]) expect(shown).not.toContain(text);
    expect(Object.keys(v.payment).sort()).toEqual(["mode", "status"]);
  });

  it("asks for the acknowledged total in its currency, for this stay, 30 minutes ahead, returning to this origin", async () => {
    const h = setup();
    await ready(h);
    await press(h);
    const input = h.gw.created[0];
    expect(input).toMatchObject({
      stayId: SAMPLE_STAY_ID,
      total: usd(30000),
      successUrl: `${ORIGIN}/confirmation/${SAMPLE_STAY_ID}?payment=return`,
      cancelUrl: `${ORIGIN}/payment/${SAMPLE_STAY_ID}?payment=cancelled`,
    });
    const ahead = (input?.expiresAt ?? 0) * 1000 - h.clock.now();
    expect(ahead).toBeGreaterThanOrEqual(CHECKOUT_LIFETIME_MS);
    expect(ahead).toBeLessThanOrEqual(CHECKOUT_LIFETIME_MS + CHECKOUT_EXPIRY_MARGIN_MS);
    expect(input?.idempotencyKey).toContain(SAMPLE_STAY_ID);
    // No guest details go to the provider.
    expect(JSON.stringify(input)).not.toMatch(/Ada|Lantern|ada@example/);
  });

  it("returns to the origin it is given only when it is this site's own, over https or a local server", async () => {
    for (const origin of [undefined, "http://nightdesk.example", "https://nightdesk.example/path", "https://u:p@nightdesk.example", "javascript:alert(1)", "not a url"]) {
      const h = setup();
      await ready(h);
      const failure = refused(await h.service.beginPayment(OWNER, { acceptTerms: true }, "cid", origin));
      expect(failure.error.code).toBe("internal");
      expect(h.gw.count("create")).toBe(0);
      expect(view(h.service.get(OWNER)).state).toBe("ready_for_payment");
    }
    const local = setup();
    await ready(local);
    expect((await press(local, "cid", "http://localhost:5173")).ok).toBe(true);
  });

  it("leaves the stay as it was and says nothing was charged when the session cannot be created", async () => {
    for (const [failure, status, code] of [
      [new PaymentGatewayError({ kind: "timeout" }), 504, "partner_timeout"],
      [new PaymentGatewayError({ kind: "http", status: 500 }), 502, "partner_unavailable"],
      [new PaymentGatewayError({ kind: "contract" }), 502, "partner_contract"],
      [new Error(`${KEY} ${RAW_STRIPE_TEXT}`), 502, "partner_unavailable"],
    ] as const) {
      const h = setup({ gateway: { createCheckoutSession: async () => Promise.reject(failure) } });
      await ready(h);
      const result = refused(await press(h));
      expect(result.status).toBe(status);
      expect(result.error).toMatchObject({ code, message: PAYMENT_START_FAILED_MESSAGE });
      expect(view(h.service.get(OWNER))).toMatchObject({ state: "ready_for_payment", payment: { status: "unpaid" } });
      // The guest can press again.
      const again = await h.service.beginPayment(OWNER, { acceptTerms: true }, "c2", ORIGIN);
      expect(again.ok).toBe(false);
      const text = JSON.stringify([result, h.partnerLogs, h.logs]);
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(RAW_STRIPE_TEXT);
    }
  });

  it("refuses a session whose URL is not on the checkout origin, and one that is not open", async () => {
    const bad = { id: "cs_test_x", total: usd(30000), paymentRef: null, clientReference: SAMPLE_STAY_ID };
    for (const session of [
      { ...bad, url: "https://evil.example/pay", status: "open", paymentStatus: "unpaid" },
      { ...bad, url: null, status: "open", paymentStatus: "unpaid" },
      { ...bad, url: "https://checkout.stripe.com/c/pay/x", status: "complete", paymentStatus: "paid" },
    ] as const) {
      const h = setup({ gateway: { createCheckoutSession: async () => session } });
      await ready(h);
      expect(refused(await press(h)).error.code).toBe("partner_contract");
      expect(view(h.service.get(OWNER)).state).toBe("ready_for_payment");
    }
  });

  it("sends a second press on a paying stay back to the same open session without creating another", async () => {
    const h = setup({ scenario: "cancelled" });
    await ready(h);
    const first = await press(h, "c1");
    const second = await press(h, "c2");
    expect(view(second).state).toBe("paying");
    expect(second.ok && second.redirect).toEqual(first.ok && first.redirect);
    expect(h.gw.count("create")).toBe(1);
  });

  it("answers a press on a booking or confirmed stay with the stay as it is, and refuses any other state", async () => {
    const h = setup();
    const paid = await payAndReturn(h);
    expect(paid.state).toBe("booking");
    const again = await press(h, "c2");
    expect(view(again).state).toBe("booking");
    expect(again.ok && again.redirect).toBeUndefined();
    expect(h.gw.count("create")).toBe(1);

    const early = setup();
    await early.service.create(command("nd-trials-offer-1"));
    expect(refused(await press(early)).status).toBe(409);
    expect(early.gw.count("create")).toBe(0);
  });

  it("is unavailable, with no state change, when the Stripe gateway is absent", async () => {
    const h = setup({ deps: { payment: undefined } });
    await ready(h);
    expect(refused(await press(h)).error.code).toBe("invalid_state");
    expect(view(h.service.get(OWNER)).state).toBe("ready_for_payment");
  });
});

describe("checkPayment", () => {
  it("moves a paid session, for the acknowledged amount and currency, to booking with settle due now, and books once", async () => {
    const h = setup();
    const v = await payAndReturn(h);
    expect(v).toMatchObject({ state: "booking", payment: { mode: "stripe-test", status: "paid" }, booking: null });
    expect(h.logs.map((l) => `${l.from}>${l.to}`).slice(-2)).toEqual(["ready_for_payment>paying", "paying>booking"]);
    expect(h.store.load()?.settleAt).toBe(h.clock.now());
    expect(h.store.load()?.payment?.chargeRef).toMatch(/^pi_test_/);
    expect(h.bookCalls).toHaveLength(0);
    await h.service.alarm();
    expect(view(h.service.get(OWNER))).toMatchObject({ state: "confirmed", payment: { status: "paid" }, booking: { code: "nd-fixture-booking.happy", status: "confirmed" } });
    expect(h.bookCalls).toHaveLength(1);
    expect(h.gw.count("refund")).toBe(0);
    expect(h.registry.close).toBe(1);
    expect(JSON.stringify(v)).not.toMatch(/pi_test|cs_test/);
  });

  it("settles once when the return is checked twice, before and after the alarm", async () => {
    const h = setup();
    await ready(h);
    await press(h);
    const first = view(await check(h, "c1"));
    const second = view(await check(h, "c2"));
    expect(second).toEqual(first);
    await h.service.alarm();
    const third = view(await check(h, "c3"));
    expect(third.state).toBe("confirmed");
    await h.service.alarm();
    expect(h.gw.count("retrieve")).toBe(1);
    expect(h.bookCalls).toHaveLength(1);
    expect(h.logs.filter((l) => l.to === "booking")).toHaveLength(1);
    expect(h.registry.close).toBe(1);
  });

  it("settles once when two checks are made at the same time through the serial lock", async () => {
    const h = setup();
    await ready(h);
    await press(h);
    const serial = createSerial();
    const results = await Promise.all([serial.run(() => check(h, "c1")), serial.run(() => check(h, "c2")), serial.run(() => check(h, "c3"))]);
    for (const r of results) expect(view(r).state).toBe("booking");
    await h.service.alarm();
    expect(h.bookCalls).toHaveLength(1);
    expect(h.gw.count("retrieve")).toBe(1);
  });

  it("books a paid stay from the alarm when the guest never returns, and leaves an open session alone", async () => {
    const h = setup();
    await ready(h);
    await press(h);
    expect(h.store.load()?.settleAt).toBe(h.clock.now() + PAYING_POLL_MS);
    expect(h.alarms.at(-1)).toBe(h.clock.now() + PAYING_POLL_MS);
    await h.service.alarm(); // not due yet
    expect(h.gw.count("retrieve")).toBe(0);
    h.clock.advance(PAYING_POLL_MS);
    await h.service.alarm(); // the fixture session reads as paid
    expect(view(h.service.get(OWNER)).state).toBe("booking");
    await h.service.alarm();
    expect(view(h.service.get(OWNER))).toMatchObject({ state: "confirmed", payment: { status: "paid" } });
    expect(h.bookCalls).toHaveLength(1);
    await h.service.alarm();
    expect(h.bookCalls).toHaveLength(1);
  });

  it("reads a paying stay again later when the session cannot be read, and fails one that ended unpaid", async () => {
    const broken = setup({ gateway: { retrieveSession: async () => { throw new PaymentGatewayError({ kind: "network" }); } } });
    await ready(broken);
    await press(broken);
    broken.clock.advance(PAYING_POLL_MS);
    await broken.service.alarm();
    expect(view(broken.service.get(OWNER)).state).toBe("paying");
    expect(broken.store.load()?.settleAt).toBe(broken.clock.now() + PAYING_POLL_MS);
    const left = setup({ scenario: "expired" });
    await ready(left);
    await press(left);
    left.clock.advance(PAYING_POLL_MS);
    await left.service.alarm();
    expect(view(left.service.get(OWNER))).toMatchObject({ state: "payment_failed", payment: { status: "failed" } });
    expect(left.store.load()?.settleAt ?? null).toBeNull();
  });

  it("answers payment_failed for a session the guest left without paying, and closes it so it cannot be paid later", async () => {
    const h = setup({ scenario: "cancelled" });
    const v = await payAndReturn(h);
    expect(v).toMatchObject({ state: "payment_failed", failure: "payment_failed", payment: { mode: "stripe-test", status: "failed" }, booking: null });
    expect(h.gw.calls).toEqual(["create", "retrieve", "expire"]);
    expect(h.gw.count("refund")).toBe(0);
    expect(h.bookCalls).toHaveLength(0);
    expect(h.store.load()?.settleAt ?? null).toBeNull();
  });

  it.each(["unpaid", "expired"] as const)("answers payment_failed for a %s session, without a refund or a booking", async (scenario) => {
    const h = setup({ scenario });
    const v = await payAndReturn(h);
    expect(v).toMatchObject({ state: "payment_failed", failure: "payment_failed", payment: { status: "failed" } });
    expect(h.gw.count("refund")).toBe(0);
    expect(h.gw.count("expire")).toBe(0);
    await h.service.alarm();
    expect(h.bookCalls).toHaveLength(0);
  });

  it("reads a session that is paid at the moment it is being closed as paid, not as failed", async () => {
    const base = { url: null, total: usd(30000), clientReference: SAMPLE_STAY_ID } as const;
    let reads = 0;
    const h = setup({
      gateway: {
        // The first read says open, the guest pays, closing fails because the session is complete, and the second read says paid.
        retrieveSession: async (id) =>
          (reads += 1) === 1
            ? { ...base, id, url: "https://checkout.stripe.com/c/pay/x", status: "open", paymentStatus: "unpaid", paymentRef: null }
            : { ...base, id, status: "complete", paymentStatus: "paid", paymentRef: "pi_test_late" },
        expireSession: async () => Promise.reject(new PaymentGatewayError({ kind: "http", status: 400 })),
      },
    });
    await ready(h);
    await press(h);
    expect(view(await check(h)).state).toBe("booking");
    expect(h.store.load()?.payment).toMatchObject({ status: "paid", chargeRef: "pi_test_late" });
    expect(h.gw.count("refund")).toBe(0);
  });

  it("keeps the stay in paying when an open session cannot be closed, so it cannot be paid unseen", async () => {
    const h = setup({ scenario: "cancelled", gateway: { expireSession: async () => Promise.reject(new PaymentGatewayError({ kind: "network" })) } });
    await ready(h);
    await press(h);
    const result = refused(await check(h));
    expect(result.error).toMatchObject({ message: PAYMENT_CHECK_FAILED_MESSAGE });
    expect(view(h.service.get(OWNER)).state).toBe("paying");
  });

  it("refuses a payment for another amount: payment_failed, no booking, and the charge is refunded once", async () => {
    const h = setup({ scenario: "amount-mismatch" });
    const v = await payAndReturn(h);
    expect(v).toMatchObject({ state: "payment_failed", failure: "payment_failed", payment: { status: "refunded" } });
    expect(h.gw.count("refund")).toBe(1);
    expect(h.bookCalls).toHaveLength(0);
    expect(h.store.load()?.payment).toMatchObject({ status: "refunded", chargeRef: expect.stringMatching(/^pi_test_/), refundRef: expect.stringMatching(/^re_test_/) });
    expect(h.partnerLogs.map((e) => e.event)).toContain("payment_amount_mismatch");
    // A second check, an alarm and a repeat of the whole thing refund nothing more.
    await check(h, "c2");
    await h.service.alarm();
    expect(h.gw.count("refund")).toBe(1);
    expect(h.gw.count("retrieve")).toBe(1);
  });

  it("refuses a paid session for another stay or another currency", async () => {
    const wrongStay = setup({
      gateway: { retrieveSession: async (id) => ({ ...(await createFixtureGateway().retrieveSession(id)), clientReference: "5a4c1d2e-3b4f-4a5b-8c6d-000000000000" }) },
    });
    expect(await payAndReturn(wrongStay)).toMatchObject({ state: "payment_failed" });
    expect(wrongStay.gw.count("refund")).toBe(1);

    const wrongCurrency = setup({
      gateway: { retrieveSession: async (id) => ({ ...(await createFixtureGateway().retrieveSession(id)), total: { amount: 30000, currency: "EUR" } }) },
    });
    expect(await payAndReturn(wrongCurrency)).toMatchObject({ state: "payment_failed" });
    expect(wrongCurrency.bookCalls).toHaveLength(0);
  });

  it("keeps a refund that failed owed, blocks a restart until it is made, and makes it once on a later alarm", async () => {
    let failing = true;
    const inner = createFixtureGateway({ scenario: "amount-mismatch" });
    const h = setup({
      scenario: "amount-mismatch",
      gateway: { refund: async (input) => (failing ? Promise.reject(new PaymentGatewayError({ kind: "http", status: 500 })) : inner.refund(input)) },
    });
    const v = await payAndReturn(h);
    expect(v).toMatchObject({ state: "payment_failed", payment: { status: "paid" } });
    expect(h.store.load()?.refundAt).toBe(h.clock.now() + REFUND_RETRY_MS);
    expect(h.alarms.at(-1)).toBe(h.clock.now() + REFUND_RETRY_MS);
    expect(refused(await restart(h)).error.message).toBe(PAYMENT_REFUND_PENDING_MESSAGE);

    await h.service.alarm(); // not due yet
    expect(h.gw.count("refund")).toBe(1);
    h.clock.advance(REFUND_RETRY_MS);
    await h.service.alarm(); // due, fails again
    expect(h.gw.count("refund")).toBe(2);
    expect(h.store.load()?.refundAt).toBe(h.clock.now() + REFUND_RETRY_MS);

    failing = false;
    h.clock.advance(REFUND_RETRY_MS);
    await h.service.alarm();
    expect(view(h.service.get(OWNER)).payment.status).toBe("refunded");
    expect(h.store.load()?.refundAt ?? null).toBeNull();
    const calls = h.gw.count("refund");
    h.clock.advance(REFUND_RETRY_MS * 5);
    await h.service.alarm();
    expect(h.gw.count("refund")).toBe(calls);
    // Every try used the same idempotency key.
    expect(new Set(h.gw.refunds).size).toBe(1);
    expect((await restart(h)).ok).toBe(true);
  });

  it("answers a gateway failure with a fixed message, keeps the stay in paying, and succeeds on the next check", async () => {
    let failing = true;
    const inner = createFixtureGateway();
    const h = setup({
      gateway: { retrieveSession: async (id) => (failing ? Promise.reject(new Error(`${KEY} ${RAW_STRIPE_TEXT}`)) : inner.retrieveSession(id)) },
    });
    await ready(h);
    await press(h);
    const result = refused(await check(h));
    expect(result.error).toMatchObject({ code: "partner_unavailable", message: PAYMENT_CHECK_FAILED_MESSAGE });
    expect(view(h.service.get(OWNER)).state).toBe("paying");
    const text = JSON.stringify([result, h.partnerLogs, h.logs]);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(RAW_STRIPE_TEXT);
    failing = false;
    expect(view(await check(h)).state).toBe("booking");
  });

  it("answers a stay in another state as it is or with invalid_state, and a stay of another session with 404", async () => {
    const h = setup();
    await ready(h);
    expect(refused(await check(h)).status).toBe(409);
    expect(refused(await h.service.checkPayment("b".repeat(64), "c")).status).toBe(404);
    expect(refused(await h.service.restartPayment("b".repeat(64), "c")).status).toBe(404);

    const none = setup({ deps: { paymentProvider: "test-balance" } });
    await ready(none);
    expect(refused(await check(none)).status).toBe(409);
    expect(refused(await restart(none)).status).toBe(409);
  });
});

describe("restartPayment", () => {
  it("takes a cancelled return back to ready_for_payment in one call and lets the guest pay again under a new key", async () => {
    const h = setup({ scenario: "cancelled" });
    await ready(h);
    await press(h);
    const v = view(await restart(h));
    expect(v).toMatchObject({ state: "ready_for_payment", failure: null, payment: { mode: "stripe-test", status: "unpaid" }, total: usd(30000), acknowledgedTotal: usd(30000) });
    expect(h.logs.map((l) => l.to).slice(-2)).toEqual(["payment_failed", "ready_for_payment"]);
    expect(h.gw.calls).toEqual(["create", "retrieve", "expire"]);
    // Repeating the restart changes nothing.
    expect(view(await restart(h, "c2"))).toEqual(v);

    expect((await press(h, "again")).ok).toBe(true);
    expect(h.gw.count("create")).toBe(2);
    expect(new Set(h.gw.created.map((c) => c.idempotencyKey)).size).toBe(2);
    expect(h.store.load()?.payment?.attempts).toBe(2);
  });

  it("restarts a stay that is already payment_failed, and never discards a payment that went through", async () => {
    const failed = setup({ scenario: "unpaid" });
    await payAndReturn(failed);
    expect(view(await restart(failed)).state).toBe("ready_for_payment");

    const paid = setup();
    await ready(paid);
    await press(paid);
    const v = view(await restart(paid));
    expect(v).toMatchObject({ state: "booking", payment: { status: "paid" } });
    await paid.service.alarm();
    expect(paid.bookCalls).toHaveLength(1);
  });

  it("goes to expired, and closes the registry slot, when the hold ran out while the guest was away", async () => {
    const h = setup({ scenario: "cancelled" });
    await ready(h);
    await press(h);
    const expiresAt = h.store.load()?.expiresAt ?? 0;
    h.clock.advance(expiresAt - h.clock.now() + 1);
    const v = view(await restart(h));
    expect(v.state).toBe("expired");
    expect(h.registry.close).toBe(1);
  });

  it("is refused from a booking, and keeps the stay in paying when the session cannot be read", async () => {
    const h = setup();
    await payAndReturn(h);
    expect(refused(await restart(h)).status).toBe(409);

    const down = setup({ gateway: { retrieveSession: async () => Promise.reject(new PaymentGatewayError({ kind: "timeout" })) } });
    await ready(down);
    await press(down);
    expect(refused(await restart(down)).status).toBe(504);
    expect(view(down.service.get(OWNER)).state).toBe("paying");
  });
});

describe("refund after a booking that definitely failed", () => {
  it.each(["book-failed", "balance-short"] as const)("refunds the charge exactly once when the booking is %s, and records it", async (scenario) => {
    const h = setup();
    await payAndReturn(h, `nd-fixture-offer-${scenario}`);
    await h.service.alarm();
    const v = view(h.service.get(OWNER));
    expect(v).toMatchObject({ state: "booking_failed", failure: "booking_failed", payment: { mode: "stripe-test", status: "refunded" } });
    expect(h.gw.count("refund")).toBe(1);
    expect(h.store.load()?.payment).toMatchObject({ status: "refunded", chargeRef: expect.stringMatching(/^pi_test_/), refundRef: expect.stringMatching(/^re_test_/) });
    expect(h.store.load()?.refundAt ?? null).toBeNull();
    for (let i = 0; i < 3; i += 1) {
      h.clock.advance(REFUND_RETRY_MS * 2);
      await h.service.alarm();
      await check(h, `again-${i}`);
    }
    expect(h.gw.count("refund")).toBe(1);
    expect(h.registry.close).toBe(1);
    expect(h.bookCalls).toHaveLength(1);
    expect(h.gw.refunds[0]).toContain(SAMPLE_STAY_ID);
  });

  it("takes a paid stay whose booking still reads processing as booked, once, with no refund", async () => {
    const h = setup();
    await payAndReturn(h, "nd-fixture-offer-book-pending");
    await h.service.alarm();
    expect(view(h.service.get(OWNER))).toMatchObject({
      state: "confirmed",
      payment: { status: "paid" },
      booking: { code: "nd-fixture-booking.book-pending", status: "confirmed" },
    });
    h.clock.advance(SETTLE_POLL_MS);
    await h.service.alarm();
    expect(h.bookCalls).toHaveLength(1);
    expect(h.gw.count("refund")).toBe(0);
    expect(h.registry.close).toBe(1);
  });

  it("keeps the charge and the hold on an unknown outcome: a timeout with no booking found", async () => {
    for (const offer of ["book-unplaced"]) {
      const h = setup();
      await payAndReturn(h, `nd-fixture-offer-${offer}`);
      await h.service.alarm();
      for (let i = 0; i < 3; i += 1) {
        h.clock.advance(SETTLE_POLL_MS);
        await h.service.alarm();
      }
      expect(h.gw.count("refund")).toBe(0);
      expect(view(h.service.get(OWNER))).toMatchObject({ state: "booking", payment: { status: "paid" } });
      expect(h.store.load()?.refundAt ?? null).toBeNull();
      expect(h.bookCalls).toHaveLength(1);
      expect(h.registry.close).toBe(0);
    }
  });

  it("never refunds a stay that was not paid by card", async () => {
    const h = setup({ deps: { paymentProvider: "test-balance" } });
    await ready(h, "nd-fixture-offer-book-failed");
    await h.service.beginPayment(OWNER, { acceptTerms: true }, "c", ORIGIN);
    await h.service.alarm();
    expect(view(h.service.get(OWNER))).toMatchObject({ state: "booking_failed", payment: { mode: "test-balance", status: "failed" } });
    expect(h.gw.count("refund")).toBe(0);
  });

  it("retries a refund that failed, with the same key, and leaves the failure visible as a paid charge until it works", async () => {
    let failing = true;
    const inner = createFixtureGateway();
    const h = setup({ gateway: { refund: async (input) => (failing ? Promise.reject(new PaymentGatewayError({ kind: "network" })) : inner.refund(input)) } });
    await payAndReturn(h, "nd-fixture-offer-book-failed");
    await h.service.alarm();
    expect(view(h.service.get(OWNER))).toMatchObject({ state: "booking_failed", payment: { status: "paid" } });
    expect(h.partnerLogs.map((e) => e.event)).toContain("refund_failed");
    failing = false;
    h.clock.advance(REFUND_RETRY_MS);
    await h.service.alarm();
    expect(view(h.service.get(OWNER)).payment.status).toBe("refunded");
    expect(new Set(h.gw.refunds).size).toBe(1);
  });
});

describe("no key and no raw provider text leave the service", () => {
  it("keeps both out of every result, view and log across a whole paid, failed and refunded run", async () => {
    const leaky = new PaymentGatewayError({ kind: "http", status: 500 });
    leaky.message = `${KEY} ${RAW_STRIPE_TEXT}`;
    const h = setup({ gateway: { refund: async () => Promise.reject(leaky) } });
    const seen: unknown[] = [];
    await ready(h, "nd-fixture-offer-book-failed");
    seen.push(await press(h), await check(h), await check(h, "c2"));
    await h.service.alarm();
    h.clock.advance(REFUND_RETRY_MS);
    await h.service.alarm();
    seen.push(h.service.get(OWNER), await restart(h), h.partnerLogs, h.logs);
    const text = JSON.stringify(seen);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(RAW_STRIPE_TEXT);
    // The refund failure is logged by event and status alone.
    expect(h.partnerLogs.filter((e) => e.event === "refund_failed").every((e) => Object.keys(e).sort().join() === "correlationId,event,partnerStatus,route")).toBe(true);
  });
});

describe("alarm times", () => {
  it("wakes at refundAt while it is before the purge", () => {
    const base = { state: "booking_failed", expiresAt: T0 + 1_000, purgeAt: T0 + 86_400_000 } as const;
    expect(nextAlarmAt({ ...base, refundAt: T0 + 60_000 })).toBe(T0 + 60_000);
    expect(nextAlarmAt({ ...base, refundAt: null })).toBe(base.purgeAt);
    expect(nextAlarmAt({ ...base, settleAt: T0 + 3_000, refundAt: T0 + 60_000 })).toBe(T0 + 3_000);
    expect(nextAlarmAt({ ...base, refundAt: base.purgeAt + 1 })).toBe(base.purgeAt);
  });
});
