> **Superseded.** This is the original umbrella draft. It is replaced by the per-brief specs in `.kiro/specs/` (foundation, design-system, partner-proxy, and later ones). Do not implement from it. In particular, its Req 18.6 (fee sums) conflicts with brief 05 and must not be implemented.

# Requirements Document

Revised 2026-11-19 by the owner for the design direction "The Residential Floor, raked" (see `.kiro/steering/night-desk-design.md`). Requirement numbers and acceptance criterion numbers are unchanged. Criteria whose text changed end with "(changed 2026-11-19)". Criteria added in this revision are at the end of their requirement and end with "(new 2026-11-19)". Backend, API, security, payment and test mechanics are as they were.

## Introduction

Night Desk is a working hotel booking web app styled as the front desk of a grand old hotel at night. This document covers Phase 1 of `docs/handoff/00-plan.md`: foundation, design system, partner proxy, front desk search, property page and key rack, guest ledger, prebook, and a payment page whose Pay control is present but inactive. Phase 2 (payment, booking saga, confirmation deed, Night Audit, cancel, MCP server, night porter) is out of scope, except that the StaySession state machine is designed to accept the Phase 2 states without redesign.

Every costume mechanic carries real booking data. Scenery carries no data and is decoration only (revised 2026-11-19). Nothing spooky ever slows or blocks the booking. If this document disagrees with `docs/handoff/00-plan.md`, the plan wins. If the plan disagrees with the public Altovo developer portal about the partner API, the portal wins.

Section references such as "plan section 10" refer to `docs/handoff/00-plan.md`.

## Glossary

- **Night_Desk**: The complete application, comprising the SPA and the Worker.
- **SPA**: The Vite, React 19, TypeScript, client-rendered single-page frontend, built with the UI SDK and Tailwind v4.
- **Worker**: The single Cloudflare Worker (Hono) that serves the SPA through Workers Static Assets and serves `/api/*` on the same origin.
- **UI_SDK**: The `@ui-sdk/react` component library (Vercel Labs), used for all interactive components.
- **Partner_API**: The Altovo Partner API on the staging host, specified by the public developer portal at `https://developers.altovo.io`.
- **Partner_Client**: The Worker module that calls the Partner_API, written only from the public developer portal.
- **API_Key**: The Partner_API bearer key, stored as a Worker secret.
- **Session_Service**: The Worker component that verifies Turnstile tokens and issues the signed session cookie.
- **Session_Cookie**: The signed cookie issued after Turnstile verification.
- **Rate_Limiter**: The Cloudflare Rate Limiting binding, keyed on the Session_Cookie.
- **Content_Cache**: The Cache API layer with ETag revalidation for property content, image metadata and places.
- **Stay**: One guest's attempt to book one offer, represented by one StaySession.
- **StaySession**: The SQLite-backed Durable Object, one per Stay, that holds the booking state machine.
- **Stay_State**: The current state of a StaySession. Main states are `created`, `held`, `travelers_saved`, `contact_saved`, `prebooked` and `ready_for_payment`. Side states are `price_changed`, `expired` and `failed`.
- **Phase_2_States**: `paying`, `booking`, `confirmed`, `payment_failed`, `booking_failed` and `cancelled`.
- **Offer**: A purchasable room rate for one property returned by the Partner_API.
- **Cart**: The Partner_API shopping cart created by `POST /shopping/{property_id}`, which places a supplier hold.
- **Shopping_Id**: The identifier returned by Cart creation, sent as `X-Shopping-Id` on later Partner_API calls.
- **Prebook**: The Partner_API re-confirmation of price and availability.
- **Error_Items**: The `error_items` list in a Prebook response.
- **Acknowledged_Price**: The price the guest explicitly accepted after a price change.
- **Front_Desk**: The SPA search screen with destination, dates and guests inputs.
- **Vacancy_Sign**: Retired on 2026-11-19. It was the neon VACANCY sign that showed search progress. Search progress is now shown by the Lamps in the Hall. The term remains only so that older documents can be read.
- **Search_Door**: The first scene of the Front_Desk: a door, close up, at the mouth of the Hall, into which the guest's place, dates, guests and filters are raked.
- **Hall**: The first-person corridor view of the search results on the Front_Desk, with one Door per property, shown at Dusk and Witching Hour. It is a view of the Results_List and never replaces it.
- **Door**: One property in the Hall, under a brass blade sign that shows the property's name, lowest price and guest rating.
- **Lamp**: The light over one Door. A lit Lamp means that the result for that Door has arrived.
- **Results_List**: The flat list of search results, present in the DOM at every Fright_Dial level, with the same data and the same controls as the Hall.
- **Raked_Mark**: A value drawn as claw marks in the wood by the shared `RakedText` or `Tally` component, always with the same value present as real text.
- **Scenery**: Everything in the house that carries no data, such as the figure at the far end of the Hall, stains, handprints and torn wallpaper.
- **Key_Rack**: The keys on the room door of the property page. Each Offer is one brass key beside its raked total, and the keys are grouped by room. There are no empty hooks.
- **Skeletons_Closet**: The SPA view that lists every tax and fee for an Offer.
- **Curse_Clause**: The SPA cancellation timeline for an Offer.
- **Guest_Ledger**: The SPA form for travelers and booking contact, whose required fields come from the Partner_API.
- **Price_Shift_Notice**: The SPA effect that requires the guest to acknowledge a changed price.
- **Payment_Page**: The SPA page showing the full price breakdown and the inactive Pay control.
- **Pay_Control**: The Pay button on the Payment_Page, carrying the `data-agent-confirm` attribute.
- **Restless_Spirits_Notice**: The SPA error display with a live countdown.
- **Fright_Dial**: The three-level user setting: Lights On, Dusk and Witching Hour. It sets presentation, motion and sound. Its values are `lights-on`, `dusk` and `witching-hour`.
- **Sound_Engine**: The SPA module that synthesizes audio with Web Audio or plays CC0 samples.
- **Mute_Control**: The always-visible control that mutes the Sound_Engine.
- **Design_Tokens**: The externally produced files `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/`.
- **Token_Lint**: The script that detects raw colour, spacing, radius, shadow, z-index and motion values in SPA source.
- **Token_Requests_File**: `docs/handoff/token-requests.md`.
- **Kiro_Log**: `docs/kiro-log.md`.
- **Fixture_Mode**: A Worker mode in which Partner_Client responses come from local fixtures instead of the Partner_API.
- **CI**: The GitHub Actions workflows for tests and deploy.
- **Public_URL**: `https://nightdesk.09-09-09.com`, or a `workers.dev` address until DNS is set.

## Requirements

### Requirement 1: Repository and project scaffold

**User Story:** As the entrant, I want a compliant public repository and a single deployable project, so that the hackathon rules are met and the app can ship.

#### Acceptance Criteria

1. THE Night_Desk repository SHALL contain an MIT `LICENSE` file at the repository root.
2. THE Night_Desk repository SHALL commit the `/.kiro` directory at the repository root.
3. THE Night_Desk repository SHALL list neither `.kiro` nor any sub-folder of `.kiro` in `.gitignore`.
4. THE Night_Desk repository SHALL contain no secret values, including in `.kiro/settings/mcp.json`.
5. WHERE a configuration file needs a secret, THE Night_Desk repository SHALL reference the secret through a Worker secret or a `${VAR}` interpolation.
6. THE Night_Desk project SHALL use Vite, React 19, TypeScript and Tailwind v4 for the SPA, and Hono for the Worker.
7. THE Worker SHALL serve the SPA through Workers Static Assets and serve `/api/*` on the same origin.
8. THE Worker SHALL declare the StaySession Durable Object with SQLite storage.
9. THE Night_Desk scaffold SHALL leave the Design_Tokens files unmodified.

### Requirement 2: CI, deploy and dependency policy

**User Story:** As the entrant, I want automated tests and deploys, so that every merge to the main branch is verified and the live app stays working through judging.

#### Acceptance Criteria

1. WHEN a pull request is opened or updated, THE CI SHALL run type checking, Vitest, and Token_Lint.
2. WHEN a commit is merged to the main branch and all CI checks pass, THE CI SHALL deploy the Worker and the SPA to Cloudflare.
3. WHEN a UI_SDK version bump is proposed, THE CI SHALL merge the bump only if the full test suite passes.
4. THE CI SHALL run Playwright tests that include axe accessibility checks on the Front_Desk, the Key_Rack, the Guest_Ledger and the Payment_Page.
5. IF any CI check fails, THEN THE CI SHALL block deployment.
6. THE Night_Desk repository SHALL make no dependency upgrade after the freeze date of Dec 2, 2026.

### Requirement 3: Session and abuse control

**User Story:** As the operator, I want visitors verified and rate limited, so that the shared Partner_API key is protected.

#### Acceptance Criteria

1. WHEN the SPA sends `POST /api/session` with a Turnstile token, THE Session_Service SHALL verify the token with Cloudflare Turnstile.
2. WHEN Turnstile verification succeeds, THE Session_Service SHALL set a signed Session_Cookie.
3. IF Turnstile verification fails, THEN THE Session_Service SHALL respond with an error and set no Session_Cookie.
4. IF a request to an `/api/*` route other than `/api/health` and `/api/session` lacks a valid Session_Cookie, THEN THE Worker SHALL respond with HTTP 401.
5. WHEN a request carries a valid Session_Cookie, THE Rate_Limiter SHALL count the request against a key derived from that Session_Cookie.
6. IF the Rate_Limiter limit is exceeded, THEN THE Worker SHALL respond with HTTP 429 and a `Retry-After` header.
7. THE Session_Cookie SHALL be marked HttpOnly, Secure and SameSite.
8. WHERE the Worker runs in Fixture_Mode for local development, THE Session_Service SHALL accept a documented test Turnstile token.

### Requirement 4: Partner client

**User Story:** As a developer, I want a typed partner API client, so that the Worker can fetch hotel data safely and consistently.

#### Acceptance Criteria

1. THE Partner_Client SHALL send `Authorization: Bearer <API_Key>` and a `User-Agent` header on every Partner_API call.
2. THE Partner_Client SHALL keep the API_Key out of every response body, response header, log entry and SPA bundle.
3. WHEN the Partner_API returns a success body, THE Partner_Client SHALL unwrap the `{"data": ...}` envelope.
4. WHEN the Partner_API returns an error body, THE Partner_Client SHALL parse `errorId`, `httpStatus`, `message`, `context` and `correlationId` into a typed error.
5. THE Partner_Client SHALL send the `X-Currency` header on calls that return prices.
6. WHEN a call follows Cart creation, THE Partner_Client SHALL send the Shopping_Id as `X-Shopping-Id`.
7. WHEN the Partner_Client calls Prebook, THE Partner_Client SHALL send `X-Vertical: hotel`.
8. IF the Partner_API responds with HTTP 429, THEN THE Partner_Client SHALL surface the `Retry-After` value to the caller without retrying the call.
9. IF a Partner_API call exceeds its timeout, THEN THE Partner_Client SHALL return a typed timeout error.
10. THE Partner_Client SHALL be written only from the public developer portal and contain no code copied from a private Altovo repository.
11. THE Partner_Client SHALL validate every Partner_API response against a schema before returning it to a route handler.

### Requirement 5: Backend routes

**User Story:** As the SPA, I want a backend for frontend with a defined route set, so that the browser never talks to the Partner_API directly.

#### Acceptance Criteria

1. THE Worker SHALL expose `POST /api/session`, `GET /api/places`, `POST /api/search`, `POST /api/search/stream`, `GET /api/properties/:id`, `GET /api/properties/:id/images`, `GET /api/search/:searchId/rooms`, `POST /api/stays`, `GET /api/stays/:id`, `GET /api/stays/:id/fields`, `PUT /api/stays/:id/travelers`, `PUT /api/stays/:id/contact`, `POST /api/stays/:id/prebook`, `POST /api/stays/:id/acknowledge-price` and `GET /api/health`.
2. WHEN `GET /api/places` receives a query `q` of three or more characters, THE Worker SHALL call `GET /hotels/places` and return the destinations.
3. IF `GET /api/places` receives a query `q` of fewer than three characters, THEN THE Worker SHALL respond with HTTP 400 and make no Partner_API call.
4. WHEN `POST /api/search` is called, THE Worker SHALL call `POST /hotels/search` and return one page of results with `progress`.
5. WHEN `POST /api/search/stream` is called, THE Worker SHALL call `POST /hotels/search/stream` and relay the results as Server-Sent Events including `progress` values from 0 to 1.
6. WHEN `GET /api/properties/:id` is called, THE Worker SHALL call `GET /hotels/properties/{id}`.
7. WHEN `GET /api/properties/:id/images` is called, THE Worker SHALL call `GET /hotels/properties/{id}/images`.
8. WHEN `GET /api/search/:searchId/rooms` is called with a `propertyId` query, THE Worker SHALL call `GET /hotels/search/{search_id}/rooms` with `hotel_id` set to `propertyId`.
9. WHEN `GET /api/health` is called, THE Worker SHALL respond with HTTP 200 and make no Partner_API call.
10. WHEN `GET /api/stays/:id` is called, THE Worker SHALL return the Stay_State from the StaySession and make no Partner_API call.
11. IF a route receives a body or query that fails schema validation, THEN THE Worker SHALL respond with HTTP 400 and a typed error body.
12. THE Worker SHALL accept requests to the `/api/*` routes only from the same origin.

### Requirement 6: Caching and rate-limit protection

**User Story:** As the operator, I want content cached at the edge, so that the single shared API key stays within its rate limit.

#### Acceptance Criteria

1. THE Content_Cache SHALL store property content, image metadata and places responses using the Cache API.
2. WHEN a cached entry has an ETag, THE Content_Cache SHALL revalidate it with an `If-None-Match` request and reuse the cached body on HTTP 304.
3. THE Worker SHALL store no hotel content in a KV store.
4. THE Worker SHALL NOT cache search results, room Offers, Cart responses or Prebook responses.
5. WHEN a request has a cache hit, THE Worker SHALL return the cached content without a full Partner_API content call.

### Requirement 7: Error mapping

**User Story:** As a guest, I want clear errors with a retry time, so that I know what happened and when to try again.

#### Acceptance Criteria

1. WHEN the Partner_API returns HTTP 429, THE Worker SHALL respond with HTTP 429 and a `Retry-After` header carrying the Partner_API value in seconds.
2. WHEN a Partner_API call times out, THE Worker SHALL respond with HTTP 504 and a typed error body.
3. WHEN the Partner_API returns another error, THE Worker SHALL respond with a typed error body that includes the Partner_API `correlationId`.
4. THE Worker SHALL omit Partner_API internal details such as the API_Key and upstream URLs from error bodies.
5. WHEN the SPA receives a response with a `Retry-After` value, THE Restless_Spirits_Notice SHALL display a live countdown to that time.
6. WHEN the Restless_Spirits_Notice countdown reaches zero, THE Restless_Spirits_Notice SHALL offer a retry action that repeats the failed request.
7. WHEN the SPA receives a timeout error, THE Restless_Spirits_Notice SHALL display a retry action.

### Requirement 8: Fixture mode

**User Story:** As a developer, I want a fixture mode, so that I can build and test without calling the staging API.

#### Acceptance Criteria

1. WHERE Fixture_Mode is enabled, THE Partner_Client SHALL return responses from local fixture files and make no network call to the Partner_API.
2. THE fixtures SHALL cover places, search with partial progress, search with empty results, property content, images, rooms, Cart creation, traveler fields, contact fields, Prebook success, Prebook with Error_Items, Prebook with a changed price and a 429 response.
3. WHEN the Worker runs in production, THE Worker SHALL ignore the Fixture_Mode setting.
4. FOR ALL fixture files, parsing the file with the response schema SHALL succeed.

### Requirement 9: Design tokens boundary

**User Story:** As the owner, I want the externally built tokens treated as read-only, so that the work done outside Kiro stays accurate and disclosed.

#### Acceptance Criteria

1. THE Night_Desk build SHALL leave `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` unmodified.
2. IF the Design_Tokens files are missing when the design system work starts, THEN THE implementer SHALL stop and ask the owner and SHALL NOT create substitute token files.
3. WHEN the Design_Tokens and a steering file or brief name a token differently, THE Night_Desk build SHALL follow the Design_Tokens.
4. IF a component needs a token that does not exist, THEN THE implementer SHALL append the token name, purpose and location to the Token_Requests_File, use the nearest existing token, and mark the spot with a `TODO(token)` comment.
5. WHEN externally produced work enters the repository, THE implementer SHALL record it in the Kiro_Log with the session type `external`.
6. THE Night_Desk build SHALL own the Tailwind theme mapping, `global.css`, `motion.css`, the themed wrappers, the Fright_Dial logic, the Sound_Engine and the Token_Lint script.
7. THE Night_Desk build SHALL own the shared `RakedText` and `Tally` components that draw every Raked_Mark. (new 2026-11-19)
8. THE Night_Desk build SHALL NOT use the retired token `--nd-neon`. (new 2026-11-19)
9. THE Night_Desk build SHALL use `--nd-blood-wet` only for a Raked_Mark that the guest has chosen or a filter that is on, and never for text. (new 2026-11-19)
10. THE Night_Desk build SHALL use `--nd-ecto` for the focus indicator and for nothing else. (new 2026-11-19)

### Requirement 10: Themed component wrappers

**User Story:** As a developer, I want themed wrappers over the UI SDK, so that every screen uses one consistent, tokenized component set.

#### Acceptance Criteria

1. THE SPA SHALL build all interactive components from UI_SDK components wrapped in themed wrappers.
2. THE themed wrappers SHALL take colour, spacing, radius, shadow, z-index and motion values only from the Design_Tokens through the Tailwind theme mapping.
3. WHEN Token_Lint finds a raw colour, spacing, radius, shadow, z-index or motion value in SPA source outside the Design_Tokens files, THE Token_Lint SHALL exit with a non-zero status and report the file and line.
4. WHEN Token_Lint finds no raw values, THE Token_Lint SHALL exit with status zero.
5. THE themed wrappers SHALL support keyboard operation and expose accessible names.
6. WHEN Token_Lint finds a reference to `--nd-neon` in SPA source outside the Design_Tokens files, THE Token_Lint SHALL exit with a non-zero status and report the file and line. (new 2026-11-19)
7. WHEN Token_Lint finds a reference to `--nd-blood-wet` outside the `RakedText` and `Tally` components, THE Token_Lint SHALL exit with a non-zero status and report the file and line. (new 2026-11-19)
8. THE SPA SHALL draw every Raked_Mark with the shared `RakedText` component, or with the shared `Tally` component for a count, and no feature SHALL draw a Raked_Mark of its own. (new 2026-11-19)
9. THE `RakedText` and `Tally` components SHALL render the same value as real text and SHALL mark the drawing `aria-hidden="true"`. (new 2026-11-19)
10. THE `RakedText` component SHALL draw the letters A to Z, the digits 0 to 9 and the plus sign, SHALL drop accents and skip any other character in the drawing only, and SHALL keep every character in the real text. (new 2026-11-19)
11. IF a value is longer than 12 characters, THEN THE `RakedText` component SHALL draw nothing and show the value in type only. (new 2026-11-19)
12. THE `RakedText` and `Tally` components SHALL take colour only from `--nd-raw`, `--nd-blood-wet` and the wood tokens, and SHALL NOT use a typeface to draw a Raked_Mark. (new 2026-11-19)
13. WHEN a raked value first appears or changes, THE `RakedText` component SHALL bring its strokes in one after another. WHILE the Fright_Dial is at Lights On OR the browser reports `prefers-reduced-motion: reduce`, the strokes SHALL appear at once without animation. (new 2026-11-19)
14. WHILE the Fright_Dial is at Lights On, THE `RakedText` and `Tally` components SHALL render the value in type with no drawing. (new 2026-11-19)
15. THE `RakedText` and `Tally` components SHALL reserve their box before drawing so that drawing causes no layout shift, and SHALL make no network request. (new 2026-11-19)
16. FOR ALL texts, drawing the same text twice SHALL produce the same drawing (invariant property). (new 2026-11-19)
17. FOR ALL texts, the real text rendered by the `RakedText` component SHALL equal the input text (invariant property). (new 2026-11-19)
18. FOR ALL texts longer than 12 characters, the `RakedText` component SHALL draw no stroke (invariant property). (new 2026-11-19)
19. FOR ALL texts of 12 characters or fewer, the `RakedText` component SHALL draw strokes only for the supported characters and SHALL keep every unsupported character in the real text (invariant property). (new 2026-11-19)
20. FOR ALL counts, the `Tally` component SHALL draw exactly one mark per unit of the count (invariant property). (new 2026-11-19)

### Requirement 11: Fright dial and reduced motion

**User Story:** As a guest, I want to control how spooky the interface is, so that I can use the app comfortably.

#### Acceptance Criteria

1. THE SPA SHALL provide a Fright_Dial with the three levels Lights On, Dusk and Witching Hour, reachable from every screen.
2. THE SPA SHALL persist the chosen Fright_Dial level in browser storage.
3. WHEN no stored Fright_Dial level exists AND the browser reports `prefers-reduced-motion: reduce`, THE SPA SHALL select Lights On. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
4. WHEN no stored Fright_Dial level exists AND the browser does not report `prefers-reduced-motion: reduce`, THE SPA SHALL select Dusk. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
5. WHILE the Fright_Dial is at Lights On, THE SPA SHALL render no decorative animation and no ambient sound.
6. WHILE the browser reports `prefers-reduced-motion: reduce`, THE SPA SHALL render no decorative animation at any Fright_Dial level. (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
7. THE SPA SHALL keep every booking control usable and unobstructed at every Fright_Dial level.
8. THE SPA SHALL render no flashing content at a rate above three flashes per second at any Fright_Dial level.
9. WHILE the Fright_Dial is at Lights On, THE SPA SHALL use the plain presentation: the Results_List instead of the Hall, typeset prices and search values instead of Raked_Marks, whole ungraded photographs, no Scenery and no blood. (new 2026-11-19)
10. WHILE the Fright_Dial is at Dusk, THE SPA SHALL show the Search_Door, the Hall, the Raked_Marks and the photographs through the gashes in the room door, and SHALL keep the Scenery still. (new 2026-11-19)
11. WHILE the Fright_Dial is at Witching Hour, THE SPA SHALL present as at Dusk and MAY change the Scenery while the light is down or the guest is looking elsewhere. (new 2026-11-19)
12. WHILE the browser reports `prefers-reduced-motion: reduce`, THE SPA SHALL apply the Lights On motion profile at every Fright_Dial level, and walking in the Hall and walking into a room SHALL be cuts. Reduced motion SHALL NOT change the presentation. (new 2026-11-19) (Amended 2026-11-22, owner ruling "ignore the OS setting, always animate": superseded. The operating system's reduced-motion setting is ignored; motion follows the level alone and only Lights On has the motion-free profile. See ui-redesign R07.1.3 and R07.1.5.)
13. THE SPA SHALL expose the Fright_Dial level to components as a presentation flag with the values plain and full in exactly one module, and no feature SHALL read the `data-fright` attribute itself. (new 2026-11-19)
14. THE SPA SHALL store and set the Fright_Dial level as one of the values `lights-on`, `dusk` and `witching-hour`. (new 2026-11-19)

### Requirement 12: Sound

**User Story:** As a guest, I want optional atmospheric sound that never intrudes, so that the experience is richer without being unwanted.

#### Acceptance Criteria

1. THE Sound_Engine SHALL produce sound only from Web Audio synthesis or CC0 samples.
2. THE Sound_Engine SHALL stay silent until the first user gesture.
3. THE SPA SHALL display the Mute_Control on every screen.
4. WHEN the guest activates the Mute_Control, THE Sound_Engine SHALL silence all output and persist the muted state in browser storage.
5. WHEN a search completes, THE Sound_Engine SHALL play the `door-knock` cue once. (changed 2026-11-19)
6. WHEN the guest selects a room Offer, THE Sound_Engine SHALL play a key jingle cue.
7. WHEN a Guest_Ledger field becomes valid, THE Sound_Engine SHALL play a pen scratch cue.
8. WHILE the Fright_Dial is at Dusk or Witching Hour AND the Sound_Engine is unmuted AND a user gesture has occurred, THE Sound_Engine SHALL play the `ambient-hall` bed. (changed 2026-11-19)
9. WHILE the Sound_Engine is muted, THE Sound_Engine SHALL play no cue and no ambient bed.
10. THE Sound_Engine SHALL identify its Phase 1 cues as `door-knock`, `key-jingle`, `pen-scratch` and `ambient-hall`. The identifiers `desk-bell` and `ambient-lobby` are retired. (new 2026-11-19)

### Requirement 13: Front desk search inputs

**User Story:** As a guest, I want to enter destination, dates and guests, so that I can search hotels.

#### Acceptance Criteria

1. WHEN the guest types three or more characters in the destination input, THE Front_Desk SHALL request `GET /api/places` and list the returned destinations.
2. WHEN the guest types fewer than three characters, THE Front_Desk SHALL make no places request.
3. THE Front_Desk SHALL accept a check-in date, a check-out date and one or more rooms, each with a count of adults and a count of children.
4. IF the check-out date is not after the check-in date, THEN THE Front_Desk SHALL display a validation message and send no search request.
5. IF the check-in date is before today, THEN THE Front_Desk SHALL display a validation message and send no search request.
6. WHEN the guest submits a valid search, THE Front_Desk SHALL send the search with the `rooms` array in the form `[{adults, children}]`.
7. THE Front_Desk SHALL render the destination input, date inputs and guest inputs with UI_SDK components that expose accessible names.
8. WHILE the Fright_Dial is at Dusk or Witching Hour, THE Front_Desk SHALL show the search inputs on the Search_Door and SHALL echo the place, the dates and each filter value (price ceiling, rating, breakfast yes or no) as Raked_Marks on that door. (new 2026-11-19)
9. THE Front_Desk SHALL show in every typed field exactly what the guest typed, in plain type. A Raked_Mark SHALL be an echo of a field and never the field itself. (new 2026-11-19)
10. WHILE the Fright_Dial is at Dusk or Witching Hour, THE Front_Desk SHALL show the number of guests on the Search_Door as tally marks, one mark per guest, with the same number present as text. (new 2026-11-19)
11. THE Front_Desk SHALL render each filter as a UI_SDK control with an accessible name, and SHALL show in type, not only by the colour of its Raked_Mark, whether the filter is on. (new 2026-11-19)
12. WHERE a raked value could be misread without its currency, unit or date, THE Front_Desk SHALL show a typeset caption beside it. (new 2026-11-19)
13. THE Front_Desk SHALL typeset every label, validation message and error, and SHALL NOT rake them. (new 2026-11-19)
14. WHILE the Fright_Dial is at Lights On, THE Front_Desk SHALL show the search values in type only, with no Search_Door and no Raked_Marks. (new 2026-11-19)

### Requirement 14: Search execution and the lamps in the hall (formerly the VACANCY sign)

**User Story:** As a guest, I want to see live progress and clear results, so that I know the search is working.

#### Acceptance Criteria

1. WHEN the guest submits a valid search, THE Front_Desk SHALL start `POST /api/search/stream` and display a progress indicator, together with the Hall at Dusk and Witching Hour. (changed 2026-11-19)
2. WHILE a search is in progress, THE Front_Desk SHALL light the Lamp over a Door when the result for that Door arrives, and THE progress indicator SHALL carry the streamed `progress` value. (changed 2026-11-19)
3. WHEN the search completes, THE Front_Desk SHALL show the Lamp over every Door lit. (changed 2026-11-19)
4. IF the search completes with zero results, THEN THE Front_Desk SHALL show the themed line "Nobody answers" with the plain line "No hotels found for these dates." and an action to change the search, and SHALL show no Door and no lit Lamp. (changed 2026-11-19)
5. WHEN the streamed search completes, THE Sound_Engine SHALL play the `door-knock` cue once. (changed 2026-11-19)
6. IF the stream fails, THEN THE Front_Desk SHALL fall back to `POST /api/search` and repeat the request while `progress` is below 1.
7. WHILE the browser reports `prefers-reduced-motion: reduce`, THE Front_Desk SHALL light each Lamp without an animated transition. WHILE the Fright_Dial is at Lights On, THE Front_Desk SHALL show no Lamps and SHALL show progress through the progress indicator and the Results_List as it fills. (changed 2026-11-19)
8. THE Front_Desk SHALL expose the search progress to assistive technology at every Fright_Dial level as a progress indicator with `role="progressbar"`, the accessible name "Search progress", the streamed value and a text value. (changed 2026-11-19)
9. FOR ALL sequences of streamed search events in one search, the number of lit Lamps SHALL never decrease and SHALL never exceed the number of results received (invariant property). (new 2026-11-19)
10. FOR ALL completed searches, THE Sound_Engine SHALL have been asked to play the `door-knock` cue exactly once for that search, whether it completed by stream or by fallback (invariant property). (new 2026-11-19)
11. THE Lamps SHALL be decoration over the progress indicator: each Lamp SHALL be `aria-hidden="true"` and SHALL NOT be focusable. (new 2026-11-19)

### Requirement 15: Search results

**User Story:** As a guest, I want a clear list of hotels, so that I can pick one.

#### Acceptance Criteria

1. WHEN search results arrive, THE Front_Desk SHALL list each property with its name, image, rating and lowest price from the Partner_API response.
2. THE Front_Desk SHALL render results with a UI_SDK Listbox or UI_SDK Buttons that carry distinct labels, and SHALL NOT render clickable `div` elements as result controls.
3. WHEN the guest selects a result, THE SPA SHALL navigate to the property page for that property with the search identifier retained.
4. WHEN a search completes, THE Front_Desk SHALL retain the search identifier for the room Offers request.
5. IF the retained search has expired, THEN THE SPA SHALL display a message with an action that repeats the search.
6. THE Front_Desk SHALL keep the Results_List in the DOM at every Fright_Dial level, with the same properties, the same data and the same controls as the Hall, so that keyboard and screen reader users can operate it without the Hall. (new 2026-11-19)
7. WHILE the Fright_Dial is at Dusk or Witching Hour, THE Front_Desk SHALL also show the results as the Hall: a first-person corridor with one Door per property in the results, alternating left and right, each under a brass blade sign that shows the property's name, lowest price and guest rating from the search results. (new 2026-11-19)
8. THE Hall SHALL provide UI_SDK Buttons with plain accessible names to walk on to the next Door, to step back to the previous Door and to open the current Door. (new 2026-11-19)
9. WHEN the guest walks on or steps back, THE Hall SHALL move the view to that Door and SHALL make no search request. (new 2026-11-19)
10. WHEN the guest opens a Door, THE SPA SHALL behave as in criterion 3, SHALL start the property page requests at once, and SHALL play a walk-in transition of at most 1.6 seconds that does not wait for data. WHILE the Fright_Dial is at Lights On OR the browser reports `prefers-reduced-motion: reduce`, the transition SHALL be a cut. (new 2026-11-19)
11. WHEN the guest returns from a property page, THE Front_Desk SHALL show the results of the same search at the Door the guest came through and SHALL move focus to that Door's control. (new 2026-11-19)
12. WHERE the guest sets a filter, THE Front_Desk SHALL send it with the search so that the Partner_API applies it, and THE Hall and THE Results_List SHALL show only the properties in the results. (new 2026-11-19)
13. THE Hall SHALL NOT show any Door as hidden, papered over, sold out or unavailable. A filtered search has fewer Doors. (new 2026-11-19)
14. THE Front_Desk SHALL NOT show on any Door, sign or Lamp a count that the search data does not contain, such as rooms left or other guests looking. (new 2026-11-19)
15. WHILE the Fright_Dial is at Lights On, THE Front_Desk SHALL show the Results_List only, with no Hall. (new 2026-11-19)

### Requirement 16: Property page and gallery

**User Story:** As a guest, I want to see a hotel's details and photos, so that I can judge the stay.

#### Acceptance Criteria

1. WHEN the guest opens a property page, THE SPA SHALL request `GET /api/properties/:id` and display the name, address, description, amenities and policies returned.
2. WHEN the guest opens the gallery, THE SPA SHALL request `GET /api/properties/:id/images` and display the returned page of images.
3. WHEN the guest requests more images, THE SPA SHALL request the next gallery page.
4. THE SPA SHALL provide alternative text for every image.
5. WHERE the SPA shows invented text about a place, THE SPA SHALL label the text as fiction.
6. THE SPA SHALL NOT state that a real named hotel is haunted.
7. WHILE the Fright_Dial is at Dusk or Witching Hour, THE SPA SHALL show the current photograph through the four gashes in the room door, graded like lamplight, and SHALL NOT draw anything into or over a photograph. (new 2026-11-19)
8. THE SPA SHALL keep the whole photograph, with no mask and no colour grade, one action away at every Fright_Dial level, and SHALL show photographs whole and ungraded by default at Lights On. (new 2026-11-19)

### Requirement 17: Key rack

**User Story:** As a guest, I want each room offer shown as a brass key, so that I can compare and choose rooms.

#### Acceptance Criteria

1. WHEN the property page loads, THE SPA SHALL request `GET /api/search/:searchId/rooms` with the `propertyId`.
2. THE Key_Rack SHALL show one brass key for each Offer returned.
3. THE Key_Rack SHALL show each Offer's room name, board basis, total price, currency and cancellation summary on or beside the key.
4. WHERE an Offer cannot be booked, THE Key_Rack SHALL keep that Offer visible with its total shown and raked through, SHALL set `aria-disabled="true"` on it, SHALL say why in type, and SHALL show no empty hook. (changed 2026-11-19)
5. THE Key_Rack SHALL render each Offer as a UI_SDK control with a distinct accessible label.
6. WHEN the guest selects an Offer, THE Sound_Engine SHALL play the key jingle cue and THE SPA SHALL show a confirm action for that Offer.
7. IF the room request returns zero Offers, THEN THE Key_Rack SHALL show the themed line "Nothing is raked on this door" with the plain line "No rooms left for these dates", an action to change the dates and an action to return to results, and SHALL show no key, no hook and no room tab. (changed 2026-11-19)
8. WHEN the guest confirms an Offer, THE SPA SHALL send `POST /api/stays` with the Offer identifier, property identifier and search identifier and SHALL return the promise from the click handler so that the pending state is observable.
9. THE Key_Rack SHALL group the keys by room in UI_SDK Tabs, with one single-select UI_SDK Listbox per group, and each key SHALL remain exactly one Offer. (new 2026-11-19)
10. WHILE the Fright_Dial is at Dusk or Witching Hour, THE Key_Rack SHALL draw each key's total beside the key as a Raked_Mark, SHALL include the same formatted total as real text in the option, and SHALL show the currency in type beside it. (new 2026-11-19)
11. WHEN a key is selected, THE Key_Rack SHALL say so in type as well as by the colour of its Raked_Mark. (new 2026-11-19)
12. THE Key_Rack SHALL NOT draw any door, key, hook or mark that implies a room, a rate or a count that the Offers do not contain. (new 2026-11-19)
13. THE SPA SHALL typeset the selected Offer's total in the reserve area, every Skeletons_Closet line and every Curse_Clause term, and SHALL NOT rake them. (new 2026-11-19)
14. WHILE the Fright_Dial is at Lights On, THE Key_Rack SHALL typeset every total and SHALL use the same Tabs, the same Listbox and the same Offers. (new 2026-11-19)
15. WHEN the Fright_Dial level changes, THE SPA SHALL keep the selected tab, the selected key and the current photograph. (new 2026-11-19)

### Requirement 18: Skeletons in the closet

**User Story:** As a guest, I want every tax and fee listed, so that I know the true cost.

#### Acceptance Criteria

1. WHEN the guest opens the Skeletons_Closet for an Offer, THE Skeletons_Closet SHALL list the `price_info.tax_amount`, each property fee and each `onsite_payments` item for that Offer.
2. THE Skeletons_Closet SHALL label each line as included in the total or payable at the property.
3. THE Skeletons_Closet SHALL display the sum of the amounts due now and the sum of the amounts payable at the property, each with its currency.
4. IF the Offer has no taxes, fees or onsite payments, THEN THE Skeletons_Closet SHALL state that none apply.
5. THE Skeletons_Closet SHALL be operable by keyboard and announce its open and closed state to assistive technology.
6. FOR ALL Offers, the displayed amount due now plus the displayed amount payable at the property SHALL equal the sum of the individual listed line amounts and the base price (invariant property).

### Requirement 19: Curse clause

**User Story:** As a guest, I want to see exactly when I can cancel free of charge, so that I can book with confidence.

#### Acceptance Criteria

1. THE Curse_Clause SHALL render a timeline from the `cancellations[]` entries and the `free_cancellation_deadline` of the Offer.
2. THE Curse_Clause SHALL state the date and time until which cancellation is free of charge.
3. THE Curse_Clause SHALL state the cost of cancelling after each timeline boundary.
4. THE Curse_Clause SHALL display date and time values with an explicit time zone.
5. IF the Offer is non-refundable, THEN THE Curse_Clause SHALL state that no free cancellation is available and THE Key_Rack SHALL mark the Offer as non-refundable.
6. THE Night_Desk SHALL offer only refundable Offers for confirmation in Phase 1.
7. THE Curse_Clause SHALL provide the timeline as text that assistive technology can read, in addition to any graphic.
8. FOR ALL Offers with cancellation entries, the timeline boundaries SHALL be in ascending time order and the cost SHALL not decrease as time advances (invariant property).

### Requirement 20: Stay creation and cart hold

**User Story:** As a guest, I want my chosen room held, so that the price and availability stay reserved while I enter details.

#### Acceptance Criteria

1. WHEN `POST /api/stays` is received with a valid Offer, THE Worker SHALL create a StaySession in state `created`.
2. WHEN the StaySession is created, THE Worker SHALL call `POST /shopping/{property_id}` with `{vertical: "hotel", searchId, meta: {offer_id}}`.
3. WHEN Cart creation succeeds, THE StaySession SHALL store the Shopping_Id and the selected Offer and move to state `held`.
4. IF Cart creation fails, THEN THE StaySession SHALL move to state `failed` and THE Worker SHALL respond with a typed error.
5. IF the hold or search expires, THEN THE StaySession SHALL move to state `expired` and THE SPA SHALL show a message with an action to return to the Key_Rack.
6. THE Worker SHALL respond to `POST /api/stays` with a Stay identifier that is unguessable.
7. WHEN `GET /api/stays/:id` is called with a Stay identifier from a different Session_Cookie, THE Worker SHALL respond with HTTP 404.

### Requirement 21: Guest ledger

**User Story:** As a guest, I want a form with exactly the fields the hotel requires, so that I can enter details once and correctly.

#### Acceptance Criteria

1. WHEN the Guest_Ledger opens, THE SPA SHALL request `GET /api/stays/:id/fields`.
2. WHEN `GET /api/stays/:id/fields` is called, THE Worker SHALL call `GET /shopping/options?group=travelers` and `GET /shopping/options?group=booking-contacts` and return both field sets.
3. THE Guest_Ledger SHALL render one column for each required field returned by the Partner_API and SHALL render no required field that the Partner_API did not return.
4. THE Guest_Ledger SHALL render one set of traveler fields for each room in the Offer's `rooms[]` and associate each traveler with the `room` that matches that room's `idx`.
5. WHEN a field value satisfies its validation rule, THE Guest_Ledger SHALL mark the field valid and THE Sound_Engine SHALL play the pen scratch cue.
6. IF a required field is empty or invalid, THEN THE Guest_Ledger SHALL show an error message linked to that field and SHALL keep the save action from submitting.
7. WHEN the guest saves travelers, THE SPA SHALL call `PUT /api/stays/:id/travelers` and THE Worker SHALL call `POST /shopping/travelers`.
8. WHEN the guest saves the booking contact, THE SPA SHALL call `PUT /api/stays/:id/contact` and THE Worker SHALL call `POST /shopping/contact`.
9. THE Guest_Ledger SHALL accept the guest's own email address as the booking contact email.
10. THE Worker SHALL store no card data and THE Guest_Ledger SHALL contain no card fields.
11. IF a save call fails, THEN THE Guest_Ledger SHALL keep the entered values and show the Restless_Spirits_Notice with a retry action.

### Requirement 22: StaySession state machine

**User Story:** As a developer, I want one explicit state machine per stay, so that the booking flow is predictable and ready for Phase 2.

#### Acceptance Criteria

1. THE StaySession SHALL hold exactly one Stay_State at any time.
2. THE StaySession SHALL permit the main progression `created`, `held`, `travelers_saved`, `contact_saved`, `prebooked`, `ready_for_payment` in that order.
3. THE StaySession SHALL permit the side states `price_changed`, `expired` and `failed` as defined in the transition table in the design.
4. THE StaySession SHALL define transitions to and from the Phase_2_States so that adding them requires no change to the Phase 1 states or transitions.
5. IF a requested transition is not in the transition table, THEN THE StaySession SHALL reject the request, keep the current Stay_State and return a typed error.
6. THE StaySession SHALL change state only through its defined transition function.
7. THE StaySession SHALL persist its state in its SQLite storage so that the state survives Durable Object eviction.
8. WHEN two transition requests arrive concurrently, THE StaySession SHALL process them one at a time in arrival order.
9. WHEN the same request is repeated with the same idempotency key, THE StaySession SHALL return the original result and make no second Partner_API call.
10. THE StaySession SHALL permit a move to an earlier main state only through an explicit restart action that discards the Cart reference and returns the Stay_State to `created`.
11. THE StaySession SHALL expire a Stay that has had no transition for the Stay time-to-live defined in configuration.

### Requirement 23: State machine invariants

**User Story:** As a developer, I want the state machine rules stated as testable invariants, so that bugs in the booking flow are caught automatically.

#### Acceptance Criteria

1. FOR ALL sequences of transition requests, THE StaySession SHALL never move to an earlier main state except through the restart action (invariant property).
2. FOR ALL sequences of transition requests, THE StaySession SHALL reach `prebooked` only when travelers and contact have both been saved (invariant property).
3. FOR ALL sequences of transition requests, THE StaySession SHALL reach `ready_for_payment` only from a Prebook response with an empty Error_Items list (invariant property).
4. FOR ALL sequences of transition requests, THE StaySession SHALL always be in exactly one defined state, and every reachable state SHALL be a member of the Phase 1 states or the Phase_2_States (invariant property).
5. FOR ALL sequences of transition requests that contain invalid transitions, THE StaySession SHALL leave its state and stored data unchanged by each invalid request (invariant property).
6. FOR ALL repeated identical requests with the same idempotency key, THE StaySession state after the second request SHALL equal the state after the first request (idempotence property).
7. FOR ALL StaySession instances, writing the state to storage and then reading it back SHALL produce an equivalent state (round-trip property).
8. THE test suite SHALL express requirement 23 criteria 1 to 7 as fast-check property tests.

### Requirement 24: Prebook

**User Story:** As a guest, I want my price and availability re-confirmed before payment, so that I am not surprised later.

#### Acceptance Criteria

1. WHEN `POST /api/stays/:id/prebook` is received in state `contact_saved`, THE Worker SHALL call `POST /shopping/prebook` with `X-Vertical: hotel` and the Shopping_Id.
2. IF `POST /api/stays/:id/prebook` is received in a state other than `contact_saved`, THEN THE Worker SHALL respond with a typed error and make no Partner_API call.
3. WHEN the Prebook response has an empty Error_Items list and a price equal to the held Offer price, THE StaySession SHALL move to `prebooked` and then to `ready_for_payment`.
4. IF the Prebook response has a non-empty Error_Items list, THEN THE StaySession SHALL NOT move to `prebooked` and `ready_for_payment` and THE SPA SHALL display each error item.
5. WHEN the Prebook response price differs from the held Offer price AND Error_Items is empty, THE StaySession SHALL move to `price_changed` and store both the old and the new price.
6. IF the Prebook call fails or times out, THEN THE StaySession SHALL stay in `contact_saved` and THE SPA SHALL show the Restless_Spirits_Notice with a retry action.
7. WHEN Prebook succeeds, THE StaySession SHALL store the confirmed total price and currency.

### Requirement 25: Price shift and acknowledgement

**User Story:** As a guest, I want to be told clearly when the price changes and to approve it, so that I never pay an amount I did not accept.

#### Acceptance Criteria

1. WHEN the StaySession enters `price_changed`, THE SPA SHALL display the Price_Shift_Notice showing the old price, the new price, the difference and the currency.
2. WHILE the StaySession is in `price_changed`, THE SPA SHALL keep the Payment_Page unreachable.
3. WHEN the guest activates the acknowledge control in the Price_Shift_Notice, THE SPA SHALL call `POST /api/stays/:id/acknowledge-price` sending the displayed new price.
4. WHEN `POST /api/stays/:id/acknowledge-price` is received in `price_changed` with a price equal to the stored new price, THE StaySession SHALL store that price as the Acknowledged_Price and move to `ready_for_payment`.
5. IF `POST /api/stays/:id/acknowledge-price` is received with a price that differs from the stored new price, THEN THE StaySession SHALL stay in `price_changed` and THE Worker SHALL respond with a typed error.
6. IF `POST /api/stays/:id/acknowledge-price` is received in a state other than `price_changed`, THEN THE Worker SHALL respond with a typed error and leave the StaySession unchanged.
7. WHEN a new Prebook yields a different price after an acknowledgement, THE StaySession SHALL return to `price_changed` and discard the earlier Acknowledged_Price.
8. THE Price_Shift_Notice SHALL be operable by keyboard, move focus to its acknowledge control when shown, and announce the new price to assistive technology.
9. THE Price_Shift_Notice SHALL make no call to the Partner_API.
10. FOR ALL Stays that reach `ready_for_payment`, the price shown on the Payment_Page as the amount to charge SHALL equal the Acknowledged_Price when an acknowledgement occurred, and otherwise the Prebook confirmed price (invariant property).
11. FOR ALL Stays that reach `ready_for_payment` through `price_changed`, the Acknowledged_Price SHALL equal the new price that the guest was shown (invariant property).
12. THE test suite SHALL express criteria 10 and 11 as fast-check property tests.

### Requirement 26: Payment page with inactive Pay control

**User Story:** As a guest, I want a payment page showing the full price breakdown, so that I can review the total before the payment phase is built.

#### Acceptance Criteria

1. WHEN the StaySession is in `ready_for_payment`, THE SPA SHALL make the Payment_Page reachable.
2. IF the guest opens the Payment_Page while the StaySession is in a state other than `ready_for_payment`, THEN THE SPA SHALL redirect the guest to the step that matches the Stay_State.
3. THE Payment_Page SHALL display the room, stay dates, guests, base price, taxes, fees, amounts payable at the property, the total to charge and the currency.
4. THE Payment_Page SHALL display the Curse_Clause for the selected Offer.
5. THE Payment_Page SHALL render the Pay_Control with the attribute `data-agent-confirm`.
6. THE Pay_Control SHALL be inactive in Phase 1, set `aria-disabled="true"` and take no action when activated.
7. THE Payment_Page SHALL show a visible text explaining that payment arrives in a later phase.
8. THE Payment_Page SHALL contain no card input fields in Phase 1.
9. THE Payment_Page SHALL make no call that creates a booking.

### Requirement 27: Agent-legible UI

**User Story:** As the owner, I want the UI to be observable by an agent, so that the Phase 2 night porter can drive it safely.

#### Acceptance Criteria

1. THE SPA SHALL render search results and room Offers with UI_SDK Listbox or UI_SDK Buttons that carry distinct labels and SHALL NOT use bare clickable `div` elements for them.
2. WHEN an asynchronous button is activated, THE SPA SHALL return the Promise from the `onClick` handler so that the pending state is observable.
3. THE Payment_Page SHALL carry `data-agent-confirm` on the Pay_Control.
4. THE SPA SHALL expose no control that reads card fields on behalf of an agent.

### Requirement 28: Accessibility

**User Story:** As a guest using assistive technology, I want the whole booking flow to be accessible, so that I can book independently.

#### Acceptance Criteria

1. THE SPA SHALL allow completion of the flow from search to the Payment_Page using the keyboard only.
2. THE SPA SHALL provide a visible focus indicator on every interactive element.
3. THE SPA SHALL meet a text contrast ratio of at least 4.5 to 1 for normal text at every Fright_Dial level.
4. WHEN the Playwright suite runs axe on the Front_Desk, the Key_Rack, the Guest_Ledger and the Payment_Page, THE axe checks SHALL report zero serious or critical violations.
5. THE SPA SHALL present all content in English.
6. THE SPA SHALL provide the value of every Raked_Mark as real text to assistive technology and SHALL mark the drawing `aria-hidden="true"`, so that no price, date or term can be read only from a drawing. (new 2026-11-19)
7. THE SPA SHALL draw every Raked_Mark at least 40 CSS pixels tall with a contrast ratio of at least 3 to 1 against the wood behind it. (new 2026-11-19)
8. THE SPA SHALL make everything the Hall can do available without it: walking on, stepping back and opening a Door SHALL be buttons, and the Results_List SHALL be operable by keyboard and screen reader at every Fright_Dial level. (new 2026-11-19)
9. WHEN the scene changes, THE SPA SHALL move focus to the heading of the new scene, and WHEN the guest leaves a property page, THE SPA SHALL return focus to the Door the guest came through. (new 2026-11-19)
10. THE SPA SHALL never show state by colour alone: a chosen Raked_Mark SHALL also say so in type, and a Raked_Mark that cannot be chosen SHALL also say why in type. (new 2026-11-19)
11. THE SPA SHALL mark all Scenery `aria-hidden="true"` and SHALL keep it out of the tab order and non-interactive. (new 2026-11-19)
12. THE SPA SHALL give every touch target at least 44 by 44 CSS pixels, and on a narrow screen the whole side of the Hall view that the current Door is on SHALL open that Door. (new 2026-11-19)
13. THE axe checks of criterion 4 SHALL report zero serious or critical violations at every Fright_Dial level. (new 2026-11-19)

### Requirement 29: Tone and content safety

**User Story:** As the owner, I want the haunting to be witty and harmless, so that it differentiates Night Desk and never harms the booking.

#### Acceptance Criteria

1. THE SPA SHALL contain no jump scares, no strobes, no flashlight cursor, no escape-room puzzles and no light-mode or dark-mode reveal as the concept.
2. THE SPA SHALL contain no element that blocks, delays or fakes any booking step.
3. THE SPA SHALL contain no BnB-style parody names, no skull favicon swap, no red "RUN" flash and no "you can never check out" jokes.
4. THE SPA SHALL label every invented text about a place as fiction.
5. WHEN the guest interacts with a decorative element, THE SPA SHALL keep every booking control responsive.
6. THE SPA MAY show blood, damage and a presence in the house in its imagery, and THE SPA copy SHALL stay deadpan and SHALL contain no gore, no threat, nothing aimed at the guest and no claim that a real hotel is haunted. (new 2026-11-19)
7. THE SPA SHALL NOT draw anything into or over a hotel's photograph, and SHALL NOT place a figure, blood or damage so that it reads as part of a named hotel. (new 2026-11-19)
8. THE Scenery SHALL never cover content or a control, never move across content and never jump at the guest, and SHALL show silhouettes, hands, marks and stains only, with no faces, no wounds and no bodies in detail. (new 2026-11-19)
9. WHILE the Fright_Dial is at Lights On, THE SPA SHALL show no Scenery. (new 2026-11-19)
10. THE SPA SHALL never show a count that the data does not contain, such as rooms left, sold-out rooms or other guests looking. (new 2026-11-19)
11. THE SPA SHALL NOT use a dripping, scribbled or distressed display typeface. (new 2026-11-19)
12. WHEN the SPA shows a themed line, THE SPA SHALL show its plain meaning beside it or in its accessible name. (new 2026-11-19)

### Requirement 30: Test strategy

**User Story:** As the entrant, I want a defined test approach, so that correctness evidence supports the Technological Implementation criterion.

#### Acceptance Criteria

1. THE Night_Desk test suite SHALL use Vitest with the Cloudflare Workers integration for Worker and Durable Object tests.
2. THE Night_Desk test suite SHALL use fast-check for the property tests named in requirements 18, 19, 23 and 25.
3. THE Night_Desk test suite SHALL use Playwright with axe for end-to-end and accessibility tests.
4. THE Night_Desk test suite SHALL run Worker tests against Fixture_Mode and make no call to the Partner_API.
5. FOR ALL Partner_API response schemas, parsing a serialized valid object and then serializing it again SHALL produce an equivalent object (round-trip property).
6. FOR ALL valid and invalid search, stays and ledger request bodies, THE Worker SHALL accept every valid body and reject every invalid body with HTTP 400 (error-condition property).
7. THE test suite SHALL use integration tests with one to three examples, and no property tests, for Turnstile verification, Cloudflare Rate Limiting and Partner_API connectivity.
8. THE Night_Desk test suite SHALL use fast-check for the property tests named in requirement 10 criteria 16 to 20 and requirement 14 criteria 9 and 10. (new 2026-11-19)

### Requirement 31: Work disclosure and Kiro log

**User Story:** As the entrant, I want an accurate record of how the work was produced, so that the write-up discloses what Kiro did and did not build.

#### Acceptance Criteria

1. THE Night_Desk repository SHALL maintain the Kiro_Log with one entry per spec session or vibe session, stating the session type.
2. WHEN a Bugfix Spec, a hook or a steering file change is made, THE implementer SHALL add an entry to the Kiro_Log.
3. WHEN externally produced work is added, THE implementer SHALL add a Kiro_Log entry with the session type `external`.
4. WHEN Kiro changes a steering file derived from the plan, THE implementer SHALL log the change in the Kiro_Log.

### Requirement 32: Out of scope for this spec

**User Story:** As the entrant, I want Phase 2 work kept out of this spec, so that Phase 1 ships on time.

#### Acceptance Criteria

1. THE Phase 1 build SHALL NOT include card payment, WowPay or Stripe integration, the booking call, the confirmation deed, the Night Audit job, cancellation of bookings, the MCP server, the night porter or the S2 to S5 stretch mechanics.
2. THE Phase 1 StaySession SHALL include the Phase_2_States in its state type so that Phase 2 adds transitions without changing existing states.
3. THE Phase 1 StaySession SHALL accept no request that would move it into a Phase_2_State.
