import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import {
  axe,
  call,
  continueButton,
  asPaymentNone,
  CONTACT,
  createStay,
  knockForTrials,
  ledgerHeading,
  open,
  openTrialsDoor,
  payButton,
  paymentHeading,
  readStay,
  signAndContinue,
  takeKey,
  toPrebook,
  TRIALS,
  typedDate,
  line,
  type View,
} from "./stay-support";

// The stay flow in fixture mode (spec 06, task 9.1), with the trials hotel (e2e/stay-support.ts). Two parts.
// "Payment page" walks the stay to ready_for_payment through the stay API with the browser's own session, then checks
// the payment page in the browser. "Whole flow" drives every step through the UI: / -> Knock -> /results -> the
// door -> /hotel/:id -> take a key -> /ledger/:stayId -> the ledger -> prebook -> the price shift where the scenario
// has one -> /payment with the full breakdown and the inactive Pay control.

/** USD 300 as formatMoney writes it, from an amount in minor units. */
const usd = (minor: number) => `USD\u00a0${(minor / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;

/** The payment page as R06.8.1 to R06.8.4 ask for it, for the trials stay of two adults. */
async function expectBill(page: Page, stayId: string, mode: "none" | "test-balance" = "test-balance") {
  await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
  await expect(paymentHeading(page)).toBeFocused();
  await expect(page.getByText("The Trial Rooms", { exact: true })).toBeVisible();
  await expect(page.getByText(/ to .+, 2 nights$/)).toBeVisible();
  await expect(page.getByText("1 room, 2 adults")).toBeVisible();
  await expect(page.getByText("Room 1", { exact: true })).toBeVisible();
  await expect(page.getByText(/average per night, 2 nights$/)).toBeVisible();
  // The full breakdown is on the page from the start (owner decision), with the lines due at the hotel.
  await expect(page.getByRole("button", { name: "Skeletons in the closet Taxes and fees" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Due at the hotel (not included in the total)")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /^The curse clause/ })).toBeVisible();
  // A leaf of the book of accounts (amended 2026-11-22, owner feedback; before that the ledger's sheet, countersigned):
  // the same sentence of contract from the stay's own facts, then the guest's entries as written, and at the foot the thumbprint beside the desk's countersignature.
  const sheet = page.locator('[data-slot="payment-page"] [data-part="sheet"]');
  await expect(sheet.getByRole("heading", { level: 2, name: "The book of accounts Your stay and its price" })).toBeVisible();
  // (The scenario rooms are all named "Trial Twin" with a note after it, as the room door names its plate.)
  await expect(sheet.locator('[data-part="terms-clause"]')).toHaveText(
    /^Ada Lantern takes Trial Twin(, [^,]+)? at The Trial Rooms for two nights and agrees to the house rules, which are few and are enforced\.$/,
  );
  await expect(sheet.locator('[data-entry="name"] [data-part="entry-value"]')).toHaveText("Ada Lantern");
  // The email the Worker resolved from the contact field typed email.
  await expect(sheet.locator('[data-entry="email"] [data-part="entry-value"]')).toHaveText(CONTACT.values.email);
  await expect(sheet.getByText("Countersigned by the night desk")).toBeVisible();
  await expect(page.getByText(/^Held until \d\d:\d\d/)).toBeVisible();
  // R06.8.3, R06.8.4, R08.6.1, R08.6.2: named and marked for the agent bridge. With the test-balance provider the e2e Worker
  // runs, it is live: a press accepts the terms, the notice says test mode and there is no demo skip. Under `none` (the
  // deployed default until payment is switched on, read through `asPaymentNone`) it is inactive with its honest reason.
  const pay = payButton(page);
  await expect(pay).toHaveText("Pay the ferryman");
  await expect(pay).toHaveAttribute("data-agent-confirm", "Charges the card and books the room");
  if (mode === "none") {
    await expect(pay).toHaveAttribute("aria-disabled", "true");
    await expect(pay).toHaveAccessibleDescription(/Card payment opens in the next release/);
    await expect(page.getByRole("button", { name: /^Skip payment \(demo\)/ })).toBeVisible();
  } else {
    await expect(pay).not.toHaveAttribute("aria-disabled", "true");
    await expect(pay).toHaveAccessibleDescription("Pressing Pay accepts the cancellation terms shown above.");
    await expect(page.getByText("Test mode. No card is charged.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Skip payment/ })).toHaveCount(0);
  }
}

test.describe("Payment page", () => {
  for (const level of FRIGHT_LEVELS) {
    test(`a stay in ready_for_payment shows the bill and a live Pay control at ${level}, and loading it books nothing`, async ({ page }) => {
      await open(page, level);
      const view = await toPrebook(page, TRIALS.happy);
      expect(view.state).toBe("ready_for_payment");
      expect(view.contactEmail).toBe(CONTACT.values.email);
      const writes: string[] = [];
      page.on("request", (req) => {
        if (req.method() !== "GET") writes.push(`${req.method()} ${new URL(req.url()).pathname}`);
      });
      await page.goto(`/payment/${view.stayId}`);
      await expect(page.locator("html")).toHaveAttribute("data-fright", level);
      await expectBill(page, view.stayId);
      await page.waitForTimeout(300);
      expect(writes).toEqual([]);
      expect((await readStay(page, view.stayId)).state).toBe("ready_for_payment");
      expect(await axe(page)).toEqual([]);
    });

    test(`a stay whose payment mode is none shows the bill and an inactive Pay control at ${level}`, async ({ page }) => {
      await open(page, level);
      await asPaymentNone(page);
      const view = await toPrebook(page, TRIALS.happy);
      expect(view.state).toBe("ready_for_payment");
      await page.goto(`/payment/${view.stayId}`);
      await expect(page.locator("html")).toHaveAttribute("data-fright", level);
      await expectBill(page, view.stayId, "none");

      const calls: string[] = [];
      page.on("request", (req) => calls.push(req.url()));
      await payButton(page).click({ force: true });
      await page.waitForTimeout(300);
      expect(calls).toEqual([]);
      await expect(page).toHaveURL(new RegExp(`/payment/${view.stayId}$`));

      expect(await axe(page)).toEqual([]);
    });
  }

  // Amended 2026-11-22 (owner ruling): Lights On, not the OS reduced-motion setting, is what stops the motion.
  test("Lights On: nothing animates on the page", async ({ page }) => {
    await open(page, "lights-on");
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

  // Run as a stay whose mode is none: a press on a live Pay books (the keyboard walk to the Deed is in payment-flow.spec.ts),
  // and this test is about the closed control doing nothing.
  test("keyboard only: Pay is reachable and announced, and Change guest details starts again at this hotel", async ({ page }) => {
    await open(page, "witching-hour");
    await asPaymentNone(page);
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
    // On past the closet's own toggle to Pay, in page order.
    const pay = payButton(page);
    for (let i = 0; i < 6 && !(await pay.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press("Tab");
    await expect(pay).toBeFocused();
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
      await open(page, "witching-hour");
      const changed = await toPrebook(page, offer);
      expect(changed.state).toBe("price_changed");
      const ready = await call<View>(page.request, "POST", `/api/stays/${changed.stayId}/acknowledge-price`, { total: changed.total });
      expect(ready.state).toBe("ready_for_payment");
      await page.goto(`/payment/${ready.stayId}`);
      await expect(page.getByRole("button", { name: `Pay the ferryman, pay ${usd(ready.total.amount)} and book` })).toBeVisible();
    });
  }

  test("phone width: the hold, total and Pay stay pinned in view, and focus is not hidden behind them", async ({ page }) => {
    await open(page, "witching-hour", "narrow");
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

    // Keyboard focus on every sheet control (Change guest details, the closet) is scrolled clear of the bar, not under it
    // (amended 2026-11-22: Change guest details now sits with the entries near the top of the sheet, so every control is checked).
    const sheet = page.locator('[data-slot="payment-page"] [data-part="sheet"]');
    let checked = 0;
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus");
      if ((await sheet.locator(":focus").count()) === 0) continue;
      const target = await focused.boundingBox();
      const barNow = await bar.boundingBox();
      expect((target?.y ?? 0) + (target?.height ?? 0)).toBeLessThanOrEqual(barNow?.y ?? 0);
      checked += 1;
    }
    expect(checked).toBeGreaterThanOrEqual(2);
  });

  test("a stay still in the ledger is sent there", async ({ page }) => {
    await open(page, "witching-hour");
    const created = await createStay(page, TRIALS.happy);
    const { stayId } = (created.body as { data: View }).data;
    await page.goto(`/payment/${stayId}`);
    await expect(page).toHaveURL(new RegExp(`/ledger/${stayId}$`));
  });

  test("a price change waiting at the payment page: the dialog over the bill, Pay held until it is answered", async ({ page }) => {
    await open(page, "witching-hour");
    const changed = await toPrebook(page, "nd-fixture-offer-prebook-up");
    await page.goto(`/payment/${changed.stayId}`);
    const dialog = page.getByRole("alertdialog", { name: "The price has shifted" });
    await expect(dialog).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(payButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(payButton(page)).toHaveAccessibleDescription("Accept the new price or choose another room first");
    expect(await axe(page)).toEqual([]);
    await page.getByRole("region", { name: "Price change" }).getByRole("button", { name: "Accept new price" }).click();
    await expect(page.getByRole("region", { name: "Price change" })).toHaveCount(0);
    await expect(payButton(page)).toHaveAccessibleDescription("Pressing Pay accepts the cancellation terms shown above.");
    await expect(payButton(page)).not.toHaveAttribute("aria-disabled", "true");
  });

  test("prebook error items: this room slipped away, with no guest details", async ({ page }) => {
    await open(page, "witching-hour");
    const view = await toPrebook(page, "nd-fixture-offer-slips");
    expect(view.state).toBe("failed");
    await page.goto(`/payment/${view.stayId}`);
    await expect(page.getByRole("heading", { level: 1, name: "This room slipped away The room is no longer available" })).toBeVisible();
    await expect(page.getByText("Ada Lantern")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Search again" })).toHaveAttribute("href", new RegExp(`^/hotel/${TRIALS.hotel}\\?`));
    expect(await axe(page)).toEqual([]);
  });

  test("lapse by clock: the page lapses at expiresAt on the guest's clock", async ({ page }) => {
    await open(page, "witching-hour");
    await page.clock.install();
    const view = await toPrebook(page, TRIALS.happy);
    await page.goto(`/payment/${view.stayId}`);
    await expect(payButton(page)).toBeVisible();
    await page.clock.fastForward(Date.parse(view.expiresAt) - Date.now() + 61_000);
    await expect(page.getByRole("heading", { level: 1, name: "The hold has lapsed Your room is no longer held" })).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
  });

  test("an unknown stay: no such door on this floor", async ({ page }) => {
    await open(page, "witching-hour");
    await page.goto("/payment/0b6f3c2e-7d41-4a8e-9c55-2f1e8d7a6b90");
    await expect(page.getByRole("heading", { level: 1, name: "No such door on this floor Not found" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to the front desk" })).toHaveAttribute("href", "/");
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("Whole flow", () => {
  // The search door's date fields read day, month, year in en-GB.
  test.use({ locale: "en-GB" });
  test.describe.configure({ timeout: 90_000 });

  for (const level of FRIGHT_LEVELS) {
    test(`room door, ledger, prebook, payment page at ${level}, with axe on every page`, async ({ page }) => {
      await open(page, level);
      await knockForTrials(page);
      expect(await axe(page), "results").toEqual([]);
      await openTrialsDoor(page);
      expect(await axe(page), "room door").toEqual([]);
      const stayId = await takeKey(page, TRIALS.happy);
      await expect(ledgerHeading(page)).toBeFocused();
      // Titles are only the partner's (no Mx); the trials room is offer room 1.
      await line(page, "lead.title").locator('[data-slot="select-trigger"]').click();
      expect((await page.getByRole("option").allTextContents()).map((t) => t.trim())).toEqual(["Mr", "Ms", "Mrs", "Dr"]);
      await page.keyboard.press("Escape");
      // Four lines and nothing else (spec 06, amended 2026-11-21, owner UAT).
      await expect(page.locator('[data-slot="ledger"] [data-part="line"]')).toHaveCount(4);
      expect(await axe(page), "ledger").toEqual([]);
      await signAndContinue(page);
      await expectBill(page, stayId);
      expect(await axe(page), "payment").toEqual([]);
      // Saved as the ledger sent them: rooms by the offer's idx (from 1), the lead guest written, the other bare,
      // and the contact holding title, names and email only.
      const view = await call<{ travelers: { room: number; values: Record<string, string> }[]; contact: { values: Record<string, string> } }>(
        page.request,
        "GET",
        `/api/stays/${stayId}`,
      );
      expect(view.travelers).toEqual([
        { room: 1, type: "adult", values: { title: "Ms", first_name: "Ada", last_name: "Lantern" } },
        { room: 1, type: "adult", values: {} },
      ]);
      expect(view.contact.values).toEqual(CONTACT.values);
    });
  }

  test("cart price change accepted, back to the ledger, on to payment at the new price", async ({ page }) => {
    await open(page, "witching-hour");
    await knockForTrials(page);
    await openTrialsDoor(page);
    const stayId = await takeKey(page, "nd-fixture-offer-cart-price");
    const dialog = page.getByRole("alertdialog", { name: "The price has shifted" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/^Up USD/)).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await dialog.getByRole("button", { name: "Accept new price" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(ledgerHeading(page)).toBeVisible();
    await signAndContinue(page);
    await expectBill(page, stayId);
    const view = await call<View>(page.request, "GET", `/api/stays/${stayId}`);
    await expect(page.getByRole("button", { name: `Pay the ferryman, pay ${usd(view.total.amount)} and book` })).toBeVisible();
  });

  test("prebook price rise accepted on the payment page", async ({ page }) => {
    await open(page, "witching-hour");
    await knockForTrials(page);
    await openTrialsDoor(page);
    const stayId = await takeKey(page, "nd-fixture-offer-prebook-up");
    await signAndContinue(page);
    await expect(page).toHaveURL(new RegExp(`/payment/${stayId}$`));
    const dialog = page.getByRole("alertdialog", { name: "The price has shifted" });
    await expect(dialog.getByText(/^Up USD/)).toBeVisible();
    // Under the modal dialog the page is out of the accessibility tree, so the held control is found with it hidden.
    await expect(page.getByRole("button", { name: /^Pay the ferryman/, includeHidden: true })).toHaveAttribute("aria-disabled", "true");
    await dialog.getByRole("button", { name: "Accept new price" }).click();
    await expect(dialog).toHaveCount(0);
    await expectBill(page, stayId);
  });

  test("prebook price fall shown as a saving, then accepted", async ({ page }) => {
    await open(page, "witching-hour");
    await knockForTrials(page);
    await openTrialsDoor(page);
    const stayId = await takeKey(page, "nd-fixture-offer-prebook-down");
    await signAndContinue(page);
    const dialog = page.getByRole("alertdialog", { name: "The price has shifted" });
    await expect(dialog.getByText(/^Down USD.+, a saving$/)).toBeVisible();
    await dialog.getByRole("button", { name: "Accept new price" }).click();
    await expectBill(page, stayId);
  });

  test("prebook error items: this room slipped away", async ({ page }) => {
    await open(page, "witching-hour");
    await knockForTrials(page);
    await openTrialsDoor(page);
    await takeKey(page, "nd-fixture-offer-slips");
    await signAndContinue(page);
    await expect(page.getByRole("heading", { level: 1, name: "This room slipped away The room is no longer available" })).toBeFocused();
    await expect(page.getByText("Ada Lantern")).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
  });

  test("prebook 429: the spirits are restless, with a countdown", async ({ page }) => {
    await open(page, "witching-hour");
    await knockForTrials(page);
    await openTrialsDoor(page);
    await takeKey(page, "nd-fixture-offer-busy");
    await signAndContinue(page);
    await expect(page.getByText(/try again in \d+ seconds?/i).first()).toBeVisible();
    await expect(continueButton(page)).toHaveAttribute("aria-disabled", "true");
  });

  // The guest no longer writes a postcode, so a partner refusal naming one cannot be put right on the page: it is a
  // focused note on the lead block, the lines stay as typed and unmarked, and nothing moves on.
  test("contact refused on a detail the ledger does not ask for", async ({ page }) => {
    await open(page, "witching-hour");
    await knockForTrials(page);
    await openTrialsDoor(page);
    const stayId = await takeKey(page, "nd-fixture-offer-rejected");
    await signAndContinue(page);
    const note = page.locator('[data-section="guests"]').getByRole("alert");
    await expect(note).toHaveText("The booking system did not accept this booking's details. Try again, or choose another room.");
    await expect(note).toBeFocused();
    await expect(page.locator('[data-slot="ledger"] [aria-invalid="true"]')).toHaveCount(0);
    await expect(line(page, "lead.email").locator("input")).toHaveValue(CONTACT.values.email);
    await expect(page).toHaveURL(new RegExp(`/ledger/${stayId}$`));
    expect(await axe(page)).toEqual([]);
  });

  test("the whole flow by keyboard only", async ({ page }) => {
    await open(page, "lights-on");
    const tabTo = async (target: ReturnType<Page["locator"]>, limit = 80) => {
      for (let i = 0; i < limit && !(await target.evaluate((el) => el === document.activeElement || el.contains(document.activeElement))); i += 1) {
        await page.keyboard.press("Tab");
      }
      await expect(target).toBeFocused();
    };

    // The search door.
    await page.goto("/");
    await tabTo(page.getByRole("combobox", { name: /destination/i }));
    await page.keyboard.type("trials");
    const place = page.getByRole("option", { name: TRIALS.place });
    await expect(place).toBeVisible();
    for (let i = 0; i < 12 && !(await place.evaluate((el) => el.hasAttribute("data-highlighted"))); i += 1) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("combobox", { name: /destination/i })).toHaveValue(TRIALS.place);
    await tabTo(page.getByRole("textbox", { name: "Check-in" }));
    await page.keyboard.type(typedDate(20));
    await page.keyboard.press("Enter");
    await tabTo(page.getByRole("textbox", { name: "Check-out" }));
    await page.keyboard.type(typedDate(22));
    await page.keyboard.press("Enter");
    const knock = page.getByRole("button", { name: /search hotels/i });
    await tabTo(knock);
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/results\?/);

    // The hall (its list of doors), the door, the key.
    const door = page.getByRole("listbox", { name: "Hotels" }).getByRole("option").first();
    await expect(door).toContainText(TRIALS.place.replace(/^The /, ""), { timeout: 20_000 });
    await tabTo(door);
    await page.keyboard.press("Enter");
    await page.waitForURL(new RegExp(`/hotel/${TRIALS.hotel}\\?`));
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    // The door opens on the house overview (amended 2026-11-22): the room is opened from the rooms beside the photographs.
    const plate = page.getByRole("tab", { name: /^Trial Twin, sleeps / });
    await tabTo(page.getByRole("button", { name: "Open this room, Trial Twin", exact: true }));
    await page.keyboard.press("Enter");
    await expect(plate).toBeFocused();
    const key = page.getByRole("tabpanel").locator('[data-slot="listbox-item"][data-part="key"]:not([aria-disabled="true"])').first();
    await tabTo(key);
    await page.keyboard.press("Enter");
    await expect(key.locator('[data-part="state"]')).toHaveText("in your hand");
    await tabTo(page.getByRole("button", { name: "Take this key, reserve this room" }));
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/ledger\/[^/?#]+$/);
    const stayId = decodeURIComponent(new URL(page.url()).pathname.split("/").pop() ?? "");

    // The ledger, every line typed or chosen from the keyboard.
    await expect(ledgerHeading(page)).toBeFocused();
    const pick = async (key: string, option: string) => {
      await tabTo(line(page, key).locator('[data-slot="select-trigger"]'));
      await page.keyboard.press("Enter");
      const choice = page.getByRole("option", { name: option, exact: true });
      await expect(choice).toBeVisible();
      for (let i = 0; i < 300 && !(await choice.evaluate((el) => el.hasAttribute("data-highlighted"))); i += 1) await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(line(page, key).locator('[data-slot="select-trigger"]')).toContainText(option);
    };
    const enter = async (key: string, value: string) => {
      await tabTo(line(page, key).locator("input"));
      await page.keyboard.type(value);
    };
    const v = CONTACT.values;
    await pick("lead.title", v.title);
    await enter("lead.given", v.first_name);
    await enter("lead.family", v.last_name);
    await enter("lead.email", v.email);
    await tabTo(continueButton(page));
    await page.keyboard.press("Enter");

    // The payment page: Pay reached and announced, and pressed from the keyboard; the stay is booked and the page moves
    // to its confirmation, where the Deed takes focus (the ledger and hotel steps above are payment-flow.spec.ts's too).
    await expectBill(page, stayId);
    await tabTo(payButton(page));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/confirmation/${stayId}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Deed of stay Booking confirmation" })).toBeFocused({ timeout: 30_000 });
    await expect(page.locator('[data-slot="deed"] [data-part="code"]')).toHaveText((await readStay(page, stayId)).booking?.code ?? "");
    // And on from the Deed to a new search, by key.
    await tabTo(page.getByRole("link", { name: "Start a new search" }));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/$/);
  });
});
