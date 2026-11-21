import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const pages = [
  { path: "/", h1: "Night Desk, Search hotels" },
  // /results without a search goes back to the search door (R04.4.5).
  { path: "/results", h1: "Night Desk, Search hotels" },
  { path: "/hotel/abc", h1: "Hotel" },
  // Not a stay id the Worker could have issued: the stay gate answers at once, with no request.
  { path: "/ledger/s1", h1: "No such door on this floor Not found" },
  // "s1" is no stay id: the payment route answers with its not-found notice.
  { path: "/payment/s1", h1: "No such door on this floor Not found" },
  { path: "/no-such-page", h1: "This corridor leads nowhere Page not found" },
];

for (const { path, h1 } of pages) {
  test(`${path} has no serious or critical axe violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: h1 })).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}

test("health responds in fixture mode", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ status: "ok", fixtureMode: true });
});

test("unknown API route without a session is 401, not the SPA", async ({ request }) => {
  const res = await request.get("/api/nope");
  expect(res.status()).toBe(401);
});
