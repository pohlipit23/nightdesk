import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { StayViewSchema, type FieldDef } from "../../shared/schemas/stay";
import { STAY_KEY, createDurableStore, createMemoryStore, isStayRecord, toView } from "./store";
import { sampleRecord } from "./test-support";

describe("toView", () => {
  it("leaves out everything that never leaves the object, and passes the shared schema", () => {
    const record = sampleRecord({
      fields: [{ key: "first_name", label: "Given name", scope: "traveler", required: true, type: "text" }],
      digests: { travelers: "d".repeat(64) },
    });
    const view = toView(record);
    expect(StayViewSchema.safeParse(view).success).toBe(true);
    const text = JSON.stringify(view);
    for (const secret of ["nd-shop-secret", record.ownerDigest, "fields", "digests", '"nd-search-0001"', "partnerSearchId", "shoppingId"]) {
      expect(text).not.toContain(secret);
    }
    expect(view.expiresAt).toBe(new Date(record.expiresAt).toISOString());
    expect(view.search.searchId).toBe(record.search.searchId);
  });

  it("exposes the contact email resolved from the stored fields, and passes the shared schema", () => {
    const fields: FieldDef[] = [
      { key: "first_name", label: "Given name", scope: "contact", required: true, type: "text" },
      { key: "email", label: "Email address", scope: "contact", required: true, type: "email" },
    ];
    const saved = toView(sampleRecord({ state: "contact_saved", fields, contact: { values: { first_name: "Ada", email: "ada@example.test" } } }));
    expect(saved.contactEmail).toBe("ada@example.test");
    expect(StayViewSchema.safeParse(saved).success).toBe(true);
    expect(toView(sampleRecord({ fields })).contactEmail).toBeNull();
  });

  it("turns an empty or blank hotel name into null", () => {
    expect(toView(sampleRecord({ hotelName: "" })).hotel.name).toBeNull();
    expect(toView(sampleRecord({ hotelName: "   " })).hotel.name).toBeNull();
    expect(toView(sampleRecord({ hotelName: null })).hotel.name).toBeNull();
    expect(toView(sampleRecord({ hotelName: " The Lantern Rooms " })).hotel.name).toBe("The Lantern Rooms");
  });

  it("reads a record from before payment as mode none with no booking", () => {
    const view = toView(sampleRecord());
    expect(view.payment).toEqual({ mode: "none", status: "unpaid" });
    expect(view.booking).toBeNull();
    expect(StayViewSchema.safeParse(view).success).toBe(true);
  });

  it("exposes only the mode, status and booking code of a payment, never a provider value", () => {
    const record = sampleRecord({
      state: "confirmed",
      payment: { mode: "stripe-test", status: "paid", stripeSessionId: "cs_test_nd_secret", chargeRef: "ch_nd_secret" },
      booking: { code: "ND-TEST-1", status: "confirmed" },
      bookStartedAt: 1_000,
      settleAt: 2_000,
    });
    const view = toView(record);
    expect(view.payment).toEqual({ mode: "stripe-test", status: "paid" });
    expect(view.booking).toEqual({ code: "ND-TEST-1", status: "confirmed" });
    expect(StayViewSchema.safeParse(view).success).toBe(true);
    const text = JSON.stringify(view);
    for (const secret of ["cs_test_nd_secret", "ch_nd_secret", "stripe_session", "chargeRef", "bookStartedAt", "settleAt", "nd-shop-secret", record.ownerDigest]) {
      expect(text).not.toContain(secret);
    }
  });

  it("returns copies, so a view never aliases the record", () => {
    const record = sampleRecord({ travelers: [{ room: 0, type: "adult", values: { first_name: "Ada" } }] });
    const view = toView(record);
    const first = view.travelers?.[0];
    if (first) first.values.first_name = "changed";
    expect(record.travelers?.[0]?.values.first_name).toBe("Ada");
  });
});

describe("stores", () => {
  it("rejects stored values that are not a version 1 record", () => {
    expect(isStayRecord(sampleRecord())).toBe(true);
    expect(isStayRecord({ ...sampleRecord(), version: 2 })).toBe(false);
    expect(isStayRecord({ ...sampleRecord(), state: "lost" })).toBe(false);
    expect(isStayRecord(null)).toBe(false);
  });

  it("accepts a record without the payment fields and rejects damaged ones", () => {
    const old: Record<string, unknown> = { ...sampleRecord() };
    for (const key of ["payment", "bookStartedAt", "booking", "settleAt"]) delete old[key];
    expect(isStayRecord(old)).toBe(true);
    expect(isStayRecord({ ...old, payment: { mode: "test-balance", status: "pending" }, booking: null, bookStartedAt: null, settleAt: null })).toBe(true);
    expect(isStayRecord({ ...old, payment: { mode: "wowpay", status: "pending" } })).toBe(false);
    expect(isStayRecord({ ...old, booking: { code: "has space", status: "confirmed" } })).toBe(false);
    expect(isStayRecord({ ...old, settleAt: "soon" })).toBe(false);
  });

  it("memory store clones on load and save and forgets on purge", async () => {
    const store = createMemoryStore();
    const record = sampleRecord();
    store.save(record);
    record.state = "expired";
    expect(store.load()?.state).toBe("held");
    await store.purge();
    expect(store.load()).toBeNull();
  });

  it("durable store keeps one record under one key and purge removes everything with the alarm", async () => {
    const ns = env.STAY_SESSION;
    const stub = ns.get(ns.idFromName(`store-test-${crypto.randomUUID()}`));
    await runInDurableObject(stub, async (_instance, state) => {
      const store = createDurableStore(state.storage);
      expect(store.load()).toBeNull();
      store.save(sampleRecord());
      expect(store.load()?.stayId).toBe(sampleRecord().stayId);
      expect(state.storage.kv.get(STAY_KEY)).toBeTruthy();
      state.storage.kv.put(STAY_KEY, { version: 9 });
      expect(store.load()).toBeNull();
      store.save(sampleRecord());
      await state.storage.setAlarm(Date.now() + 60_000);
      await store.purge();
      expect(store.load()).toBeNull();
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});
