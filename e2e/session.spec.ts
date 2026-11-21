import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FRIGHT_LEVELS } from "../src/theme/tokens";
import type { FrightLevel } from "../src/theme/tokens";

// Stands in for Cloudflare's api.js so the test controls how many times the widget fails.
// The token is Cloudflare's published dummy token, which the worker checks with the published test secret.
const WIDGET_STUB = `
window.__ndFail = window.__ndFail ?? 0;
window.__ndRenders = [];
window.turnstile = {
  render(_container, options) {
    window.__ndRenders.push({ sitekey: options.sitekey, action: options.action });
    setTimeout(() => {
      if (window.__ndFail > 0) {
        window.__ndFail -= 1;
        options["error-callback"]();
      } else {
        options.callback("XXXX.DUMMY.TOKEN.XXXX");
      }
    }, 0);
    return "widget-" + window.__ndRenders.length;
  },
  remove() {},
};
`;

// POST /api/session is limited to 5 per minute per client IP. Each test claims its own address so the suite does not trip that limit.
async function open(page: Page, level: FrightLevel, failures = 0) {
  const [a, b, c] = randomBytes(3);
  await page.setExtraHTTPHeaders({ "CF-Connecting-IP": `10.${a}.${b}.${c}` });
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (route) =>
    route.fulfill({ contentType: "text/javascript", body: WIDGET_STUB }),
  );
  await page.addInitScript(
    ([value, fail]) => {
      window.localStorage.setItem("nd-fright", String(value));
      (window as unknown as { __ndFail: number }).__ndFail = Number(fail);
    },
    [level, failures],
  );
  await page.goto("/gallery");
  await expect(page.getByRole("heading", { level: 1, name: "Gallery" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-fright", level);
}

// The SDK Button ignores presses while its action is pending, so wait for it to settle before pressing again.
async function pressTryAgain(page: Page) {
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).not.toHaveAttribute("aria-busy", "true");
  await retry.click();
}
// POST /api/session asks Cloudflare's siteverify from the Worker, so the first answer can be slow on a busy network.
const READY_MS = 20_000;
const check = (page: Page) => page.getByRole("button", { name: "Check session" });
const errorJson = (code: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ error: { code, message: "m", correlationId: "e2e", ...extra } });

for (const level of FRIGHT_LEVELS) {
  test.describe(`session at ${level}`, () => {
    test("a cold browser makes the session first: Turnstile, session, then the request, with no 401", async ({ page }) => {
      const calls: string[] = [];
      page.on("response", (res) => {
        const url = new URL(res.url());
        if (url.pathname === "/api/places" || url.pathname === "/api/session") calls.push(`${res.request().method()} ${url.pathname} ${res.status()}`);
      });
      await open(page, level);
      await check(page).click();
      await expect(page.getByRole("status").filter({ hasText: "Session ready." })).toBeVisible({ timeout: READY_MS });
      expect(calls).toEqual(["POST /api/session 204", "GET /api/places 200"]);
      const renders = await page.evaluate(() => (window as unknown as { __ndRenders: { action: string }[] }).__ndRenders);
      expect(renders).toHaveLength(1);
      expect(renders[0]?.action).toBe("session");
      const cookies = await page.context().cookies();
      expect(cookies.find((c) => c.name === "nd_session")).toMatchObject({ httpOnly: true, sameSite: "Lax" });
      expect(cookies.find((c) => c.name === "nd_session_hint")).toMatchObject({ value: "1", httpOnly: false, sameSite: "Lax" });
    });

    test("Turnstile failures offer Try again, and plain help after the third", async ({ page }) => {
      await open(page, level, 99);
      await check(page).click();
      await expect(page.getByRole("heading", { name: "The night clerk needs to see your face" })).toBeVisible();
      await expect(page.getByText("We could not verify you are human.")).toBeVisible();
      const help = page.locator('[data-slot="api-error-help"]');
      await expect(help).toHaveCount(0);
      await pressTryAgain(page);
      await expect(help).toHaveCount(0);
      await pressTryAgain(page);
      await expect(help).toBeVisible();
      const bad = (await new AxeBuilder({ page }).exclude("iframe[title='Confirmation email preview']").analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      await page.evaluate(() => ((window as unknown as { __ndFail: number }).__ndFail = 0));
      await pressTryAgain(page);
      await expect(page.getByRole("status").filter({ hasText: "Session ready." })).toBeVisible({ timeout: READY_MS });
    });

    test("a second 401 shows the cold key with Reload", async ({ page }) => {
      await open(page, level);
      await page.route("**/api/places*", (route) =>
        route.fulfill({ status: 401, contentType: "application/json", body: errorJson("session_required") }),
      );
      await page.route("**/api/session", (route) => route.fulfill({ status: 204 }));
      await check(page).click();
      await expect(page.getByRole("heading", { name: "Your room key has gone cold" })).toBeVisible();
      await expect(page.getByText(/A session could not be created/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Reload" })).toBeEnabled();
    });

    test("the 429 countdown enables Try again when it reaches zero", async ({ page }) => {
      await open(page, level);
      await page.route("**/api/places*", (route) =>
        route.fulfill({
          status: 429,
          headers: { "Retry-After": "2" },
          contentType: "application/json",
          body: errorJson("rate_limited", { retryAfter: 2 }),
        }),
      );
      await check(page).click();
      await expect(page.getByRole("heading", { name: "The spirits are restless" })).toBeVisible();
      const retry = page.getByRole("button", { name: "Try again" });
      await expect(page.locator('[data-slot="api-error-countdown"]')).toContainText(/Try again in [12] seconds?\./);
      await expect(retry).toHaveAttribute("aria-disabled", "true");
      await expect(page.locator('[data-slot="api-error-countdown"]')).toHaveText("Too many requests. You can try again now.", { timeout: 5000 });
      await expect(retry).not.toHaveAttribute("aria-disabled", "true");
    });
  });
}
