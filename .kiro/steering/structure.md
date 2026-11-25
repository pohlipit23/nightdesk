---
inclusion: always
---

# Night Desk - structure

## Layout

```
.kiro/                   Kiro specs, steering, hooks, settings. Always committed.
docs/handoff/            Master plan and seed briefs. 00-plan.md is the source of truth.
docs/kiro-log.md         One line per Kiro session. Evidence for the write-up.
src/                     The SPA.
  app/                   App shell, router, providers, route components.
  features/
    search/              The search door (destination, dates, guests, filters), the hall and its lamps, the flat results list.
    property/            The room door: property page, photos, room rates as keys, closet, curse clause.
    ledger/              Guest ledger: travelers and contact forms.
    payment/             Payment page and price summary. The seam for the phase 2 provider is `payment-provider.ts`.
    gallery/             Photo viewport for the room door (the gashes).
    confirmation/        The Deed of stay page, `/confirmation/:stayId`, wired in phase 2 (amended 2026-11-21, UI redesign).
  components/            Themed wrappers over UI SDK parts, plus RakedText and Tally, shared by features.
    blood/               Blood engine, canvas, page turn and handprint. The only place canvas animation is allowed (amended 2026-11-21, UI redesign).
    deed/                The presentational Deed of stay, shared by its page, the gallery and the email's words (amended 2026-11-21, UI redesign).
  theme/
    tokens.css           Design tokens as CSS variables. The only place raw values live. Supplied externally, read-only.
    tokens.ts            The same token names for use in TypeScript. Supplied externally, read-only.
    fonts.css, fonts/    Font loading and font files. Supplied externally, read-only.
  sound/                 Web Audio engine and cue definitions.
  lib/api/               Typed client for /api/*. The only code that calls fetch.
  lib/stay/              Stay helpers for the SPA: hold clock, route for a stay state, the `useStay` hook.
  lib/handoff/           Door signal, hotel navigation state and search URL helpers.
worker/                  The Cloudflare Worker.
  index.ts               Hono app, bindings, Durable Object export.
  routes/                One file per route group (session, places, search, properties, stays).
  partner/               PartnerClient and schemas for partner API responses.
  stay/                  StaySession and StayRegistry Durable Objects, and the pure state machine.
  payment/               (amended 2026-11-25, payment spec) The card provider seam: `PaymentGateway` (create, retrieve, expire and refund a hosted checkout session), the fixture gateway, the Stripe gateway, the minor-unit amount conversion and the test-key check.
  lib/                   Session cookie, rate limit, cache, error mapping.
shared/                  Schemas and types used by both src/ and worker/. `shared/email/` holds the pure confirmation email template (literal colours, outside `lint:tokens`) (amended 2026-11-21, UI redesign).
fixtures/partner/        Synthetic partner API responses. Invented data only.
e2e/                     Playwright tests.
scripts/                 Node scripts (*.mjs) used by npm scripts and hooks.
```

## Boundaries

- `src/` never imports from `worker/`. `worker/` never imports from `src/`. Both may import from `shared/`.
- Only `src/lib/api/` calls `fetch` in the SPA. Features use its typed functions.
- Only `worker/partner/` knows partner API paths, headers and response shapes. Routes call `PartnerClient` methods.
- (amended 2026-11-25, payment spec) Only `worker/payment/` knows a card provider's paths, headers and field names. The stay service calls the `PaymentGateway` interface, and `createPaymentGateway` picks the fixture or the Stripe gateway.
- The state machine in `worker/stay/` is a pure module with no I/O. The Durable Object class wraps it.
- Features do not import from each other. Shared UI goes in `src/components/`, shared types in `shared/`.

## Naming

- Files: `kebab-case.ts` and `kebab-case.tsx`. One React component per file, named in PascalCase.
- Tests are colocated: `price-breakdown.ts` and `price-breakdown.test.ts`. Property tests use the same file with a `describe("properties")` block.
- Fixtures: `fixtures/partner/<endpoint>.<case>.json`, for example `search.complete.json`, `rooms.refundable.json`.
- Routes: backend paths follow the table in `docs/handoff/00-plan.md`. Do not add routes outside that table without updating the plan.
- Code uses plain names (`RoomOfferList`, `PriceBreakdown`, `CancellationTimeline`). Themed names (the hall, keys, closet, curse clause) appear only in user-facing copy and in feature folder docs.
- Token names start with `--nd-`. See `night-desk-design.md`.

## Where new things go

| You are adding | Put it in |
|---|---|
| A new themed component used by two features | `src/components/` |
| Anything for the hall (doors, lamps, walking, the 3D geometry constants) | `src/features/search/`. The hall is one view of the results list, not a feature of its own. |
| A raked value or a tally | Use `RakedText` or `Tally` from `src/components/`. No feature draws its own marks. |
| A pure calculation | The feature folder, or `shared/` if the Worker needs it too |
| A new backend route | `worker/routes/`, after adding it to the plan's route table |
| A new partner API call | A method on `PartnerClient` in `worker/partner/` plus a schema and a fixture |
| A new card provider call (amended 2026-11-25, payment spec) | A method on `PaymentGateway` in `worker/payment/` plus the fixture gateway's answer for it |
| A new sound cue | `src/sound/` |
| A hook script | `scripts/` |
