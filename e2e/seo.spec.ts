// The static destination pages and crawl files as a crawler reads them (.kiro/specs/destination-pages-seo, task 3,
// Requirements 3.1 to 3.11, 4.1 to 4.5, 9.3). The page checks run with JavaScript off, so they see the built HTML only.
import { expect, test } from "@playwright/test";

const HOST = "https://nightdesk.09-09-09.com";

test.describe("destination pages with JavaScript off", () => {
  test.use({ javaScriptEnabled: false });

  test("/hotels/london is the styled article, served with no redirect and no noindex", async ({ page }) => {
    const res = await page.goto("/hotels/london");
    expect(res?.status()).toBe(200);
    expect(res?.request().redirectedFrom()).toBeNull();
    expect(res?.url()).toMatch(/\/hotels\/london$/);
    expect(res?.headers()["x-robots-tag"]).toBeUndefined();

    const h1 = page.locator("h1");
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveText("London hotels: full price, taxes and cancellation terms");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index, follow/);
    await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);

    // The FAQ, with at least one source link under an answer.
    const faq = page.locator('[data-part="faq"] .qa');
    expect(await faq.count()).toBeGreaterThanOrEqual(4);
    await expect(page.locator('[data-part="faq"] .src a[href^="https://"]').first()).toBeVisible();

    // Five sample hotel cards, each linking to its room door.
    const cards = page.locator('[data-part="sample-hotels"] .card a');
    await expect(cards).toHaveCount(5);
    for (const href of await cards.evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""))) expect(href).toMatch(/^\/hotel\/[A-Za-z0-9_-]+$/);

    // Styled by the page's own CSS: the H1 is in the display face and the hero panel is a raised panel.
    const font = await h1.evaluate((el) => getComputedStyle(el).fontFamily);
    expect(font.toLowerCase()).toContain("bodoni");
    const panel = await page.locator(".hero-copy").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(panel).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("the JSON-LD of /hotels/london parses and matches the visible FAQ, cards, breadcrumb and H1", async ({ page }) => {
    await page.goto("/hotels/london");
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(blocks).toHaveLength(4);
    const ld = blocks.map((b) => JSON.parse(b) as Record<string, unknown>);
    for (const b of blocks) expect(b).not.toMatch(/aggregateRating|"review"/);

    const byType = <T,>(t: string) => ld.find((b) => b["@type"] === t) as T;
    const visibleFaq = await page.locator('[data-part="faq"] .qa').evaluateAll((qas) =>
      qas.map((qa) => ({ q: qa.querySelector("h3")?.textContent ?? "", a: qa.querySelector('[data-part="answer"]')?.textContent ?? "" })),
    );
    const faqLd = byType<{ mainEntity: { name: string; acceptedAnswer: { text: string } }[] }>("FAQPage");
    expect(faqLd.mainEntity.map((e) => ({ q: e.name, a: e.acceptedAnswer.text }))).toEqual(visibleFaq);

    const visibleCards = await page.locator('[data-part="sample-hotels"] .card a').evaluateAll((as) =>
      as.map((a) => ({ name: a.querySelector("h3")?.textContent ?? "", path: a.getAttribute("href") ?? "", image: a.querySelector("img")?.getAttribute("src") ?? "" })),
    );
    const listLd = byType<{ itemListElement: { item: { name: string; url: string; image: string } }[] }>("ItemList");
    const listed = listLd.itemListElement.map((li) => ({ name: li.item.name, path: new URL(li.item.url).pathname, image: li.item.image }));
    expect(listed).toEqual(visibleCards);

    const crumbs = await page.locator('nav[aria-label="Breadcrumb"] li').allTextContents();
    expect(byType<{ itemListElement: { name: string }[] }>("BreadcrumbList").itemListElement.map((i) => i.name)).toEqual(crumbs);
    expect(byType<{ headline: string }>("WebPage").headline).toBe(await page.locator("h1").textContent());
  });

  test("the head of /hotels/london has a canonical link with no trailing slash", async ({ page }) => {
    await page.goto("/hotels/london");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${HOST}/hotels/london`);
    await expect(page).toHaveTitle("London Hotels: Tax, Fees and Cancellation - Night Desk");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", `${HOST}/og/london.png`);
  });

  test("/hotels lists the twelve cities", async ({ page }) => {
    const res = await page.goto("/hotels");
    expect(res?.status()).toBe(200);
    expect(res?.url()).toMatch(/\/hotels$/);
    await expect(page.locator('[data-part="destination-hub"] .floors a[href^="/hotels/"]')).toHaveCount(12);
  });
});

test.describe("crawl files and index control", () => {
  test("sitemap.xml lists exactly the fourteen pages", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const locs = [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toHaveLength(14);
    expect(new Set(locs).size).toBe(14);
    expect(locs).toContain(`${HOST}/`);
    expect(locs).toContain(`${HOST}/hotels`);
    expect(locs).toContain(`${HOST}/hotels/london`);
  });

  test("robots.txt carries the Content-Signal and Sitemap lines", async ({ request }) => {
    const body = await (await request.get("/robots.txt")).text();
    expect(body).toContain("Content-Signal: search=yes, ai-input=yes, ai-train=no");
    expect(body).toContain(`Sitemap: ${HOST}/sitemap.xml`);
  });

  test("llms.txt names the agent search endpoint", async ({ request }) => {
    const body = await (await request.get("/llms.txt")).text();
    expect(body).toContain("/.well-known/search");
  });

  test("the booking flow is noindex and the pages we wrote are not", async ({ request }) => {
    const robots = async (path: string) => (await request.get(path, { maxRedirects: 0 })).headers()["x-robots-tag"];
    expect(await robots("/results")).toBe("noindex");
    expect(await robots("/hotel/12345")).toBe("noindex");
    expect(await robots("/hotels/london")).toBeUndefined();
    expect(await robots("/hotels")).toBeUndefined();
    expect(await robots("/")).toBeUndefined();
  });
});
