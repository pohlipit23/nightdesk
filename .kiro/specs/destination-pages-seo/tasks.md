# Implementation Plan: Destination pages, SEO and agent search

## Overview

TypeScript throughout: shared pure modules, the React 19 SPA, a Vite plugin, the Hono Worker, Vitest with fast-check, and Playwright. There are six consolidated tasks, in order:

1. Three mockups, with a hard stop for the owner.
2. City data and pure renderers.
3. Build output and crawl files.
4. The SPA destination page and its search form.
5. Agent search on our own host.
6. Cloudflare setup, docs, deploy and live checks.

Every task is required and carries its own tests. A task is done only when its tests pass and `npm run typecheck` is clean (`testing.md`). Never delete or weaken a failing test: fix the code, or ask the owner.

Constraints for every task:

- No new or upgraded packages (Dec 2 freeze).
- Tokens only. `src/theme/tokens.css`, `tokens.ts`, `fonts.css` and `fonts/` are read-only.
- UI SDK parts only through the wrappers in `src/components/`, after reading `node_modules/@ui-sdk/react/docs/llms.txt` and the skill in `node_modules/@ui-sdk/core/skills/`.
- No canvas or `requestAnimationFrame` outside `src/components/blood/`.
- Copy follows `copy-voice.md`.
- Tests run in fixture mode, with no network and an injected clock.
- The console stays free of errors and warnings.
- Check every Cloudflare API, config key and binding name through the Cloudflare docs MCP server before using it.
- The working tree may hold uncommitted owner work (for example `docs/media/`). Do not revert, reformat or stage it.

## Tasks

- [x] 1. Three mockups of the destination page (milestone: stop for the owner)
  - Write `docs/design/destination-mockups.html`, one self-contained file that links `../../src/theme/tokens.css` and `../../src/theme/fonts.css`, with concepts for `/hotels/london`.
  - (amended 2026-12-02, owner) The first round (floor directory, guest register, burnt postcard) was rejected as boring. The second round replaces it: two or three concepts, each a different horror treatment over the same landing page structure ("a landing page first, with horror on top"). Strong, full-bleed, moving Witching Hour scenery, off text, controls, money, dates, terms and hotel cards.
  - (amended 2026-12-02, owner) Pull the top five London hotels from staging with a one-off script under `.agents/tmp/` (key never in output or files, no raw response saved, a handful of calls) and record London's place id. Hotlink their photos.
  - **Creepy theme only**, with no Lights On version. A switch at the top changes the concept. Each concept is shown at desktop width and in a 390 px frame.
  - Every concept shows the same content, in this order (amended 2026-12-02, owner):
    - the hero: the H1 (costume and plain), the one-line promise and the full search form (check-in, check-out, rooms, adults, children with an age field per child, the search door's button named "Search hotels")
    - the five sample hotels as cards (photo, name, plain facts, a link to `/hotel/<id>`), with nothing themed on them
    - the intro
    - the fee block (label, amount, what it applies to, source link)
    - the cancellation section
    - the FAQ
    - the fiction note
    - the links to the other eleven cities
  - Mockup-only rules:
    - Tokens only, CSS and inline SVG scenery, no canvas.
    - Money, fees and terms in normal type.
    - Scenery `aria-hidden` and never over content.
    - At most three flashes in any one second.
    - London figures are marked "draft, unchecked".
    - Load `steering::copy-voice` before writing the strings.
  - Tests:
    - Open the file with Playwright and save a screenshot of each concept at both widths under `.agents/shots/destination-mockups/`.
    - Assert the console has no errors or warnings.
  - **Stop.** Ask the owner to pick a concept and any tweaks, and to supply the twelve place ids (city name to id). Fold in the requested changes and ask again. Do not start task 2 until the owner has picked and the ids are in hand.
  - (amended 2026-12-02, owner) Round 3: the owner chose concept B, "The walls bleed". The mockup is now two files: `docs/design/destination-london.html` (the page as it will be served, head and JSON-LD included) and `docs/design/destination-mockups.html` (the review stage, no switch, the page in a 1200 px and a 390 px iframe). The selling points, the fee section and the cancellation section are removed; fee and cancellation facts are FAQ answers with dated, linked sources (figures marked "draft, unchecked"). The search form is the home page's search door markup, styled by the door's own stylesheets, without Destination and filters. Checks (`.agents/tmp/destination-mockups-shots.mjs`): `b-desktop.png` and `b-390.png` under `.agents/shots/destination-mockups/`, no console errors or warnings, every JSON-LD block parses, the FAQPage equals the visible FAQ and the ItemList equals the cards. Still waiting for the twelve place ids and the address format.
  - (amended 2026-12-02, owner) Owner answers from the task 1 review: (1) place ids: "look them up" - the implementing agent finds them through the staging places lookup in task 2 (hand-run, key from `.dev.vars`, about 3 s between calls) and reports each city's id with the place row's name and type; (2) address: "just a short address" - cards show street, locality and postcode only, only the short form is stored, the JSON-LD `PostalAddress` is built from it with `addressCountry` from the city, and a string that does not split cleanly falls back to its street part; (3) the plate text "London / Search hotels" on the door is approved for task 4. Nothing is left waiting on the owner for task 2.
  - _Requirements: 1.1-1.8_

- [x] 2. City data and pure renderers in `shared/destinations/`, with property tests
  - **City data.** Write `cities.ts` with `FeeFactSchema`, `CitySchema` and `CITIES`, parsed at load, as in design component 1:
    - The twelve slugs and the owner's place ids.
    - Research every fee from an Official_Source with web fetch, and record `sourceName`, `sourceUrl` and `checkedOn`. An amount that is not confirmed on an official page is `null`, with the "ask the hotel" note. Leave a working list of the sources you checked in the task notes.
    - Cancellation notes and four to five FAQ entries per city. Titles are 60 characters or fewer and descriptions 120 to 160.
    - The fiction label on any `tale`. No real hotel names, and no place called haunted.
  - **Sample hotels (amended 2026-12-02, owner).** Write `scripts/sample-hotels.mjs` as in design component 4a and run it by hand once against staging. It writes `shared/destinations/sample-hotels.json` with five hotels per city (name, property id, star, address, guest rating, photo URL on `i.travelapi.com`) and no price. Add `SampleHotelSchema` and `sampleHotels` to `CitySchema`. The script is never run by CI, tests or hooks.
  - **Renderers.** Write `render.ts` with `escapeHtml`, `renderArticle`, `hubArticle`, `homeBody`, `headTags`, `sitemapXml`, `llmsTxt` and `pagePath`, as in design component 2. They are pure: the build date is an argument, not a clock read.
  - **Copy.** Write the copy in the night staff voice, with the costume and plain pairs from the design, and review it against `copy-voice.md`.
  - **Tests** in `cities.test.ts` and `render.test.ts` (node project):
    - Examples: London's article and head tags as an inline snapshot, reviewed by hand; the "ask the hotel" note for a `null` amount; JSON-LD types for home, hub and city.
    - Properties in `describe("properties")`, each tagged `// Feature: destination-pages-seo, Property N: <title>` and run at least 100 times. Seed any failure into a named regression case.
      - P1 Escaping (R2.5, R3.3, R3.8)
      - P2 FAQ in JSON-LD equals the visible FAQ (R3.4, R3.5)
      - P3 The sitemap matches the page list (R4.1, R3.4)
      - P4 City data rules, with a generator of broken cities that the schema rejects (R2.1-R2.3, R2.6, R3.4)
  - Run `npm test` and `npm run typecheck`.
  - (amended 2026-12-02, owner) `renderArticle` writes the sample hotel cards after the hero, as escaped text with a lazy `<img>` and a link to `/hotel/<id>`. The London snapshot includes them, and P1 and P4 cover their fields.
  - (amended 2026-12-02, owner, round 3) Concept B and fees in the FAQ:
    - The City_Data follows the new `CitySchema` in design component 1: `FaqEntrySchema` with `topic` and `sources: FeeFact[]`, plus `countryCode`, `currency`, `localTime` and `sameAs`. There is no `fees`, `noConfirmedTaxNote` or `cancellationNotes` field. Every city has a tax entry and a cancellation entry; each figure in an answer is the `amount` of one of its sources, and an unconfirmed amount makes the answer say "ask the hotel" with no figure.
    - `renderArticle` writes the parts in the order of design component 2 (hero with breadcrumb, costume line, H1, intro and city facts; form slot; hotels; FAQ with source lines; tale; city links). No selling points, fee section or cancellation section.
    - `headTags` writes the full head of design component 2: robots, `og:site_name`, `og:locale`, the `og:image` size and alt, `twitter:image:alt`, no `hreflang`, and four JSON-LD blocks (WebPage, BreadcrumbList, FAQPage, ItemList of `Hotel`). No `aggregateRating` or `review`.
    - Split the sample hotel address as the owner decides (design "Open for owner"), for the card text and the `PostalAddress`.
    - Use `docs/design/destination-london.html` as the reference for the London article and head; the snapshot is reviewed against it.
    - P2 also checks the ItemList, the BreadcrumbList and the WebPage `headline` against the article, and the absence of `aggregateRating`. P4 checks the FAQ topics and the figure-to-source rule.
  - (amended 2026-12-03, owner, task 2) Seattle shows three sample hotels: its staging search returns ten hotels with no further page and only three have a Seattle address. `sampleHotels` allows three to five.
  - Task notes (2026-12-03): sources fetched and read for the FAQ figures. Confirmed and used:
    - London: GOV.UK VAT rates (https://www.gov.uk/vat-rates, 20%); GOV.UK VAT Notice 709/3 (hotel accommodation standard-rated); GOV.UK news on the Visitor Levy Bill (no levy in force).
    - Paris: Service-Public.fr A17929 (taxe de séjour 2026 with additional taxes, €3.25 to €15.93 per adult per night by category).
    - Berlin: Service-Portal Berlin 326105 (Übernachtungsteuer 7,5 % of the net price, no extras).
    - Tokyo: Bureau of Taxation, Tokyo Metropolitan Government (¥100 and ¥200 bands, none under ¥10,000; 3% from 1 April 2027, none under ¥13,000).
    - Singapore: IRAS current GST rates (9%); IRAS Hotel and Food & Beverage (service charge typically 10%, GST on price plus service charge, GST-exclusive display allowed).
    - Bangkok: The Revenue Department of Thailand, VAT (7 percent).
    - Sydney: ATO Tax, Super + You GST fast facts (10%).
    - Dubai: The UAE Government portal, where to stay (Tourism Dirham AED 7 to 20 per room per night, at most 30 nights).
    - New York: NYC Business, Hotel Room Occupancy Tax (three taxes and one fee, state hotel unit fee $1.50 per unit per day).
    - Los Angeles: City of Los Angeles Office of Finance, TOT requirements (14%); the 2026 rate increase measure was put to voters and, as reported, not approved, so 14% stands.
    - Not confirmed, so the answer says to ask the hotel: Kuala Lumpur (MyTTx portal reached; the rate pages are PDFs that could not be read) and Seattle (Washington DOR rates page reached; lodging rates are quarterly PDF charts).
    - Not used: the NYC 311 and DOF pages (moved or not readable), the UAE VAT page (timed out), the ATO GST page (403), the House of Commons Library briefing (403).
  - _Requirements: 2.1-2.6, 3.4, 3.5, 3.10, 3.11, 4.1, 4.3, 9.1, 11.1-11.3, 11.5_

- [x] 3. Build output: static pages, home head tags, crawl files and OG images
  - **Plugin core.** Write `scripts/destination-pages.mjs` as in design component 3:
    - Read the emitted `index.html` and find the `destination-page` and `destination-hub` chunks with their CSS.
    - Write `hotels.html` and `hotels/<slug>.html`, with the head tags, the article in `#root`, the form slot with its height reserved and the page's own chunk preloads.
    - Write `sitemap.xml` and `llms.txt`, and rewrite `index.html` with the home head tags and `homeBody`.
    - Fail with a named message on anything missing.
  - **Plugin.** Add `destinationPages()` in `vite.config.ts`, for the build in the client environment only, at `generateBundle` (post), after `firstSceneHints`. Emit through `this.emitFile` so `ND_E2E_OUTDIR` builds get the files too. Confirm that the plugin can import `shared/destinations/` through Vite's config bundling, and that a broken `CITIES` fails the build.
  - **Crawl files.**
    - Add `public/robots.txt` exactly as in design component 4.
    - Add the `noindex` rules to `public/_headers` and teach `scripts/headers-rules.mjs` and its test about them. The CSP and the `/gallery` rule stay unchanged.
  - **OG images.** Write `scripts/og-images.mjs` (design component 5). Run it by hand against a preview build and commit `public/og/home.png` and `public/og/<slug>.png`. It is not part of `npm run build`.
  - **Tests:**
    - `scripts/destination-pages.test.ts` (node project) runs over a fake bundle. It checks every emitted file name, the head tags in each page, the swapped first-scene hints, the rewritten home head, and the failure when a chunk is missing.
    - `e2e/seo.spec.ts` (chromium project, JavaScript off for the page checks):
      - `/hotels/london` answers 200 with the H1, the FAQ with at least one source link under an answer (amended 2026-12-02, owner: was "one fee with its source link") and the five hotel cards, and is styled (the page CSS is applied).
      - (amended 2026-12-02, owner) Every JSON-LD block of `/hotels/london` parses; its FAQPage equals the visible FAQ, its ItemList equals the cards, and none carries `aggregateRating`. The page has one H1, `lang="en"`, the robots meta and no `hreflang`.
      - `/hotels` lists twelve city links.
      - `sitemap.xml` has exactly 14 URLs.
      - `robots.txt` has the Content-Signal and Sitemap lines.
      - `llms.txt` names `/.well-known/search`.
      - `/results` sends `X-Robots-Tag: noindex`, and `/hotels/london` sends none.
      - The head of `/hotels/london` has a canonical link without a trailing slash and JSON-LD that parses.
      - `/hotels/london` is served with no redirect.
  - Run `npm run build` (the bundle check included), `npm test`, `npm run typecheck`, `npm run lint`, then the new e2e spec on its own.
  - _Requirements: 3.1-3.11, 4.1-4.5, 9.2, 9.3_

- [x] 4. The SPA destination page and `DestinationSearchForm` in `src/features/search/`
  - **Before building.** Read the UI SDK `llms.txt` and the skill. Build to the concept the owner picked in task 1.
  - **Routes.** Add `/hotels` and `/hotels/:city` to `src/app/routes.tsx`, lazily loading `destination-hub.tsx` and `destination-page.tsx`.
  - **`destination-page.tsx`:**
    - Looks up the city by slug and shows `NotFound` for an unknown one.
    - Calls `useRouteAnnouncer`, and confirms that focus lands on the H1 inside the injected article.
    - Renders the article string from `renderArticle` with `dangerouslySetInnerHTML`, with the comment from the design saying why it is safe, then the scenery, then the form in the slot.
  - **`destination-search-form.tsx`:**
    - (amended 2026-12-02, owner) It looks exactly like the home page's search door: inside `<section data-slot="search-door" data-mode="destination">` and `data-part="door"`, with the brass plate naming the city over "Search hotels", one grid of `StayDatesField` and `GuestsField`, the Knock Button and reasons, and `DoorScenery`, styled by `search-door.css` alone. No Destination field, no filters, and no new CSS for the form. Compare it with `docs/design/destination-london.html` and with `/` at both widths.
    - `StayDatesField`, `GuestsField` and `FormDraft` with the fixed location, the door's Button and reasons.
    - On press: `toState` against today at that moment, then `expectOutcome` and `navigate(resultsHref(state))`.
    - `ensureSession()` once on first focus, with a failure ignored.
  - **`destination-scenery.tsx` and `destination-page.css`:**
    - One theme and no Lights On mode: the same scenery and motion at both levels. No `data-fright`, `data-motion` or `prefers-reduced-motion` in the CSS, and no token redefined.
    - Ambient animations set `animation-play-state: running`, animate `transform` and `opacity` only, and take durations from tokens that are the same at both levels (`--nd-dur-1`, `--nd-dur-ambient`; confirm in `tokens.css`).
    - Add one named exception for `src/features/search/destination-page.css` to the motion audit in `src/theme/theme.test.ts`, for the pause and travel rules only, with a comment citing the owner ruling of 2026-12-02.
    - Scenery `aria-hidden` with `pointer-events: none` and below the content.
    - No scare and no loud cue.
    - If concept B was chosen, its running signatures come from `src/components/blood/`, with a new option that keeps them drawing at both levels. The blood component is unchanged elsewhere and its tests still pass.
  - **Sample hotel cards (amended 2026-12-02, owner).** The cards come from the article string. The page CSS styles `[data-part="sample-hotels"]` as plain cards, and no scenery layer, blood, raked mark or house text sits on or over them. A card press opens `/hotel/<id>`; once the form holds valid dates, the link carries them through `hotelHref`, so the room door's Check rates form starts filled.
  - **Other pieces:**
    - `destination-links.tsx` puts a plain city list on `/`.
    - `destination-hub.tsx` renders `hubArticle`.
    - Add `destinationCopy` to `src/features/search/copy.ts`.
  - **Tests:**
    - **Component tests (spa project):**
      - no destination field, and the location is the city's
      - rooms, adults, children and ages at and past their limits
      - the blocking reasons in the door's words
      - Search navigates to the expected `resultsHref`
      - `ensureSession` is called once on first focus, and a rejection leaves the form usable
      - an unknown slug shows not found
      - the title and H1 focus
      - scenery is `aria-hidden`
      - (amended 2026-12-02, owner) five sample hotel cards link to `/hotel/<id>`, and no scenery element is inside or over a card
      - (amended 2026-12-02, owner) the form sits in `[data-slot="search-door"]` with the plate, no `data-part="filters-heading"` and no Destination combobox
    - (amended 2026-12-02, owner) **e2e look check:** at 1200 px and 390 px the destination form's plate, date inputs, steppers and Knock have the same computed styles as on `/`.
    - **P5 Form round trip** (R5.1, R5.2, R5.4), tagged and run at least 100 times.
    - **Guards.** The canvas and rAF guard test, the boundary test (no import from another feature) and the theme motion audits pass, with a test that the new exception names `destination-page.css` only.
    - **`e2e/destination.spec.ts`:**
      - a walk from `/hotels/london` to `/results` with two rooms and a child aged 7, dates from `page.clock`, checking the decoded query of `/results`
      - at Lights On the same scenery shows and the same animations run as at Witching Hour
      - `/hotels/nowhere` shows not found
      - no console errors or warnings
      - the article text is unchanged after the SPA starts, against the static HTML
    - **Fixture check.** First check how the fixture partner client answers a search for one of the real place ids. If it refuses, the walk checks the `/results` query and the hall's arrival, and records this in the task notes.
  - Run `npm test`, `npm run typecheck`, `npm run lint` (with `lint:tokens`), `npm run build`, then the new e2e spec on its own.
  - _Requirements: 5.1-5.8, 6.1-6.10, 9.1, 9.4, 9.5, 9.7, 11.4, 11.6_

- [-] 5. Agent search: the AI Search instance and the `/.well-known/search` route
  - **Re-check the docs.** Through the Cloudflare docs MCP, re-check:
    - the `ai_search` binding shape and the `search()` call and answer
    - the website source options
    - `run_worker_first` patterns
    - the `ratelimits` periods
    - whether the Workers test pool can load an `ai_search` binding
  - **Create the instance.** Create `nightdesk-site` with the owner's CLI or API access, as in design component 8: website source on this host, `sitemap` parse type, path filter for `/` and the `/hotels` pages, static rendering, hybrid search, similarity cache. Record the command used. The first sync will find little until task 6 deploys the pages.
  - **Config.** Edit `wrangler.jsonc`:
    - `run_worker_first` becomes `["/api/*", "/.well-known/search"]`
    - add the `ai_search` binding `SITE_SEARCH` to `nightdesk-site`
    - add the `RL_AGENT` ratelimit with a new `namespace_id`, starting at 20 per 60 s
    - then run `npm run types`
  - **The route.** Write `worker/routes/agent-search.ts` as in design component 7:
    - GET and QUERY, with `AgentQuerySchema`
    - `RL_AGENT` keyed on a SHA-256 of `cf-connecting-ip`
    - the Cache API on `agentCacheKey`
    - `toMarkdown` and the `Content-Signal` header
    - fixture mode from `fixtures/agent-search/*.json` (invented content only)
    - 503 `partner_unavailable` with a guest-safe message on any binding failure or timeout
    - no session guard
  - **Mount and document.** Mount the route in `worker/index.ts`. Add it to `/api/openapi.json`, the route table in `docs/handoff/00-plan.md` and `api-contract.md`, each edit marked "amended 2026-12-02, destination-pages-seo".
  - **Agent_Meta check.** Confirm the Agent_Meta from task 2 is in the home page, hub and city pages.
  - **Tests** in `worker/routes/agent-search.test.ts` (worker project, fixture mode, with a stubbed binding where a test needs the binding path):
    - GET and QUERY (`text/plain` and JSON) with the same `q` give the same body
    - an empty, whitespace-only or 301-character `q` and a malformed JSON body give 400 `invalid_request`
    - a method other than GET or QUERY gives 405
    - passing the limit gives 429 `rate_limited` with `retryAfter`
    - a thrown or slow binding gives 503 with a safe message and none of the stub's text
    - a repeat with a different case and spacing is served from the cache, with the binding called once
    - fixture mode never calls the binding
    - the answer is `text/markdown` and carries `Content-Signal`
    - no session cookie is needed
    - P6 Agent search cache key (R7.5, R7.8), tagged and run at least 100 times
  - **Test pool fallback.** If the test pool cannot load the binding, override it in `vitest.config.ts` for the worker project and say so in a comment.
  - Run `npm run test:worker`, `npm test`, `npm run typecheck` and `npm run lint`.
  - _Requirements: 7.1-7.11, 8.1, 8.8, 9.1, 9.6_

- [ ] 6. Cloudflare setup, docs, full checks, deploy and live verification
  - **Docs:**
    - Add the README section "Search engines and AI agents" after the judge instructions, with copy-paste single-line PowerShell checks:
      - `curl.exe -H "Accept: text/markdown" https://nightdesk.09-09-09.com/hotels/london`
      - `curl.exe "https://nightdesk.09-09-09.com/.well-known/search?q=london+hotel+tax"`
      - `/llms.txt`, `/sitemap.xml`, `/robots.txt`
      - the isitagentready.com result
    - Mark each steering edit "amended 2026-12-02, destination-pages-seo":
      - `security.md`: the committed place ids by owner ruling, and the public IP-keyed `RL_AGENT` limit
      - (amended 2026-12-02, owner) `security.md`: the committed sample hotel lists (real names, facts, property ids, hotlinked `i.travelapi.com` photo URLs, no prices, no image files) as an exception to the rules on real hotel names, photos and recorded live partner data, and `scripts/sample-hotels.mjs` as a hand-run staging script
      - (amended 2026-12-02, owner) `product.md`: the landing-page-first direction with horror on top, the sample hotels, and the rule that nothing themed touches a hotel card and no real hotel is called or implied to be haunted
      - `product.md`, `night-desk-design.md` and `testing.md`: the destination pages have one creepy theme and no Lights On mode (same scenery and motion at both levels), the motion audit exception, the blood option if concept B was chosen, and accessibility audits out of scope for these pages
      - `tech.md`: `SITE_SEARCH`, `RL_AGENT`
      - `structure.md`: `shared/destinations/`, `fixtures/agent-search/`
      - `status.md`
    - Add the session line to `docs/kiro-log.md`.
  - **Full gate.** Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:worker`, `npm run build` and `npm run test:e2e`. Fix every regression the feature introduced. Rerun a failure on its own to tell load flake from a real failure, and record which was which. Check the diff for key-shaped strings, `.dev.vars` content, private hostnames and real personal data (`security.md`).
  - **Commit, then ask.** Confirm the branch is `main` and tracks the deploy remote, stage the changed files by name, and commit. Then ask the owner before pushing. After the owner agrees, push and watch the CI run with `gh run watch`. If it fails, fix it and push a new commit.
  - **Cloudflare setup after the deploy** (design component 8, each call checked through the docs MCP):
    - Read and add to the zone's configuration rules for the Markdown for Agents rule on `nightdesk.09-09-09.com`.
    - Turn on Crawler Hints.
    - Set AI Crawl Control and Bot Preference Sync to allow search and agents and disallow training.
    - Fetch the live merged `robots.txt` and confirm it allows `Cloudflare-AI-Search` with our Content-Signal line.
    - Trigger a sync of `nightdesk-site`. Add a WAF skip rule for Bot Detection ID `122933950` only if the crawl reports blocked pages.
    - Leave the zone Search for Agents toggle off.
  - **Live checks on `https://nightdesk.09-09-09.com`:**
    - `/api/health` is ok with `fixtureMode` false
    - every city page and `/hotels` answer 200 with their article
    - a Markdown request answers with front matter (title, description) and the JSON-LD block
    - `/.well-known/search?q=london+hotel+tax` answers Markdown with a London result once the sync has indexed the pages
    - a Playwright pass on `/hotels/london` at both levels finds no console errors or warnings
    - isitagentready.com and Google's Rich Results Test run on `/hotels/london`, with the results recorded in the README section
  - **Final report:**
    - files changed and check results with counts
    - the Cloudflare changes made, with the commands
    - the live URLs checked and the curl output
    - the owner-only steps: submit `https://nightdesk.09-09-09.com/sitemap.xml` in Google Search Console and Bing Webmaster Tools (the agent can add the DNS TXT verification records on request)
  - _Requirements: 8.2-8.8, 10.1-10.8, 11.1_

## Notes

- Every task is required. There are no optional tasks.
- Task 1 is a hard stop. No other task starts until the owner has picked a concept and supplied the twelve place ids.
- Task 6 asks the owner before it pushes. Nothing is deployed without that answer.
- Out of scope: guide pages, more cities, Cloudflare Web Analytics (needs a CSP change), pages for individual hotels, a plain or Lights On variant of the destination pages, accessibility audits of the destination pages, server rendering of the whole app, and the zone-level Search for Agents toggle.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3"] },
    { "id": 3, "tasks": ["4", "5"] },
    { "id": 4, "tasks": ["6"] }
  ]
}
```
