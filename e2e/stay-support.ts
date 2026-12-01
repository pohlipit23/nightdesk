// Shared steps for the stay suites (stay-flow.spec.ts, ledger-scenarios.spec.ts), fixture mode. Not a spec file.
//
// The trials hotel (destination nd-fixture-trials, hotel nd-h-trials) has one room per scenario, each with one offer
// whose id selects it: nd-fixture-offer-<cart-price | prebook-up | prebook-down | slips | quiet | busy | rejected |
// cart-fails | gone | balance-short | book-failed | book-pending | book-quiet | book-unplaced | pay-cancelled | pay-expired |
// pay-unpaid>; nd-trials-offer-1 is the happy path to ready_for_payment. The pay-* offers choose how the fixture card gateway
// answers (stripe-test only, e2e/stripe-payment.spec.ts); any other offer is a paid session. All guest data here is invented.
import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import type { FrightLevel } from "../src/theme/tokens";

const WIDGET_STUB = `
window.turnstile = {
  render(_container, options) { setTimeout(() => options.callback("XXXX.DUMMY.TOKEN.XXXX"), 0); return "w"; },
  remove() {},
};
`;
// Cloudflare's published dummy token, which the Worker checks with the published test secret in e2e.
export const DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

export const TRIALS = { destination: "nd-fixture-trials", place: "The Trial Rooms", hotel: "nd-h-trials", happy: "nd-trials-offer-1" } as const;

/** The trials room that carries each scenario's offer, as the room door names its plate. */
export const TRIAL_ROOMS: Readonly<Record<string, string>> = {
  "nd-trials-offer-1": "Trial Twin",
  "nd-fixture-offer-cart-price": "Trial Twin, price rises at the hold",
  "nd-fixture-offer-prebook-up": "Trial Twin, price rises at the check",
  "nd-fixture-offer-prebook-down": "Trial Twin, price falls at the check",
  "nd-fixture-offer-slips": "Trial Twin, slips away at the check",
  "nd-fixture-offer-quiet": "Trial Twin, the line goes quiet",
  "nd-fixture-offer-busy": "Trial Twin, the spirits are restless",
  "nd-fixture-offer-rejected": "Trial Twin, postcode refused",
  "nd-fixture-offer-cart-fails": "Trial Twin, the hold fails",
  "nd-fixture-offer-gone": "Trial Twin, the cart vanishes",
  "nd-fixture-offer-balance-short": "Trial Twin, the balance is short",
  "nd-fixture-offer-book-failed": "Trial Twin, the hotel refuses the booking",
  "nd-fixture-offer-book-pending": "Trial Twin, the booking waits",
  "nd-fixture-offer-book-quiet": "Trial Twin, the booking line goes quiet",
  "nd-fixture-offer-book-unplaced": "Trial Twin, the booking is not placed",
  "nd-fixture-offer-pay-cancelled": "Trial Twin, the guest turns back from the hosted page",
  "nd-fixture-offer-pay-expired": "Trial Twin, the hosted page runs out",
  "nd-fixture-offer-pay-unpaid": "Trial Twin, the hosted page takes nothing",
};

export const SIZES = { wide: { width: 1440, height: 900 }, narrow: { width: 390, height: 844 } } as const;
export type Size = keyof typeof SIZES;

// One reading of the clock for the whole run, so a pair of dates never straddles local midnight.
const TODAY = new Date();

/** A local calendar date `days` from today. */
export function iso(days: number): string {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "14/12/2026": the search door's date fields read day, month, year in en-GB. */
export const typedDate = (days: number) => iso(days).split("-").reverse().join("/");

export const SEARCH = { checkIn: iso(20), checkOut: iso(22), rooms: [{ adults: 2, children: [] as number[] }], currency: "USD" as const };

// Offer rooms are numbered from 1, as on staging, and every title is one the partner lists (Mr, Ms, Mrs, Dr). Only the
// lead guest writes anything (spec 06, amended 2026-11-21, owner UAT): the other guest carries no values, and the
// contact is the lead guest's title and names plus the email.
export const LEAD = { title: "Ms", first_name: "Ada", last_name: "Lantern", email: "ada@example.test" } as const;
export const TRAVELERS = [
  { room: 1, type: "adult", values: { title: LEAD.title, first_name: LEAD.first_name, last_name: LEAD.last_name } },
  { room: 1, type: "adult", values: {} },
];
export const CONTACT = { values: { ...LEAD } };

export interface View {
  stayId: string;
  state: string;
  expiresAt: string;
  total: { amount: number; currency: string };
  contactEmail: string | null;
  priceChange: { resumeTo: string } | null;
}

/** A fresh client address (POST /api/session is limited per IP), the Turnstile stub, test images, the fright level. */
export async function open(page: Page, level: FrightLevel, size: Size = "wide", paymentProvider: "test-balance" | "stripe-test" = "test-balance") {
  // A reused local server may not be in fixture mode; these suites must never reach the live partner.
  const health = (await (await page.request.get("/api/health")).json()) as { fixtureMode?: boolean; paymentProvider?: string };
  expect(health.fixtureMode, "the e2e server must run in fixture mode").toBe(true);
  // playwright.config.ts starts one preview Worker per provider: `test-balance` for the main project and `stripe-test` for the
  // stripe-*.spec.ts project (task 3.4). A reused server started another way would book nothing, or book from the wrong place.
  expect(health.paymentProvider, `the e2e server must run with PAYMENT_PROVIDER=${paymentProvider}`).toBe(paymentProvider);
  const [a, b, c] = randomBytes(3);
  await page.setViewportSize(SIZES[size]);
  // On the context, so the stay API calls made with page.request carry it too.
  await page.context().setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) =>
    route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }),
  );
  await page.route("https://img.example.test/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#556"/></svg>',
    }),
  );
  await page.addInitScript((value) => window.localStorage.setItem("nd-fright", value), level);
}

export async function call<T>(api: APIRequestContext, method: "GET" | "POST" | "PUT", path: string, data?: unknown): Promise<T> {
  const res = await api.fetch(path, { method, ...(data === undefined ? {} : { data }) });
  const text = await res.text();
  expect(res.status(), `${method} ${path}: ${text}`).toBeLessThan(300);
  return (text === "" ? undefined : (JSON.parse(text) as { data: T }).data) as T;
}

/** The status and body of a stay API call, for the calls expected to fail. */
export async function raw(api: APIRequestContext, method: "GET" | "POST" | "PUT", path: string, data?: unknown) {
  const res = await api.fetch(path, { method, ...(data === undefined ? {} : { data }) });
  const text = await res.text();
  return { status: res.status(), body: text === "" ? undefined : (JSON.parse(text) as unknown) };
}

/** The browser's session and a trials search through the API: the searchId a stay is made from. */
async function trialsSearch(page: Page): Promise<string> {
  await call(page.request, "POST", "/api/session", { token: DUMMY_TOKEN });
  const search = await call<{ searchId: string }>(page.request, "POST", "/api/search", {
    location: { id: TRIALS.destination, type: "place_id" },
    ...SEARCH,
  });
  return search.searchId;
}

/** A stay for `offerId` through the stay API, with the browser's own session. */
export async function createStay(page: Page, offerId: string) {
  const searchId = await trialsSearch(page);
  return raw(page.request, "POST", "/api/stays", { propertyId: TRIALS.hotel, searchId, offerId, search: SEARCH });
}

/** A stay for `offerId`, opened in the ledger. */
export async function toLedger(page: Page, offerId: string): Promise<string> {
  const created = await createStay(page, offerId);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const stayId = (created.body as { data: View }).data.stayId;
  await page.goto(`/ledger/${stayId}`);
  return stayId;
}

/** Travelers and contact saved, then prebook, through the API: the view the prebook returns. */
export async function toPrebook(page: Page, offerId: string): Promise<View> {
  const created = await createStay(page, offerId);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const { stayId } = (created.body as { data: View }).data;
  await call(page.request, "GET", `/api/stays/${stayId}/fields`);
  await call(page.request, "PUT", `/api/stays/${stayId}/travelers`, { travelers: TRAVELERS });
  await call(page.request, "PUT", `/api/stays/${stayId}/contact`, CONTACT);
  return call<View>(page.request, "POST", `/api/stays/${stayId}/prebook`, {});
}

/**
 * Makes the app read every stay as one whose payment mode is `none`, the phase 1 mode (the deployed value until task 2.4):
 * the Pay control is closed and "Skip payment (demo)" shows. The e2e Worker runs `test-balance` (playwright.config.ts), so
 * the stay's own reads and answers are rewritten in the browser; nothing is changed on the Worker. Call it before the
 * first page of the stay loads. Only the browser's own requests are rewritten, never `page.request`.
 */
export async function asPaymentNone(page: Page) {
  await page.route(/\/api\/stays\/[^/?#]+(\/[a-z-]+)?(\?.*)?$/, async (route) => {
    // A read still on its way when the test ends has nowhere to go: that is not a failure of the test.
    try {
      const response = await route.fetch();
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        return await route.fulfill({ response });
      }
      const view = (body as { data?: { payment?: { mode?: string } } } | null)?.data;
      if (view?.payment) view.payment = { ...view.payment, mode: "none" };
      return await route.fulfill({ response, json: body });
    } catch (err) {
      if (!(err instanceof Error) || !/Test ended|closed|disposed/i.test(err.message)) throw err;
    }
  });
}

/**
 * Books a ready stay with no Pay press in the browser (spec lift-scare): the payment is posted through `page.request`
 * and the Worker settles it, as a stay booked in another tab or visit would be. Resolves once the stay is confirmed.
 */
export async function bookWithoutPress(page: Page, offerId: string, timeout = 30_000): Promise<StayRead> {
  const view = await toPrebook(page, offerId);
  expect(view.state).toBe("ready_for_payment");
  await call(page.request, "POST", `/api/stays/${view.stayId}/payment`, { acceptTerms: true });
  let stay = await readStay(page, view.stayId);
  const until = Date.now() + timeout;
  while (stay.state !== "confirmed" && Date.now() < until) {
    await page.waitForTimeout(500);
    stay = await readStay(page, view.stayId);
  }
  expect(stay.state).toBe("confirmed");
  return stay;
}

/** Records whether the lift's scare overlay was ever put into the document. Call it before the page that may show it loads. */
export async function watchScare(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __nd_scared: boolean };
    w.__nd_scared = false;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches('[data-part="lift-scare"]') || node.querySelector('[data-part="lift-scare"]'))) w.__nd_scared = true;
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { __nd_scared: boolean }).__nd_scared);
}

/**
 * Waits until the scare covers the page while the Deed is under it: the overlay hidden from assistive technology with
 * nothing to focus, the Deed's heading focused, its booking code in the DOM and the polite region saying it is booked.
 */
export async function deedUnderScare(page: Page, timeout: number) {
  await page.waitForFunction(
    () => {
      const overlay = document.querySelector('[data-part="lift-scare"]');
      const heading = document.querySelector('[data-slot="deed"] h1');
      const code = document.querySelector('[data-slot="deed"] [data-part="code"]')?.textContent ?? "";
      const live = document.querySelector('[data-part="live"]')?.textContent ?? "";
      return (
        overlay?.getAttribute("aria-hidden") === "true" &&
        overlay.querySelector("a, button, input, [tabindex]") === null &&
        heading !== null &&
        document.activeElement === heading &&
        code.trim().length > 0 &&
        live.includes("Your booking is confirmed. The deed of stay is below.")
      );
    },
    undefined,
    { timeout, polling: 50 },
  );
}

/** The stay as the Worker holds it, for the pages that read it. */
export const readStay = (page: Page, stayId: string) => call<StayRead>(page.request, "GET", `/api/stays/${stayId}`);

export interface StayRead extends View {
  payment: { mode: string; status: string };
  booking: { code: string; status: string } | null;
  failure?: string;
}

/** Serious and critical axe violations on the page as it stands. */
export async function axe(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join(" | ")}]`);
}

/** The step from the ledger to payment: "Sign, continue to payment" (a thumb held to sign) at Witching Hour, "Continue to payment" at Lights On. */
export const continueButton = (page: Page) => page.getByRole("button", { name: /^(Sign, continue to payment|Continue to payment)$/ });

/**
 * Presses it as a keyboard guest does: Enter on the sign button signs at once; at Lights On it is a plain click.
 * `force` applies to that plain click only. The sign button is always pressed with Enter, which is its own keyboard
 * retry: a pending or held control ignores it, so a caller that presses again while the first press is in flight
 * (the duplicate-save case) gets the same protection without a forced pointer click.
 */
export async function pressContinue(page: Page, options: { force?: boolean } = {}) {
  const target = continueButton(page);
  if ((await target.getAttribute("data-sign")) !== null) {
    await target.focus();
    // The key goes to whatever has focus: say so if it is not the sign button (an inert ledger, say), rather than reporting a press that never happened.
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
  } else await target.click(options);
}

/**
 * Holds the first request that matches `url` until `release()` is called; any later one goes straight through.
 * `intercepted` settles once that first request has reached the route handler, so a test acts on the request being in
 * flight and not on a guess at how long it takes: a fixed delay is too short on a slow runner, and the request can finish
 * (and the page move on) before the test's next step lands.
 */
export async function holdFirstRequest(page: Page, url: string): Promise<{ intercepted: Promise<void>; release: () => void }> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let notify: () => void = () => undefined;
  const intercepted = new Promise<void>((resolve) => {
    notify = resolve;
  });
  let first = true;
  await page.route(url, async (route) => {
    if (!first) return route.continue();
    first = false;
    notify();
    await released;
    await route.continue();
  });
  return { intercepted, release };
}

export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const payButton = (page: Page) => page.getByRole("button", { name: /^Pay the ferryman, pay USD\s[\d,.]+ and book$/ });
export const ledgerHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Sign the ledger Guest details" });
export const paymentHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Pay the ferryman Payment" });

/** One ledger line by its input key: `lead.title`, `lead.given`, `lead.family` or `lead.email`. */
export const line = (page: Page, key: string): Locator => page.locator(`[data-key="${key}"]`);

export async function choose(page: Page, key: string, option: string) {
  await line(page, key).locator('[data-slot="select-trigger"]').click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

export async function type(page: Page, key: string, value: string) {
  await line(page, key).locator("input").fill(value);
}

/** The lead guest's four lines: a title from the partner's list, the two names and the email. */
export async function fillLead(page: Page) {
  await expect(line(page, "lead.given")).toBeVisible();
  await choose(page, "lead.title", LEAD.title);
  await type(page, "lead.given", LEAD.first_name);
  await type(page, "lead.family", LEAD.last_name);
  await type(page, "lead.email", LEAD.email);
}

/** Fill the lead guest's lines and sign (press Continue to payment). */
export async function signAndContinue(page: Page) {
  await fillLead(page);
  await pressContinue(page);
}

const hotelOption = (page: Page, index: number) => page.getByRole("listbox", { name: "Hotels" }).getByRole("option").nth(index);

/** / -> the search door, the trials destination and dates, Knock -> /results. */
export async function knockForTrials(page: Page) {
  await page.goto("/");
  await page.getByRole("combobox", { name: /destination/i }).click();
  await page.keyboard.type("trials");
  await page.getByRole("option", { name: TRIALS.place }).click();
  await page.getByRole("textbox", { name: "Check-in" }).click();
  await page.keyboard.type(typedDate(20));
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Check-out" }).click();
  await page.keyboard.type(typedDate(22));
  await page.keyboard.press("Enter");
  const knock = page.getByRole("button", { name: /search hotels/i });
  await expect(knock).not.toHaveAttribute("aria-disabled", "true");
  await knock.click();
  await page.waitForURL(/\/results\?/);
  await expect(page.locator('[data-slot="brass-plate"]')).toContainText(/hotels? found/, { timeout: 20_000 });
}

/** /results -> the trials hotel's door, opened from the list -> /hotel/nd-h-trials. */
export async function openTrialsDoor(page: Page) {
  await expect(hotelOption(page, 0)).toBeAttached({ timeout: 20_000 });
  await hotelOption(page, 0).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(new RegExp(`/hotel/${TRIALS.hotel}\\?`));
  // The heading first: the walk-in and the held-hall preview load lazily behind an empty fallback, so "no overlay" can be
  // true before one mounts. Once the room has taken focus the overlays are done, and their absence is a real check.
  // The lazy walk-in chunk plus a walk of up to 1.6 s can outlast the default 5 s on a loaded runner.
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused({ timeout: 10_000 });
  await expect(page.locator('[data-slot="walk-in"], [data-slot="held-hall"]')).toHaveCount(0, { timeout: 5000 });
  // The offers load on their own: the room plates, and the rooms and their rates beside the photographs on the house
  // overview the door opens on (amended 2026-11-22, hotel overview), are on the page before anyone looks at it.
  // Both are the Trial Twin's own: its plate, and its entry in the overview with a rate that can be taken there.
  await expect(page.getByRole("tab", { name: /^Trial Twin, sleeps / })).toBeVisible({ timeout: 20_000 });
  const trialTwin = page
    .getByRole("region", { name: "Rooms and rates" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name: "Trial Twin", exact: true }) });
  await expect(trialTwin).toHaveCount(1);
  await expect(trialTwin.locator('button[data-part="rate"]:enabled:not([aria-disabled="true"])').first()).toBeVisible();
}

/** The scenario room's plate, its key in hand, and "Take this key" -> /ledger/:stayId. Returns the stay id. */
export async function takeKey(page: Page, offerId: string): Promise<string> {
  const room = TRIAL_ROOMS[offerId] ?? "";
  await page.getByRole("tab", { name: new RegExp(`^${room.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, sleeps `) }).click();
  const key = page.getByRole("tabpanel").locator('[data-slot="listbox-item"][data-part="key"]:not([aria-disabled="true"])').first();
  await key.click();
  await expect(key.locator('[data-part="state"]')).toHaveText("in your hand");
  const [created] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/stays") && r.request().method() === "POST"),
    page.getByRole("button", { name: "Take this key, reserve this room" }).click(),
  ]);
  expect(created.status()).toBe(201);
  // The key in hand is the scenario's own offer, not another rate of the same room.
  expect((created.request().postDataJSON() as { offerId?: string }).offerId).toBe(offerId);
  await page.waitForURL(/\/ledger\/[^/?#]+$/);
  return decodeURIComponent(new URL(page.url()).pathname.split("/").pop() ?? "");
}
