import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";

// The stay flow in fixture mode (spec 06, task 9.1), with the trials hotel (destination nd-fixture-trials, hotel
// nd-h-trials) whose offers each select a scenario: nd-fixture-offer-<cart-price | prebook-up | prebook-down | slips |
// quiet | busy | rejected | cart-fails | gone>; any other offer is the happy path to ready_for_payment.
//
// Two parts. "Payment page" walks the stay to ready_for_payment through the stay API with the browser's own
// session, then checks the payment page in the browser: these run today. "Whole flow" drives the same steps through
// the room door and the ledger; it waits for the room door (spec 05) and the ledger UI (spec 06 lane B) on main.

const WIDGET_STUB = `
window.turnstile = {
  render(_container, options) { setTimeout(() => options.callback("XXXX.DUMMY.TOKEN.XXXX"), 0); return "w"; },
  remove() {},
};
`;
// Cloudflare's published dummy token, which the Worker checks with the published test secret in e2e.
const DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
const TRIALS = { destination: "nd-fixture-trials", hotel: "nd-h-trials", happy: "nd-trials-offer-1" };

/** A local calendar date `days` from today. */
function iso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const SEARCH = { checkIn: iso(20), checkOut: iso(22), rooms: [{ adults: 2, children: [] as number[] }], currency: "USD" as const };

// Invented guest data, the same shape the Worker tests use. Offer rooms are numbered from 1, as on staging, and the
// title is one the partner lists (no Mx).
const TRAVELERS = [
  { room: 1, type: "adult", values: { title: "Ms", first_name: "Ada", last_name: "Lantern" } },
  { room: 1, type: "adult", values: { title: "Dr", first_name: "Bram", last_name: "Quill" } },
];
const CONTACT = {
  values: {
    title: "Ms",
    first_name: "Ada",
    last_name: "Lantern",
    email: "ada@example.test",
    phone: "+44 20 7946 0000",
    country_code: "GB",
    address: "1 Lamp Street",
    city: "Brindle Bay",
    postcode: "BB1 1AA",
  },
};

interface View {
  stayId: string;
  state: string;
  expiresAt: string;
  total: { amount: number; currency: string };
}

async function open(page: Page, level: FrightLevel) {
  // POST /api/session is limited per client IP; each test claims its own address.
  const [a, b, c] = randomBytes(3);
  // On the context, so the stay API calls made with page.request carry it too.
  await page.context().setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) =>
    route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }),
  );
  await page.route("https://img.example.test/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
}

async function call<T>(api: APIRequestContext, method: "GET" | "POST" | "PUT", path: string, data?: unknown): Promise<T> {
  const res = await api.fetch(path, { method, ...(data === undefined ? {} : { data }) });
  expect(res.status(), `${method} ${path}: ${await res.text()}`).toBeLessThan(300);
  const text = await res.text();
  return (text === "" ? undefined : (JSON.parse(text) as { data: T }).data) as T;
}

/** The browser's session, a trials search and a stay for `offerId`, through the stay API. */
async function createStay(page: Page, offerId: string): Promise<View> {
  const api = page.request;
  await call(api, "POST", "/api/session", { token: DUMMY_TOKEN });
  const search = await call<{ searchId: string }>(api, "POST", "/api/search", {
    location: { id: TRIALS.destination, type: "place_id" },
    ...SEARCH,
  });
  return call<View>(api, "POST", "/api/stays", { propertyId: TRIALS.hotel, searchId: search.searchId, offerId, search: SEARCH });
}

/** Travelers and contact saved, then prebook: the view the prebook returns. */
async function toPrebook(page: Page, offerId: string): Promise<View> {
  const api = page.request;
  const { stayId } = await createStay(page, offerId);
  await call(api, "GET", `/api/stays/${stayId}/fields`);
  await call(api, "PUT", `/api/stays/${stayId}/travelers`, { travelers: TRAVELERS });
  await call(api, "PUT", `/api/stays/${stayId}/contact`, CONTACT);
  return call<View>(api, "POST", `/api/stays/${stayId}/prebook`, {});
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join(" | ")}]`);
}

const payButton = (page: Page) => page.getByRole("button", { name: /^Pay the ferryman, pay USD\s[\d,.]+ and book$/ });

test.describe("Payment page", () => {
  for (const level of FRIGHT_LEVELS) {
    test(`a stay in ready_for_payment shows the bill and an inactive Pay control at ${level}`, async ({ page }) => {
      await open(page, level);
      const view = await toPrebook(page, TRIALS.happy);
      expect(view.state).toBe("ready_for_payment");
      await page.goto(`/payment/${view.stayId}`);

      const plate = page.getByRole("heading", { level: 1, name: "Pay the ferryman Payment" });
      await expect(plate).toBeFocused();
      await expect(page.locator("html")).toHaveAttribute("data-fright", level);
      // R06.8.1: hotel, dates and nights, party, room and board, total, closet, curse clause, lead guest, email.
      await expect(page.getByText(/ to .+, 2 nights$/)).toBeVisible();
      await expect(page.getByText("1 room, 2 adults")).toBeVisible();
      await expect(page.getByText("Room 1", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Skeletons in the closet Taxes and fees" })).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByText("Due at the hotel (not included in the total)")).toBeVisible();
      await expect(page.getByRole("heading", { level: 2, name: /^The curse clause/ })).toBeVisible();
      await expect(page.getByText("Ada Lantern")).toBeVisible();
      await expect(page.getByText("ada@example.test")).toBeVisible();
      await expect(page.getByText(/^Held until \d\d:\d\d/)).toBeVisible();

      // R06.8.3, R06.8.4: named, marked for the agent bridge, inactive with its reason, and a press does nothing.
      const pay = payButton(page);
      await expect(pay).toHaveText("Pay the ferryman");
      await expect(pay).toHaveAttribute("data-agent-confirm", "Charges the card and books the room");
      await expect(pay).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByText(/Card payment opens in the next release/)).toBeVisible();
      const calls: string[] = [];
      page.on("request", (req) => calls.push(req.url()));
      await pay.click({ force: true });
      await page.waitForTimeout(300);
      expect(calls).toEqual([]);
      await expect(page).toHaveURL(new RegExp(`/payment/${view.stayId}$`));

      expect(await axe(page)).toEqual([]);
    });
  }

  test("reduced motion: nothing animates on the page", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "dusk");
    const view = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${view.stayId}`);
    await expect(payButton(page)).toBeVisible();
    await page.waitForTimeout(400);
    const running = await page.evaluate(() =>
      document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().duration ?? 0) !== 0).length,
    );
    expect(running).toBe(0);
    expect(await axe(page)).toEqual([]);
  });

  test("keyboard only: Pay is reachable and announced, and Change guest details starts again at this hotel", async ({ page }) => {
    await open(page, "dusk");
    const view = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${view.stayId}`);
    await expect(payButton(page)).toBeVisible();

    const change = page.getByRole("button", { name: "Change guest details" });
    for (let i = 0; i < 40 && !(await change.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press("Tab");
    await expect(change).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(change).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/Guest details are locked once the price has been checked\./)).toBeVisible();

    await page.keyboard.press("Tab");
    const restart = page.getByRole("button", { name: "Start again with this hotel" });
    await expect(restart).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(payButton(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/payment/${view.stayId}$`));

    await restart.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/hotel/${TRIALS.hotel}\\?`));
    expect(page.url()).not.toContain("searchId");
  });

  for (const [offer, label] of [
    ["nd-fixture-offer-prebook-up", "rise"],
    ["nd-fixture-offer-prebook-down", "fall"],
  ] as const) {
    test(`a prebook price ${label}, once accepted, is the total on the payment page`, async ({ page }) => {
      await open(page, "dusk");
      const changed = await toPrebook(page, offer);
      expect(changed.state).toBe("price_changed");
      const ready = await call<View>(page.request, "POST", `/api/stays/${changed.stayId}/acknowledge-price`, { total: changed.total });
      expect(ready.state).toBe("ready_for_payment");
      await page.goto(`/payment/${ready.stayId}`);
      const amount = (ready.total.amount / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 });
      await expect(page.getByRole("button", { name: `Pay the ferryman, pay USD\u00a0${amount} and book` })).toBeVisible();
    });
  }

  test("phone width: the hold, total and Pay stay pinned in view, and focus is not hidden behind them", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "dusk");
    const view = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${view.stayId}`);
    const pay = payButton(page);
    await expect(pay).toBeVisible();
    // Before any scrolling the page is taller than the screen and the bar sits on the bottom edge.
    const bar = page.locator('[data-slot="payment-page"] [data-part="foot"]');
    const box = await bar.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBeLessThanOrEqual(844);
    expect(box?.y ?? 0).toBeGreaterThan(844 / 2);
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Keyboard focus on the last sheet control is scrolled clear of the bar, not under it.
    const change = page.getByRole("button", { name: "Change guest details" });
    for (let i = 0; i < 40 && !(await change.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press("Tab");
    await expect(change).toBeFocused();
    const target = await change.boundingBox();
    const barNow = await bar.boundingBox();
    expect((target?.y ?? 0) + (target?.height ?? 0)).toBeLessThanOrEqual(barNow?.y ?? 0);
  });

  test("a stay still in the ledger is sent there", async ({ page }) => {
    await open(page, "dusk");
    const view = await createStay(page, TRIALS.happy);
    await page.goto(`/payment/${view.stayId}`);
    await expect(page).toHaveURL(new RegExp(`/ledger/${view.stayId}$`));
  });

  test("prebook error items: this room slipped away, with no guest details", async ({ page }) => {
    await open(page, "dusk");
    const view = await toPrebook(page, "nd-fixture-offer-slips");
    expect(view.state).toBe("failed");
    await page.goto(`/payment/${view.stayId}`);
    await expect(page.getByRole("heading", { level: 1, name: "This room slipped away The room is no longer available" })).toBeVisible();
    await expect(page.getByText("Ada Lantern")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Search again" })).toHaveAttribute("href", new RegExp(`^/hotel/${TRIALS.hotel}\\?`));
    expect(await axe(page)).toEqual([]);
  });

  test("lapse by clock: the page lapses at expiresAt on the guest's clock", async ({ page }) => {
    await open(page, "dusk");
    await page.clock.install();
    const view = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${view.stayId}`);
    await expect(payButton(page)).toBeVisible();
    await page.clock.fastForward(Date.parse(view.expiresAt) - Date.now() + 61_000);
    await expect(page.getByRole("heading", { level: 1, name: "The hold has lapsed Your room is no longer held" })).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
  });

  test("an unknown stay: no such door on this floor", async ({ page }) => {
    await open(page, "dusk");
    await page.goto("/payment/0b6f3c2e-7d41-4a8e-9c55-2f1e8d7a6b90");
    await expect(page.getByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
  });
});

// The whole flow through the UI. TODO(9.1): enable once the room door (spec 05, "Take this key" calling createStay)
// and the ledger (spec 06 lane B) are on main; the steps below follow the spec flow and the design copy.
const WAITING = "waits for the room door (spec 05) and the ledger UI (spec 06 lane B) on main";

async function knockForTrials(page: Page) {
  await page.goto("/");
  await page.getByRole("combobox", { name: /^Where/ }).fill("trials");
  await page.getByRole("option", { name: /The Trial Rooms/ }).click();
  await page.getByRole("button", { name: /^Knock/ }).click();
  await page.getByRole("option", { name: /Trial/ }).first().click();
  await page.getByRole("button", { name: /^Open the door/ }).click();
}

async function takeKey(page: Page, offerId: string) {
  await page.locator(`[data-offer-id="${offerId}"]`).click();
  await page.getByRole("button", { name: "Take this key, reserve this room" }).click();
  await expect(page).toHaveURL(/\/ledger\//);
}

async function signLedger(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: /^Sign the ledger/ })).toBeFocused();
  const lead = page.getByRole("group", { name: /^Room 1/ });
  await lead.getByLabel(/^Given name/).first().fill("Ada");
  await lead.getByLabel(/^Family name/).first().fill("Lantern");
  await page.getByRole("button", { name: "Save guests" }).click();
  await page.getByLabel(/^Email address/).fill("ada@example.test");
  await page.getByRole("button", { name: "Continue to payment" }).click();
}

test.describe("Whole flow", () => {
  for (const level of FRIGHT_LEVELS) {
    test(`room door, ledger, prebook, payment page at ${level}, with axe on every page`, async ({ page }) => {
      test.fixme(true, WAITING);
      await open(page, level);
      await knockForTrials(page);
      expect(await axe(page)).toEqual([]);
      await takeKey(page, TRIALS.happy);
      expect(await axe(page)).toEqual([]);
      await signLedger(page);
      await expect(page).toHaveURL(/\/payment\//);
      await expect(payButton(page)).toHaveAttribute("aria-disabled", "true");
      expect(await axe(page)).toEqual([]);
    });
  }

  test("cart price change accepted, back to the ledger", async ({ page }) => {
    test.fixme(true, WAITING);
    await open(page, "dusk");
    await knockForTrials(page);
    await takeKey(page, "nd-fixture-offer-cart-price");
    await expect(page.getByRole("alertdialog", { name: "The price has shifted" })).toBeVisible();
    await page.getByRole("button", { name: "Accept new price" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^Sign the ledger/ })).toBeVisible();
  });

  test("prebook price rise accepted, and a fall shown as a saving", async ({ page }) => {
    test.fixme(true, WAITING);
    await open(page, "dusk");
    await knockForTrials(page);
    await takeKey(page, "nd-fixture-offer-prebook-up");
    await signLedger(page);
    await expect(page.getByText(/^Up USD/)).toBeVisible();
    await page.getByRole("button", { name: "Accept new price" }).click();
    await expect(payButton(page)).toBeVisible();
  });

  test("prebook error items: this room slipped away", async ({ page }) => {
    test.fixme(true, WAITING);
    await open(page, "dusk");
    await knockForTrials(page);
    await takeKey(page, "nd-fixture-offer-slips");
    await signLedger(page);
    await expect(page.getByRole("heading", { level: 1, name: /^This room slipped away/ })).toBeVisible();
  });

  test("prebook 429: the spirits are restless, with a countdown", async ({ page }) => {
    test.fixme(true, WAITING);
    await open(page, "dusk");
    await knockForTrials(page);
    await takeKey(page, "nd-fixture-offer-busy");
    await signLedger(page);
    await expect(page.getByText(/Try again in \d+ seconds/)).toBeVisible();
  });

  test("contact rejected on the postcode", async ({ page }) => {
    test.fixme(true, WAITING);
    await open(page, "dusk");
    await knockForTrials(page);
    await takeKey(page, "nd-fixture-offer-rejected");
    await signLedger(page);
    await expect(page.getByLabel(/^Postcode/)).toHaveAttribute("aria-invalid", "true");
  });

  test("the whole flow by keyboard only", async ({ page }) => {
    test.fixme(true, WAITING);
    await open(page, "lights-on");
    await knockForTrials(page);
  });
});
