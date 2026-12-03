import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ASK_HOTEL, CITIES, CitiesSchema, CitySchema, figureRuleProblem, figuresIn, lastChecked, type City } from "./cities";

const SLUGS = ["bangkok", "london", "singapore", "new-york", "berlin", "sydney", "kuala-lumpur", "paris", "tokyo", "los-angeles", "seattle", "dubai"];
/** The day the sources were fetched and read (task 2). No source may claim a later check. */
const RESEARCH_DAY = "2026-12-03";

describe("City_Data", () => {
  it("holds the twelve cities in the owner's order", () => {
    expect(CITIES.map((c) => c.slug)).toEqual(SLUGS);
  });

  it("commits the place ids looked up from staging", () => {
    expect(Object.fromEntries(CITIES.map((c) => [c.slug, c.placeId]))).toEqual({
      bangkok: "178236",
      london: "178279",
      singapore: "3168",
      "new-york": "178293",
      berlin: "179892",
      sydney: "178312",
      "kuala-lumpur": "180008",
      paris: "179898",
      tokyo: "179900",
      "los-angeles": "178280",
      seattle: "178307",
      dubai: "553248635974547388",
    });
  });

  it("has five sample hotels per city, and three for Seattle (owner, 2026-12-03)", () => {
    for (const c of CITIES) expect(c.sampleHotels.length, c.slug).toBe(c.slug === "seattle" ? 3 : 5);
  });

  it("says to ask the hotel, with no figure, where no amount was confirmed", () => {
    for (const slug of ["kuala-lumpur", "seattle"]) {
      const tax = CITIES.find((c) => c.slug === slug)?.faq.find((e) => e.topic === "tax");
      expect(tax?.sources.every((s) => s.amount === null)).toBe(true);
      expect(tax?.a).toContain(ASK_HOTEL);
      expect(figuresIn(tax?.a ?? "")).toEqual([]);
    }
  });

  it("finds money and percent figures in a text", () => {
    expect(figuresIn("VAT is 20%, €3.25 per adult, AED 7 to 20, $1.50 a day, 7 percent, ¥10,000 and 2-star")).toEqual([
      "20%",
      "€3.25",
      "AED 7",
      "$1.50",
      "7 percent",
      "¥10,000",
    ]);
  });

  it("dates the facts by the latest source check", () => {
    for (const c of CITIES) expect(lastChecked(c), c.slug).toBe(RESEARCH_DAY);
  });
});

/** Ways to break one rule of a committed city; the schema must reject each. */
const BREAKS: { name: string; apply: (c: City) => unknown }[] = [
  { name: "slug not kebab-case", apply: (c) => ({ ...c, slug: "New York" }) },
  { name: "title over 60", apply: (c) => ({ ...c, title: "x".repeat(61) }) },
  { name: "description under 120", apply: (c) => ({ ...c, description: "x".repeat(119) }) },
  { name: "description over 160", apply: (c) => ({ ...c, description: "x".repeat(161) }) },
  { name: "no tax entry", apply: (c) => ({ ...c, faq: c.faq.map((e) => ({ ...e, topic: e.topic === "tax" ? "other" : e.topic })) }) },
  { name: "no cancellation entry", apply: (c) => ({ ...c, faq: c.faq.map((e) => ({ ...e, topic: e.topic === "cancellation" ? "other" : e.topic })) }) },
  { name: "three FAQ entries", apply: (c) => ({ ...c, faq: c.faq.slice(0, 3) }) },
  {
    name: "source over http",
    apply: (c) => ({ ...c, faq: c.faq.map((e) => ({ ...e, sources: e.sources.map((s) => ({ ...s, sourceUrl: "http://example.gov/" })) })) }),
  },
  {
    name: "checkedOn not a date",
    apply: (c) => ({ ...c, faq: c.faq.map((e) => ({ ...e, sources: e.sources.map((s) => ({ ...s, checkedOn: "2 December 2026" })) })) }),
  },
  {
    name: "a figure no source prints",
    apply: (c) => ({ ...c, faq: c.faq.map((e) => (e.topic === "tax" ? { ...e, a: `${e.a} It may also be 99.9%.` } : e)) }),
  },
  {
    name: "an unconfirmed answer without the ask-the-hotel sentence",
    apply: (c) => ({
      ...c,
      faq: c.faq.map((e) => (e.topic === "tax" ? { ...e, a: "Ask nobody.", sources: e.sources.map((s) => ({ ...s, amount: null })) } : e)),
    }),
  },
  { name: "haunted outside the tale", apply: (c) => ({ ...c, intro: `${c.intro} The city is haunted.` }) },
  { name: "photo on another host", apply: (c) => ({ ...c, sampleHotels: c.sampleHotels.map((h) => ({ ...h, photoUrl: "https://img.example.test/a.jpg" })) }) },
  { name: "photo over http", apply: (c) => ({ ...c, sampleHotels: c.sampleHotels.map((h) => ({ ...h, photoUrl: h.photoUrl.replace("https:", "http:") })) }) },
  { name: "a price on a hotel", apply: (c) => ({ ...c, sampleHotels: c.sampleHotels.map((h) => ({ ...h, price: { amount: 100, currency: "USD" } })) }) },
  { name: "a repeated property id", apply: (c) => ({ ...c, sampleHotels: c.sampleHotels.map((h, i) => (i === 1 ? { ...h, propertyId: c.sampleHotels[0]?.propertyId } : h)) }) },
  { name: "six hotels", apply: (c) => ({ ...c, sampleHotels: [...c.sampleHotels, ...c.sampleHotels].slice(0, 6) }) },
  { name: "two hotels", apply: (c) => ({ ...c, sampleHotels: c.sampleHotels.slice(0, 2) }) },
  { name: "an unknown field", apply: (c) => ({ ...c, rating: 5 }) },
];

describe("properties", () => {
  // Feature: destination-pages-seo, Property 4: City data rules
  // **Validates: Requirements 2.1, 2.2, 2.3, 2.6, 3.4**
  it("P4 the committed cities keep every data rule", () => {
    expect(CitiesSchema.safeParse(CITIES).success).toBe(true);
    for (const c of CITIES) {
      expect(c.title.length, c.slug).toBeLessThanOrEqual(60);
      expect(c.description.length, c.slug).toBeGreaterThanOrEqual(120);
      expect(c.description.length, c.slug).toBeLessThanOrEqual(160);
      expect(c.faq.some((e) => e.topic === "tax")).toBe(true);
      expect(c.faq.some((e) => e.topic === "cancellation")).toBe(true);
      for (const e of c.faq) {
        expect(figureRuleProblem(e), `${c.slug}: ${e.q}`).toBeNull();
        for (const s of e.sources) {
          expect(s.sourceUrl.startsWith("https://")).toBe(true);
          expect(s.checkedOn <= RESEARCH_DAY, s.sourceUrl).toBe(true);
        }
      }
      expect(JSON.stringify({ ...c, tale: null })).not.toMatch(/haunt/i);
      for (const h of c.sampleHotels) {
        expect(new URL(h.photoUrl).host).toBe("i.travelapi.com");
        expect(Object.keys(h).sort()).toEqual(["address", "guestRating", "name", "photoUrl", "propertyId", "star"]);
      }
    }
  });

  // Feature: destination-pages-seo, Property 4: City data rules
  // **Validates: Requirements 2.1, 2.2, 2.3, 2.6, 3.4**
  it("P4 the schema rejects a city with any one rule broken", () => {
    fc.assert(
      fc.property(fc.constantFrom(...CITIES), fc.constantFrom(...BREAKS), (c, broken) => {
        expect(CitySchema.safeParse(c).success).toBe(true);
        expect(CitySchema.safeParse(broken.apply(c)).success, broken.name).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: destination-pages-seo, Property 4: City data rules
  // **Validates: Requirements 2.3**
  it("P4 an answer passes the figure rule exactly when each of its figures is in a source amount", () => {
    const figure = fc.oneof(
      fc.integer({ min: 1, max: 99 }).map((n) => `${n}%`),
      fc.integer({ min: 1, max: 999 }).map((n) => `€${n}.50`),
      fc.integer({ min: 1, max: 99 }).map((n) => `AED ${n}`),
    );
    const source = (amount: string | null) => ({
      label: "Tax",
      amount,
      appliesTo: "per night",
      sourceName: "A tax office",
      sourceUrl: "https://tax.example.gov/",
      checkedOn: RESEARCH_DAY,
    });
    fc.assert(
      fc.property(fc.uniqueArray(figure, { minLength: 1, maxLength: 4 }), fc.nat(), (figures, cut) => {
        const kept = figures.slice(0, (cut % figures.length) + 1);
        const answer = `The tax is ${figures.join(", then ")}.`;
        const amount = kept.join("; ");
        const problem = figureRuleProblem({ a: answer, sources: [source(amount)] });
        // "5%" is printed inside "15%", so the expectation is by text, as the rule reads it.
        expect(problem === null).toBe(figures.every((f) => amount.includes(f)));
        if (kept.length === figures.length) expect(problem).toBeNull();
      }),
      { numRuns: 200 },
    );
  });
});
