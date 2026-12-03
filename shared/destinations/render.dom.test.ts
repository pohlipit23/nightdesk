// @vitest-environment jsdom
// Parses the rendered HTML with the browser's own parser (jsdom). Kept apart as *.dom.test.ts because the
// Worker tsconfig has no DOM types (tsconfig.worker.json excludes this name).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CITIES, type City } from "./cities";
import { CANONICAL_HOST, headTags, jsonLdBlocks, renderArticle } from "./render";

const parseBody = (html: string): Document => new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, "text/html");
const parseHead = (html: string): Document =>
  new DOMParser().parseFromString(`<!doctype html><html><head>${html}</head><body></body></html>`, "text/html");

/** Every element in document order as tag[attribute names]: what the template, and only the template, decides. */
function shape(root: Element): string[] {
  return [...root.querySelectorAll("*")].map((el) => `${el.tagName}[${el.getAttributeNames().sort().join(",")}]`);
}

const HOSTILE = [
  "<script>alert(1)</script>",
  "</script><script>alert(1)</script>",
  '"><img src=x onerror=alert(1)>',
  "' onmouseover='alert(1)",
  "Tom & Jerry <b>Hotel</b>",
  "</article></main><h1>Not ours</h1>",
  "<!-- comment --> &amp; &lt;",
  "Zürich ★ 東京 🏨",
  "javascript:alert(1)",
];
// The HTML parser rewrites U+0000 and CR (spec "preprocessing"), so they are left out: no committed copy holds them.
const text = fc.oneof(
  fc.constantFrom(...HOSTILE),
  fc.string({ unit: "grapheme", maxLength: 40 }).filter((s) => !/[\0\r]/.test(s)),
);

/** Replaces every string in a city with `pick()`, keeping nulls, numbers, dates and the shape of every list. */
function mapStrings(c: City, pick: () => string): City {
  const s = pick;
  return {
    ...c,
    slug: s(),
    name: s(),
    country: s(),
    currency: s(),
    localTime: s(),
    sameAs: { city: s(), country: s() },
    placeId: s(),
    intro: s(),
    tale: c.tale === null ? null : s(),
    title: s(),
    description: s(),
    faq: c.faq.map((e) => ({
      ...e,
      q: s(),
      a: s(),
      sources: e.sources.map((f) => ({ ...f, label: s(), amount: f.amount === null ? null : s(), appliesTo: s(), sourceName: s(), sourceUrl: s() })),
    })),
    sampleHotels: c.sampleHotels.map((h) => ({
      ...h,
      propertyId: s(),
      name: s(),
      photoUrl: s(),
      address: h.address === null ? null : { street: s(), locality: h.address.locality === null ? null : s(), postalCode: h.address.postalCode === null ? null : s() },
    })),
  };
}

/** A committed city with each of its strings drawn from `text`, and the same city with every string "x". */
const hostileCity = fc
  .tuple(fc.constantFrom(...CITIES), fc.array(text, { minLength: 200, maxLength: 200 }))
  .map(([c, pool]) => {
    let i = 0;
    return { hostile: mapStrings(c, () => pool[i++ % pool.length] ?? ""), plain: mapStrings(c, () => "x") };
  });

const allTexts = (root: ParentNode, selector: string): string[] => [...root.querySelectorAll(selector)].map((el) => el.textContent ?? "");

function deepKeys(value: unknown, keys: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => deepKeys(v, keys));
  else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      deepKeys(v, keys);
    }
  }
  return keys;
}

/** Property 2, for one city: the JSON-LD says what the page shows. */
function expectJsonLdMatchesPage(c: City): void {
  const head = parseHead(headTags({ kind: "city", city: c }));
  const scripts = [...head.querySelectorAll("script")];
  expect(scripts.every((s) => s.getAttribute("type") === "application/ld+json")).toBe(true);
  const blocks = scripts.map((s) => JSON.parse(s.textContent ?? "") as Record<string, unknown>);
  expect(blocks).toEqual(JSON.parse(JSON.stringify(jsonLdBlocks({ kind: "city", city: c }))));
  const byType = (t: string): Record<string, unknown> => blocks.find((b) => b["@type"] === t) ?? {};

  const doc = parseBody(renderArticle(c, CITIES));
  const qas = [...doc.querySelectorAll('[data-part="faq"] .qa')];
  const faq = byType("FAQPage").mainEntity as { name: string; acceptedAnswer: { text: string } }[];
  expect(faq.map((q) => q.name)).toEqual(qas.map((qa) => qa.querySelector("h3")?.textContent));
  expect(faq.map((q) => q.acceptedAnswer.text)).toEqual(qas.map((qa) => qa.querySelector('p[data-part="answer"]')?.textContent));

  const cards = [...doc.querySelectorAll('[data-part="sample-hotels"] li')];
  const items = (byType("ItemList").itemListElement as { item: { name: string; url: string; image: string } }[]).map((li) => li.item);
  expect(items.map((h) => h.name)).toEqual(cards.map((card) => card.querySelector("h3")?.textContent));
  expect(items.map((h) => h.url)).toEqual(cards.map((card) => `${CANONICAL_HOST}${card.querySelector("a")?.getAttribute("href")}`));
  expect(items.map((h) => h.image)).toEqual(cards.map((card) => card.querySelector("img")?.getAttribute("src")));
  expect(byType("ItemList").numberOfItems).toBe(cards.length);

  const crumbs = (byType("BreadcrumbList").itemListElement as { name: string }[]).map((li) => li.name);
  expect(crumbs).toEqual(allTexts(doc, 'nav[aria-label="Breadcrumb"] li'));
  expect(byType("WebPage").headline).toBe(doc.querySelector("h1")?.textContent);

  const keys = deepKeys(blocks);
  expect(keys.has("aggregateRating")).toBe(false);
  expect(keys.has("review")).toBe(false);
}

describe("the rendered page", () => {
  it("has one H1, headings that never skip, and lazy images with alt and size", () => {
    for (const c of CITIES) {
      const doc = parseBody(renderArticle(c, CITIES));
      expect(doc.querySelectorAll("h1")).toHaveLength(1);
      const levels = [...doc.querySelectorAll("h1, h2, h3")].map((h) => Number(h.tagName[1]));
      levels.forEach((level, i) => expect(level - (levels[i - 1] ?? 0), c.slug).toBeLessThanOrEqual(1));
      for (const img of doc.querySelectorAll("img")) {
        for (const attr of ["alt", "width", "height"]) expect(img.getAttribute(attr), attr).not.toBeNull();
        expect(img.getAttribute("loading")).toBe("lazy");
      }
      expect(doc.querySelectorAll("time[datetime]").length).toBeGreaterThan(0);
      expect(doc.querySelector('[data-part="form-slot"][data-slot="search-door"]')).not.toBeNull();
    }
  });

  it("puts a source link under every answer that rests on a source", () => {
    const doc = parseBody(renderArticle(CITIES[1] as City, CITIES));
    const first = doc.querySelector('[data-part="faq"] .qa .src a');
    expect(first?.getAttribute("href")).toBe("https://www.gov.uk/vat-rates");
    expect(first?.getAttribute("rel")).toBe("noopener");
  });
});

describe("properties", () => {
  // Feature: destination-pages-seo, Property 1: Escaping
  // **Validates: Requirements 2.5, 3.3, 3.8**
  it("P1 no input adds an element or attribute, and every field reads back as given", () => {
    fc.assert(
      fc.property(hostileCity, ({ hostile, plain }) => {
        const doc = parseBody(renderArticle(hostile, CITIES));
        expect(shape(doc.body)).toEqual(shape(parseBody(renderArticle(plain, CITIES)).body));
        expect(doc.querySelector("p.intro")?.textContent).toBe(hostile.intro);
        expect(doc.querySelector("h1")?.textContent?.startsWith(hostile.name)).toBe(true);
        expect(allTexts(doc, ".facts dd").slice(0, 3)).toEqual([hostile.country, hostile.currency, hostile.localTime]);
        expect(allTexts(doc, ".qa h3")).toEqual(hostile.faq.map((e) => e.q));
        expect(allTexts(doc, 'p[data-part="answer"]')).toEqual(hostile.faq.map((e) => e.a));
        expect(allTexts(doc, ".src a")).toEqual(hostile.faq.flatMap((e) => e.sources.map((s) => s.sourceName)));
        expect([...doc.querySelectorAll(".src a")].map((a) => a.getAttribute("href"))).toEqual(
          hostile.faq.flatMap((e) => e.sources.map((s) => s.sourceUrl)),
        );
        expect(allTexts(doc, ".card h3")).toEqual(hostile.sampleHotels.map((h) => h.name));
        expect([...doc.querySelectorAll(".card img")].map((img) => [img.getAttribute("src"), img.getAttribute("alt")])).toEqual(
          hostile.sampleHotels.map((h) => [h.photoUrl, h.name]),
        );
        if (hostile.tale !== null) expect(doc.querySelector('[data-part="tale"]')?.textContent).toBe(hostile.tale);

        const head = parseHead(headTags({ kind: "city", city: hostile }));
        expect(shape(head.head)).toEqual(shape(parseHead(headTags({ kind: "city", city: plain })).head));
        expect(head.querySelector("title")?.textContent).toBe(hostile.title);
        expect(head.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(hostile.description);
        for (const s of head.querySelectorAll("script")) expect(() => JSON.parse(s.textContent ?? "")).not.toThrow();
      }),
      { numRuns: 150 },
    );
  });

  // Feature: destination-pages-seo, Property 2: FAQ in JSON-LD equals the visible FAQ
  // **Validates: Requirements 3.4, 3.5**
  it("P2 the JSON-LD FAQ, hotels, breadcrumb and headline equal the page, for every city and any text", () => {
    for (const c of CITIES) expectJsonLdMatchesPage(c);
    fc.assert(
      fc.property(hostileCity, ({ hostile }) => expectJsonLdMatchesPage(hostile)),
      { numRuns: 150 },
    );
  });
});
