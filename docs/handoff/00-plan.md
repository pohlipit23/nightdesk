# Night Desk - master plan

This file is the single source of truth for the Night Desk build. Steering files in `.kiro/steering/` and the seed briefs in this folder are derived from it. If they disagree with this file, this file wins. If this file disagrees with the public Altovo developer portal about the partner API, the portal wins.

## 1. What we are building

Night Desk is a real, working hotel booking web app dressed as the front desk of a grand old hotel at night. A guest searches live hotel inventory, picks a room, fills in guest details, pays by card and receives a real booking. Every spooky element carries real booking data, so the costume makes the booking clearer, never harder.

- Hackathon: Kiroween 2026 (Devpost). Category: Costume Contest ("spooky design elements that enhance your app's function").
- Entrant: solo, individual entry. Bonus entries: Best Startup Project, blog post, social post.
- Submission deadline: Dec 4, 2026, 2:00 pm Pacific Time (Dec 5, 6:00 am Malaysia time). No extensions.
- Judging runs until Jan 29, 2027. The live app must work, free of charge, until then.
- Public URL: `https://nightdesk.06-06-06.com` (Cloudflare). Use a `workers.dev` address until DNS is set.

### Positioning against the nearest prior entry

The 2025 Overall 3rd place was a haunted vacation-rental landing page whose booking was fake and whose haunting blocked the user. Night Desk is the opposite: the booking is real and the haunting helps.

Never use any of the following, because they would read as a copy: BnB-style parody names, a light-mode/dark-mode reveal as the concept, a flashlight cursor, escape-room puzzles, jump scares, strobes, any gag where the UI blocks or fakes the booking, "you can never check out" jokes, a skull favicon swap, a red "RUN" flash.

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
| Tone | Eerie and witty. Zero jump scares, zero strobes. The haunting never slows the booking. |
| Fiction | The haunting lives in the frame (the desk, the staff, the UI). Never claim a real named hotel is haunted. Any invented text about a place is clearly labelled as fiction. |
| Data source | Altovo Partner API, staging host, dedicated key with a raised rate limit. Server to server only. |
| Hotel content | Comes live from the partner API. No KV content store. Edge cache only (Cache API with ETag revalidation). |
| Payment | WowPay hosted checkout in sandbox mode with a test card. Arrives in phase 2. Fallback if WowPay is not proven on staging by Nov 27: Stripe test mode. |
| Bookings | Real bookings on staging, using the email address the guest enters. Refundable offers only. Automatic cancel by the Night Audit job (phase 2). |
| Frontend | Vite, React 19, TypeScript, client-rendered SPA. UI SDK (`@ui-sdk/react`, Vercel Labs) for all interactive components. Tailwind v4. One design-tokens file. |
| Design tokens | Built outside Kiro, by the owner in Claude Code. Delivered into `src/theme/` as `tokens.css`, `tokens.ts`, `fonts.css` and the font files. Kiro consumes them and never creates, edits or regenerates them. See section 10. |
| UI SDK version | Track the latest beta. A daily automated bump must pass the test suite before merging. Freeze on Dec 2. |
| Backend | One Cloudflare Worker (Hono) serving the SPA (Workers Static Assets) and `/api/*` on the same origin. Workers Paid plan. |
| State | One Durable Object per stay (`StaySession`, SQLite-backed) holding the booking state machine. |
| Abuse control | Turnstile-verified session cookie, Rate Limiting binding keyed on the session, one booking per session and per email per day (phase 2). |
| Tests | Vitest with the Cloudflare Workers integration, fast-check property tests, Playwright with axe accessibility checks. GitHub Actions for CI and deploy. |
| Sound | Synthesized with Web Audio or CC0 samples only. Silent until the first user gesture. Mute always visible. |
| Night porter (AI) | Secondary feature, phase 2 or later. One LLM call turns a typed wish into search criteria, then a scripted sequence drives the real UI through the UI SDK agent bridge. It can never press Pay or read card fields. Runtime model: Workers AI, chosen later. |

## 4. The costume: every mechanic is driven by real data

Must-ship items are marked M. Stretch items are marked S, in priority order.

| Step | Mechanic | Real data behind it | |
|---|---|---|---|
| Search loading | A neon VACANCY sign lights letter by letter. NO VACANCY on empty results. | Streaming search `progress` from 0 to 1 | M |
| Rooms | A key rack. Each brass key is an offer. Empty hooks mean unavailable. | Live offers per property | M |
| Price | "Skeletons in the closet": open the closet and every tax and on-site fee is listed. | `price_info.tax_amount`, property `fees`, `onsite_payments` | M |
| Cancellation | "The curse clause": a timeline showing until when the stay can be cancelled for free and what it costs after. | `cancellations[]`, `free_cancellation_deadline` | M |
| Payment and wait | "Pay the ferryman": the ferry crosses while the booking confirms. | Card payment, then booking status from `processing` to `success` | M (phase 2) |
| Accessibility | A fright dial with three levels: Lights On, Dusk, Witching Hour. | `prefers-reduced-motion`, user choice | M |
| Sound | Ambient lobby bed plus functional cues: desk bell on search complete, key jingle on room select, pen scratch on a valid ledger field, coin drop on payment. | UI events | M |
| Price change | "The price has shifted": an effect that forces the guest to acknowledge a changed price. | `price_changed` at cart, prebook re-check | M |
| Guest details | A guest ledger whose required columns come from the API. | Dynamic fields from `/shopping/options` | M |
| Errors | "The spirits are restless" with a live countdown. | 429 `Retry-After`, timeouts | M |
| Confirmation | A wax-sealed "deed of stay" with the real booking code. | `booking_code`, voucher status | S1 (phase 2) |
| Guests | Sheet ghosts tuck into beds as adults and children are added. | `rooms[{adults, children}]` | S2 |
| Dates | Moon almanac calendar with the real moon phase per night. | Computed locally | S3 |
| Map | Fog lifts off a parchment map as hotels arrive. | Result coordinates | S4 |
| Cancel | "Exorcise this booking". | Real cancel call | S5 (phase 2) |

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
   `- (phase 2) Workflow: booking saga; Cron: Night Audit; MCP server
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
| `GET /api/health` | Liveness | none |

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

### StaySession state machine (phase 1 states)

`created -> held -> travelers_saved -> contact_saved -> prebooked -> ready_for_payment`

Side states: `price_changed` (needs acknowledgement), `expired` (hold or search timed out), `failed`.
Phase 2 adds: `paying -> booking -> confirmed | payment_failed | booking_failed -> cancelled`.

Invariants worth property-based tests: a stay never moves backward except through an explicit restart; `prebooked` is only reachable with travelers and contact saved; `ready_for_payment` is only reachable from a prebook with no error items; an acknowledged price is the price charged.

### Agent-legible UI rule (prepares the night porter)

- Search results and room offers are rendered with UI SDK components (Listbox or Buttons with distinct labels), never as bare clickable divs.
- Async buttons return their Promise from `onClick`, so pending state is observable.
- The Pay control carries `data-agent-confirm`.

## 6. Phases and dates

| Phase | Dates | Contents |
|---|---|---|
| 1 | Nov 19 to Nov 26 | Everything up to and including the payment page: foundation, design system, backend proxy, search, property and rooms, guest ledger, prebook, payment page showing the full price breakdown with the Pay control present but inactive. |
| WowPay check | Nov 27 | WowPay proven on staging through a partner key, or switch to Stripe test mode. |
| 2 | Nov 27 to Dec 1 | Payment, booking saga (Workflow + Durable Object), confirmation deed, Night Audit cron, cancel, partner API MCP server packaged as a Kiro Power, night porter if time allows. |
| Freeze | Dec 2 | No dependency upgrades after this. Record the demo video. |
| Submit | Dec 3 to Dec 4 | Write-up, video upload, Devpost submission with a day of buffer. |

## 7. Phase 1 specs, in build order

Each brief in this folder becomes one Design-First spec in Kiro.

1. `01-foundation.md` - repo, Worker + SPA scaffold, CI and deploy, session and abuse control.
2. `02-design-system.md` - themed wrappers over UI SDK, fright dial, sound engine, token lint. The tokens themselves are supplied externally (section 10).
3. `03-partner-proxy.md` - partner API client, backend routes, caching, error mapping, fixture mode.
4. `04-front-desk-search.md` - destination, dates, guests, VACANCY sign, results.
5. `05-property-and-key-rack.md` - property page, gallery, key rack, skeletons in the closet, curse clause.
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
- WowPay MCP details and the design document for WowPay on the partner API.
- Decision on who receives the WowPay server notification (Altovo endpoint, or Night Desk proxy).
- WowPay sandbox test card numbers for the judge instructions.
- Workers AI model for the night porter.
- Staging destinations that reliably return refundable hotels.
- Whether staging supplier bookings can reach a real hotel's reservation system.
- Kiro hackathon credits: request before Dec 1, 12:00 pm Pacific Time.
- GitHub repo, DNS record for `nightdesk.06-06-06.com`, Turnstile site key.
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
- Everything else in the design system is Kiro's: the Tailwind theme mapping, `global.css`, `motion.css`, the themed wrappers, the fright dial logic, the sound engine and the token lint script.
- Record every externally produced change in `docs/kiro-log.md` with the session type `external`, so the write-up can state exactly what Kiro did and did not build.
