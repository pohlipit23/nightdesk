# Requirements Document

## Introduction

Search engines and AI crawlers see an empty page on `https://nightdesk.09-09-09.com`. `index.html` holds only `<title>Night Desk</title>` and an empty `#root`; there is no meta description, Open Graph tag, JSON-LD, sitemap or `robots.txt`. `/gallery` is `noindex` on purpose and stays so.

This feature makes the site findable and gives agents a way to search it:

- Twelve destination landing pages we write ourselves, one per city, plus a hub page. Each is served as static HTML that a crawler reads without running JavaScript, and in the SPA it carries a full search form that launches a search on `/results`.
- The crawl files and head tags search engines and agents need: a sitemap, `robots.txt` with Content Signals, `llms.txt`, canonical links, Open Graph cards and JSON-LD.
- Agent search on our own host at `/.well-known/search`, answered by a Cloudflare AI Search instance through a Worker route, plus Markdown for Agents for this hostname only.
- A README section for the Kiroween submission that shows the Cloudflare AI Search work.

The traffic goal is long-tail and fee-focused searches ("London hotel tax", "Dubai tourism dirham", "Singapore ++ prices"), not head terms such as "hotels in London". Each city page is a plain guide to the taxes, fees and cancellation terms a hotel price may leave out, which is the product's pitch.

Constraints that apply to every requirement: the Dec 2 dependency freeze (no new or upgraded npm packages); design tokens only (`src/theme/` is read-only); UI SDK parts only through the wrappers in `src/components/`; no canvas or `requestAnimationFrame` outside `src/components/blood/`; copy in the night staff voice (`copy-voice.md`); tests in fixture mode with no network and an injected clock (`testing.md`); the browser console free of errors and warnings; and the security rules (`security.md`): no real hotel names, no partner data in committed files apart from the place ids below, invented text about a real city labelled as fiction, and no real place called haunted.

Owner decisions (2026-12-02):

- Goal: real organic traffic. Content: only pages we write ourselves, plus destination landing pages.
- Cities: Bangkok, London, Singapore, New York, Berlin, Sydney, Kuala Lumpur, Paris, Tokyo, Los Angeles, Seattle, Dubai.
- Each landing page lets the guest set dates, rooms, adults and children with ages, then launches a search.
- The owner supplies the twelve partner place ids, and they are committed in a config file. This is an owner ruling against the "no recorded partner data" rule and is recorded in `security.md`.
- A new creepy design. Three visual mockups come first, and the owner's pick is a milestone before any other work.
- One creepy theme only, and no Lights On mode on these pages: they show the same scenery and run the same motion at both Fright_Levels (owner, 2026-12-02: "no lights on mode for the landing pages"). The brand lamp stays in the header and keeps working on every other page.
- Keep it simple: the purpose of these pages is SEO. Accessibility audits (WCAG, axe, keyboard-only walks) are out of scope for them (owner, 2026-12-02). The search form reuses the search door's fields and button as they are.
- The Cloudflare zone is on the Pro plan, so Markdown for Agents is available.
- Agent search runs on our own AI Search instance and Worker route, with a new `ai_search` binding `SITE_SEARCH` and a rate limit `RL_AGENT` keyed on a digest of the client IP. The owner approves the IP key because agents have no session.
- Content Signals: `search=yes, ai-input=yes, ai-train=no`.
- Ship today.
- (amended 2026-12-02, owner) The first three mockups were rejected as boring. The page is "a landing page first, with horror on top": a conventional travel landing page that guides a visitor arriving cold from a search result (hero with the city, a one-line promise and the search form; then sample hotels; then the fee guide, cancellation terms, FAQ, tale and city links), with strong Witching Hour scenery and motion laid over it, off text, controls, money, dates, terms and hotel cards.
- (amended 2026-12-02, owner) Round 3: the owner chose concept B, "The walls bleed". The selling-points list, the fee section ("Skeletons in the closet") and the cancellation section ("The curse clause") are removed from the page. Fee and cancellation facts now appear only as FAQ answers, each with its sources. The search form looks exactly like the search door on the home page, with nothing new invented. The H1 is a plain headline about the city's hotels and the intro is one or two sentences. The technical SEO and GEO of the page (head tags, semantic HTML, JSON-LD) are part of the scope.
- (amended 2026-12-02, owner) Each city page shows five Sample_Hotels from a staging search for that city, committed as a static list of real names, plain facts, partner property ids and hotlinked photo URLs on `i.travelapi.com`. No price and no image file is committed. This overrules, for these lists only, the `security.md` rules against committing real hotel names, photos and recorded live partner data.
- (amended 2026-12-02, owner, task 1 review) Place ids: "look them up". The implementing agent finds the twelve Place_Ids through the staging places lookup (the city row in the right country), with the hand-run `scripts/sample-hotels.mjs`; the owner does not supply them. They were looked up on 2026-12-03 and are committed in `shared/destinations/cities.ts`.
- (amended 2026-12-02, owner, task 1 review) Address: "just a short address". A Sample_Hotel card shows a short address only (street, locality and postcode, for example "2-24 Kensington High Street, London W8 4PT"), and only that short form is stored. A string that does not split cleanly falls back to its street part.
- (amended 2026-12-02, owner, task 1 review) The plate text "London / Search hotels" on the door is approved.
- (amended 2026-12-03, owner, task 2) Seattle shows three Sample_Hotels: the staging search for Seattle returns ten hotels, of which only three have a Seattle address.

## Glossary

- **City**: One of the twelve destinations above, with a slug, display name, country and Place_Id.
- **Place_Id**: The partner place id for a City, supplied by the owner and committed in the City_Data. A search for the City sends it as `loc` with `lt=place_id`.
- **City_Data**: The zod-validated list of Cities and their content in `shared/destinations/cities.ts`.
- **Fee_Fact**: One tax or fee a hotel price in a City may leave out: a label, the amount as text, what it applies to, an official source name and https URL, and the date the source was checked (`checkedOn`). (amended 2026-12-02, owner) A Fee_Fact is now a source of an FAQ answer: it is shown as the answer's source line, never as a section of its own.
- **FAQ_Entry** (amended 2026-12-02, owner): One question and its self-contained answer on a Destination_Page, with the Fee_Facts the answer relies on as its sources (none for an answer that states no figure).
- **Official_Source**: A page of a city, state or national government, tax authority or tourism authority.
- **Destination_Page**: The page for one City at `/hotels/<slug>`.
- **Hub_Page**: The page at `/hotels` that lists every City.
- **Article**: The text content of a Destination_Page or the Hub_Page, rendered as one escaped HTML string by the Renderer.
- **Renderer**: The pure functions in `shared/destinations/render.ts` that produce the Article, the Head_Tags, the sitemap, `llms.txt` and the hub article.
- **Head_Tags**: The title, meta description, canonical link, Open Graph and Twitter tags, Agent_Meta and JSON-LD of one page.
- **Agent_Meta**: The `agent:instructions`, `agent:endpoint`, `agent:method` and `agent:documentation` meta tags that advertise the Agent_Search_Endpoint.
- **Static_Page**: A built HTML file in the client output (`hotels.html`, `hotels/<slug>.html`) that holds the Head_Tags and the Article inside `#root`, served by Workers Static Assets.
- **Prerender_Plugin**: The Vite plugin that writes the Static_Pages, the sitemap and `llms.txt` into the client output during `npm run build`.
- **Destination_Search_Form**: The search form on a Destination_Page with the location fixed to the City: stay dates, rooms, adults per room, children per room with an age for each, and the Search button.
- **Canonical_Host**: `https://nightdesk.09-09-09.com`.
- **Agent_Search_Endpoint**: `/.well-known/search` on the Canonical_Host, answered by the Worker.
- **Site_Search_Instance**: The Cloudflare AI Search instance `nightdesk-site`, with the Canonical_Host as its website source, bound to the Worker as `SITE_SEARCH`.
- **Mockup_File**: `docs/design/destination-mockups.html`, the three design concepts for review.
- **Fright_Level**: The brand lamp setting, Witching Hour (default) or Lights On.
- **Sample_Hotel** (amended 2026-12-02, owner): One of the five hotels shown on a Destination_Page, taken from a hand-run staging search for the City: its real name, plain facts as the search gives them (star rating, street address, guest rating and count), its partner property id and one photo URL on `https://i.travelapi.com`. It carries no price. (amended 2026-12-02, owner, task 1 review) The address is the short form only: street, locality and postcode. Only hotels whose address names the City are kept.

## Requirements

### Requirement 1: Owner approval of the mockups

**User Story:** As the owner, I want to see three visual concepts for the destination page before anything is built, so that I can choose the design.

#### Acceptance Criteria

1. THE implementation plan SHALL include, before any other task of this feature, a task that produces the Mockup_File with three concepts for `/hotels/london`: the floor directory, the guest register and the burnt postcard.
2. THE Mockup_File SHALL show each concept at desktop width and at 390 CSS pixels, with a control at the top that switches between the concepts.
3. THE Mockup_File SHALL show only the creepy theme, with no Lights On version.
4. THE Mockup_File SHALL show in every concept the same content: the H1, the intro, the fee block, the cancellation section, the FAQ, the full Destination_Search_Form, the fiction note and the links to the other Cities. (amended 2026-12-02, owner) It SHALL also show the five Sample_Hotels for London as cards, in the landing-page-first order: a hero with the city, a one-line promise and the Destination_Search_Form; then the Sample_Hotels; then the fee guide, the cancellation terms, the FAQ, the tale and the city links.
5. THE Mockup_File SHALL take every colour, spacing, radius, font and duration from `src/theme/tokens.css` and `src/theme/fonts.css`, SHALL draw scenery in CSS and SVG with no canvas, and SHALL set money, fees and terms in normal type.
6. WHEN the Mockup_File is ready, THE implementation plan SHALL stop until the owner has picked a concept and has supplied the twelve Place_Ids. (amended 2026-12-02, owner, task 1 review) The owner picked concept B and asked the implementing agent to look the Place_Ids up from staging instead of supplying them.
7. (amended 2026-12-02, owner) Each concept in the Mockup_File SHALL be a different horror treatment over the same landing structure, with full-bleed moving scenery that stays off text, controls, money, dates, terms and Sample_Hotel cards, and flashes at most three times in any one second. THE owner may ask for a single concept or several in a further round.
8. (amended 2026-12-02, owner) Round 3: THE Mockup_File SHALL show only concept B, "The walls bleed", with no concept switch, at desktop width and at 390 CSS pixels. The page it shows SHALL be written as it will be served (`docs/design/destination-london.html`, head and JSON-LD included), in this order: the hero (breadcrumb, a small costume line, the H1, a one- or two-sentence intro, the city facts with the "last checked" date, then the Destination_Search_Form), the five Sample_Hotels, the FAQ, the tale and the city links. It SHALL hold no selling-points list, no fee section and no cancellation section.

### Requirement 2: City data

**User Story:** As a traveller searching for the taxes in a city, I want facts I can trust with their sources, so that I know what a hotel price may leave out.

#### Acceptance Criteria

1. THE City_Data SHALL hold exactly the twelve Cities, each with a unique kebab-case slug, a display name, a country, its Place_Id, at least one Fee_Fact or an explicit "no confirmed tax" note, cancellation notes, and four to five FAQ entries. (amended 2026-12-02, owner) It SHALL instead hold, per City: slug, name, country, currency, local time text, Place_Id, a one- or two-sentence intro, four to five FAQ_Entries of which at least one answers the city's hotel taxes (with Fee_Fact sources, or the "ask the hotel" sentence) and at least one answers free cancellation, the tale, the Sample_Hotels and `sameAs` links for the City and Country. The separate fee list, "no confirmed tax" note and cancellation notes are removed.
2. THE City_Data SHALL be validated by a zod schema when it is loaded and when the build runs, so that a missing field or an invalid URL fails the build.
3. THE City_Data SHALL state each Fee_Fact amount only as it appears on an Official_Source fetched during the task, and SHALL record that source's name, https URL and `checkedOn` date. (amended 2026-12-02, owner) Every figure in an FAQ answer SHALL be backed by a Fee_Fact attached to that FAQ_Entry as a source, and the page SHALL show each source's name, link and checked date under the answer.
4. IF an amount cannot be confirmed on an Official_Source, THEN THE City_Data SHALL leave the amount out and SHALL say instead that the guest should ask the hotel. (amended 2026-12-02, owner) The "ask the hotel" sentence is then part of the FAQ answer, and the answer states no figure.
5. THE City_Data SHALL contain no real hotel name, brand, logo or photograph, and no booking, supplier or correlation identifier. (amended 2026-12-02, owner) The one exception is each City's list of Sample_Hotels (Requirement 11), which holds real hotel names, plain facts, partner property ids and hotlinked photo URLs, and never a price.
6. THE City_Data SHALL label any invented text about a City "A tale from the night staff - fiction", and SHALL call no real place haunted.

### Requirement 3: Static crawlable pages

**User Story:** As a search engine or AI crawler, I want each destination page to carry its full text and metadata in the HTML, so that I can index it without running JavaScript.

#### Acceptance Criteria

1. WHEN `npm run build` runs, THE Prerender_Plugin SHALL write the Hub_Page as `hotels.html` and one Static_Page per City as `hotels/<slug>.html` into the client output directory, including the directory named by `ND_E2E_OUTDIR` in an e2e build.
2. IF a Static_Page, the sitemap, `llms.txt` or the destination page's built chunk is missing at the end of the build, THEN THE build SHALL fail with a message naming what is missing.
3. WHEN a client requests `/hotels/<slug>` for a known City with JavaScript off, THE site SHALL answer 200 with the City's H1, intro, city facts, Sample_Hotels, FAQ (each answer with its source links) and city links in the HTML, styled by the site's CSS. (amended 2026-12-02, owner: the Fee_Facts and the cancellation section are no longer separate parts; they live in the FAQ.)
4. THE Static_Page SHALL hold the Head_Tags of its page: a title of at most 60 characters, a meta description of 120 to 160 characters, a canonical link on the Canonical_Host with no trailing slash, Open Graph and Twitter tags with an image at `/og/<slug>.png`, the Agent_Meta and JSON-LD.
5. THE JSON-LD of a Destination_Page SHALL hold a WebPage whose `about` is the City (with `containedInPlace` its Country), a BreadcrumbList, and an FAQPage whose questions and answers equal the visible FAQ. (amended 2026-12-02, owner) It SHALL also hold an ItemList of the five Sample_Hotels as `Hotel` (name, PostalAddress, `starRating`, image, and `url` to its room door at `/hotel/<property id>`), in the order of the cards. The WebPage SHALL carry `headline` equal to the H1, `dateModified` equal to the latest `checkedOn`, `inLanguage`, `isPartOf` the WebSite, `breadcrumb`, and `sameAs` links for the City and Country. No JSON-LD block SHALL carry `aggregateRating` or `review`: Google's review snippet guidelines forbid aggregating ratings from other websites, and these hotels' ratings come from the partner.
6. THE built `index.html` SHALL hold Head_Tags for the home page, with JSON-LD of a WebSite and a free WebApplication with the category TravelApplication.
7. THE Article in a Static_Page SHALL be the same HTML string the SPA renders on that route, so that the SPA's first render does not change the article text.
8. THE Static_Pages SHALL contain no inline executable script, so that the existing `script-src 'self'` policy is unchanged; JSON-LD blocks are allowed.
9. THE site SHALL serve 1200 by 630 pixel Open Graph images for the home page and each City from `public/og/`, made by a script that is run by hand and whose output is committed.
10. (amended 2026-12-02, owner) Semantic HTML and head: THE Static_Page SHALL have `lang="en"`, one H1 that leads with the search phrase ("<City> hotels"), heading levels that never skip, `main`, `article` and labelled `nav` landmarks, the breadcrumb as an ordered list, each FAQ_Entry as an `h3` question followed by its answer paragraph, descriptive link text (no "click here", hotel links named after the hotel), every image with `alt` (the hotel name), `width`, `height` and `loading="lazy"`, and `<time datetime>` on every "checked" date. The head SHALL carry `<meta name="title">`, `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">`, `og:site_name`, `og:locale` `en_GB`, `og:image:width`, `og:image:height` and `og:image:alt`, `twitter:image:alt`, and no `hreflang` link (the site is English only, with no language variants).
11. (amended 2026-12-02, owner) For generative engines, THE Destination_Page SHALL state the city facts (country, currency, local time and the "facts last checked" date) in plain text in the hero, and SHALL write each FAQ answer as a short, self-contained statement that names the city and can be quoted on its own, with its sources named and linked under it.

### Requirement 4: Crawl files and index control

**User Story:** As the owner, I want crawlers to find the pages we wrote and skip the booking flow, so that the index holds only useful pages.

#### Acceptance Criteria

1. THE build SHALL write `sitemap.xml` listing exactly the home page, the Hub_Page and the twelve Destination_Pages as absolute URLs on the Canonical_Host, each with a `lastmod` date.
2. THE site SHALL serve `robots.txt` with `User-agent: *`, `Content-Signal: search=yes, ai-input=yes, ai-train=no`, `Allow: /`, `Disallow` lines for `/api/`, `/ledger/`, `/payment/` and `/confirmation/`, and `Sitemap: https://nightdesk.09-09-09.com/sitemap.xml`.
3. THE build SHALL write `llms.txt` with a short description of Night Desk, the Agent_Search_Endpoint, and a link with a one-line summary for the Hub_Page and each Destination_Page.
4. THE site SHALL send `X-Robots-Tag: noindex` for `/results`, `/hotel/*`, `/ledger/*`, `/payment/*`, `/confirmation/*` and `/gallery`.
5. THE site SHALL send no `noindex` header or meta tag on the home page, the Hub_Page or a Destination_Page.

### Requirement 5: Destination search form

**User Story:** As a guest on a city page, I want to set my dates, rooms and guests and search straight away, so that I can go from reading about fees to seeing hotels.

#### Acceptance Criteria

1. THE Destination_Page SHALL render the Destination_Search_Form with the location fixed to the City's Place_Id, `place_id` type and display name, and SHALL show no destination field.
2. THE Destination_Search_Form SHALL let the guest set check-in and check-out dates, one to four rooms, one to six adults per room, zero to four children per room and an age from 0 to 17 for each child, the limits of `shared/search-request-rules.ts`.
3. WHILE the form does not describe a valid search, THE Search button SHALL stay focusable and disabled, and THE Destination_Search_Form SHALL list the reasons in the same words as the search door.
4. WHEN the guest presses Search with a valid form, THE Destination_Page SHALL navigate to `/results` with a query that `decodeSearch` reads as the same normalised search.
5. WHEN a control of the Destination_Search_Form first receives focus, THE Destination_Page SHALL start the session through `ensureSession`, so that the Turnstile wait overlaps with filling in the form.
6. IF starting the session early fails, THEN THE Destination_Page SHALL keep the form usable and SHALL leave the session to the existing retry on the first search request.
7. THE Destination_Search_Form SHALL reuse the search door's date and guest fields and its Search button unchanged. (amended 2026-12-02, owner) It SHALL look exactly like the search door on the home page: it renders inside the door's own `[data-slot="search-door"]` element with `data-presentation`, the brass plate, the same parts, labels, copy, candelabra, tally, Knock Button, reasons list and door scenery, styled only by `search-door.css`, `controls.css`, `raked-text.css` and `board.css`. The plate names the City ("London" over "Search hotels") in place of the Destination field, and the filters are left out. Nothing new is invented for the form.
8. THE Static_Page SHALL reserve the form's height, so that the form appearing when the SPA starts does not move the Article.

### Requirement 6: Destination page presentation

**User Story:** As a guest, I want the city pages to feel like part of the house while every fact stays plain to read, so that the costume never hides the information.

#### Acceptance Criteria

1. THE Destination_Page and the Hub_Page SHALL use the concept the owner picked in Requirement 1, in one creepy theme with no plain variant at either Fright_Level.
2. WHILE the Fright_Level is Lights On, THE Destination_Page and the Hub_Page SHALL show the same scenery and run the same animations as at Witching Hour, and their CSS SHALL hold no `data-fright` or `data-motion` branch and redefine no token.
3. THE Destination_Page SHALL mark all scenery `aria-hidden`, non-interactive and below the content, and SHALL never place scenery over text, a control, money, a date or a term.
4. THE Destination_Page SHALL set money, fees, dates and cancellation terms in normal type, never raked and never in blood.
5. THE Destination_Page SHALL pair each themed heading with its plain meaning, per `copy-voice.md`.
6. WHEN a Destination_Page or the Hub_Page shows, THE SPA SHALL set the document title through `useRouteAnnouncer` and SHALL move focus to the page's H1.
7. WHEN a guest opens `/hotels/<slug>` for an unknown slug, THE SPA SHALL show the existing not-found page.
8. THE home page SHALL show a plain list of links to the twelve Destination_Pages, and each Destination_Page SHALL link to the Hub_Page and to the other eleven Cities.
9. THE Destination_Page SHALL play no scare, scream or sudden loud cue.
10. THE build SHALL stay within the bundle budgets of `scripts/check-bundle-size.mjs`: 200 KB gzip initial JS, and 20 KB gzip for initial CSS and for each lazy CSS chunk.

### Requirement 7: Agent search endpoint

**User Story:** As an AI agent, I want to search the site's own pages with one request, so that I can answer a traveller's question about city taxes without crawling every page.

#### Acceptance Criteria

1. THE Worker SHALL answer `GET /.well-known/search?q=<text>` and `QUERY /.well-known/search` with a `text/plain` body or a JSON body `{"q": "<text>"}`.
2. THE Worker SHALL validate `q` with a zod schema, trimmed, from 1 to 300 characters, and SHALL answer 400 `invalid_request` for any other input.
3. THE Worker SHALL rate-limit the Agent_Search_Endpoint with the `RL_AGENT` binding, keyed on a SHA-256 digest of the `cf-connecting-ip` header, and SHALL answer 429 `rate_limited` with `retryAfter` when the limit is passed.
4. WHEN `q` is valid and within the limit, THE Worker SHALL query the Site_Search_Instance and SHALL answer 200 `text/markdown` with a heading for the query and, for each result, its page URL, its score and its text.
5. WHEN two requests carry queries that differ only in letter case or spacing, THE Worker SHALL answer the second from the Cache API for up to one hour.
6. WHILE `FIXTURE_MODE` is `"true"`, THE Worker SHALL answer from `fixtures/agent-search/` and SHALL never call the `SITE_SEARCH` binding.
7. IF the Site_Search_Instance fails or does not answer, THEN THE Worker SHALL answer 503 with an error code from `api-contract.md` and a guest-safe message, and SHALL include no upstream text.
8. THE Worker SHALL answer the same body for a GET and a QUERY request that carry the same `q`.
9. THE Agent_Search_Endpoint SHALL need no session cookie and no Turnstile token.
10. THE home page, the Hub_Page and every Destination_Page SHALL carry Agent_Meta naming `https://nightdesk.09-09-09.com/.well-known/search?q={query}` with method `GET`.
11. THE Agent_Search_Endpoint SHALL be listed in the route table of `docs/handoff/00-plan.md`, in `api-contract.md` and in `/api/openapi.json`.

### Requirement 8: Cloudflare configuration

**User Story:** As the owner, I want the Cloudflare features that help crawlers and agents turned on for this hostname only, so that the site is agent-ready without touching the rest of the zone.

#### Acceptance Criteria

1. THE implementing agent SHALL create the Site_Search_Instance `nightdesk-site` with the Canonical_Host as its website source, the `sitemap` parse type, a path filter for the home page and `/hotels` pages only, static rendering and hybrid search.
2. THE implementing agent SHALL turn on Markdown for Agents for `nightdesk.09-09-09.com` only, with a configuration rule, after reading the zone's existing configuration rules and adding to them without replacing any.
3. WHEN a client requests a Destination_Page with `Accept: text/markdown`, THE site SHALL answer Markdown with front matter holding the page's title and description, and with the page's JSON-LD.
4. THE implementing agent SHALL turn on Crawler Hints for the zone.
5. THE implementing agent SHALL set AI Crawl Control and Bot Preference Sync to allow search and agent crawlers and to disallow training crawlers, and SHALL confirm that the live merged `robots.txt` still allows `Cloudflare-AI-Search` and carries the Content Signals of Requirement 4.
6. IF the `Cloudflare-AI-Search` crawler is blocked by a security rule, THEN THE implementing agent SHALL add a WAF skip rule for Bot Detection ID `122933950`.
7. THE implementing agent SHALL leave the zone-level Search for Agents toggle off, unless a test shows that it serves `nightdesk.09-09-09.com`.
8. THE implementing agent SHALL check every Cloudflare API call, configuration key and binding name against the Cloudflare docs MCP server before using it.

### Requirement 9: Tests

**User Story:** As the owner, I want the renderers, the form and the endpoint covered by tests, so that the pages stay correct and serve as hackathon evidence.

#### Acceptance Criteria

1. THE test suite SHALL include property tests, each run at least 100 times and tagged `// Feature: destination-pages-seo, Property N: <title>`, for the six correctness properties in `design.md`.
2. THE test suite SHALL include a unit test of the Prerender_Plugin over a fake bundle, which checks every file it writes and its failure on a missing chunk.
3. THE end-to-end suite SHALL open a Destination_Page with JavaScript off and check the H1, the FAQ with at least one source link under an answer, the five Sample_Hotel cards, and that every JSON-LD block parses and its FAQPage and ItemList equal the visible FAQ and cards, and SHALL check `sitemap.xml`, `robots.txt`, `llms.txt` and the `noindex` header on `/results`. (amended 2026-12-02, owner: the Fee_Facts are checked as FAQ sources.)
4. THE end-to-end suite SHALL complete a search from `/hotels/london` to `/results` with two rooms and a child, and SHALL check the query of `/results`, with dates taken from a controlled clock.
5. THE end-to-end suite SHALL check that a Destination_Page shows the same scenery and runs the same animations at Lights On as at Witching Hour, that an unknown slug shows the not-found page, and that the console has no errors or warnings.
6. THE Worker test suite SHALL cover the Agent_Search_Endpoint with a stubbed binding: GET and QUERY, invalid `q`, the rate limit, a binding failure, the cache and fixture mode.
7. THE theme motion audit in `src/theme/theme.test.ts` SHALL exempt only `src/features/search/destination-page.css`, by name and only from the Lights On pause and travel rules, citing the owner ruling, and SHALL keep every other rule for that file and every rule for every other file.

### Requirement 10: Delivery

**User Story:** As the owner, I want the work checked, documented for the judges and released through CI, so that the live site shows it.

#### Acceptance Criteria

1. WHEN implementation is complete, THE delivery SHALL run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:worker`, `npm run build` and `npm run test:e2e`, and SHALL fix every regression the feature introduced without weakening or deleting a test.
2. THE README SHALL gain a section "Search engines and AI agents" after the judge instructions, with copy-paste checks: a Markdown request for a Destination_Page, a query to the Agent_Search_Endpoint, `llms.txt`, the sitemap, and the isitagentready.com result.
3. THE delivery SHALL record the owner rulings as dated amendments: the committed Place_Ids and the IP-keyed public rate limit in `security.md`, and the Destination_Pages with no Lights On mode, the motion audit exception, and accessibility audits out of scope for these pages, in `product.md`, `night-desk-design.md` and `testing.md`.
4. THE delivery SHALL update `status.md`, `tech.md` (`SITE_SEARCH`, `RL_AGENT`), `structure.md` (`shared/destinations/`, `fixtures/agent-search/`), the route table in `docs/handoff/00-plan.md`, `api-contract.md` and `docs/kiro-log.md`.
5. WHEN every check passes, THE delivery SHALL commit, and SHALL ask the owner before pushing to `main` for the CI deploy.
6. WHEN the CI deploy finishes, THE delivery SHALL verify on the Canonical_Host that `/api/health` is ok, that every Destination_Page answers 200 with its Article, that a Markdown request answers with front matter and JSON-LD, and that `/.well-known/search` answers after a sync of the Site_Search_Instance.
7. THE delivery SHALL run isitagentready.com and Google's Rich Results Test on one Destination_Page and SHALL record the results in the README section.
8. THE final report SHALL list the owner-only steps: submitting the sitemap in Google Search Console and Bing Webmaster Tools.

### Requirement 11: Sample hotels (amended 2026-12-02, owner)

**User Story:** As a visitor arriving from a search result, I want to see some real hotels in the city straight away, so that I can tell the page leads to real rooms and go to one.

#### Acceptance Criteria

1. THE City_Data SHALL hold, for each City, exactly five Sample_Hotels, each with a name, a partner property id, the plain facts the staging search gives (star rating, street address, guest rating and count, each nullable) and a photo URL that is https on the host `i.travelapi.com`, validated by a strict zod schema. (amended 2026-12-03, owner, task 2) Seattle holds three, because staging has only three hotels with a Seattle address; the schema allows three to five. The address is stored as its short form (street, locality, postcode), and the JSON-LD `PostalAddress` is built from it with `addressCountry` from the City.
2. THE Sample_Hotels SHALL be produced by `scripts/sample-hotels.mjs`, a script run by hand against staging that reads the key from `.dev.vars`, never runs in CI or tests, never writes the key or a raw response anywhere, and writes only the fields of 11.1.
3. THE City_Data SHALL hold no price, availability, offer id, search id or booking value for a Sample_Hotel, and THE repository SHALL hold no image file of one.
4. THE Destination_Page SHALL show each Sample_Hotel as a card with its photo, name and facts, linking to its room door at `/hotel/<property id>`, which shows the hotel and its Check rates form when it is opened without a search.
5. THE Renderer SHALL write the Sample_Hotel cards into the Article as escaped text, so that the Static_Page carries them with JavaScript off.
6. THE Destination_Page SHALL put no scenery, blood, raked marks, costume copy or house text on or over a Sample_Hotel card, its name, photo or facts, and SHALL never call or imply that a real hotel is haunted.
