import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ASK_HOTEL, CITIES, type City } from "./cities";
import {
  CANONICAL_HOST,
  addressText,
  allPages,
  escapeHtml,
  headTags,
  hubArticle,
  homeBody,
  jsonLd,
  jsonLdBlocks,
  llmsTxt,
  longDate,
  pagePath,
  renderArticle,
  sitemapXml,
  type Page,
} from "./render";

const london = CITIES.find((c) => c.slug === "london") as City;
const kualaLumpur = CITIES.find((c) => c.slug === "kuala-lumpur") as City;
/** One tag per line, so the snapshot can be read and reviewed by hand against docs/design/destination-london.html. */
const lines = (html: string): string => html.replace(/></g, ">\n<");

describe("helpers", () => {
  it("escapes the five HTML characters", () => {
    expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;");
  });

  it("keeps a closing script tag out of JSON-LD", () => {
    expect(jsonLd({ q: "</script><script>alert(1)</script>" })).not.toContain("<");
    expect(JSON.parse(jsonLd({ q: "</script>" }))).toEqual({ q: "</script>" });
  });

  it("writes a date the way the page reads it", () => {
    expect(longDate("2026-12-02")).toBe("2 December 2026");
    expect(longDate("2027-04-01")).toBe("1 April 2027");
  });

  it("writes the short address of a card", () => {
    expect(addressText({ street: "2-24 Kensington High Street", locality: "London", postalCode: "W8 4PT" })).toBe(
      "2-24 Kensington High Street, London W8 4PT",
    );
    expect(addressText({ street: "Al Marsa Street, Dubai Marina", locality: "Dubai", postalCode: null })).toBe("Al Marsa Street, Dubai Marina, Dubai");
    expect(addressText({ street: "48 Bencoolen Street", locality: null, postalCode: null })).toBe("48 Bencoolen Street");
  });

  it("gives each page its path", () => {
    expect(allPages(CITIES).map(pagePath).slice(0, 3)).toEqual(["/", "/hotels", "/hotels/bangkok"]);
  });
});

describe("London", () => {
  it("renders the article as reviewed against the reference page", () => {
    expect(lines(renderArticle(london, CITIES))).toMatchInlineSnapshot(`
      "<article data-part="destination" aria-labelledby="page-h">
      <section class="hero">
      <div class="wrap">
      <header class="hero-copy panel">
      <nav class="crumbs" aria-label="Breadcrumb">
      <ol>
      <li>
      <a href="/">Night Desk</a>
      </li>
      <li>
      <a href="/hotels">Hotels</a>
      </li>
      <li>
      <a href="/hotels/london" aria-current="page">London</a>
      </li>
      </ol>
      </nav>
      <p class="kicker">The London floor</p>
      <h1 class="h1" id="page-h" tabindex="-1">London hotels: full price, taxes and cancellation terms</h1>
      <p class="intro">Search London hotels and see the total, the taxes and the free cancellation deadline before you pay. The desk is open all night.</p>
      <dl class="facts">
      <div>
      <dt>Country</dt>
      <dd>United Kingdom</dd>
      </div>
      <div>
      <dt>Currency</dt>
      <dd>Pound sterling (GBP)</dd>
      </div>
      <div>
      <dt>Local time</dt>
      <dd>GMT in winter, BST in summer</dd>
      </div>
      <div>
      <dt>Facts last checked</dt>
      <dd>
      <time datetime="2026-12-03">3 December 2026</time>
      </dd>
      </div>
      </dl>
      </header>
      <section data-slot="search-door" data-mode="destination" data-part="form-slot">
      </section>
      </div>
      </section>
      <section class="hotels-band" data-part="sample-hotels" aria-labelledby="hotels-h">
      <div class="wrap">
      <h2 class="h2" id="hotels-h">Hotels in London</h2>
      <p class="note">Five hotels from a London search on <time datetime="2026-12-03">3 December 2026</time>. Rooms, prices and cancellation terms are live on each hotel's page.</p>
      <ul class="cards">
      <li class="card">
      <a href="/hotel/54987">
      <img src="https://i.travelapi.com/lodging/1000000/60000/55000/54987/80f50019_z.jpg" alt="Royal Garden Hotel" width="400" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      <div class="card-body">
      <h3>Royal Garden Hotel</h3>
      <p>5 stars</p>
      <p class="dim">2-24 Kensington High Street, London W8 4PT</p>
      <p>Rated 4 by 2,792 guests</p>
      <p class="go">Rooms and prices at Royal Garden Hotel</p>
      </div>
      </a>
      </li>
      <li class="card">
      <a href="/hotel/2479">
      <img src="https://i.travelapi.com/lodging/1000000/10000/2500/2479/4e024c71_z.jpg" alt="The Tower Hotel, by Thistle" width="400" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      <div class="card-body">
      <h3>The Tower Hotel, by Thistle</h3>
      <p>4 stars</p>
      <p class="dim">St Katharine&#39;s Way, London E1W 1LD</p>
      <p>Rated 3.9 by 19,998 guests</p>
      <p class="go">Rooms and prices at The Tower Hotel, by Thistle</p>
      </div>
      </a>
      </li>
      <li class="card">
      <a href="/hotel/8704">
      <img src="https://i.travelapi.com/lodging/1000000/10000/8800/8704/90d4972b_z.jpg" alt="The Marble Arch Hotel, by Thistle" width="400" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      <div class="card-body">
      <h3>The Marble Arch Hotel, by Thistle</h3>
      <p>4 stars</p>
      <p class="dim">Bryanston Street, Marble Arch, London W1H 7EH</p>
      <p>Rated 3.7 by 6,560 guests</p>
      <p class="go">Rooms and prices at The Marble Arch Hotel, by Thistle</p>
      </div>
      </a>
      </li>
      <li class="card">
      <a href="/hotel/7606">
      <img src="https://i.travelapi.com/lodging/1000000/10000/7700/7606/64d43775_z.jpg" alt="The May Fair, A Radisson Collection Hotel" width="400" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      <div class="card-body">
      <h3>The May Fair, A Radisson Collection Hotel</h3>
      <p>5 stars</p>
      <p class="dim">Stratton Street, Mayfair, London W1J 8LT</p>
      <p>Rated 4.05 by 4,594 guests</p>
      <p class="go">Rooms and prices at The May Fair, A Radisson Collection Hotel</p>
      </div>
      </a>
      </li>
      <li class="card">
      <a href="/hotel/179">
      <img src="https://i.travelapi.com/lodging/1000000/10000/200/179/880c28b2_z.jpg" alt="Strand Palace Hotel" width="400" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      <div class="card-body">
      <h3>Strand Palace Hotel</h3>
      <p>4 stars</p>
      <p class="dim">372 The Strand, London WC2R 0JJ</p>
      <p>Rated 4.1 by 13,538 guests</p>
      <p class="go">Rooms and prices at Strand Palace Hotel</p>
      </div>
      </a>
      </li>
      </ul>
      </div>
      </section>
      <div class="guide">
      <div class="wrap">
      <section class="sec panel" aria-labelledby="faq-h">
      <p class="kicker">Questions at the desk</p>
      <h2 class="h2" id="faq-h">London hotel tax, fees and cancellation: questions</h2>
      <div class="faq" data-part="faq">
      <div class="qa">
      <h3>Do London hotel prices carry VAT?</h3>
      <p data-part="answer">Yes. Hotel rooms in the UK are charged VAT at the standard rate, which is 20%. Night Desk shows every tax the hotel declares before you pay.</p>
      <p class="src">Sources: <a href="https://www.gov.uk/vat-rates" rel="noopener">GOV.UK, VAT rates</a>, checked <time datetime="2026-12-03">3 December 2026</time>; <a href="https://www.gov.uk/guidance/hotels-holiday-accommodation-and-vat-notice-7093" rel="noopener">GOV.UK, Hotels, holiday accommodation and VAT (VAT Notice 709/3)</a>, checked <time datetime="2026-12-03">3 December 2026</time>.</p>
      </div>
      <div class="qa">
      <h3>Does London have a tourist tax?</h3>
      <p data-part="answer">Not yet. A Visitor Levy Bill that would let mayors in England charge a levy on overnight stays is before Parliament, and no levy is charged in London today. If a hotel adds a local charge, Night Desk lists it.</p>
      <p class="src">Source: <a href="https://www.gov.uk/government/news/new-visitor-levy-powers-to-put-money-back-into-local-communities" rel="noopener">GOV.UK, New visitor levy powers to put money back into local communities</a>, checked <time datetime="2026-12-03">3 December 2026</time>.</p>
      </div>
      <div class="qa">
      <h3>What do London hotels charge on arrival?</h3>
      <p data-part="answer">Some London hotels take a deposit or charge fees at the desk, in pounds. Night Desk lists these on-site fees apart from the amount due now, so the total you pay online is the total charged online.</p>
      </div>
      <div class="qa">
      <h3>When does free cancellation end at a London hotel?</h3>
      <p data-part="answer">Each London rate shows its own free cancellation deadline, with the date and time, before you pay. After that deadline, the cost set out in the rate&#39;s cancellation terms applies.</p>
      </div>
      <div class="qa">
      <h3>Can I book a non-refundable rate at a London hotel?</h3>
      <p data-part="answer">Yes. Night Desk shows non-refundable London rates with their price and their terms. They cost the full price from the moment you book.</p>
      </div>
      </div>
      </section>
      <section class="sec panel" aria-labelledby="tale-h">
      <h2 class="kicker" id="tale-h">A tale from the night staff - fiction</h2>
      <p>The house is invented. The taxes are not.</p>
      <p data-part="tale">The fourth floor of the house looks out over a river that is on no map the clerk owns. On foggy nights a guest on that floor reports a tall figure on the far bank. The clerk notes it in the book each time. The figure is always reported a little nearer than the time before.</p>
      </section>
      <nav class="sec panel floors" aria-labelledby="floors-h">
      <p class="kicker">Other floors</p>
      <h2 class="h2" id="floors-h">Hotels in other cities</h2>
      <ul>
      <li>
      <a href="/hotels">All cities</a>
      </li>
      <li>
      <a href="/hotels/bangkok">Bangkok hotels</a>
      </li>
      <li>
      <a href="/hotels/singapore">Singapore hotels</a>
      </li>
      <li>
      <a href="/hotels/new-york">New York hotels</a>
      </li>
      <li>
      <a href="/hotels/berlin">Berlin hotels</a>
      </li>
      <li>
      <a href="/hotels/sydney">Sydney hotels</a>
      </li>
      <li>
      <a href="/hotels/kuala-lumpur">Kuala Lumpur hotels</a>
      </li>
      <li>
      <a href="/hotels/paris">Paris hotels</a>
      </li>
      <li>
      <a href="/hotels/tokyo">Tokyo hotels</a>
      </li>
      <li>
      <a href="/hotels/los-angeles">Los Angeles hotels</a>
      </li>
      <li>
      <a href="/hotels/seattle">Seattle hotels</a>
      </li>
      <li>
      <a href="/hotels/dubai">Dubai hotels</a>
      </li>
      </ul>
      </nav>
      </div>
      </div>
      </article>"
    `);
  });

  it("renders the head as reviewed against the reference page", () => {
    expect(headTags({ kind: "city", city: london })).toMatchInlineSnapshot(`
      "<title>London Hotels: Tax, Fees and Cancellation - Night Desk</title>
      <meta name="title" content="London Hotels: Tax, Fees and Cancellation - Night Desk">
      <meta name="description" content="London hotels with the full price before you pay. VAT, the visitor levy, on-site fees and free cancellation, answered with their sources.">
      <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
      <link rel="canonical" href="https://nightdesk.09-09-09.com/hotels/london">
      <meta property="og:type" content="website">
      <meta property="og:site_name" content="Night Desk">
      <meta property="og:locale" content="en_GB">
      <meta property="og:title" content="London hotels: full price, taxes and cancellation terms">
      <meta property="og:description" content="London hotels with the full price before you pay. VAT, the visitor levy, on-site fees and free cancellation, answered with their sources.">
      <meta property="og:url" content="https://nightdesk.09-09-09.com/hotels/london">
      <meta property="og:image" content="https://nightdesk.09-09-09.com/og/london.png">
      <meta property="og:image:width" content="1200">
      <meta property="og:image:height" content="630">
      <meta property="og:image:alt" content="Night Desk: London hotels, taxes, fees and cancellation terms">
      <meta name="twitter:card" content="summary_large_image">
      <meta name="twitter:title" content="London hotels: full price, taxes and cancellation terms">
      <meta name="twitter:description" content="London hotels with the full price before you pay. VAT, the visitor levy, on-site fees and free cancellation, answered with their sources.">
      <meta name="twitter:image" content="https://nightdesk.09-09-09.com/og/london.png">
      <meta name="twitter:image:alt" content="Night Desk: London hotels, taxes, fees and cancellation terms">
      <meta name="agent:instructions" content="Search Night Desk&#39;s own city guides to hotel taxes, fees and cancellation terms. Send a plain question as q. Answers are Markdown excerpts of our pages with their URLs.">
      <meta name="agent:endpoint" content="https://nightdesk.09-09-09.com/.well-known/search?q={query}">
      <meta name="agent:method" content="GET">
      <meta name="agent:documentation" content="https://nightdesk.09-09-09.com/llms.txt">
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","@id":"https://nightdesk.09-09-09.com/hotels/london#webpage","url":"https://nightdesk.09-09-09.com/hotels/london","name":"London Hotels: Tax, Fees and Cancellation - Night Desk","headline":"London hotels: full price, taxes and cancellation terms","description":"London hotels with the full price before you pay. VAT, the visitor levy, on-site fees and free cancellation, answered with their sources.","inLanguage":"en","dateModified":"2026-12-03","isPartOf":{"@type":"WebSite","@id":"https://nightdesk.09-09-09.com/#website","name":"Night Desk","url":"https://nightdesk.09-09-09.com/"},"about":{"@type":"City","name":"London","sameAs":"https://en.wikipedia.org/wiki/London","containedInPlace":{"@type":"Country","name":"United Kingdom","sameAs":"https://en.wikipedia.org/wiki/United_Kingdom"}},"breadcrumb":{"@id":"https://nightdesk.09-09-09.com/hotels/london#breadcrumb"},"mainEntity":{"@id":"https://nightdesk.09-09-09.com/hotels/london#hotels"},"primaryImageOfPage":{"@type":"ImageObject","url":"https://nightdesk.09-09-09.com/og/london.png","width":1200,"height":630}}</script>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","@id":"https://nightdesk.09-09-09.com/hotels/london#breadcrumb","itemListElement":[{"@type":"ListItem","position":1,"name":"Night Desk","item":"https://nightdesk.09-09-09.com/"},{"@type":"ListItem","position":2,"name":"Hotels","item":"https://nightdesk.09-09-09.com/hotels"},{"@type":"ListItem","position":3,"name":"London","item":"https://nightdesk.09-09-09.com/hotels/london"}]}</script>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","@id":"https://nightdesk.09-09-09.com/hotels/london#faq","mainEntity":[{"@type":"Question","name":"Do London hotel prices carry VAT?","acceptedAnswer":{"@type":"Answer","text":"Yes. Hotel rooms in the UK are charged VAT at the standard rate, which is 20%. Night Desk shows every tax the hotel declares before you pay."}},{"@type":"Question","name":"Does London have a tourist tax?","acceptedAnswer":{"@type":"Answer","text":"Not yet. A Visitor Levy Bill that would let mayors in England charge a levy on overnight stays is before Parliament, and no levy is charged in London today. If a hotel adds a local charge, Night Desk lists it."}},{"@type":"Question","name":"What do London hotels charge on arrival?","acceptedAnswer":{"@type":"Answer","text":"Some London hotels take a deposit or charge fees at the desk, in pounds. Night Desk lists these on-site fees apart from the amount due now, so the total you pay online is the total charged online."}},{"@type":"Question","name":"When does free cancellation end at a London hotel?","acceptedAnswer":{"@type":"Answer","text":"Each London rate shows its own free cancellation deadline, with the date and time, before you pay. After that deadline, the cost set out in the rate's cancellation terms applies."}},{"@type":"Question","name":"Can I book a non-refundable rate at a London hotel?","acceptedAnswer":{"@type":"Answer","text":"Yes. Night Desk shows non-refundable London rates with their price and their terms. They cost the full price from the moment you book."}}]}</script>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","@id":"https://nightdesk.09-09-09.com/hotels/london#hotels","name":"Hotels in London","numberOfItems":5,"itemListOrder":"https://schema.org/ItemListUnordered","itemListElement":[{"@type":"ListItem","position":1,"item":{"@type":"Hotel","name":"Royal Garden Hotel","url":"https://nightdesk.09-09-09.com/hotel/54987","image":"https://i.travelapi.com/lodging/1000000/60000/55000/54987/80f50019_z.jpg","starRating":{"@type":"Rating","ratingValue":5},"address":{"@type":"PostalAddress","streetAddress":"2-24 Kensington High Street","addressLocality":"London","postalCode":"W8 4PT","addressCountry":"GB"}}},{"@type":"ListItem","position":2,"item":{"@type":"Hotel","name":"The Tower Hotel, by Thistle","url":"https://nightdesk.09-09-09.com/hotel/2479","image":"https://i.travelapi.com/lodging/1000000/10000/2500/2479/4e024c71_z.jpg","starRating":{"@type":"Rating","ratingValue":4},"address":{"@type":"PostalAddress","streetAddress":"St Katharine's Way","addressLocality":"London","postalCode":"E1W 1LD","addressCountry":"GB"}}},{"@type":"ListItem","position":3,"item":{"@type":"Hotel","name":"The Marble Arch Hotel, by Thistle","url":"https://nightdesk.09-09-09.com/hotel/8704","image":"https://i.travelapi.com/lodging/1000000/10000/8800/8704/90d4972b_z.jpg","starRating":{"@type":"Rating","ratingValue":4},"address":{"@type":"PostalAddress","streetAddress":"Bryanston Street, Marble Arch","addressLocality":"London","postalCode":"W1H 7EH","addressCountry":"GB"}}},{"@type":"ListItem","position":4,"item":{"@type":"Hotel","name":"The May Fair, A Radisson Collection Hotel","url":"https://nightdesk.09-09-09.com/hotel/7606","image":"https://i.travelapi.com/lodging/1000000/10000/7700/7606/64d43775_z.jpg","starRating":{"@type":"Rating","ratingValue":5},"address":{"@type":"PostalAddress","streetAddress":"Stratton Street, Mayfair","addressLocality":"London","postalCode":"W1J 8LT","addressCountry":"GB"}}},{"@type":"ListItem","position":5,"item":{"@type":"Hotel","name":"Strand Palace Hotel","url":"https://nightdesk.09-09-09.com/hotel/179","image":"https://i.travelapi.com/lodging/1000000/10000/200/179/880c28b2_z.jpg","starRating":{"@type":"Rating","ratingValue":4},"address":{"@type":"PostalAddress","streetAddress":"372 The Strand","addressLocality":"London","postalCode":"WC2R 0JJ","addressCountry":"GB"}}}]}</script>"
    `);
  });
});

describe("examples", () => {
  it("says to ask the hotel, and shows no figure, for an unconfirmed amount", () => {
    const html = renderArticle(kualaLumpur, CITIES);
    expect(html).toContain(escapeHtml(ASK_HOTEL));
    expect(html).toContain("Royal Malaysian Customs Department, MyTTx tourism tax");
    expect(html).not.toMatch(/RM\s?\d/);
  });

  it("writes JSON-LD of the right types for home, hub and city", () => {
    const types = (page: Page) => jsonLdBlocks(page).map((b) => b["@type"]);
    expect(types({ kind: "home" })).toEqual(["WebSite", "WebApplication"]);
    expect(types({ kind: "hub" })).toEqual(["CollectionPage", "BreadcrumbList"]);
    expect(types({ kind: "city", city: london })).toEqual(["WebPage", "BreadcrumbList", "FAQPage", "ItemList"]);
    const app = jsonLdBlocks({ kind: "home" })[1];
    expect(app).toMatchObject({ applicationCategory: "TravelApplication", offers: { price: "0" } });
  });

  it("puts the agent tags and no hreflang on every page", () => {
    for (const page of allPages(CITIES)) {
      const head = headTags(page);
      expect(head).toContain(`<meta name="agent:endpoint" content="${CANONICAL_HOST}/.well-known/search?q={query}">`);
      expect(head).toContain('<meta name="agent:method" content="GET">');
      expect(head).not.toContain("hreflang");
      expect(head).not.toMatch(/aggregateRating|"review"/);
    }
  });

  it("lists every city on the hub and the home body", () => {
    for (const html of [hubArticle(CITIES), homeBody(CITIES)]) {
      for (const c of CITIES) expect(html).toContain(`<a href="/hotels/${c.slug}">${escapeHtml(c.name)} hotels</a>`);
    }
  });

  it("links every other city, and the hub, from a city page", () => {
    const html = renderArticle(london, CITIES);
    expect(html).toContain('<a href="/hotels">All cities</a>');
    expect(html).not.toContain('<a href="/hotels/london">London hotels</a>');
    expect(html.match(/<a href="\/hotels\/[a-z-]+">/g)).toHaveLength(11);
  });

  it("writes llms.txt with the agent endpoint and one line per page", () => {
    const text = llmsTxt(allPages(CITIES));
    expect(text).toContain(`GET ${CANONICAL_HOST}/.well-known/search?q={query}`);
    expect(text).toContain(`- [London hotels](${CANONICAL_HOST}/hotels/london): ${london.description}`);
    expect(text.match(/^- \[/gm)).toHaveLength(14);
  });
});

const kebab = fc.stringMatching(/^[a-z]{1,8}(-[a-z]{1,8}){0,2}$/);

describe("properties", () => {
  // Feature: destination-pages-seo, Property 3: The sitemap matches the page list
  // **Validates: Requirements 4.1, 3.4**
  it("P3 the sitemap holds one unique absolute location per page, and nothing else", () => {
    fc.assert(
      fc.property(fc.uniqueArray(kebab, { minLength: 0, maxLength: 20 }), fc.constantFrom("2026-12-02", "2027-01-29"), (slugs, lastmod) => {
        const cities = slugs.map((slug): City => ({ ...london, slug }));
        const pages = allPages(cities);
        const xml = sitemapXml(pages, lastmod);
        const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1] ?? "");
        expect(locs).toHaveLength(pages.length);
        expect(new Set(locs).size).toBe(locs.length);
        for (const loc of locs) {
          expect(loc.startsWith(`${CANONICAL_HOST}/`)).toBe(true);
          if (loc !== `${CANONICAL_HOST}/`) expect(loc.endsWith("/")).toBe(false);
        }
        expect(new Set(locs)).toEqual(new Set(pages.map((p) => `${CANONICAL_HOST}${pagePath(p) === "/" ? "/" : pagePath(p)}`)));
        expect([...xml.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].map((m) => m[1])).toEqual(pages.map(() => lastmod));
      }),
      { numRuns: 200 },
    );
  });
});
