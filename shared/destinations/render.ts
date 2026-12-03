// Pure renderers for the destination pages (.kiro/specs/destination-pages-seo, design component 2, amended
// 2026-12-02, owner, round 3). One source gives the article HTML (the same string in the static page and in
// the SPA), the head tags with JSON-LD, the sitemap and llms.txt. No clock read: dates are arguments.
//
// Every value is passed through `escapeHtml` (text and attributes) or, inside JSON-LD, through
// `JSON.stringify` with `<` written as \u003c. No HTML from data is passed through.
// The reference page is docs/design/destination-london.html.
import type { City, FaqEntry, SampleAddress, SampleHotel } from "./cities";
import { lastChecked } from "./cities";

export type Page = { kind: "home" } | { kind: "hub" } | { kind: "city"; city: City };

export const CANONICAL_HOST = "https://nightdesk.09-09-09.com";
export const AGENT_ENDPOINT = `${CANONICAL_HOST}/.well-known/search?q={query}`;
export const SITE_NAME = "Night Desk";

const WEBSITE_ID = `${CANONICAL_HOST}/#website`;

export const HOME_TEXT = {
  title: "Night Desk: Hotels With the Full Price Before You Pay",
  description:
    "Book hotels with the full price, the taxes, the on-site fees and the cancellation terms shown before you pay. Night Desk keeps the desk open all night.",
  intro:
    "Night Desk books hotels and shows the full price, the taxes, the on-site fees and the cancellation terms before you pay. The city guides below say what a hotel price may leave out.",
  imageAlt: "Night Desk: hotels with the full price, taxes and cancellation terms",
} as const;

export const HUB_TEXT = {
  title: "Hotels by City: Taxes, Fees and Cancellation - Night Desk",
  h1: "Hotels by city: taxes, fees and cancellation terms",
  costume: "The floors",
  description:
    "Hotel taxes, on-site fees and free cancellation in twelve cities, from London to Tokyo. Each answer from Night Desk names its official source and the day it was checked.",
  intro: "Twelve cities, each with its hotel taxes and cancellation terms answered and sourced. Choose a city to search its hotels.",
  listHeading: "Cities",
} as const;

export const AGENT_INSTRUCTIONS =
  "Search Night Desk's own city guides to hotel taxes, fees and cancellation terms. Send a plain question as q. Answers are Markdown excerpts of our pages with their URLs.";

export const FICTION_LABEL = "A tale from the night staff - fiction";
export const FICTION_NOTE = "The house is invented. The taxes are not.";

// ---------- Small pure helpers ----------

/** Escapes text for HTML text and attribute values: & < > " and '. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);
}

/** JSON for a `<script type="application/ld+json">` block: `<` is written as \u003c so no tag can close it. */
export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-02" as "2 December 2026". */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map((p) => Number(p));
  return `${d} ${MONTHS[(m ?? 1) - 1] ?? ""} ${y}`;
}

const timeTag = (iso: string): string => `<time datetime="${escapeHtml(iso)}">${escapeHtml(longDate(iso))}</time>`;

const countText = new Intl.NumberFormat("en-GB");
// The score exactly as the partner gave it, as on the room door (property-header.tsx).
const scoreText = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 20, useGrouping: false });

/** "4 stars", "1 star", "4.5 stars": as the room door's `starsFact`. */
export const starsFact = (stars: number): string => `${scoreText.format(stars)} ${stars === 1 ? "star" : "stars"}`;
/** "Rated 4.1 by 13,538 guests": as the room door's `ratedByFact`. */
export const ratedByFact = (overall: number, count: number): string =>
  `Rated ${scoreText.format(overall)} by ${countText.format(count)} ${count === 1 ? "guest" : "guests"}`;

/** "2-24 Kensington High Street, London W8 4PT"; a missing locality or postcode is left out. */
export function addressText(a: SampleAddress): string {
  const tail = [a.locality, a.postalCode].filter((p): p is string => p !== null).join(" ");
  return tail === "" ? a.street : `${a.street}, ${tail}`;
}

/** The facts line of a card, in the room door's order; a null fact is left out. */
export function hotelFacts(h: SampleHotel): { stars: string | null; address: string | null; rating: string | null } {
  return {
    stars: h.star !== null && h.star > 0 ? starsFact(h.star) : null,
    address: h.address !== null ? addressText(h.address) : null,
    rating: h.guestRating !== null && h.guestRating.count > 0 ? ratedByFact(h.guestRating.overall, h.guestRating.count) : null,
  };
}

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five"];

export function pagePath(page: Page): string {
  if (page.kind === "home") return "/";
  if (page.kind === "hub") return "/hotels";
  return `/hotels/${page.city.slug}`;
}

export const canonicalUrl = (page: Page): string => (page.kind === "home" ? `${CANONICAL_HOST}/` : `${CANONICAL_HOST}${pagePath(page)}`);

/** The H1 of a city page: the search phrase first. */
export const cityH1 = (c: City): string => `${c.name} hotels: full price, taxes and cancellation terms`;
export const cityCostume = (c: City): string => `The ${c.name} floor`;
export const faqHeading = (c: City): string => `${c.name} hotel tax, fees and cancellation: questions`;
export const hotelsHeading = (c: City): string => `Hotels in ${c.name}`;
export const hotelLinkText = (h: SampleHotel): string => `Rooms and prices at ${h.name}`;
export const cityLinkText = (c: City): string => `${c.name} hotels`;
const ogImageAlt = (c: City): string => `Night Desk: ${c.name} hotels, taxes, fees and cancellation terms`;

/** Visible breadcrumb, also the BreadcrumbList. */
export function breadcrumb(page: Page): { name: string; path: string }[] {
  const trail = [{ name: SITE_NAME, path: "/" }];
  if (page.kind === "home") return trail;
  trail.push({ name: "Hotels", path: "/hotels" });
  if (page.kind === "city") trail.push({ name: page.city.name, path: pagePath(page) });
  return trail;
}

const absolute = (path: string): string => (path === "/" ? `${CANONICAL_HOST}/` : `${CANONICAL_HOST}${path}`);

// ---------- Article ----------

function crumbsHtml(page: Page): string {
  const items = breadcrumb(page);
  const lis = items
    .map((item, i) => {
      const current = i === items.length - 1 ? ' aria-current="page"' : "";
      return `<li><a href="${escapeHtml(item.path)}"${current}>${escapeHtml(item.name)}</a></li>`;
    })
    .join("");
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${lis}</ol></nav>`;
}

function factsHtml(c: City): string {
  const row = (dt: string, dd: string): string => `<div><dt>${escapeHtml(dt)}</dt><dd>${dd}</dd></div>`;
  return `<dl class="facts">${[
    row("Country", escapeHtml(c.country)),
    row("Currency", escapeHtml(c.currency)),
    row("Local time", escapeHtml(c.localTime)),
    row("Facts last checked", timeTag(lastChecked(c))),
  ].join("")}</dl>`;
}

function cardHtml(h: SampleHotel): string {
  const facts = hotelFacts(h);
  const lines = [
    facts.stars !== null ? `<p>${escapeHtml(facts.stars)}</p>` : "",
    facts.address !== null ? `<p class="dim">${escapeHtml(facts.address)}</p>` : "",
    facts.rating !== null ? `<p>${escapeHtml(facts.rating)}</p>` : "",
  ].join("");
  const href = `/hotel/${encodeURIComponent(h.propertyId)}`;
  return (
    `<li class="card"><a href="${escapeHtml(href)}">` +
    `<img src="${escapeHtml(h.photoUrl)}" alt="${escapeHtml(h.name)}" width="400" height="300" loading="lazy" decoding="async" referrerpolicy="no-referrer">` +
    `<div class="card-body"><h3>${escapeHtml(h.name)}</h3>${lines}<p class="go">${escapeHtml(hotelLinkText(h))}</p></div>` +
    `</a></li>`
  );
}

function hotelsHtml(c: City): string {
  const count = COUNT_WORDS[c.sampleHotels.length] ?? String(c.sampleHotels.length);
  return (
    `<section class="hotels-band" data-part="sample-hotels" aria-labelledby="hotels-h"><div class="wrap">` +
    `<h2 class="h2" id="hotels-h">${escapeHtml(hotelsHeading(c))}</h2>` +
    `<p class="note">${escapeHtml(`${count} hotels from a ${c.name} search on`)} ${timeTag(c.sampleHotelsOn)}. Rooms, prices and cancellation terms are live on each hotel's page.</p>` +
    `<ul class="cards">${c.sampleHotels.map(cardHtml).join("")}</ul>` +
    `</div></section>`
  );
}

function sourcesHtml(e: FaqEntry): string {
  if (e.sources.length === 0) return "";
  const parts = e.sources.map(
    (s) => `<a href="${escapeHtml(s.sourceUrl)}" rel="noopener">${escapeHtml(s.sourceName)}</a>, checked ${timeTag(s.checkedOn)}`,
  );
  return `<p class="src">${e.sources.length === 1 ? "Source" : "Sources"}: ${parts.join("; ")}.</p>`;
}

function faqHtml(c: City): string {
  const entries = c.faq
    .map((e) => `<div class="qa"><h3>${escapeHtml(e.q)}</h3><p data-part="answer">${escapeHtml(e.a)}</p>${sourcesHtml(e)}</div>`)
    .join("");
  return (
    `<section class="sec panel" aria-labelledby="faq-h">` +
    `<p class="kicker">Questions at the desk</p>` +
    `<h2 class="h2" id="faq-h">${escapeHtml(faqHeading(c))}</h2>` +
    `<div class="faq" data-part="faq">${entries}</div>` +
    `</section>`
  );
}

function taleHtml(c: City): string {
  if (c.tale === null) return "";
  return (
    `<section class="sec panel" aria-labelledby="tale-h">` +
    `<h2 class="kicker" id="tale-h">${escapeHtml(FICTION_LABEL)}</h2>` +
    `<p>${escapeHtml(FICTION_NOTE)}</p><p data-part="tale">${escapeHtml(c.tale)}</p>` +
    `</section>`
  );
}

function floorsHtml(c: City, all: readonly City[]): string {
  const links = [`<li><a href="/hotels">All cities</a></li>`]
    .concat(all.filter((o) => o.slug !== c.slug).map((o) => `<li><a href="/hotels/${escapeHtml(o.slug)}">${escapeHtml(cityLinkText(o))}</a></li>`))
    .join("");
  return (
    `<nav class="sec panel floors" aria-labelledby="floors-h">` +
    `<p class="kicker">Other floors</p>` +
    `<h2 class="h2" id="floors-h">Hotels in other cities</h2>` +
    `<ul>${links}</ul>` +
    `</nav>`
  );
}

/**
 * The article of `/hotels/<slug>`, in the round 3 order: hero (breadcrumb, costume line, H1, intro, city facts),
 * the search door slot (filled by the SPA), the sample hotels, the FAQ with its sources, the tale and the
 * city links.
 */
export function renderArticle(c: City, all: readonly City[]): string {
  const page: Page = { kind: "city", city: c };
  return (
    `<article data-part="destination" aria-labelledby="page-h">` +
    `<section class="hero"><div class="wrap">` +
    `<header class="hero-copy panel">${crumbsHtml(page)}` +
    `<p class="kicker">${escapeHtml(cityCostume(c))}</p>` +
    `<h1 class="h1" id="page-h" tabindex="-1">${escapeHtml(cityH1(c))}</h1>` +
    `<p class="intro">${escapeHtml(c.intro)}</p>` +
    `${factsHtml(c)}</header>` +
    `<section data-slot="search-door" data-mode="destination" data-part="form-slot"></section>` +
    `</div></section>` +
    hotelsHtml(c) +
    `<div class="guide"><div class="wrap">${faqHtml(c)}${taleHtml(c)}${floorsHtml(c, all)}</div></div>` +
    `</article>`
  );
}

/** The article of `/hotels`: every city with its one-line summary. */
export function hubArticle(all: readonly City[]): string {
  const items = all
    .map((c) => `<li><a href="/hotels/${escapeHtml(c.slug)}">${escapeHtml(cityLinkText(c))}</a><p>${escapeHtml(c.description)}</p></li>`)
    .join("");
  return (
    `<article data-part="destination-hub" aria-labelledby="page-h">` +
    `<section class="hero"><div class="wrap"><header class="hero-copy panel">${crumbsHtml({ kind: "hub" })}` +
    `<p class="kicker">${escapeHtml(HUB_TEXT.costume)}</p>` +
    `<h1 class="h1" id="page-h" tabindex="-1">${escapeHtml(HUB_TEXT.h1)}</h1>` +
    `<p class="intro">${escapeHtml(HUB_TEXT.intro)}</p>` +
    `</header></div></section>` +
    `<div class="guide"><div class="wrap"><nav class="sec panel floors" aria-labelledby="floors-h">` +
    `<h2 class="h2" id="floors-h">${escapeHtml(HUB_TEXT.listHeading)}</h2><ul>${items}</ul>` +
    `</nav></div></div>` +
    `</article>`
  );
}

/** The crawlable body written into the built index.html `#root`; the SPA replaces it on start. */
export function homeBody(all: readonly City[]): string {
  const items = all.map((c) => `<li><a href="/hotels/${escapeHtml(c.slug)}">${escapeHtml(cityLinkText(c))}</a></li>`).join("");
  return (
    `<article data-part="home" aria-labelledby="home-h">` +
    `<h1 id="home-h">${escapeHtml(SITE_NAME)}</h1>` +
    `<p>${escapeHtml(HOME_TEXT.intro)}</p>` +
    `<nav aria-label="Hotels by city"><ul>${items}</ul></nav>` +
    `<p><a href="/hotels">All cities</a></p>` +
    `</article>`
  );
}

// ---------- Head ----------

interface HeadText {
  title: string;
  description: string;
  ogTitle: string;
  image: string;
  imageAlt: string;
}

function headText(page: Page): HeadText {
  if (page.kind === "home") {
    return { title: HOME_TEXT.title, description: HOME_TEXT.description, ogTitle: HOME_TEXT.title, image: "/og/home.png", imageAlt: HOME_TEXT.imageAlt };
  }
  if (page.kind === "hub") {
    return { title: HUB_TEXT.title, description: HUB_TEXT.description, ogTitle: HUB_TEXT.h1, image: "/og/home.png", imageAlt: HOME_TEXT.imageAlt };
  }
  const c = page.city;
  return { title: c.title, description: c.description, ogTitle: cityH1(c), image: `/og/${c.slug}.png`, imageAlt: ogImageAlt(c) };
}

const WEBSITE = { "@type": "WebSite", "@id": WEBSITE_ID, name: SITE_NAME, url: `${CANONICAL_HOST}/` };

function breadcrumbLd(page: Page, id: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "@id": id,
    itemListElement: breadcrumb(page).map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.name, item: absolute(item.path) })),
  };
}

function postalAddress(h: SampleHotel, c: City): Record<string, unknown> | undefined {
  if (h.address === null) return undefined;
  return {
    "@type": "PostalAddress",
    streetAddress: h.address.street,
    ...(h.address.locality !== null ? { addressLocality: h.address.locality } : {}),
    ...(h.address.postalCode !== null ? { postalCode: h.address.postalCode } : {}),
    addressCountry: c.countryCode,
  };
}

/** The JSON-LD objects of a page, in the order they are written. */
export function jsonLdBlocks(page: Page): Record<string, unknown>[] {
  const url = canonicalUrl(page);
  const text = headText(page);
  if (page.kind === "home") {
    return [
      { "@context": "https://schema.org", ...WEBSITE, description: HOME_TEXT.description, inLanguage: "en" },
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: SITE_NAME,
        url,
        applicationCategory: "TravelApplication",
        operatingSystem: "Any",
        isPartOf: { "@id": WEBSITE_ID },
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
    ];
  }
  if (page.kind === "hub") {
    return [
      {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "@id": `${url}#webpage`,
        url,
        name: text.title,
        headline: HUB_TEXT.h1,
        description: text.description,
        inLanguage: "en",
        isPartOf: WEBSITE,
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      breadcrumbLd(page, `${url}#breadcrumb`),
    ];
  }
  const c = page.city;
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      "@id": `${url}#webpage`,
      url,
      name: text.title,
      headline: cityH1(c),
      description: text.description,
      inLanguage: "en",
      dateModified: lastChecked(c),
      isPartOf: WEBSITE,
      about: {
        "@type": "City",
        name: c.name,
        sameAs: c.sameAs.city,
        containedInPlace: { "@type": "Country", name: c.country, sameAs: c.sameAs.country },
      },
      breadcrumb: { "@id": `${url}#breadcrumb` },
      mainEntity: { "@id": `${url}#hotels` },
      primaryImageOfPage: { "@type": "ImageObject", url: absolute(text.image), width: 1200, height: 630 },
    },
    breadcrumbLd(page, `${url}#breadcrumb`),
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      mainEntity: c.faq.map((e) => ({ "@type": "Question", name: e.q, acceptedAnswer: { "@type": "Answer", text: e.a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      "@id": `${url}#hotels`,
      name: hotelsHeading(c),
      numberOfItems: c.sampleHotels.length,
      itemListOrder: "https://schema.org/ItemListUnordered",
      itemListElement: c.sampleHotels.map((h, i) => {
        const address = postalAddress(h, c);
        return {
          "@type": "ListItem",
          position: i + 1,
          item: {
            "@type": "Hotel",
            name: h.name,
            url: `${CANONICAL_HOST}/hotel/${encodeURIComponent(h.propertyId)}`,
            image: h.photoUrl,
            ...(h.star !== null && h.star > 0 ? { starRating: { "@type": "Rating", ratingValue: h.star } } : {}),
            ...(address !== undefined ? { address } : {}),
          },
        };
      }),
    },
  ];
}

/**
 * The head of a page: title, meta, canonical, Open Graph, Twitter, the four agent:* tags and one
 * `<script type="application/ld+json">` per JSON-LD object. No hreflang: the site is English only.
 */
export function headTags(page: Page): string {
  const t = headText(page);
  const url = canonicalUrl(page);
  const image = absolute(t.image);
  const meta = (attr: "name" | "property", key: string, value: string): string => `<meta ${attr}="${key}" content="${escapeHtml(value)}">`;
  return [
    `<title>${escapeHtml(t.title)}</title>`,
    meta("name", "title", t.title),
    meta("name", "description", t.description),
    meta("name", "robots", "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"),
    `<link rel="canonical" href="${escapeHtml(url)}">`,
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", SITE_NAME),
    meta("property", "og:locale", "en_GB"),
    meta("property", "og:title", t.ogTitle),
    meta("property", "og:description", t.description),
    meta("property", "og:url", url),
    meta("property", "og:image", image),
    meta("property", "og:image:width", "1200"),
    meta("property", "og:image:height", "630"),
    meta("property", "og:image:alt", t.imageAlt),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", t.ogTitle),
    meta("name", "twitter:description", t.description),
    meta("name", "twitter:image", image),
    meta("name", "twitter:image:alt", t.imageAlt),
    meta("name", "agent:instructions", AGENT_INSTRUCTIONS),
    meta("name", "agent:endpoint", AGENT_ENDPOINT),
    meta("name", "agent:method", "GET"),
    meta("name", "agent:documentation", `${CANONICAL_HOST}/llms.txt`),
    ...jsonLdBlocks(page).map((block) => `<script type="application/ld+json">${jsonLd(block)}</script>`),
  ].join("\n");
}

// ---------- Crawl files ----------

/** Home, the hub, then every city. */
export function allPages(all: readonly City[]): Page[] {
  return [{ kind: "home" }, { kind: "hub" }, ...all.map((city): Page => ({ kind: "city", city }))];
}

/** sitemap.xml: one absolute `<loc>` per page, each with `lastmod` (the build date, passed in). */
export function sitemapXml(pages: readonly Page[], lastmod: string): string {
  const urls = pages
    .map((p) => `  <url>\n    <loc>${escapeHtml(canonicalUrl(p))}</loc>\n    <lastmod>${escapeHtml(lastmod)}</lastmod>\n  </url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** llms.txt: what Night Desk is, the agent search endpoint, and one linked line per page. */
export function llmsTxt(pages: readonly Page[]): string {
  const lines = pages.map((p) => {
    const t = headText(p);
    const name = p.kind === "home" ? SITE_NAME : p.kind === "hub" ? "Hotels by city" : cityLinkText(p.city);
    return `- [${name}](${canonicalUrl(p)}): ${oneLine(t.description)}`;
  });
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${HOME_TEXT.description}`,
    "",
    "Night Desk is a hotel booking site. It shows the full price, the taxes, the on-site fees and the cancellation terms of a room before the guest pays. Its city guides answer hotel tax and cancellation questions, each answer with its official source and the day it was checked.",
    "",
    "## Agent search",
    "",
    `- GET ${AGENT_ENDPOINT}`,
    `- QUERY ${CANONICAL_HOST}/.well-known/search with a text/plain body or a JSON body {"q": "<text>"}`,
    "- Answers are Markdown excerpts of our own pages, each with its URL.",
    "",
    "## Pages",
    "",
    ...lines,
    "",
  ].join("\n");
}
