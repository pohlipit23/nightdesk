# Design Document

## Overview

The feature adds twelve destination landing pages and a hub that crawlers can read as plain HTML, the crawl files and head tags that search engines and agents look for, and agent search on our own host. In the SPA, each destination page also carries a search form with the city fixed.

There are four parts:

1. **Content and renderers** in `shared/destinations/`. They are pure and typed. One source produces the article HTML, the head tags, the JSON-LD, the sitemap and `llms.txt`.
2. **Build output.** A Vite plugin writes the static pages and crawl files into the client output, so Workers Static Assets serves them before the SPA fallback.
3. **The SPA page** at `/hotels/:city` in `src/features/search/`. It renders the same article string and adds the scenery of the concept the owner picks, plus `DestinationSearchForm`.
4. **Agent search.** A Worker route at `/.well-known/search` answers from the AI Search instance `nightdesk-site`. The rest of the Cloudflare setup (Markdown for Agents for this host, Crawler Hints, AI Crawl Control) is done by the implementing agent with the owner's CLI and API access.

Technology (locked): React 19 and TypeScript, Vite with the Cloudflare plugin, Hono on the Worker, zod, CSS with `--nd-` tokens, inline SVG and CSS for scenery. Tests use Vitest (node, spa and worker projects), fast-check and Playwright. No new dependency, because of the Dec 2 freeze. The OG image script uses the Playwright that is already installed.

### Cloudflare facts this design rests on

These were read on developers.cloudflare.com on 2026-12-02. The cloudflare-docs MCP was not available in the planning session, so re-check every item through it before use (Requirement 8.8).

- **Search for Agents** (beta, all plans) is a zone toggle. It creates `search-for-agents-<ZONE_ID>` with the source `https://<zone domain>` and subdomains off. The zone is `09-09-09.com` and the app is `nightdesk.09-09-09.com`, so the toggle would most likely index the apex. We copy its interface instead:
  - the same four `agent:*` meta tags
  - `/.well-known/search` over GET `?q=` and over QUERY with `text/plain` or JSON `{q}`
  - Markdown of retrieved chunks, not a generated answer
- **AI Search.**
  - Binding: `"ai_search": [{ "binding": "SITE_SEARCH", "instance_name": "nightdesk-site" }]`. The instance must exist at deploy time, and `remote: true` is for `wrangler dev`.
  - Call: `env.SITE_SEARCH.search({ query, ai_search_options: { retrieval: { max_num_results } } })`. Each result carries `chunks[].text`, `.score` and `.item.key`.
  - The website source's `sitemap` parse type is the more reliable one. Path filters match the full URL (`**/hotels/**`).
  - The crawler's user agent is `Cloudflare-AI-Search`, Bot Detection ID `122933950`. It rejects the crawl if Content Signals set `search` or `ai-input` to `no`.
  - 1,000 semantic and 1,000 full-text queries are included each month, then $0.75 per 1,000. Billing began Dec 1, 2026.
- **Markdown for Agents** (Pro and up) answers `Accept: text/markdown`.
  - Front matter comes from `<meta name="title">` or `og:title`, `description` and `og:image`. JSON-LD is kept as a fenced block.
  - It adds a `Content-Signal` header if the origin sends none.
  - To limit it to one host, use a configuration rule in the `http_config_settings` phase with `content_converter: true` and the expression `http.host eq "nightdesk.09-09-09.com"`.
- **Managed `robots.txt`** (Bot Preference Sync) puts AI crawler blocks in front of our file when a policy is set to block.
- **Crawler Hints** sends IndexNow pings. It is available on all plans.
- **Static Assets.**
  - The default `html_handling` is `auto-trailing-slash`, so `/hotels/london` serves `hotels/london.html` with a 200, and `/hotels` serves `hotels.html`.
  - Unknown paths still get the `single-page-application` fallback.
  - `run_worker_first` is `["/api/*"]` today.

## Architecture

```mermaid
flowchart LR
  subgraph Build["npm run build"]
    D[shared/destinations<br/>cities + renderers] --> P[Vite plugin<br/>client build only]
    P --> H["hotels.html, hotels/&lt;slug&gt;.html<br/>sitemap.xml, llms.txt"]
  end
  C[Google, Bing,<br/>AI crawlers] -->|HTML| SA[Static Assets]
  A[AI agents] -->|Accept: text/markdown| MFA[Markdown for Agents<br/>rule for this host] --> SA
  A -->|GET or QUERY /.well-known/search| W[Worker route] --> AIS[(AI Search instance<br/>nightdesk-site)]
  AIS -. crawls sitemap .-> SA
  G[Guest] --> SA -->|SPA boots| R["/hotels/:city route<br/>same article + search form"] -->|resultsHref| RES["/results"]
```

```
shared/destinations/
  cities.ts              City_Data: zod schema + the twelve cities (place ids from the owner).
  cities.test.ts         Data rules (Property 4).
  render.ts              renderArticle, headTags, sitemapXml, llmsTxt, hubArticle, escapeHtml. Pure.
  render.test.ts         Properties 1 to 3, examples.
vite.config.ts           + destinationPages() plugin, client environment only.
scripts/
  destination-pages.mjs  The plugin's file-writing core, importable by its unit test (node project).
  destination-pages.test.ts
  og-images.mjs          Run by hand: Playwright renders 1200x630 cards into public/og/.
  sample-hotels.mjs      Run by hand against staging: writes shared/destinations/sample-hotels.json (amended 2026-12-02, owner).
public/
  robots.txt             New.
  _headers               + noindex rules.
  og/                    home.png, <slug>.png (committed).
src/
  app/routes.tsx         + /hotels and /hotels/:city (lazy).
  features/search/
    destination-page.tsx      Route component: article + scenery + form; NotFound for an unknown slug.
    destination-hub.tsx       /hotels.
    destination-search-form.tsx  StayDatesField + GuestsField + FormDraft with a fixed location.
    destination-scenery.tsx   aria-hidden scenery of the chosen concept.
    destination-page.css      Tokens only.
    destination-links.tsx     The plain city list on `/`.
    copy.ts                   + destinationCopy.
worker/
  routes/agent-search.ts      GET and QUERY /.well-known/search.
  routes/agent-search.test.ts
  index.ts                    Mounts the route.
fixtures/agent-search/
  london-hotel-tax.json  ...  Invented answers for fixture mode.
docs/design/destination-mockups.html   Task 1.
```

### Key decisions

**A pure article string, not server-side rendering of the app.** `main.tsx` calls `createRoot`, which replaces any markup already in `#root`. Rendering the whole app in Node is not safe:

- `useSound` and `installSound` read `window` during render.
- `createBrowserRouter` runs at import.
- The `define` globals and CSS imports need Vite.

So the readable content is one escaped HTML string from `renderArticle(city)`. The build writes it into `#root`, and the SPA renders the same string with `dangerouslySetInnerHTML`, so the text a crawler sees and the text a guest sees are the same bytes (Requirement 3.7).

The comment at that call says why it is safe: the string is our own committed copy, every value goes through `escapeHtml` in the renderer, and no partner text ever reaches it. If an ESLint rule forbids the prop, a one-line disable carries the same reason.

The rejected alternative was `renderToString` of a page component under Vite SSR. It would need the UI SDK date picker, number input and `useWide` to be safe in Node, which nobody has checked, and it would put a second build mode in place on the day we ship.

**Scenery and form arrive with the SPA.** The static page holds only the article, the page frame and a placeholder for the form with its height reserved (Requirement 5.8).

- The scenery layers are absolutely placed and `aria-hidden`, so they do not move the article when they appear.
- The form replaces its placeholder at the same height.
- With JavaScript off, the page is the article in the page's own CSS, with no form. That is what a crawler needs.

**The page lives in `src/features/search/`.** Features may not import from each other (`structure.md`). The page is a search door for one city and reuses `StayDatesField`, `GuestsField` and `FormDraft`, so it belongs to the search feature. Nothing is moved to `src/components/`.

**`SearchForm` is not changed.** `SearchForm` always renders `DestinationField` and the filters. A new `DestinationSearchForm` composes the same fields with `draft.location` fixed, and shows no destination field and no filters. The search door is untouched, so its tests stay as they are.

**A landing page first, with horror on top (amended 2026-12-02, owner).** The owner rejected the first three mockups as boring. The page follows a conventional travel landing structure for a visitor arriving cold from a search result: a hero with the city, the one-line promise (the full price, taxes and cancellation terms before paying) and the search form; then five Sample_Hotel cards; then the fee guide, the cancellation terms, the FAQ, the tale and the city links. Strong Witching Hour scenery and motion sit over that structure, full-bleed, and stay off text, controls, money, dates, terms and hotel cards. No strobe: at most three flashes in any one second.

**Round 3: concept B, fees in the FAQ, the home page's door (amended 2026-12-02, owner).** The owner chose concept B, "The walls bleed" (`docs/design/destination-london.html`, shown by `docs/design/destination-mockups.html`). The selling-points list, the fee section and the cancellation section are gone. The page order is: hero (breadcrumb, a small costume line, the H1, a one- or two-sentence intro, the city facts with the "last checked" date), the search door, the five Sample_Hotels, the FAQ, the tale and the city links. Every fee or cancellation fact is an FAQ answer, with its Fee_Facts shown as named, linked and dated sources under it. The search form is the home page's search door with Destination and the filters left out (component 6). Concept B's running blood takes the blood component's new option, as below.

**Sample hotels are committed partner data, by owner ruling (amended 2026-12-02, owner).** Each city shows five real hotels from a staging search, committed as names, plain facts, property ids and hotlinked photo URLs on `i.travelapi.com` (already in `img-src`). This overrules, for these lists only, the `security.md` rules against real hotel names, photos and recorded live partner data, and Requirement 2.5. No price is committed, because a price goes stale and the room door shows the live one. No image file is committed. A card links to `/hotel/<id>`: the room door opened with no search context shows the hotel and its Check rates form (`readSearchContext` returns null, R05.8), so the card needs no search id. Nothing themed ever touches a card.

**One theme, no Lights On mode.** These pages show the same scenery and run the same motion at both Fright_Levels (owner, 2026-12-02: "no lights on mode for the landing pages"). The brand lamp stays in the header and keeps working on every other page. The purpose of these pages is SEO, so accessibility audits are out of scope for them (owner, 2026-12-02).

At Lights On, `tokens.css` pauses `--nd-ambient-state`, sets `--nd-motion-travel` to 0 and shortens `--nd-dur-2`, `--nd-dur-3` and `--nd-dur-walk`. So the page's CSS:

- never names `data-fright`, `data-motion` or `prefers-reduced-motion`, and never redefines a token
- sets `animation-play-state: running` and does not multiply movement by `--nd-motion-travel`
- takes every duration from a token that is the same at both levels (`--nd-dur-1`, `--nd-dur-ambient`; task 4 confirms this in `tokens.css`)
- animates `transform` and `opacity` only

The theme motion audit in `src/theme/theme.test.ts` requires the pause and the travel scaling for every CSS file under `src/features/`. It gains one named exception for `src/features/search/destination-page.css`, for those two rules only, with a comment citing the owner ruling. This is an owner-approved change to the test, not a weakening to make a task pass.

If concept B is chosen, its running signatures come from `src/components/blood/`, which stops drawing at Lights On by its own rule. The blood component gains an option that the destination page passes to keep drawing at both levels. Everywhere else the blood component is unchanged.

**Agent search on our own host.** We copy the Search for Agents interface rather than turn on the zone toggle, because the toggle indexes the zone apex. The Worker route also gives us validation, a rate limit, caching and a fixture mode, which a dashboard toggle does not.

Agents have no session cookie, so the route is exempt from the session guard, and its limit is keyed on a digest of the client IP. The owner approved this deviation from "keyed on session id".

**Canonical host and no trailing slash.** The canonical URLs are `https://nightdesk.09-09-09.com/hotels/london`. That matches what `auto-trailing-slash` serves for `hotels/london.html`, so there is no redirect and no duplicate URL.

**The home page's crawlable body.** The plugin writes a short home intro and the plain list of city links into the built `index.html` `#root`, so crawlers can follow links from `/`. The SPA replaces it on start.

The trade-off: `index.html` is also the SPA fallback, so a crawler that fetches any other SPA path sees the same intro.

- The booking-flow paths are `noindex` (Requirement 4.4).
- An unknown path already answers 200 with `index.html` today, so this adds no new soft-404 behaviour.

## Components and Interfaces

### 1. City data: `shared/destinations/cities.ts`

```ts
export const FeeFactSchema = z.object({
  label: z.string().min(1),            // "Hotel tax", "Tourism Dirham", "Service charge and GST"
  amount: z.string().min(1).nullable(), // as printed by the source; null = not confirmed, ask the hotel
  appliesTo: z.string().min(1),        // "per room, per night" etc.
  sourceName: z.string().min(1),
  sourceUrl: z.string().url().startsWith("https://"),
  checkedOn: z.iso.date(),             // the day the source was fetched
}).strict();

// amended 2026-12-02, owner: real hotels from a staging search, committed by owner ruling. No price.
export const SampleHotelSchema = z.object({
  propertyId: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  name: z.string().min(1).max(120),
  star: z.number().min(0).max(5).nullable(),
  address: z.string().min(1).nullable(),   // the search result's street address, as given
  guestRating: z.object({ overall: z.number().min(0), count: z.number().int().min(0) }).strict().nullable(),
  photoUrl: z.string().url().refine((u) => { const x = new URL(u); return x.protocol === "https:" && x.host === "i.travelapi.com"; }),
}).strict();

// amended 2026-12-02, owner: fee facts belong to FAQ answers. An answer that states a figure carries the
// Fee_Facts that back it; an answer with no figure has none.
export const FaqEntrySchema = z.object({
  q: z.string().min(1).max(90),
  a: z.string().min(1).max(320),       // short, self-contained, names the city
  topic: z.enum(["tax", "fees", "cancellation", "other"]),
  sources: z.array(FeeFactSchema),     // the source line under the answer
}).strict();

export const CitySchema = z.object({
  slug: z.string().regex(/^[a-z]+(-[a-z]+)*$/),
  name: z.string().min(1),             // "London", "Kuala Lumpur"
  country: z.string().min(1),
  countryCode: z.string().regex(/^[A-Z]{2}$/), // "GB", for PostalAddress.addressCountry
  currency: z.string().min(1),         // "Pound sterling (GBP)"
  localTime: z.string().min(1),        // "GMT in winter, BST in summer"
  sameAs: z.object({ city: z.string().url(), country: z.string().url() }).strict(), // Wikipedia pages
  placeId: z.string().min(1),          // from the owner
  intro: z.string().min(1).max(220),   // one or two sentences
  faq: z.array(FaqEntrySchema).min(4).max(5)
    .refine((f) => f.some((e) => e.topic === "tax") && f.some((e) => e.topic === "cancellation")),
  tale: z.string().nullable(),         // invented text; always rendered under the fiction label
  sampleHotels: z.array(SampleHotelSchema).length(5), // amended 2026-12-02, owner
  title: z.string().max(60),
  description: z.string().min(120).max(160),
}).strict();
// The former fees, noConfirmedTaxNote and cancellationNotes fields are removed (amended 2026-12-02, owner).
// "Facts last checked" and WebPage.dateModified are the latest checkedOn across the city's sources.
//
// As built in task 2 (amended 2026-12-02, owner, task 1 review):
// - SampleHotel.address is the short form { street, locality | null, postalCode | null } | null, not the string.
// - sampleHotels allows 3 to 5 (Seattle has 3); CitySchema gains sampleHotelsOn (the day of the staging search).
// - FaqEntrySchema enforces the research rule itself: every figure in `a` is in a source `amount`, and an answer
//   whose sources are all unconfirmed says ASK_HOTEL. CitySchema rejects "haunt" anywhere outside `tale`.
// - The hotels come from shared/destinations/sample-hotels.json ({ cities: { <slug>: { placeId, placeName,
//   placeType, pulledOn, hotels } } }); cities.ts fails to load if a slug is missing or its place id differs.

export const CITIES: readonly City[] = CitiesSchema.parse([...]);
```

- Use the twelve slugs `bangkok`, `london`, `singapore`, `new-york`, `berlin`, `sydney`, `kuala-lumpur`, `paris`, `tokyo`, `los-angeles`, `seattle` and `dubai`.
- **Research rule.** Every `amount` must come from an Official_Source fetched with web fetch during task 2, recorded with its URL and `checkedOn`. An amount that cannot be confirmed is `null`, and the page says: "The desk could not confirm this from an official source. Ask the hotel before you book." (amended 2026-12-02, owner) Every figure in an FAQ answer (`a`) must equal the `amount` of one of that entry's `sources`; an entry whose amounts are all `null` states no figure and carries the "ask the hotel" sentence.
- Copy follows `copy-voice.md` and is reviewed against it in task 2. The working examples for London (amended 2026-12-02, owner, round 3; see `docs/design/destination-london.html`):
  - **Costume line above the H1 (small):** "The London floor".
  - **H1:** "London hotels: full price, taxes and cancellation terms". The search phrase comes first.
  - **Intro:** "Search London hotels and see the total, the taxes and the free cancellation deadline before you pay. The desk is open all night."
  - **Title:** "London Hotels: Tax, Fees and Cancellation - Night Desk", 54 characters.
  - **Description:** "London hotels with the full price before you pay. VAT, the visitor levy, on-site fees and free cancellation, answered with their sources.", 137 characters.
  - **FAQ:** costume line "Questions at the desk" over the h2 "London hotel tax, fees and cancellation: questions".
  - **Fiction note:** "A tale from the night staff - fiction. The house is invented. The taxes are not."
  - Headings are plain text, with any costume line as a small `<p>` above them, so the heading text is what search engines read.

### 2. Renderers: `shared/destinations/render.ts`

```ts
export type Page =
  | { kind: "home" }
  | { kind: "hub" }
  | { kind: "city"; city: City };

export const CANONICAL_HOST = "https://nightdesk.09-09-09.com";
export const AGENT_ENDPOINT = `${CANONICAL_HOST}/.well-known/search?q={query}`;

export function escapeHtml(text: string): string;          // & < > " ' escaped
export function renderArticle(city: City, all: readonly City[]): string;
export function hubArticle(all: readonly City[]): string;
export function homeBody(all: readonly City[]): string;     // intro + city list for index.html #root
export function headTags(page: Page): string;               // title, meta, canonical, OG, Twitter, agent:*, JSON-LD
export function sitemapXml(pages: readonly Page[], lastmod: string): string;
export function llmsTxt(pages: readonly Page[]): string;
export function pagePath(page: Page): string;               // "/", "/hotels", "/hotels/london"
```

- **`renderArticle`** returns one `<article data-part="destination">` with these parts:
  - one H1, with the costume and plain spans of `CostumeHeading`'s markup
  - the intro
  - the fee section, a `<dl>` with each fact's label, amount or "ask the hotel" note, what it applies to, and a source link (`rel="noopener"`, `target` not set)
  - the cancellation section as a list
  - (amended 2026-12-02, owner) after the hero and before the fee section, the Sample_Hotel list: an `h2` "Hotels in <City>" and a `<ul>` of five cards, each an `<a href="/hotel/<id>">` holding an `<img src="<photoUrl>" alt="<name>" loading="lazy" width height>`, the name as `h3`, and the facts as plain text ("5 stars", the address, "Rated 4.1 by 13,538 guests", worded as the room door's `starsFact` and `ratedByFact`). A null fact is left out. No price, no costume word and no scenery hook (`data-part="sample-hotels"` is the only attribute the scenery CSS may read, to keep clear of it).
  - the FAQ as `h3` plus `p` pairs
  - the fiction note and tale
  - `<nav>` links to the hub and the other eleven cities
- (amended 2026-12-02, owner, round 3) **`renderArticle` now writes, in order:** `<article data-part="destination" aria-labelledby="page-h">` holding
  1. the hero: `<header>` with the breadcrumb (`<nav aria-label="Breadcrumb"><ol>`, the last item `aria-current="page"`), the costume line as a small `<p>`, `<h1 id="page-h" tabindex="-1">` with the plain headline, the intro `<p>`, and the city facts as a `<dl>` (Country, Currency, Local time, Facts last checked as `<time datetime>`)
  2. the form slot `<section data-slot="search-door" data-mode="destination" data-part="form-slot">` with its height reserved (the SPA fills it, component 6)
  3. the Sample_Hotel band, as above, with link text "Rooms and prices at <hotel name>"
  4. the FAQ: a small costume `<p>`, the `h2`, then per entry an `h3` question, `<p data-part="answer">` and, when it has sources, `<p class="src">` with each source as a link (`rel="noopener"`), "Checked <time datetime>"
  5. the tale under the `h2` "A tale from the night staff - fiction"
  6. `<nav aria-labelledby>` with the hub and the other eleven cities, each linked as "<City> hotels"

  The fee `<dl>` and the cancellation list above are removed. Every image has `alt` (the hotel name), `width`, `height`, `loading="lazy"` and `decoding="async"`. Heading levels never skip.
- **Escaping.** Every value goes through `escapeHtml`. No HTML from data is passed through.
- **`headTags`** writes:
  - `<title>`, `<meta name="title">`, `<meta name="description">`, `<link rel="canonical">`
  - `og:type`, `og:title`, `og:description`, `og:url` and `og:image` (`/og/<slug>.png` or `/og/home.png`), plus `twitter:card` `summary_large_image`
  - the four `agent:*` tags. `agent:documentation` points to `/llms.txt`.
  - one `<script type="application/ld+json">` per object, with `<` escaped inside JSON as `\u003c`
- **JSON-LD for a city:** `WebPage` with `about: { "@type": "City", name, containedInPlace: { "@type": "Country", name } }`, a `BreadcrumbList` (Home, Hotels, City) and an `FAQPage` built from the same `faq` entries as the article.
- (amended 2026-12-02, owner, round 3) **Head and JSON-LD in full,** as in `docs/design/destination-london.html`:
  - `<html lang="en">`. `<title>` and `<meta name="title">` equal. `<meta name="description">`. `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">`. `<link rel="canonical">`.
  - `og:type` `website`, `og:site_name` "Night Desk", `og:locale` `en_GB`, `og:title` (the H1), `og:description`, `og:url`, `og:image` with `og:image:width` 1200, `og:image:height` 630 and `og:image:alt`; `twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`, `twitter:image:alt`; the four `agent:*` tags.
  - No `hreflang`. The site is English only with one URL per page, and `hreflang` only links language or region variants of one page, so there is nothing to declare and a lone `x-default` adds nothing.
  - Four blocks, linked by `@id` (`<canonical>#webpage`, `#breadcrumb`, `#faq`, `#hotels`, and `https://nightdesk.09-09-09.com/#website`):
    - `WebPage`: `url`, `name` (the title), `headline` (the H1), `description`, `inLanguage` `en`, `dateModified` (latest `checkedOn`), `isPartOf` the `WebSite`, `about` the `City` with `sameAs` and `containedInPlace` the `Country` with `sameAs`, `breadcrumb`, `mainEntity` the ItemList, `primaryImageOfPage` the OG image.
    - `BreadcrumbList`: Night Desk, Hotels, the City, equal to the visible breadcrumb.
    - `FAQPage`: one `Question` per FAQ_Entry, `acceptedAnswer.text` equal to the visible answer paragraph (the source line is not part of it).
    - `ItemList` "Hotels in <City>", `numberOfItems` 5, `itemListOrder` unordered, one `ListItem` per card in card order, each `item` a `Hotel` with `name`, `url` (`<canonical host>/hotel/<property id>`), `image`, `starRating: { "@type": "Rating", ratingValue }` (left out when the star rating is null) and `address` as a `PostalAddress` (see "Open for owner" for the split).
  - **No `aggregateRating` or `review`** on the hotels, though the cards show the partner's guest rating. Google's review snippet guidelines say not to aggregate reviews or ratings from other websites, and that a violation may bring a manual action ([Google Search Central, review snippet guidelines](https://developers.google.com/search/docs/appearance/structured-data/review-snippet#guidelines)). The ratings come from the partner, so they stay visible text only.
  - FAQPage is kept although Google shows FAQ rich results only for well-known government and health sites since August 2023 ([Google Search Central, FAQ structured data](https://developers.google.com/search/docs/appearance/structured-data/faqpage)). It is valid markup, other engines and generative engines read it, and it costs nothing.
- (amended 2026-12-02, owner, round 3) **GEO.** The facts a generative engine would quote sit high and plain: the city facts `<dl>` in the hero with "Facts last checked", and FAQ answers written as short statements that name the city and stand alone, each with its named, linked and dated sources under it. The JSON-LD carries the same text, so the two never disagree.
- **JSON-LD for home:** `WebSite` and `WebApplication` with `applicationCategory: "TravelApplication"` and `offers: { price: "0" }`.
- **`sitemapXml`** writes absolute `<loc>` URLs on `CANONICAL_HOST` with `<lastmod>` set to the build date. The plugin passes that date in, so the function stays pure.

### 3. Build: the `destinationPages()` Vite plugin

- **Where it runs.** It sits beside `firstSceneHints` in `vite.config.ts` and applies to the build only, in the client environment only (`this.environment.name === "client"`), never in the Worker build.
- **When it runs.** In `generateBundle` (`order: "post"`), after `index.html` has been emitted with its hints.
- **What it does.** The core is in `scripts/destination-pages.mjs` so the node project can unit-test it. It:
  1. Reads the emitted `index.html` source from the bundle.
  2. Finds the `destination-page` and `destination-hub` chunks and their imported CSS. Missing any of them is an error.
  3. For each page, starts from `index.html` and:
     - replaces `<title>` with `headTags(page)`
     - swaps the `data-nd-first-scene` modulepreloads for the page's own chunk (`destination-page` or `destination-hub`), keeping the font preloads
     - adds that chunk's CSS `<link>`
     - writes the article and a `<div data-part="form-slot">` placeholder into `#root`
  4. Emits `hotels.html`, `hotels/<slug>.html`, `sitemap.xml` and `llms.txt` with `this.emitFile`, so they land in whatever `outDir` is in force, including `ND_E2E_OUTDIR`.
  5. Rewrites the emitted `index.html` with the home `headTags` and `homeBody`.
  6. Fails with a message naming any page, chunk or file that is missing (Requirement 3.2).
- **Bundle check.** `check-bundle-size.mjs` reads `index.html` only and counts its JS, ignoring `data-nd-first-scene` links. The home page keeps the same scripts, so the 200 KB budget is unchanged. The destination CSS is a lazy chunk under its own 20 KB cap.
- **City data at build time.** `shared/destinations/cities.ts` is TypeScript. The plugin imports it through Vite's config loader, which already bundles `vite.config.ts` and its imports with esbuild, so no new tool is needed. Task 3 confirms that this works and that the zod parse runs at build time.

### 4. Crawl files

`public/robots.txt`:

```
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/
Disallow: /ledger/
Disallow: /payment/
Disallow: /confirmation/

Sitemap: https://nightdesk.09-09-09.com/sitemap.xml
```

`/results` and `/hotel/*` are not disallowed, so crawlers can read their `noindex` header.

`public/_headers` gains:

```
/results
  X-Robots-Tag: noindex
/hotel/*
  X-Robots-Tag: noindex
/ledger/*
  X-Robots-Tag: noindex
/payment/*
  X-Robots-Tag: noindex
/confirmation/*
  X-Robots-Tag: noindex
```

The existing `/gallery` rule and the CSP stay unchanged. `scripts/headers-rules.mjs` and its test learn the new rules.

Do not confuse `/hotel/*` with `/hotels/*`. The `_headers` matcher treats `*` as a splat, so `/hotel/*` does not match `/hotels/london`. Task 3's e2e checks both paths.

### 4a. Sample hotel pull: `scripts/sample-hotels.mjs` (amended 2026-12-02, owner)

- Run by hand (`node scripts/sample-hotels.mjs`), like `contract:live`. Never in CI, `npm test` or a hook.
- Reads `PARTNER_API_KEY` and `PARTNER_API_BASE_URL` from `.dev.vars`. The key is used only in the `Authorization` header and is never printed, logged or written. A failure prints the call, the HTTP status and the partner `errorId` only.
- For each City: one `GET hotels/places?q=<name>` only when the place id is not yet in `CITIES`, then `POST hotels/search` with `location_type: "place_id"`, two adults, two nights about 30 days ahead, repeated while `progress < 1` (at most four calls). It keeps the first five results in the partner's order.
- It writes only the fields of `SampleHotelSchema` to `shared/destinations/sample-hotels.json` (imported by `cities.ts`), checked against the schema before writing. No raw response, price, search id or offer id is saved.
- It waits 3 s between cities, so twelve cities stay under the staging rate limit (429 after about 20 calls in a few seconds).
- The 2026-12-02 mockup pull for London used the same calls in `.agents/tmp/london-sample-hotels.mjs`: place id `178279` (type `administrative_area_level_4`), four calls in all.
- (amended 2026-12-02, owner, task 1 review) As built in task 2: the script holds its own table of slug, city name, country code and known place id (it cannot import the TypeScript `CITIES`). A city with no id gets one `hotels/places` lookup, which keeps the row whose own name is the city, in the city's country, of a city type (`administrative_area_level_4` first). It keeps only hotels whose address names the city and whose country code is the city's, reads up to two more pages of the same search when fewer than five are left, writes the short address (`scripts/short-address.mjs`), retries a 429 once after `Retry-After`, and prints each kept hotel's public street address for the owner's check. `node scripts/sample-hotels.mjs <slug>` reruns one city and keeps the others. A city with fewer usable hotels than it needs (five, three for Seattle) stops the run and writes nothing for it.

### 5. OG images: `scripts/og-images.mjs`

- It runs by hand (`node scripts/og-images.mjs`) against a local preview.
- Playwright, which is already installed, opens a card route rendered from a template in the script, at 1200 by 630 pixels, in the chosen concept's colours read from `tokens.css`.
- It writes `public/og/home.png` and `public/og/<slug>.png`.
- The cards show the city name and the plain line "Taxes, fees and cancellation terms". There are no photographs and no hotel names.
- The images are committed. The script is not part of `npm run build`, so CI needs no browser for the build.

### 6. The SPA page

`src/app/routes.tsx` gains `{ path: "/hotels", element: <DestinationHub /> }` and `{ path: "/hotels/:city", element: <DestinationPage /> }`. Both are loaded lazily with `lazy(() => import(...))`, as the other routes are. Rollup names each chunk after its file, `destination-page` and `destination-hub`, which is how the plugin finds them, the same way `firstSceneHints` finds `search-door`.

**`DestinationPage`:**

- Looks up `CITIES` by slug and renders `<NotFound />` for an unknown slug (Requirement 6.7).
- Calls `useRouteAnnouncer(city.name)`, which sets the title and moves focus to the H1.
- Renders `<div data-part="destination-article" dangerouslySetInnerHTML={{ __html: renderArticle(city, CITIES) }} />`, then `<DestinationScenery />` (`aria-hidden`), then `<DestinationSearchForm city={city} />` in the form slot.
- Focus moves to the H1 inside the article string. `useRouteAnnouncer` already finds the page's `h1`, and task 4 confirms that it does so for the injected markup.

**`DestinationSearchForm`:**

```ts
type Props = { city: City; today?: string };
```

- Its state is a `FormDraft` from `draftFrom({ location: { id: city.placeId, type: "place_id", name: city.name } })`.
- (amended 2026-12-02, owner, round 3) **It looks exactly like the home page's search door.** The page wraps it in `<section data-slot="search-door" data-mode="destination" data-presentation={presentation} data-board={...}>` with `<div data-part="door">`, as `SearchDoor` does, and imports `search-door.css`, so every rule of the door applies as it is. `data-mode="destination"` matches neither the `page` rule (full-screen bleed) nor the `in-place` rule (overlay), so only the door's base look applies; that is the one new attribute value, and no CSS is added for the form. The plate is the door's `h2 data-part="plate"` with the City's name over the small "Search hotels" (name "London, Search hotels"), in place of the Destination field. Inside it: `<form data-part="form">`, one `data-part="grid"` holding `StayDatesField` and `GuestsField` (tally, candelabra, steppers), `<div data-part="go">` with the Knock Button and `<ul data-part="reasons">`, then `<DoorScenery />`. No filters heading and no filters grid. The mockup copies this markup from the running app at `/`.
- It renders `StayDatesField` and `GuestsField` exactly as `SearchForm` does, then the same primary `Button`. That button has the `doorCopy.knock` text and the accessible name "Search hotels", `disabled` plus `focusableWhenDisabled` while it is blocked, and the reasons list under `id="destination-reasons"`, worded as on the search door.
- **On press:** it calls `toState(draft, localTodayIso(Date.now()))`. If that is ok, it calls `expectOutcome(searchKey(state))` and `navigate(resultsHref(state))`.
- **Early session:** on the form's first `onFocusCapture`, it calls `ensureSession()` once, held in a ref so it runs at most once. A rejection is caught and ignored, because the first search request retries the session (Requirement 5.6).
- **Defaults:** the date fields start empty, and the rooms start at one room with two adults, as on the search door. Dates are never baked into the static page, because a static date would go stale (`decodeSearch` rejects a past check-in).
- Read `node_modules/@ui-sdk/react/docs/llms.txt` and the skill in `node_modules/@ui-sdk/core/skills/` before touching any SDK part.

**`DestinationScenery`** draws the chosen concept in SVG and CSS. It is `aria-hidden`, `pointer-events: none`, at `--nd-z-scenery` and never over content. Concept B's running signatures, if chosen, come from `src/components/blood/`, with the option that keeps them drawing at both levels.

**Home links.** `destination-links.tsx` renders a plain `<nav aria-label="Hotels by city">` list on `/` under the search door's form, with no costume. It is the same list `homeBody` writes into the static `index.html`.

**`destination-page.css`** uses tokens only, passes `lint:tokens`, and follows the motion rules in "One theme, no Lights On mode" above, under its one named audit exception.

### 7. Agent search: `worker/routes/agent-search.ts`

```ts
const AgentQuerySchema = z.string().trim().min(1).max(300);

export function agentCacheKey(q: string): string; // lower case, whitespace runs collapsed to one space, trimmed
export function toMarkdown(q: string, chunks: SearchChunk[]): string;
```

1. **Input.**
   - GET reads `q` from the query.
   - QUERY reads the body, capped at 4 KB. A `text/plain` body is the text itself, and an `application/json` body must be the strict object `{ q: string }`.
   - Any other method answers 405 with an `Allow: GET, QUERY` header.
   - Hono has no `app.query`, so the route uses `app.on(["GET", "QUERY"], ...)`. Task 5 confirms that Hono and the Workers runtime pass the `QUERY` method through. If not, the route checks `c.req.method` inside an `app.all` handler.
   - An invalid `q` answers 400 `invalid_request` with "Send a search of 1 to 300 characters as q."
2. **Limit.** `RL_AGENT.limit({ key: sha256Hex(cf-connecting-ip) })`. Over the limit, it answers 429 `rate_limited` with "Too many searches. Try again in N seconds." and `retryAfter`. Starting value: 20 requests per 60 s. Task 5 checks the `ratelimits` periods allowed against the docs.
3. **Cache.** The Cache API key is a synthetic GET request, `https://nightdesk.09-09-09.com/.well-known/search?q=<encodeURIComponent(agentCacheKey(q))>`, with `Cache-Control: public, max-age=3600`. A QUERY reads and writes the same key, so GET and QUERY share answers (Requirement 7.8).
4. **Search.**
   - In fixture mode, it reads the best match from `fixtures/agent-search/*.json` by cache key, or an invented "no results" body.
   - Otherwise it calls `env.SITE_SEARCH.search({ query: q, ai_search_options: { retrieval: { max_num_results: 8 } } })` with a 10 s timeout.
5. **Answer.** `200 text/markdown; charset=utf-8` with `Content-Signal: search=yes, ai-input=yes, ai-train=no`:

   ```
   # Search results for: <q>

   ## <item.key as an absolute URL> (score: 0.912)

   <chunk text>
   ```

   Chunk text is our own page text, indexed from our pages, so it is passed through as Markdown. `q` is written with Markdown control characters escaped.
6. **Errors.** A binding error, a timeout or an unusable answer maps to 503 `partner_unavailable` with "Site search is unavailable. Try again later." Upstream text never reaches the body or a log, and the log line carries the route, status, duration and correlation id only. Error bodies use the existing JSON error envelope through `errorResponse`, with `Cache-Control: no-store`. The contract has no closer code (see "Open for owner").
7. **Wiring.**
   - The route is mounted in `worker/index.ts` and listed as exempt from the session guard.
   - `wrangler.jsonc` gains `"run_worker_first": ["/api/*", "/.well-known/search"]`, the `ai_search` binding and the `RL_AGENT` ratelimit (a new `namespace_id`), then `npm run types`.
   - The OpenAPI document and the route tables gain the route.
   - If the Workers test pool cannot load an `ai_search` binding, `vitest.config.ts` overrides it with a stub binding for the worker project.

### 8. Cloudflare setup, by the implementing agent

The implementing agent does this with the owner's CLI and API access, checking each call against the docs MCP first.

- **Create `nightdesk-site`** in the `default` namespace with Wrangler or the REST API:
  - type `web-crawler` with source `nightdesk.09-09-09.com`
  - `parse_type: "sitemap"`
  - path filter includes `https://nightdesk.09-09-09.com/`, `**/hotels` and `**/hotels/**`
  - static rendering, hybrid search, similarity cache on
  - The instance must exist before a deploy carries the binding. It is created in task 5, before the pages are live, and resynced in task 6 after the deploy.
- **Markdown for Agents.** Read the zone's `http_config_settings` entrypoint. Add one rule, `http.host eq "nightdesk.09-09-09.com"` with `content_converter: true`, keeping every existing rule, then check with `curl -H "Accept: text/markdown"`. If conversion does not apply to Worker custom-domain responses, record it, because `llms.txt` and the agent endpoint still cover agents.
- **Crawler Hints:** turn it on.
- **AI Crawl Control and Bot Preference Sync:** allow search and agents, and disallow training. Then fetch the live `robots.txt` and confirm that the merged file still allows `Cloudflare-AI-Search`, keeps our Content-Signal line, and leaves `search` and `ai-input` at `yes`.
- **WAF:** add a skip rule for Bot Detection ID `122933950` only if the AI Search crawl reports blocked pages.
- **Search for Agents:** do not turn on the zone toggle.

## Data Models

| Shape | Where | Sent over the wire |
|---|---|---|
| `City`, `FeeFact` | `shared/destinations/cities.ts` | No. Built into static HTML and the SPA bundle. |
| `Page` | `shared/destinations/render.ts` | No. |
| Agent search fixture | `fixtures/agent-search/<case>.json`: `{ "query": string, "chunks": [{ "key": string, "score": number, "text": string }] }` | No. Fixture mode only. Invented text. |
| Agent search answer | `text/markdown` body | Yes. Public, cacheable for 1 hour. |

## Error Handling

| Case | Behaviour |
|---|---|
| Unknown city slug | The SPA shows `NotFound`. Static Assets has no file, so the SPA fallback serves `index.html` with 200, as for any unknown path today. |
| An unconfirmed fee amount | `amount: null`. The page says to ask the hotel, and no figure is shown. |
| Early `ensureSession` fails | Caught and ignored. The first search retries the session through the existing client path. |
| Invalid form | Search stays disabled and focusable, with the door's reasons listed. |
| A past date on a stale tab | `toState` checks against `localTodayIso(Date.now())` at press time, as on the door. |
| Agent query invalid | 400 `invalid_request`. |
| Agent over limit | 429 `rate_limited` with `retryAfter`. |
| AI Search fails or times out | 503 `partner_unavailable`, with no upstream text and nothing cached. |
| Build cannot find a chunk or page | The build fails and names it. |
| City data invalid | The zod parse throws at build time and in the node tests. |

## Testing Strategy

- **node project** (`shared/**`, `scripts/**`): renderer and data properties 1 to 4 (amended 2026-12-02, task 2: P1 and P2 parse the HTML with the browser parser in `shared/destinations/render.dom.test.ts`, which runs under `// @vitest-environment jsdom` and is the name `tsconfig.worker.json` already excludes; P3 is in `render.test.ts`, P4 in `cities.test.ts`), renderer examples (London's article and head tags as an inline snapshot reviewed by hand), and the plugin core over a fake bundle (every file emitted, home head rewritten, first-scene hints swapped, a missing chunk fails).
- **spa project** (jsdom):
  - the `DestinationSearchForm`: fixed location, no destination field, rooms, adults, children and ages within limits, blocking reasons in the door's words, Search navigates to `resultsHref`, and `ensureSession` is called once on first focus and its failure is ignored
  - property 5
  - `DestinationPage`: unknown slug shows not found, title and H1 focus, scenery `aria-hidden`
  - the canvas and rAF guard passes, and the theme motion audits pass with the one exception, which a test checks names `destination-page.css` only
- **worker project:**
  - `agent-search.test.ts` with a stubbed `SITE_SEARCH`: GET and QUERY with the same `q` give the same body; an empty, whitespace-only or 301-character `q` and a malformed JSON body give 400; the 21st request in the window gives 429 with `retryAfter`; a thrown or slow binding gives 503 with a guest-safe message and no stub text; a second call with a different case and spacing is served from the cache with the binding called once; fixture mode never calls the binding; the response is `text/markdown` with `Content-Signal`
  - property 6
- **e2e:**
  - `e2e/seo.spec.ts`, with JavaScript off for the page checks: `/hotels/london` shows the H1, a fee with its source link and the FAQ, styled; `/hotels` lists twelve links; `sitemap.xml` has exactly 14 URLs; `robots.txt` has the Content-Signal and Sitemap lines; `llms.txt` lists the endpoint; `/results` sends `noindex` and `/hotels/london` does not; the head has a canonical link and JSON-LD that parses
  - `e2e/destination.spec.ts`:
    - a walk from `/hotels/london` to `/results` with two rooms and a child aged 7, dates from `page.clock`, checking the decoded query
    - at Lights On the same scenery shows and the same animations run as at Witching Hour (`getAnimations()` running)
    - an unknown slug shows not found
    - the console has no errors or warnings
  - If the fixture partner client does not answer a search for one of the real place ids, the walk checks the `/results` query and the hall's arrival, and the result content stays covered by the existing suites. Task 4 confirms how the fixture client treats an unknown place id.

## Correctness Properties

*A property is a characteristic or behaviour that should hold across all valid executions of a system. Each property below runs at least 100 times with generated inputs and carries the tag `// Feature: destination-pages-seo, Property N: <title>`. Any failure found is seeded into a named regression case.*

### Property 1: Escaping

For any city whose text fields hold any strings (including `<`, `>`, `&`, quotes, `</script>` and Unicode), the rendered article and head tags contain no element or attribute that the input did not come from the template, and the text content of each rendered field, parsed back with an HTML parser, equals the input.

**Validates: Requirements 2.5, 3.3, 3.8**

### Property 2: FAQ in JSON-LD equals the visible FAQ

For any city, every JSON-LD block in `headTags` parses as JSON, and the FAQPage's questions and answers equal, in order, the `h3` and `p` text of the article's FAQ. (amended 2026-12-02, owner) The answer compared is `p[data-part="answer"]`, never the source line. Also, the ItemList's hotels equal the article's cards in order (name, `/hotel/<id>` path, image), the BreadcrumbList equals the visible breadcrumb, the WebPage `headline` equals the H1 text, and no block contains `aggregateRating` or `review`.

**Validates: Requirements 3.4, 3.5**

### Property 3: The sitemap matches the page list

For any list of cities with unique slugs, `sitemapXml` holds one `<loc>` per page, each unique, absolute on `https://nightdesk.09-09-09.com` with no trailing slash, and the set of locations equals `pagePath` of home, the hub and every city.

**Validates: Requirements 4.1, 3.4**

### Property 4: City data rules

For the committed City_Data: slugs are unique kebab-case; there are exactly twelve cities; every fee fact (amended 2026-12-02, owner: every FAQ source) has an https source URL and a valid `checkedOn` date not after the build date; every city has an FAQ entry on tax and one on cancellation; every money amount or percentage in an FAQ answer (digits followed by `%`, or next to a currency symbol or code) appears in the `amount` of one of that entry's sources; every title is at most 60 characters and every description 120 to 160; and no text outside the `tale` field contains "haunted" or "haunt". (amended 2026-12-02, owner) Every City has five Sample_Hotels with unique property ids, each photo URL is https on `i.travelapi.com`, and no Sample_Hotel field holds a price. Together with a generator of invalid cities, the schema rejects each broken rule.

**Validates: Requirements 2.1, 2.2, 2.3, 2.6, 3.4**

### Property 5: Form round trip

For any valid draft with the fixed city location (one to four rooms, one to six adults, zero to four children with ages 0 to 17, valid dates within 30 nights from a generated today), the URL the form navigates to decodes with `decodeSearch` against the same today to `{ ok: true }` with a state equal to `normalizeSearchState(toState(draft).state)`, and its location is the city's place id, `place_id` and name.

**Validates: Requirements 5.1, 5.2, 5.4**

### Property 6: Agent search cache key

For any query text, `agentCacheKey` gives the same key for every variant that differs only in letter case or in the length or kind of whitespace runs, and two queries whose normalised forms differ give different keys.

**Validates: Requirements 7.5, 7.8**

## Open for owner

- **The twelve place ids.** (amended 2026-12-02, owner, task 1 review: "look them up") Settled. The implementing agent looked them up through the staging places lookup with `scripts/sample-hotels.mjs` on 2026-12-03, taking the `administrative_area_level_4` row named after the city in the city's country: Bangkok 178236, London 178279, Singapore 3168, New York 178293, Berlin 179892, Sydney 178312, Kuala Lumpur 180008, Paris 179898, Tokyo 179900, Los Angeles 178280, Seattle 178307, Dubai 553248635974547388. The ids are committed in `cities.ts` and in the script's table, and each one returned hotels for a `place_id` search.
- (amended 2026-12-02, owner) The concept is settled: B, "The walls bleed".
- **The address format** (amended 2026-12-02, owner, task 1 review: "just a short address"). Settled. The staging search gives one string in a few shapes ("2-24 Kensington High Street, London, England, W8 4PT, GB", "215 Chrystie St, New York, NY, New York, 10002, US", "48 Bencoolen Street, Singapore, 189627, SG"). `scripts/short-address.mjs` keeps only the short form, `{ street, locality, postalCode }`: the locality is the first part after the street that is the city's own name, the street is every part before it, and the postcode is the part before the trailing country code when it looks like one. Regions, states and the country are dropped. A string that does not split that way keeps only its first part as the street. The card shows "street, locality postcode" ("2-24 Kensington High Street, London W8 4PT") through `addressText`, and the JSON-LD `PostalAddress` has `streetAddress`, `addressLocality` and `postalCode` when present, and `addressCountry` from the city. The full string is never stored.
- **Seattle's sample hotels** (amended 2026-12-03, owner, task 2). Settled. The script keeps only hotels whose address names the city (a place search also returns nearby towns, and once a hotel in another country). The Seattle search returns ten hotels with no further page, of which three are in Seattle, so Seattle shows three and `sampleHotels` allows three to five.
- **The plate text** (amended 2026-12-02, owner, task 1 review). "London / Search hotels" on the door's plate is approved for task 4.
- **Scares and loud cues.** The default is none on these pages (Requirement 6.9).
- **The error code for a failed site search.** It uses `partner_unavailable`, the closest existing code. Say if you want a new code, which would mean an `api-contract.md` amendment.
- **Google Search Console and Bing Webmaster Tools.** Submitting the sitemap needs your logins. The implementing agent can add the DNS TXT records for verification.
- **Later, out of scope today:** guide pages ("resort fees explained", "free cancellation deadline meaning"), more cities, Cloudflare Web Analytics (needs a CSP change) and pages for individual hotels.
