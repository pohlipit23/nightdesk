# Night Desk - master plan

This file is the single source of truth for the Night Desk build. Steering files in `.kiro/steering/` and the seed briefs in this folder are derived from it. If they disagree with this file, this file wins. If this file disagrees with the public Altovo developer portal about the partner API, the portal wins.

Revised 2026-11-19 by the owner for the design direction "The Residential Floor, raked"; see `.kiro/steering/night-desk-design.md`.

## 1. What we are building

Night Desk is a real, working hotel booking web app dressed as one corridor on the residential floor of a grand old hotel, at night, long after something went wrong on it. There are three scenes: the search door, the hall with one door per hotel, and the room door that is the hotel page. The night staff still do the talking. A guest searches live hotel inventory, picks a room, fills in guest details, pays by card and receives a real booking. Every costume mechanic carries real booking data, so the costume makes the booking clearer, never harder. Anything that carries no data is scenery, and scenery never gets in the way (section 4).

- Hackathon: Kiroween 2026 (Devpost). Category: Costume Contest ("spooky design elements that enhance your app's function").
- Entrant: solo, individual entry. Bonus entries: Best Startup Project, blog post, social post.
- Submission deadline: Dec 4, 2026, 2:00 pm Pacific Time (Dec 5, 6:00 am Malaysia time). No extensions.
- Judging runs until Jan 29, 2027. The live app must work, free of charge, until then.
- Public URL: `https://nightdesk.09-09-09.com` (Cloudflare). Use a `workers.dev` address until DNS is set.

### Positioning against the nearest prior entry

The 2025 Overall 3rd place was a haunted vacation-rental landing page whose booking was fake and whose haunting blocked the user. Night Desk is the opposite: the booking is real and the haunting helps.

Never use any of the following, because they would read as a copy: BnB-style parody names, a light-mode/dark-mode reveal as the concept, a flashlight cursor, escape-room puzzles, strobes, any gag where the UI blocks or fakes the booking, "you can never check out" jokes. (Amended 2026-12-01 by the owner: jump scares, a skull favicon swap and a red "RUN" flash are allowed at Witching Hour under the scare rule in `.kiro/steering/product.md`. Strobes stay banned, meaning more than three flashes in one second.)

The 2026-11-19 direction splits imagery from words, and the list above still holds in full:

- Imagery may show blood, damage and a presence in the house: silhouettes, hands, marks and stains. No faces, no wounds, no detailed bodies. Nothing is ever drawn into or over a hotel's own photograph.
- Words do not change register. The night staff voice stays dry and deadpan. Copy still bans gore, threats, shouted horror text, anything about guests not leaving, and any claim that a real named hotel is haunted.
- (Amended 2026-12-01 by the owner: faces, wounds and detailed bodies are allowed in the imagery, never over a hotel's photograph or text. At Witching Hour the house may speak in scares with shouted text, threats and gore; labels, errors, money, dates and terms keep the staff voice. "Never check out" jokes and claims about real hotels stay banned. Rules in `.kiro/steering/product.md` and `copy-voice.md`.)
- Never show a count the data does not contain (rooms left, sold-out rooms).

## 2. Hackathon rules that constrain the build

- All code is new, written after Oct 30, 2026, in a fresh public GitHub repo with an MIT `LICENSE` file at the root.
- `/.kiro` must be committed at the repo root. Never add `.kiro` or any sub-folder of it to `.gitignore`.
- Nothing may be copied from any private Altovo repository. The partner API client is written only from the public developer portal.
- No secrets in the repo, including inside `.kiro/settings/mcp.json`. Use Worker secrets and `${VAR}` interpolation.
- Judges need a working URL plus a demo video under 3 minutes. The video must not show third-party trademarks or copyrighted music.
- Judging criteria, 20% each: Potential Impact, Technological Implementation (how thoroughly Kiro is used), Design, Innovation, Presentation.
- Work produced outside Kiro (section 10) is disclosed in the write-up and logged in `docs/kiro-log.md`.
- The write-up must cover: specs versus vibe coding, steering, hooks, MCP, property-based testing, custom agents, powers. Keep `docs/kiro-log.md` up to date as evidence.

## 3. Decisions already made (do not change without asking the owner)

| Area | Decision |
|---|---|
| Name | Night Desk |
| Category | Costume Contest |
| Scope | Hotels only. One flow: search, results, property, rooms, guest details, payment, confirmation. English only. No user accounts. |
| Tone | Eerie and witty. Zero jump scares, zero strobes. The haunting never slows the booking. (Amended 2026-11-19 by the owner: the pictures now carry the horror and the words stay deadpan. Imagery may show blood, damage and a presence in the house: silhouettes, hands, marks and stains, with no faces, wounds or detailed bodies. The night staff voice stays dry and witty. Copy still bans gore, threats, shouted horror text and anything about guests not leaving. Zero jump scares and zero strobes still hold.) (Amended 2026-12-01 by the owner: jump scares are allowed at Witching Hour and never at Lights On, under the scare rule in `.kiro/steering/product.md`. Zero strobes still holds. Faces, wounds and detailed bodies are allowed in the imagery, and the words may get scarier in scares and scenery; see section 1.) |
| Fiction | The haunting lives in the frame (the desk, the staff, the UI). Never claim a real named hotel is haunted. Any invented text about a place is clearly labelled as fiction. |
| Data source | Altovo Partner API, staging host, dedicated key with a raised rate limit. Server to server only. |
| Hotel content | Comes live from the partner API. No KV content store. Edge cache only (Cache API with ETag revalidation). |
| Payment | (Amended 2026-11-25, payment spec 08, owner decision) Stripe test mode replaces WowPay, and WowPay is dropped. The `PAYMENT_PROVIDER` var picks one of `none` (the Pay control stays inactive), `test-balance` (no card; Pay books at once from the partner's staging balance; ships first) or `stripe-test` (Stripe hosted Checkout in test mode, then the same booking path; built fixture-first and live when the owner supplies a test secret key). Card data never touches Night Desk. Spec: `.kiro/specs/payment/`. Superseded text: WowPay hosted checkout in sandbox mode, with Stripe test mode as the fallback if WowPay was not proven on staging by Nov 27. |
| Bookings | Real bookings on staging, using the email address the guest enters. Any rate the partner returns can be booked, refundable or not (owner, 2026-11-21: staging books any rate); only an expired offer is blocked. (Amended 2026-11-26, owner: the Night Audit job is dropped. Staging bookings are not cancelled automatically, and there is no cron trigger, scheduled handler or cancel call.) |
| Frontend | Vite, React 19, TypeScript, client-rendered SPA. UI SDK (`@ui-sdk/react`, Vercel Labs) for all interactive components. Tailwind v4. One design-tokens file. |
| Design tokens | Built outside Kiro, by the owner in Claude Code. Delivered into `src/theme/` as `tokens.css`, `tokens.ts`, `fonts.css` and the font files. Kiro consumes them and never creates, edits or regenerates them. See section 10. |
| UI SDK version | Track the latest beta. A daily automated bump must pass the test suite before merging. Freeze on Dec 2. |
| Backend | One Cloudflare Worker (Hono) serving the SPA (Workers Static Assets) and `/api/*` on the same origin. Workers Paid plan. |
| State | One Durable Object per stay (`StaySession`, SQLite-backed) holding the booking state machine. |
| Abuse control | Turnstile-verified session cookie, Rate Limiting binding keyed on the session, one booking per session and per email per day (phase 2). (Amended 2026-11-25, payment spec: no new caps and no per-email limit; the 3 open stays per session and the rate limit stay.) |
| Tests | Vitest with the Cloudflare Workers integration, fast-check property tests, Playwright with axe accessibility checks. GitHub Actions for CI and deploy. |
| Sound | Synthesized with Web Audio or CC0 samples only. Silent until the first user gesture. Mute always visible. |
| Night porter (AI) | Secondary feature, phase 2 or later. One LLM call turns a typed wish into search criteria, then a scripted sequence drives the real UI through the UI SDK agent bridge. It can never press Pay or read card fields. Runtime model: Workers AI, chosen later. |
| Design direction | (Added 2026-11-19 by the owner) "The Residential Floor, raked" replaces the lamp-lit lobby. The setting is one corridor on the residential floor of a grand old hotel where something went wrong. Three scenes: the search door (`/`), the hall (`/results`) and the room door (`/hotel/:id`). The design language is `.kiro/steering/night-desk-design.md`. The working mockup is `docs/design/residential-floor-mockup.html`. |
| Search progress | (Added 2026-11-19 by the owner) Search progress is the lamps down the hall, one lamp per door found, with a `role="progressbar"` named "Search progress". The VACANCY sign and the `--nd-neon` token are retired. |
| Keys | (Added 2026-11-19 by the owner) Each brass key is exactly one offer. Keys hang on the room door beside their raked totals, grouped by room, instead of on one rack. There are no empty hooks. A non-bookable offer's total is raked through. |
| Raked marks | (Added 2026-11-19 by the owner) Claw marks are drawn only by the shared `RakedText` and `Tally` components, owned by brief 02. Every raked value also exists as plain text. |
| Hall and flat list | (Added 2026-11-19 by the owner) The 3D hall is one view of the results list. The flat list is the same data and is what keyboard and screen reader users operate at every fright level. |
| Fright dial | (Added 2026-11-19 by the owner) (Amended 2026-11-21, UI redesign) The values are `lights-on` and `witching-hour` (default); Dusk is removed and a stored `dusk` reads as Witching Hour. Lights On is a plain presentation: a flat results list instead of the hall, typeset prices instead of raked marks, whole ungraded photographs, no scenery, no blood. |
| Hotel content | (Added 2026-11-19 by the owner) Nothing is ever drawn into or over a hotel's own photograph, and nothing invented is added to a hotel's text. |
| Counts | (Added 2026-11-19 by the owner) Never show a count the data does not contain (rooms left, sold-out rooms). |
| Fonts | (Added 2026-11-19 by the owner) Bodoni Moda (display), Newsreader (body), IBM Plex Mono (codes). They arrive with the externally supplied tokens (section 10). |

## 4. The costume: every mechanic is driven by real data

Must-ship items are marked M. Stretch items are marked S, in priority order.

| Step | Mechanic | Real data behind it | |
|---|---|---|---|
| Search | The search door. The place, dates, guests and filters are raked into it as claw marks. The submit Button reads "Knock" (accessible name "Search hotels"). | The search form's own values | M |
| Search loading | The lamps down the hall light one per door found, with a `role="progressbar"` named "Search progress". "Nobody answers" on empty results, with the plain line "No hotels found for these dates." | Streaming search `progress` from 0 to 1 | M |
| Results | The hall. One door per hotel under a brass blade sign, and walking is browsing. Filters are applied by the partner API, so a filtered search has fewer doors. The flat results list is the same data. | Search results | M |
| Photos | The room door. Photographs show through four gashes in the door. Nothing is drawn into or over a photograph. | Property and room images | M |
| Rooms | Keys on the room door, grouped by room. Each brass key is exactly one offer, beside its total raked into the wood. A total raked through means the offer cannot be booked. No empty hooks. | Live offers per property | M |
| Price | "Skeletons in the closet": open the closet and every tax and on-site fee is listed. | `price_info.tax_amount`, property `fees`, `onsite_payments` | M |
| Cancellation | "The curse clause": a timeline showing until when the stay can be cancelled for free and what it costs after. | `cancellations[]`, `free_cancellation_deadline` | M |
| Payment and wait | "Pay the ferryman": the ferry crosses while the booking confirms. (Amended 2026-11-26: built on `/confirmation/:id` at Witching Hour only, its place on the water is the stay state, `paying` then `booking`; Lights On shows the plain waiting notice. It never delays the Deed.) | Card payment, then booking status from `processing` to `success` | M (phase 2) |
| Accessibility | (Amended 2026-11-21, UI redesign) Two fright levels, chosen with the brand lamp: Lights On (`lights-on`) and Witching Hour (`witching-hour`, the default); the dial and Dusk are gone. Lights On is a plain presentation: flat results list, typeset prices, whole ungraded photographs, no scenery, no blood. | `prefers-reduced-motion`, user choice | M |
| Sound | Ambient hall bed (`ambient-hall`) plus functional cues: door knock on search complete (`door-knock`), key jingle on room select (`key-jingle`), pen scratch on a valid ledger field (`pen-scratch`), coin drop on payment (`coin-drop`, built 2026-11-26: plays once when the confirmation page first shows a paying or booking stay). | UI events | M |
| Price change | "The price has shifted": an effect that forces the guest to acknowledge a changed price. | `price_changed` at cart, prebook re-check | M |
| Guest details | A guest ledger whose required columns come from the API. | Dynamic fields from `/shopping/options` | M |
| Errors | "The spirits are restless" with a live countdown. | 429 `Retry-After`, timeouts | M |
| Confirmation | A wax-sealed "deed of stay" with the real booking code. | `booking_code`, voucher status | S1 (phase 2) |
| Guests | Sheet ghosts tuck into beds as adults and children are added. | `rooms[{adults, children}]` | S2 |
| Dates | Moon almanac calendar with the real moon phase per night. | Computed locally | S3 |
| Map | Fog lifts off a parchment map as hotels arrive. | Result coordinates | S4 |
| Cancel | "Exorcise this booking". | Real cancel call | S5 (phase 2) |

Anything not in this table is scenery: the figure at the end of the hall, the trail on the carpet, handprints, torn wallpaper. Scenery carries no data. It is `aria-hidden`, never interactive, never covers content or a control, and is absent at Lights On. The rules are in `.kiro/steering/night-desk-design.md`.

## 5. Architecture

```
Browser (React SPA, UI SDK)
   |  same origin
   v
Cloudflare Worker (Hono)
   |- Static Assets: the SPA
   |- /api/*: backend for frontend
   |     |- Turnstile session + rate limit
   |     |- Cache API (property content, images metadata, places)
   |     |- PartnerClient -> Altovo Partner API (staging), key in a Worker secret
   |     `- StaySession Durable Object (one per stay)
   `- (phase 2, amended 2026-11-26) the booking saga runs on the StaySession Durable Object alarm, not a Workflow. Night Audit cron and the partner API MCP server are dropped (owner, 2026-11-26)
```

### Backend routes (phase 1)

| Route | Purpose | Partner API call |
|---|---|---|
| `POST /api/session` | Verify Turnstile token, set signed session cookie | none |
| `GET /api/places?q=` | Destination autocomplete (3+ characters) | `GET /hotels/places` |
| `POST /api/search` | Hotel search, one page | `POST /hotels/search` |
| `POST /api/search/stream` | Same search as Server-Sent Events | `POST /hotels/search/stream` |
| `GET /api/properties/:id` | Property content | `GET /hotels/properties/{id}` |
| `GET /api/properties/:id/images` | Gallery page | `GET /hotels/properties/{id}/images` |
| `GET /api/search/:searchId/rooms?propertyId=` | Offers for one property | `GET /hotels/search/{search_id}/rooms?hotel_id=` |
| `POST /api/stays` | Create a stay: hold the chosen offer in a cart | `POST /shopping/{property_id}` |
| `GET /api/stays/:id` | Current stay state | none (Durable Object) |
| `GET /api/stays/:id/fields` | Required traveler and contact fields | `GET /shopping/options?group=travelers` and `?group=booking-contacts` |
| `PUT /api/stays/:id/travelers` | Save travelers | `POST /shopping/travelers` |
| `PUT /api/stays/:id/contact` | Save booking contact | `POST /shopping/contact` |
| `POST /api/stays/:id/prebook` | Re-confirm price and availability | `POST /shopping/prebook` |
| `POST /api/stays/:id/acknowledge-price` | Guest accepts a changed price | none (Durable Object) |
| `POST /api/stays/:id/payment` (amended 2026-11-25, payment spec) | Pay: body `{acceptTerms: true}`. With `test-balance` the stay goes to `booking` at once and the Durable Object alarm books it. With `stripe-test` the stay goes to `paying` and the answer also carries `redirect` to `https://checkout.stripe.com` | none at the call; `settle` then runs `POST /shopping/book` once and reads `GET /bookings/{code}` |
| `POST /api/stays/:id/payment/check` (amended 2026-11-25, payment spec) | Stripe return: verify the Checkout Session, then book | none; reads the Stripe session, reuses `settle` |
| `POST /api/stays/:id/payment/restart` (amended 2026-11-25, payment spec) | Return a failed or cancelled Stripe payment to `ready_for_payment` | none; reads the Stripe session first when the stay is still `paying` |
| `GET /api/health` | Liveness. Reports `fixtureMode` and `paymentProvider` | none |
| `GET /api/openapi.json` | OpenAPI document for the routes above (no session) | none |
| `GET` and `QUERY /.well-known/search` (amended 2026-12-02, destination-pages-seo) | Agent search over our own destination pages. `q` of 1 to 300 characters as `?q=`, a `text/plain` body or JSON `{"q"}`. No session; `RL_AGENT` limit on a digest of the client IP. Answers `text/markdown`, cached 1 hour on the normalised query | none; queries the AI Search instance `nightdesk-site` (binding `SITE_SEARCH`), or `fixtures/agent-search/` in fixture mode |

### Partner API facts the client must respect

Source of truth: the public Altovo developer portal at `https://developers.altovo.io`. Verify every item below against the portal and the live staging API before relying on it.

- Auth: `Authorization: Bearer <key>`. Always send a `User-Agent`. Never send the key to the browser.
- Success bodies are wrapped as `{"data": ...}`. Errors are a flat object with `errorId`, `httpStatus`, `message`, `context`, `correlationId`.
- Prices follow the `X-Currency` header (default USD).
- Search: repeat the same request while `progress < 1`, or use the stream endpoint. Offers live only for minutes.
- Cart: `POST /shopping/{property_id}` with `{vertical: "hotel", searchId, meta: {offer_id}}` returns `shoppingId`. Send it as `X-Shopping-Id` on every later call. Creating a cart places a supplier hold.
- Travelers: each traveler needs a `room` matching the offer's `rooms[].idx`.
- Prebook: send `X-Vertical: hotel`. Do not continue if `error_items` is non-empty.
- Rate limits are shared by every visitor because there is one key. Honour `429` with `Retry-After`, and cache content calls.
- The book call is not idempotent and can take up to 240 seconds. It is phase 2, but the `StaySession` state machine must be designed for it now.
- (Amended 2026-11-25, payment spec) The book call is built: `PartnerClient.book` has a 240 s timeout, is never retried, and is posted once per stay by `settle`, after `bookStartedAt` is stored. After a timeout or an unclear outcome `settle` only reads the booking (`GET /bookings/{code}` or `GET /shopping/bookings`), so the stay stays in `booking`. A 402 `BFF-PAY-INSUFFICIENT` debits nothing and gives `booking_failed`; so does `BookingFailed`. A 502 that carries a `booking_code` keeps the stay in `booking` and is read. All three map to `partner_unavailable` with guest-safe text (see `.kiro/steering/api-contract.md`).

### StaySession state machine (phase 1 states)

`created -> held -> travelers_saved -> contact_saved -> prebooked -> ready_for_payment`

Side states: `price_changed` (needs acknowledgement), `expired` (hold or search timed out), `failed`.
Phase 2 adds: `paying -> booking -> confirmed | payment_failed | booking_failed -> cancelled`.

(Amended 2026-11-25, payment spec) The phase 2 edges are built in `worker/stay/machine.ts` and are open only when `PAYMENT_PROVIDER` is not `none`: `ready_for_payment -> paying` (`BEGIN_PAYMENT`, only at the acknowledged total), `paying -> booking` (`PAYMENT_CONFIRMED`), `paying -> payment_failed` (`PAYMENT_FAILED`), `payment_failed -> ready_for_payment` or `expired` (`RESTART_PAYMENT`, the explicit restart, back only while the hold is alive), `booking -> confirmed` (`BOOK_CONFIRMED`, needs a booking code) and `booking -> booking_failed` (`BOOK_FAILED`). `cancelled` is reserved for a later spec. `confirmed`, `booking_failed` and `expired` are terminal, and the hold alarm never expires `paying`, `booking`, `confirmed`, `payment_failed` or `booking_failed`. `StayView` carries `payment: {mode, status}` and `booking: {code, status} | null`, and nothing else from the payment provider or the partner.

Deploy note (amended 2026-11-26): `wrangler.jsonc` holds `PAYMENT_PROVIDER` `stripe-test` since commit a33b58d, and that build is live (`/api/health` shows `paymentProvider` `stripe-test`). With `test-balance`, any session can call `POST /api/stays/:id/payment` on a stay in `ready_for_payment` and debit the partner's staging balance. The deploy is a manual owner step, and one real staging booking needs the owner's go-ahead.

Invariants worth property-based tests: a stay never moves backward except through an explicit restart; `prebooked` is only reachable with travelers and contact saved; `ready_for_payment` is only reachable from a prebook with no error items; an acknowledged price is the price charged.

### Agent-legible UI rule (prepares the night porter)

- Search results and room offers are rendered with UI SDK components (Listbox or Buttons with distinct labels), never as bare clickable divs.
- Async buttons return their Promise from `onClick`, so pending state is observable.
- The Pay control carries `data-agent-confirm`.

## 6. Phases and dates

| Phase | Dates | Contents |
|---|---|---|
| 1 | Nov 19 to Nov 26 | Everything up to and including the payment page: foundation, design system, backend proxy, search, property and rooms, guest ledger, prebook, payment page showing the full price breakdown with the Pay control present but inactive. |
| WowPay check (dropped 2026-11-25, payment spec) | Nov 27 | Superseded: WowPay is dropped and Stripe test mode replaces it. No check is needed. |
| 2 | Nov 27 to Dec 1 | Payment, booking saga (Durable Object alarm), confirmation deed, night porter if time allows. (Amended 2026-11-26, owner: the Night Audit cron, cancel and the partner API MCP server packaged as a Kiro Power are dropped.) |
| Freeze | Dec 2 | No dependency upgrades after this. Record the demo video. |
| Submit | Dec 3 to Dec 4 | Write-up, video upload, Devpost submission with a day of buffer. |

## 7. Phase 1 specs, in build order

Each brief in this folder becomes one Design-First spec in Kiro.

1. `01-foundation.md` - repo, Worker + SPA scaffold, CI and deploy, session and abuse control.
2. `02-design-system.md` - themed wrappers over UI SDK, `RakedText` and `Tally`, fright dial, sound engine, token lint. The tokens themselves are supplied externally (section 10).
3. `03-partner-proxy.md` - partner API client, backend routes, caching, error mapping, fixture mode.
4. `04-front-desk-search.md` - the search door (destination, dates, guests, filters), the lamps as search progress, the hall and the flat results list.
5. `05-property-and-key-rack.md` - the room door: property page, photos through the gashes, keys beside raked totals, skeletons in the closet, curse clause.
6. `06-guest-ledger-and-payment-page.md` - StaySession, cart hold, ledger, prebook, price shift, payment page.

## 8. How to use this in Kiro

1. Open the repo in Kiro. The steering files load automatically.
2. For each brief, start a spec session and say: `#docs/handoff/NN-name.md Generate a Design-First spec from it. Keep the requirement IDs and the listed decisions verbatim.`
3. Run Analyze Requirements, review, then let Kiro generate `tasks.md` and the correctness properties. Keep the property-based tests.
4. Use spec sessions for logic (backend, state machine, pricing maths). Use vibe sessions for visual polish, motion and copy. Note the difference in `docs/kiro-log.md`.
5. When a real bug appears, fix it through a Bugfix Spec at least once.
6. Create the hooks listed in `docs/handoff/hooks.md` with "Ask Kiro to create a hook" and commit the files Kiro writes.

## 9. Open items (owner to provide)

- Partner API staging key for Night Desk, with a raised rate limit.
- (Amended 2026-11-25, payment spec) The three WowPay items (MCP details and design document, who receives the server notification, sandbox test card numbers) are dropped with WowPay. Open instead: a Stripe test secret key for the `stripe-test` live run, and a go-ahead before one real staging booking, which debits the staging balance.
- Workers AI model for the night porter.
- Staging destinations that reliably return refundable hotels.
- Whether staging supplier bookings can reach a real hotel's reservation system.
- Kiro hackathon credits: request before Dec 1, 12:00 pm Pacific Time.
- GitHub repo, DNS record for `nightdesk.09-09-09.com`, Turnstile site key.
- Design tokens delivered into `src/theme/` before brief 02 starts (section 10).

## 10. Work done outside Kiro

Some parts of this project are produced outside Kiro, in Claude Code. Kiro must know about them, and the Devpost write-up must disclose them.

| Work | Where it lands | Kiro's role |
|---|---|---|
| Planning handoff: this plan, the seed briefs, first drafts of the steering files | `docs/handoff/`, `.kiro/steering/` | Turns each brief into a spec. May refine steering files and should log that it did. |
| Design tokens: colour, type, spacing, radius, shadow, z-index and motion values, plus font loading | `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css`, `src/theme/fonts/` | Read-only consumer. |

Rules for the design tokens:

- Kiro never creates, edits, reformats or regenerates the four token paths above. The scaffold in brief 01 must not overwrite them.
- The token files are the authority for token names and values. Where a steering file or brief names a token or value that differs, the token files win.
- If the token files are missing when brief 02 starts, stop and ask the owner. Do not invent a substitute.
- If a component needs a token that does not exist, do not use a raw value. Append the request (name, purpose, where it is needed) to `docs/handoff/token-requests.md`, use the nearest existing token for now, and mark the spot with a `TODO(token)` comment.
- Everything else in the design system is Kiro's: the Tailwind theme mapping, `global.css`, `motion.css`, the themed wrappers, the `RakedText` and `Tally` components, the fright dial logic, the sound engine and the token lint script.
- Record every externally produced change in `docs/kiro-log.md` with the session type `external`, so the write-up can state exactly what Kiro did and did not build.
