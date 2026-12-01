# Design Document

## Overview

The room door is the page at `/hotel/:id`. It is the inside of the door the guest opened in the hall, close up: varnished wood under a lamp, a row of brass room plates across the top, the hotel's photographs showing through four gashes on the left, and on the right the keys, one per live offer, each beside its total raked into the wood. Under the selected key sit the curse clause (cancellation timeline) and the closet (taxes and fees). The total and "Take this key" stay pinned at the foot of the rates column.

The page is built from three layers:

1. **Pure modules** with property tests: money, price breakdown and cancellation timeline in `shared/` (brief 06 reuses them); offer views, room groups, reveal batches, search context, expiry and partner time formatting in `src/features/property/`.
2. **Data and page state**: three request hooks (content, images, offers), a preload module so requests start the moment a door opens, a pure page-state reducer, and the property-limited search behind `runPropertySearch`.
3. **Presentation**: Tabs of room plates, a Listbox of keys per room, the photo viewer with gashes, the closet and curse clause as shared components, the reserve bar, the walk-in and walk-out, and the Lights On branch in one place per difference.

Source: `docs/handoff/05-property-and-key-rack.md`. Visual authority: `docs/design/residential-floor-mockup.html` (round 9, room idea `c-k k-r`, "Clawed in, version 2. Raked"), described exactly in "The room door scene" below and mapped to the tokens in `src/theme/tokens.css`. Where the mockup contradicts a requirement, the requirement wins ("Deviations from the mockup").

### Key design decisions

| Decision | Rationale |
|---|---|
| Kebab-case files, plain code names (`RoomRates`, `RateOption`); themed names only in copy. | `structure.md`; matches the design-system and partner-proxy specs. |
| `ClosetBreakdown` and `CurseClause` live in `src/components/`; `breakDown`, `toTimeline`, `formatMoney` and partner time formatting live in `shared/`. | Features do not import from each other. Brief 06 renders both on the payment page (R06.8.1). The Worker may reuse the selectability and timeline rules. |
| Selection is one page-level `selectedOfferId`. Each group's Listbox is controlled with `value = selectedOfferId` when the offer is in that group, else `null`. | Single selection across tabs; the reserve bar always shows the one selected offer (R05.4.1). |
| Listbox `activation="manual"`. | Arrow keys must not select (and must not jingle) on every step; selection is deliberate (R05.3.5). |
| Non-selectable keys use `ListboxItem disabled`. | The SDK sets `aria-disabled` and `data-disabled` and keeps the option in the accessibility tree (R05.3.4). Arrow keys skip it (SDK behaviour); its reason stays readable in browse mode and in the option text. A manual screen reader check is a task. |
| Each key carries the full label of R05.3.2 as visually hidden text (`<span class="sr-only" data-part="label">`), not as an `aria-label`, and a visually hidden formatted total inside it. (Amended 2026-11-21: an `aria-label` that does not contain the visible text fails axe.) | The accessible name never depends on the drawing (R05.3.13, P05.8). |
| `RakedText` draws only the whole major units as digits ("412"); a non-zero minor part (".37") is typeset beside it. (amended 2026-11-22, whole-number prices): there is no minor part on screen any more; the drawn digits and the typeset total are both the nearest whole unit of the exact total (`majorWholeDigits(m, { whole: true })`), so a drawing never reads as a different amount than its text. | `RakedText` drops characters it cannot draw, so "412.37" would rake as "41237". A drawn value must never read as a different amount. |
| Lights On branches in exactly four components: `RateOption` (typeset total), `PhotoViewer` (`data-frame="gashes"` or `"plain"`), `PhotoMosaic` (the same two values, amended 2026-11-22, image mosaic), `DoorScenery` (rendered or not; `RateOption` mounts it inside the selected key, and the page mounts no other, amended 2026-11-21). (amended 2026-11-22, hotel overview) Also `RoomsWait` (the scene or not) and `WallMarks` (rendered or not), both scenery. | Steering rule 6 and R05.10.4. Grading comes from `--nd-photo-grade` (already `none` at Lights On), motion from duration tokens. |
| Walk-in and walk-out are drawn by `WalkIn` itself: its own copy of the door over the page. | The hall unmounts on route change, and front-desk-search draws no walk-in (R04.12.2). This settles the shared open question: no view transition, no shared layout. (amended 2026-11-21, UI redesign): "no page morph" stays true, since the room is still its own page and nothing morphs between pages. The walk-in, though, is now the hall's own camera move, and the route changes under it: a pathless layout route (`HallStage`) keeps a frozen, inert copy of the hall for the length of the move. `WalkIn` below remains only as the fallback for a PUSH with no held hall. See `.kiro/specs/ui-redesign/` (R07.5, W3). |
| Phase durations: the turn takes `var(--nd-dur-walk)`, the push through `calc(var(--nd-dur-walk) * 0.6)`. | 1 s + 0.6 s = 1.6 s, the R05.9.1 cap. At Lights On and under reduced motion `--nd-dur-walk` is `0s`, and `WalkIn` is not mounted at all (cut). |
| Requests start from `src/app/door-preload.ts`, which subscribes to `DoorOpened` at app start and calls `preloadProperty` with the signal's `propertyId`, `searchId` and `currency`. | The property route is lazy-loaded; the subscription must exist before the hall emits (R05.9.1). `src/app/` is the composition root and may import features. |
| Every hand-over with 04 goes through `src/lib/handoff/` only: `decodeSearch`, `HotelNavState` and `readHotelNavState`, `hotelHref`, `resultsHref`, `onDoorOpened`, `doorSideOf`. | Coordinator decision 2026-11-20. No `sid` or `st` query parameter; the `searchId` never appears in a URL. |
| Offers are never cached. The preload map holds only an in-flight promise, consumed once and dropped after 10 s if unclaimed. | Plan decision "offers are never cached"; R05.1.1 "one offers request per page load". |
| The property-limited search is one function, `runPropertySearch`, with a strategy chosen in one place. | Partner-proxy R5.16 rejects `property_id` (OQ1). The page does not care which strategy runs. |
| Disclosure for the closet is the `Button` wrapper with `aria-expanded` and `aria-controls`. | No Collapsible wrapper exists in `src/components/`, and the disclosure pattern needs only a button. The mockup does the same. |

## Reconciliation and assumptions

- **Search context (decided by the coordinator 2026-11-20).** The hall navigates to `/hotel/:id?<exact /results query>`, built by 04's `hotelHref(propertyId, state)`: `loc`, `lt`, `ln`, `in`, `out`, `rooms` always and `sort`, `stars`, `pmax`, `name`, `cur` when set (R04.4.2, R04.4.3). The navigation state is `HotelNavState { v: 1, searchId, searchStartedAt, hotelName, doorIndex }`, read with `readHotelNavState(location.state)`; it survives a reload of the same tab and is absent in a new tab, on a shared link or a direct load. `search-context.ts` reads only through `src/lib/handoff/`: the search keys with `decodeSearch`, `searchId` and start time with `readHotelNavState`. There is no `sid` or `st` query parameter and the `searchId` never appears in a URL. A valid `HotelNavState` means "reached from the hall". Without it the page has no `searchId` and falls back to its own Check rates form search (R05.8), prefilled from the decoded query (`decodeSearch(...).partial` when the query is incomplete, as on 06's links back). "Search again" with a navigation state replaces it (`navigate(location, { replace: true, state: { ...nav, searchId, searchStartedAt } })`); a search the page ran itself without a navigation state keeps its `searchId` and start time in page memory only, and the query is replaced with `hotelHref(propertyId, state)`, so a reload opens on Check rates prefilled. `SEARCH_LIFETIME_MS` comes from `shared/search-lifetime.ts`. `DoorOpened` carries `currency`, so the rooms preload runs in the search currency.
- **Property-limited search (OQ1, owner decision).** Partner-proxy R5.16 rejects `property_id` by owner rule, and the front-desk-search spec has no `property_id` path. `runPropertySearch(input)` keeps two strategies behind `SEARCH_STRATEGY`:
  - `property-id` (switched off; usable only if the owner re-admits `property_id` in `LocationTypeSchema` and partner-proxy R5.16): one search with `location: { id: propertyId, type: "property_id" }`.
  - `destination` (the stopgap and the default, works with the current Worker): when the context has a location, re-run the same destination search with `filter.name` set to the hotel name; without a location (R05.8), look up `GET /api/places?q=<hotel name>` and use the first place whose name equals the hotel name (case and accents ignored). In both cases poll `POST /api/search` (or use the front-desk-search stream client) until a result has `id === propertyId` (resolve `{ searchId, startedAt }`) or the search completes without it (resolve `not_found`). If no place matches, resolve `unsearchable` and the page shows R05.8.4.
- **Search lifetime.** `SEARCH_LIFETIME_MS` is imported from the module the front-desk-search spec adds to `shared/`. This spec does not define it.
- **Fees and payments.** `fees.mandatory` and `fees.optional` are plain-text lines. `onsitePayments.types` are payment methods, so they become one line "Payable at the hotel in USD by: Credit card, Cash", never amounts (R05.4.5).
- **Money.** Amounts are integer minor units (`MoneySchema`). The Worker's exponent table is in `worker/partner/normalize.ts`, which `src/` cannot import. `shared/money.ts` takes the exponent from `Intl.NumberFormat(...).resolvedOptions().maximumFractionDigits`. A test compares the two for every supported currency plus JPY, KWD and ISK.
- **Brief data shapes.** `blockedReason` gains `no_free_window` (refundable, terms present, no free window), because none of the brief's four reasons is true for that offer.

## Deviations from the mockup

The mockup is approved for look and layout, and the owner's instruction is that the front end matches it. Everything in its look is built as drawn: the brass room plates with their nails and alternating tilt, the panel grid (photographs left, keys right, foot under the keys), keys beside raked totals, the gashes, the selected terms panel and the double-ruled foot. Only the parts below contradict a requirement or a steering rule (invented data, drawing over a photograph, failing contrast). Where the reason is contrast, the fix is a token choice that keeps the same element and layout, not a removal:

| In the mockup | Built instead | Why |
|---|---|---|
| The first refundable rate is pre-selected when a room opens (`ti = def`). | No key is selected until the guest selects one. | R05.3.12. |
| Room plates carry invented room numbers ("R/C", "101", "102"). | Plates carry the room group name, occupancy and "from" total only. | R05.3.9, R05.3.11: no number the data lacks. |
| "Lights on" and "Full size" chips float over the photograph. | "Full size" sits in the caption row under the photo; no per-photo "Lights on" chip (the dial and the full-size dialog cover it). | "Nothing is drawn into or over a photograph" (R05.2.8). |
| Unselected plates are darkened with `filter: brightness(.74)`. | Same plates, same nails and tilt, on `--nd-brass-plate` with `--nd-ink` text; the selected plate stands straight, raised, with a `--nd-brass-bright` indicator bar. | Contrast fixed by token choice: `--nd-ink` on darkened brass drops below 4.5:1; state must not be colour alone. |
| The selected total in the reserve bar is red (`#ff6a58`). | Same place, size and display font, typeset in `--nd-bone`. | Contrast and token rule: `--nd-blood-wet` is for marks only; no red text token exists. |
| The handprint slaps in with a scale from 1.7. | The handprint fades in over `--nd-dur-2`, opacity only, and is absent at Lights On. | Scenery never jumps at the guest. |
| Fob text "Taken back until 12 Dec" and "Raked out", and the note "It raked this one out again." | Fob says "Free to cancel until <deadline>" or "Non-refundable"; the note is the plain demo-period line. | R05.3.14; terms are never themed (`copy-voice.md`). |
| "Key in hand" and "Put the key back" after pressing Take this key. | Navigate to `/ledger/:stayId`. | R05.6.3. The mockup had no ledger. |
| Stand-in photos, "Lisbon city tax" and example hotels. | Real data only. | Illustrations in the mockup. |
| Fonts from Google Fonts, "Rubik Scribble" numerals. | Self-hosted Bodoni Moda, Newsreader, IBM Plex Mono; totals drawn by `RakedText`. | Steering typography rules. |

## Architecture

```mermaid
flowchart TB
  subgraph app["src/app (composition root)"]
    PRE["door-preload.ts<br/>onDoorOpened -> preloadProperty"]
    RT["routes.tsx /hotel/:id (lazy)"]
  end
  subgraph prop["src/features/property"]
    IDX["index.tsx PropertyPage"]
    CTX["search-context.ts"]
    DATA["use-property-data.ts<br/>use-offers.ts<br/>preload.ts"]
    STATE["page-state.ts (reducer)"]
    LOGIC["offer-view.ts<br/>room-groups.ts<br/>offer-expiry.ts<br/>partner-time.ts"]
    PS["property-search.ts runPropertySearch"]
    UI["property-header, room-tabs, room-rates,<br/>rate-option, reserve-bar, house-panel,<br/>photo-viewer, photo-gashes, photo-dialog,<br/>door-scenery, walk-in, check-rates-form"]
  end
  subgraph comp["src/components"]
    CB["closet-breakdown.tsx"]
    CC["curse-clause.tsx"]
    W["tabs, listbox, carousel, dialog,<br/>button, raked-text, costume-heading"]
  end
  subgraph sh["shared"]
    MONEY["money.ts"]
    PB["price-breakdown.ts"]
    TL["cancellation-timeline.ts"]
    SCH["schemas/*, SEARCH_LIFETIME_MS"]
  end
  API["src/lib/api/property.ts<br/>(search client from front-desk-search)"]
  STAYS["src/lib/api/stays.ts createStay (brief 06)"]
  PRE --> DATA
  RT --> IDX
  IDX --> CTX & DATA & STATE & UI & PS
  UI --> W & CB & CC
  DATA --> API
  PS --> API
  LOGIC --> MONEY & PB & TL
  CB --> PB
  CC --> TL
  IDX -->|Create_Stay_Port| STAYS
```

### Page flow

```mermaid
sequenceDiagram
  participant G as Guest
  participant H as Hall (brief 04)
  participant P as door-preload (src/app)
  participant S as PropertyPage
  participant W as Worker /api
  G->>H: open a door
  H->>P: DoorOpened {propertyId, searchId, hotelName, doorIndex, currency}
  par
    P->>W: GET /api/properties/:id
  and
    P->>W: GET /api/properties/:id/images?page=1
  and
    P->>W: GET /api/search/:searchId/rooms?propertyId=&currency=
  end
  H->>S: navigate /hotel/:id?<results query>, state HotelNavState
  S-->>G: WalkIn (turn, swing, push) over the page, max 1.6 s
  S->>P: claim preloaded promises (or fetch now)
  W-->>S: content, photos, offers (each renders on arrival)
  S-->>G: focus h1, first room plate with a bookable key
  G->>S: select a key
  S-->>G: key-jingle, mark chosen, curse clause, closet, total
  G->>S: Take this key
  S->>W: createStay (POST /api/stays, brief 06)
  alt 201
    S-->>G: navigate /ledger/:stayId
  else 409 offer_unavailable
    S-->>G: "That key has just been taken", reload offers
  else 410 search_expired
    S-->>G: "The night has moved on", Search again
  else 429 too_many_stays
    S-->>G: "The desk can only hold three rooms for you", time from retryAfter
  end
```

### Offers state

```mermaid
stateDiagram-v2
  [*] --> no_context: no valid Search_Context
  [*] --> loading: valid Search_Context
  no_context --> searching: Check rates submitted
  loading --> ready: 200, offers > 0
  loading --> empty: 200, offers = 0
  loading --> expired: 410, or lifetime passed
  loading --> failed: 5xx, timeout, contract, internal
  loading --> limited: 429
  ready --> expired: lifetime timer, or 410 on reserve
  ready --> loading: offer_unavailable on reserve (one reload)
  failed --> loading: Try again
  limited --> loading: countdown elapsed, Try again
  expired --> searching: Search again
  empty --> searching: Change dates submitted
  searching --> loading: property found, new searchId and start time
  searching --> empty: completed without the property
  searching --> unsearchable: no strategy can search it
```

## Files

Every file, its lane (tasks.md "Parallel work lanes") and its job. Tests are colocated (`x.ts` and `x.test.ts`).

| File | Lane | Job |
|---|---|---|
| `shared/money.ts`, `worker/partner/money-agreement.test.ts` | 0 | `minorDigits`, `formatMoney`, `majorWholeDigits`, `minorPart`, `addMoney`, `subtractMoney`; agreement with the Worker's exponents |
| `shared/offer-terms.ts` | 0 | Types only: `PriceBreakdown`, `TimelineStep` |
| `src/features/property/types.ts` | 0 | All feature data shapes (`OfferView`, `BlockedReason`, `RoomGroup`, `SearchContext`, `NavState`, `Photo`), ports (`CreateStay`, `SearchPort`, `PropertyApi`, `Clock`, `DeriveOffers`, `RunPropertySearch`) and component prop interfaces below |
| `src/features/property/copy.ts` | 0 | Every guest-facing string of this page, plain and costume |
| `src/lib/api/property.ts` | 0 | `getProperty`, `getPropertyImages`, `getRooms` (typed, schema-checked) |
| `shared/price-breakdown.ts` | A | `breakDown`, `dueAtHotelLines`, `perNightAverage` |
| `shared/cancellation-timeline.ts` | A | `freeWindowEnd`, `toTimeline` |
| `shared/partner-time.ts` | A | `parsePartnerTime`, `formatPartnerTime`, `partnerInstant`, `UNZONED_LABEL` |
| `src/features/property/offer-view.ts` | A | `blockedReasonOf`, `toOfferView`, `offerLabel`, `bedSummary`, `boardOf` |
| `src/features/property/room-groups.ts` | A | `groupKeyOf`, `groupOffers`, `initialTab`, `revealBatches`, `RAKED_PER_GROUP`, `KEY_BUDGET` |
| `src/features/property/offer-expiry.ts` | A | `isExpired`, `msUntilExpiry` |
| `src/features/property/search-context.ts` | A | `readSearchContext`, `contextHref`, `nightsOf` over `src/lib/handoff/` |
| `src/components/closet-breakdown.tsx` | B | `ClosetBreakdown` |
| `src/components/curse-clause.tsx` | B | `CurseClause` |
| `src/components/offer-terms.css` | B | Styles for both |
| `src/features/property/room-tabs.tsx` | B | Tabs root, plate row, "Show more rooms" |
| `src/features/property/room-rates.tsx` | B | One group's Listbox, overflow, selected terms |
| `src/features/property/rate-option.tsx` | B | One key; the Lights On branch for totals |
| `src/features/property/door-scenery.tsx` | B | Handprint beside the chosen key; the scenery branch |
| `src/features/property/reserve-bar.tsx` | B | Total, plain line, average, "Take this key" |
| `src/features/property/rates.css`, `room-plates.css` | B | Keys, plates, reserve bar |
| `src/features/property/property-header.tsx` | C | Top strip: back Button, `h1`, facts line |
| `src/features/property/house-panel.tsx` | C | Descriptions, amenities, policies, due at hotel |
| `src/features/property/description-sections.tsx` | C | Ordered headed sections |
| `src/features/property/photo-viewer.tsx` | C | Carousel, caption row, thumbnails; the frame branch |
| `src/features/property/photo-mosaic.tsx`, `mosaic-layout.ts`, `house-gallery.tsx` | C | (amended 2026-11-22, image mosaic) The House_Tab's mosaic of tiles, its pure slot assignment, and the gallery that puts the mosaic first with the Photo_Viewer behind a disclosure |
| `src/features/property/photo-gashes.tsx`, `gash-geometry.ts` | C | Clip paths and raw edge |
| `src/features/property/photo-dialog.tsx` | C | Full size dialog |
| `src/features/property/walk-in.tsx`, `walk-timing.ts` | C | Walk-in and walk-out |
| `src/features/property/check-rates-form.tsx` | C | R05.8 form |
| `src/features/property/house.css`, `photos.css`, `walk.css` | C | Styles |
| `src/features/property/use-property-data.ts` | D | Content and image pages |
| `src/features/property/use-offers.ts` | D | Offers, expiry timer, reload |
| `src/features/property/preload.ts` | D | `preloadProperty`, `claimPreloaded` |
| `src/features/property/page-state.ts` | D | Reducer for tab, selection, closet, reveals, photo indexes, notices |
| `src/features/property/property-search.ts` | D | `runPropertySearch` and its strategies |
| `src/features/property/reserve.ts` | D | `reserve(selected, ctx, port)` and outcome mapping |
| `src/features/property/index.tsx` | Close | `PropertyPage`: assembly |
| `src/features/property/door.css` | Close | Page grid, ground, panels, breakpoints |
| `src/app/door-preload.ts`, one import in `src/main.tsx` | Close | Start requests on `DoorOpened` |
| `e2e/property.spec.ts` | Close | Flow, unhappy paths, axe, levels, keyboard |

## The room door scene (from the mockup)

This section is the mockup's `section.h-room.c-k.k-r` translated into this app's DOM, CSS and tokens. Raw values in the mockup map to the tokens on the right; nothing below introduces a raw value.

### DOM structure

```html
<article data-slot="room-door" data-walk="idle|in|out">        <!-- .h-room; ground on the article -->
  <header data-slot="door-top">                                 <!-- .r-top -->
    <Button data-part="back" aria-label="Back to the hall, back to results">Back to the hall</Button>  <!-- name amended 2026-11-21 (WCAG 2.5.3) -->
    <div>
      <h1 tabindex="-1">Hotel name</h1>                         <!-- .r-name -->
      <p data-part="facts">4 stars. 12 Harbour Street. Rated 8.6 by 1,204 guests. Check-in from 15:00. Check-out by 11:00.</p>
    </div>
  </header>
  <div data-slot="door-notices" aria-live="polite">...</div>   <!-- expiry, taken, content failed -->
  <Tabs aria-label="The house and its rooms">                   <!-- .d-wall -->
    <div data-slot="room-plates">                               <!-- .d-tabs -->
      <TabsList>
        <TabsTab value="house"><span data-part="plate-name">The house</span><span data-part="plate-from">Photographs and details</span></TabsTab>
        <TabsTab value="<group key>"><span data-part="plate-name">Garden Twin</span><span data-part="plate-occ">sleeps 2</span><span data-part="plate-from">from USD 412</span></TabsTab>
        <TabsIndicator />
      </TabsList>
      <Button>Show more rooms</Button>                          <!-- only while groups are hidden -->
    </div>
    <TabsPanel value="<group key>" data-slot="door-panel">     <!-- .d-panel -->
      <section data-area="view" aria-label="Photographs">       <!-- .d-view, absent when the group has no images -->
        <div data-slot="photo-viewer" data-frame="gashes|plain"> ... see Photo viewer ... </div>
      </section>
      <section data-area="offers">                              <!-- .d-offers -->
        <CostumeHeading costume="Raked into the door" plain="Rates, lowest total first" level={2} />
        <Listbox aria-label="Rates for Garden Twin" activation="manual" value={selectedOrNull}>
          <ListboxItem value="<offer id>" disabled={!selectable} data-part="key"> ... see Key ... </ListboxItem>  <!-- named by its hidden label, amended 2026-11-21 -->
        </Listbox>
        <Button>Show more rates</Button>
        <section data-slot="offer-terms">                       <!-- .d-sel, only for the selected offer in this group -->
          <CurseClause steps={...} />
          <ClosetBreakdown breakdown={...} open={...} onOpenChange={...} />
        </section>
      </section>
      <div data-area="foot"><ReserveBar ... /></div>            <!-- .d-foot -->
    </TabsPanel>
  </Tabs>
  <DoorScenery />                                               <!-- aria-hidden, absent at Lights On -->
  <WalkIn />                                                    <!-- aria-hidden overlay, only while walking -->
</article>
```

Key (one `ListboxItem`, the mockup's `.d-rate` in `.k-r`):

```html
<ListboxItem data-part="key" data-drawn="true|false">        <!-- amended 2026-11-21: data-part, no aria-label -->
  <span class="sr-only" data-part="label">Garden Twin, breakfast included, 2 single beds, free cancellation until 12 Dec 2026, 18:00 UTC, USD 412 total</span>
  <span data-part="total">                                     <!-- grid-area num -->
    <span data-part="currency">USD</span>                      <!-- <i>EUR</i>, small caps above -->
    <RakedText text="412" height={mark-3 or mark-2} chosen={selected} struck={!selectable} />
    <span data-part="minor">.37</span>                         <!-- typeset, only when non-zero -->
    <span class="sr-only">USD 412</span>                    <!-- the real text total, R05.3.13 -->
    <span data-part="state">total | in your hand</span>        <!-- <small> -->
  </span>
  <b data-part="name">Breakfast included</b>                   <!-- grid-area name; board basis, else room name -->
  <svg data-part="key-icon" aria-hidden="true">...</svg>       <!-- grid-area key; one brass key -->
  <span data-part="terms">                                     <!-- grid-area rt -->
    <span data-part="fob" data-ok="true|false">Free to cancel until 12 Dec 2026, 18:00 UTC | Non-refundable</span>
    <span data-part="beds">2 single beds</span>
    <em data-part="reason">Night Desk only books free-cancellation rates during the demo period</em>
  </span>
</ListboxItem>
```

At Lights On `RateOption` renders the formatted total in one typeset `<span data-part="total-type">` in place of currency, drawing and minor part (the one branch for totals).

### CSS approach

- Style only through `data-slot`, `data-part`, `data-area` and SDK state attributes (`data-selected`, `data-disabled`, `data-highlighted`, `aria-selected`). No generated class names.
- One stylesheet per area: `door.css` (page grid and ground), `room-plates.css`, `rates.css`, `photos.css`, `house.css`, `walk.css`, and `src/components/offer-terms.css`. Only `raked-text.css` may name `--nd-blood-wet` (token lint), so the chosen colour of a total comes from `RakedText` alone.
- Rules and borders use `var(--nd-focus-width)` as the width, as the existing wrappers do (`popups.css`, `surfaces.css`).
- Focus is the global ring (`--nd-ecto` outline plus `--nd-shadow-focus`). A part that sets its own `box-shadow` lists the halo first.

### Token mapping

| Mockup element and raw value | Tokens |
|---|---|
| Door ground `.r-set`: radial lamp `rgba(255,180,100,.16)`, vignette, grain, `linear-gradient(#2e1a10,#180c06)` | `background: radial-gradient(ellipse 60% 50% at 28% 46%, color-mix(in srgb, var(--nd-lamp) 16%, transparent), transparent 70%), var(--nd-wood-grain)` |
| Top strip `.r-top`: `#0b0605`, rule `#6a5020` | `--nd-ground-sunken`, `border-block-end: var(--nd-focus-width) solid var(--nd-brass-dim)`, padding `--nd-space-3` `--nd-space-4` |
| Hotel name `.r-name`: Bodoni 700, 24 to 32 px | `--nd-font-display`, `--nd-weight-bold`, `--nd-text-5` (narrow) to `--nd-text-6` (wide), `--nd-leading-tight` |
| Facts `.r-sub`: 15 px, opacity .82 | `--nd-font-ui`, `--nd-text-1`, `--nd-bone-dim` (no opacity on text) |
| Room plates `.d-tab`: brass gradient, nail heads `#1a100a` at the top corners, `rotate(-1.6deg)` and `1.2deg` alternating, shadow `0 5px 9px` | `background: radial-gradient(circle at var(--nd-space-2) var(--nd-space-2), var(--nd-nail) 0 var(--nd-radius-1), transparent var(--nd-space-1)), radial-gradient(circle at calc(100% - var(--nd-space-2)) var(--nd-space-2), var(--nd-nail) 0 var(--nd-radius-1), transparent var(--nd-space-1)), var(--nd-brass-plate)`; `color: var(--nd-ink)`; `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-2)`; tilt `rotate(-1.6deg)` odd, `rotate(1.2deg)` even (angles are geometry, like the 11 degree lean of a mark) |
| Selected plate (mockup: `filter: none` vs `brightness(.74)`) | No filter. `[data-selected]`: `rotate(0)`, `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-3)`; `TabsIndicator` bar `var(--nd-brass-bright)`, height `var(--nd-space-1)` |
| Plate text `.d-nm` 17 px Bodoni 700, `.d-fr` 14 px | name `--nd-font-display` `--nd-weight-bold` `--nd-text-2`; from line `--nd-font-ui` `--nd-text-1` |
| Plate row `.d-tabs`: grid columns equal, gap 12 px, min-height 66 px | `display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: var(--nd-space-3)`; plate `min-height: var(--nd-target-min)` plus padding `--nd-space-2`. Narrow: horizontal scroll with `scroll-snap-type: x mandatory`, gap `--nd-space-2` |
| Panel `.d-panel`: columns `1.1fr / 1fr`, areas `"view offers" "view foot"`, gap 12 px 28 px, padding 18 px 20 px | `grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); grid-template-areas: "view offers" "view foot"; gap: var(--nd-space-3) var(--nd-space-6); padding: var(--nd-space-5)` |
| Rates heading `.d-h`: Bodoni 700, 15 px, tracking .16em, caps, `#d4b160`; small `#cdbf9f` | `CostumeHeading`: costume `--nd-font-display` `--nd-text-1` `--nd-tracking-caps` uppercase `--nd-brass-bright`; plain `--nd-font-ui` `--nd-text-1` `--nd-bone-dim` |
| Key `.d-rate`: grid `auto 1fr 18px`, areas `"num name key" "num rt rt"`, gap 2 px 14 px, padding 4 px 4 px 10 px, rates gap 2 px | `grid-template-columns: auto minmax(0, 1fr) var(--nd-space-4); grid-template-areas: "num name key" "num rt rt"; gap: var(--nd-space-1) var(--nd-space-4); padding: var(--nd-space-1) var(--nd-space-1) var(--nd-space-3)`; list gap `--nd-space-1`; `min-height: var(--nd-target-min)` |
| Raked total: 84 to 112 px, `skewX(-11deg)`, `#e6c98f`, shadow `#050201` | `RakedText` height from `mark["--nd-mark-3"]` (80) at 768 px and up, `mark["--nd-mark-2"]` (56) below; lean, `--nd-raw`, `--nd-gouge` are inside `RakedText` |
| Currency `<i>`: Bodoni 700 14 px tracking .24em `#cdbf9f` | `--nd-font-display` `--nd-weight-bold` `--nd-text-1` `--nd-tracking-caps` `--nd-bone-dim` |
| `<small>` "total" / "your hand is on it" 14 px | `--nd-font-ui` `--nd-text-1` `--nd-bone-dim`; text "total" / "in your hand" |
| Rate name `b` Bodoni 700 17 px | `--nd-font-display` `--nd-weight-bold` `--nd-text-2` |
| Key icon 18 x 40, stroke `#8a6a2c` | inline SVG, `stroke: currentColor`, `color: var(--nd-brass)`; selected `var(--nd-brass-bright)`; size `var(--nd-space-4)` by `var(--nd-mark-1)` |
| Fob `.d-fob.ok` `#8a6a2c` on `#fff7e6`; `.d-fob.no` `#5e070b` | ok: `background: var(--nd-brass-plate); color: var(--nd-ink)`; not ok: `background: var(--nd-ground-sunken); box-shadow: var(--nd-shadow-keyline); color: var(--nd-bone-dim)`; `border-radius: var(--nd-radius-pill)`; padding `--nd-space-1` `--nd-space-2`; `--nd-font-display` `--nd-text-1` `--nd-tracking-label` (as built: fob text is not uppercase, and below 1024 px it drops the letter spacing) |
| Disabled key `#b8ab8c`, struck number `#7d6947`, struck overlay SVG | text `--nd-bone-dim`; the drawing uses `RakedText struck` (raked through corner to corner, `--nd-opacity-struck`) |
| Selected number `#cf1420`, drip `k-run`, handprint `#7d0b10` at .6 | `RakedText chosen` (`--nd-blood-wet`, runnels at Witching Hour with full motion); handprint: `DoorScenery` SVG `fill: var(--nd-blood-dry)`, behind the key (`z-index: var(--nd-z-below)` inside an isolated key), opacity transition `--nd-dur-2` |
| Selected terms `.d-sel`: `rgba(8,4,3,.74)`, left rule `#7d0b10` | `background: var(--nd-veil); border-inline-start: var(--nd-focus-width) solid var(--nd-blood)`; padding `--nd-space-3` |
| Timeline `.d-steps`: left rail 2 px `currentColor`, dots 10 px with `#0b0605` fill, fee step `#ff6a58` | `ol` with `border-inline-start: var(--nd-focus-width) solid var(--nd-brass-dim)`; `li::before` dot `var(--nd-space-3)` square, `border-radius: var(--nd-radius-pill)`, `background: var(--nd-ground-sunken)`; free step dot `var(--nd-brass-bright)`; fee step dot `var(--nd-ember)`, text `--nd-bone` `--nd-weight-semibold` |
| Closet button `.d-clo`: underlined, 44 px | `Button variant="plain"`, underline offset `--nd-space-1`, `min-height: var(--nd-target-min)`; subtitle `--nd-text-1` `--nd-bone-dim` |
| Bill `.d-bill`: dotted row rules, tabular numbers | `dl` rows `display: flex; justify-content: space-between`, `border-block-end: var(--nd-focus-width) dotted var(--nd-line)`, `font-variant-numeric: tabular-nums lining-nums` |
| Foot `.d-foot`: 3 px double rule, total 30 to 36 px Bodoni | `border-block-start: var(--nd-space-1) double var(--nd-brass-dim)`; total `--nd-font-display` `--nd-weight-bold` `--nd-text-7` `--nd-bone`; plain line `--nd-text-1` `--nd-bone-dim` |
| Book button `.d-book` `#7d0b10` 48 px | `Button variant="primary"` (already `--nd-blood`); `min-height: var(--nd-target-min)` |
| Photo raw edge `.d-ph::before`: raw wood gradient clipped by `#nd-gash2` | `background: var(--nd-raw-edge)` on a sibling behind the viewport, `clip-path: url(#<edge id>)` |
| Photo `.d-img`: `clip-path: url(#nd-gash)`, `filter: sepia(.42) saturate(.75) brightness(.8) contrast(1.08)` | `filter: var(--nd-photo-grade)` (already `none` at Lights On); clip on the Carousel viewport |
| Arrival `.d-img.is-new`: `opacity 0, translateY(-8%)` .45 s | slide `[data-active]` img: `opacity` and `translate: 0 calc(var(--nd-space-3) * -1 * var(--nd-motion-travel))` over `--nd-dur-3` `--nd-ease-out` |
| Thumbnails `.k-r .d-tr button`: 34 x 60 ellipse, `rotate(14deg)`, ring `0 0 0 3px #caa46a, 0 0 0 5px #120a06`, opacity .6 / 1 | `width: var(--nd-space-6); height: var(--nd-space-7); border-radius: var(--nd-radius-pill); rotate: 14deg; box-shadow: var(--nd-shadow-ring)`; unpressed `opacity: var(--nd-opacity-struck)`, pressed full opacity plus `outline: var(--nd-focus-width) solid var(--nd-brass-bright)` (state not by opacity alone). As built: a 32 by 64 nick inside a 44 px button (mockup 34 by 60) |
| Arrows `.d-ar` 44 x 44, 1 px border, radius 2 px | `CarouselPrevious`, `CarouselNext`: `min-width` and `min-height: var(--nd-target-min)`, `box-shadow: var(--nd-shadow-keyline)`, `border-radius: var(--nd-radius-1)` |
| Caption `.d-cap b`: Bodoni 500 14 px tracking .14em caps | `--nd-font-display` `--nd-weight-medium` `--nd-text-1` `--nd-tracking-caps` uppercase; caption `--nd-font-ui` `--nd-text-1` |
| Full size box `.d-box`: `rgba(3,1,1,.96)`, image `object-fit: contain` | `Dialog` wrapper backdrop (`--nd-scrim`); content image `object-fit: contain`, max size of the viewport minus `--nd-space-7`; no filter |
| Narrow sticky foot: `var(--pit)` background, shadow up | `position: sticky; bottom: 0; z-index: var(--nd-z-bar); background: var(--nd-ground-sunken); box-shadow: var(--nd-shadow-up)` |
| House notice `.d-notice`: parchment `#e6d9bc`, ink, shadow | `background: var(--nd-parchment); color: var(--nd-ink); box-shadow: var(--nd-shadow-3)`; padding `--nd-space-4` |
| Walk timings: hall turn `transform 1s`, push `.6s` (`later(1000)` then `later(520)`), room `scale(.7)` to `none` with opacity `.45s` and transform `.7s` | turn `var(--nd-dur-walk)` `var(--nd-ease-walk)`; push `calc(var(--nd-dur-walk) * 0.6)` `var(--nd-ease-swing)`; page scale from `calc(1 - 0.3 * var(--nd-motion-travel))` to 1 with opacity. As built: the overlay uses viewport-unit geometry and a raw `perspective` value (possible token gap, see "Open for owner") |

### Layout

- **Wide (768 px and up):** top strip; plate row across the top; panel grid as in the token table. The offers column is `position: sticky; top: 0` with `max-height: 100dvh` and its own scroll (`overflow-y: auto`), and the reserve bar sits in the `foot` area below it with `position: sticky; bottom: 0`, so the total and button stay visible while the rates scroll (R05.6.6). As built (amended 2026-11-21): the photographs column sticks and the page itself scrolls; the offers column has no scroll of its own, and the `foot` grid item itself is `position: sticky; bottom: 0`, so the reserve bar stays at the foot while the rates scroll past. R05.6.6 is still met.
- **Narrow (below 768 px):** one column, areas `"offers" "view" "foot"` for room panels, so the rates come before the photographs. The reserve bar is `position: sticky; bottom: 0` at the foot of the viewport. A sticky element keeps its own place in the flow, so it never covers the last content of the page and needs no padding trick (R05.6.6). The plate row scrolls sideways. As built (amended 2026-11-21): `door.css` adds scroll padding for the reserve bar so focused content is not hidden under it; on phones "Back to the hall" sits beside the hotel name; below 1024 px the fobs drop their letter spacing.
- **House panel (amended 2026-11-22, hotel overview: see "Hotel overview" below; what follows is the earlier layout):** areas `"view offers"` wide (photos left, house notice right), `"offers" "view"` narrow; its foot shows "Rooms from <lowest Selectable total>" when offers exist, else nothing. (amended 2026-11-22, image mosaic): from 768 px the house panel's columns are `1.7fr 1fr`, so the photographs have the wider column. The house notice is the Details_Box: `max-block-size: calc(var(--nd-space-8) * 4)` (256 px), `overflow-y: auto`, `role="region"`, `aria-label="Hotel details"`, `tabindex="0"` (so a keyboard guest can scroll it, as axe `scrollable-region-focusable` asks), with its own focus ring. It was as tall as its text (573 px for the fixture hotel at 1100 px, over 2000 px for a long description), so the photographs and the keys sat far below the fold.
- **Container widths** are read from the viewport, not from a container query, so the 768 px breakpoint matches front-desk-search. The breakpoint is the one media query `@media (width < 48rem)` (rem, not px), repeated in the four stylesheets that need it.

### Photo viewer

```html
<div data-slot="photo-viewer" data-frame="gashes">
  <div data-slot="photo-frame">                       <!-- .d-ph; position relative; aspect-ratio 4 / 3 reserved -->
    <span data-part="edge" aria-hidden="true" />       <!-- raw wood, behind, clipped wider -->
    <Carousel aria-label="Photos of <hotel>" page={page} onPageChange={...}>
      <CarouselViewport data-part="gashes">            <!-- clip-path: url(#gash) when data-frame=gashes -->
        <CarouselContent>
          <CarouselItem><button data-part="photo" aria-label="Full size, <alt>"><img src=md alt=caption loading=lazy|eager /></button></CarouselItem>
        </CarouselContent>
      </CarouselViewport>
      <div data-part="caption-row">                    <!-- .d-th: 44px | 1fr | 44px -->
        <CarouselPrevious aria-label="Previous photograph" />
        <p data-part="caption"><b>Photograph 2 of 5</b> <span>The breakfast room</span></p>
        <CarouselNext aria-label="Next photograph" />
      </div>
    </Carousel>
  </div>
  <Button data-part="full-size">Full size</Button>
  <div data-part="thumbs" role="group" aria-label="Photographs">   <!-- .d-tr -->
    <button aria-pressed="true" aria-label="Photograph 1, The house from the street"><img alt="" src=sm /></button>
  </div>
  <svg width="0" height="0" aria-hidden="true"><defs><clipPath id={gashId} clipPathUnits="objectBoundingBox">4 paths</clipPath><clipPath id={edgeId}>4 wider paths</clipPath></defs></svg>
</div>
```

- `PhotoGashes` renders only the `<svg><defs>` with ids from `useId()` (escaped for `url()`), and the edge span. It holds no state (brief). The clip paths are the mockup's `#nd-gash` and `#nd-gash2` paths, stored in `gash-geometry.ts` as path data (shape data, like stroke geometry in `raked-strokes.ts`, not a token category).
- The clip sits on `CarouselViewport`, so the slides scroll behind four fixed gashes: the door does not move, the room passes behind it. The viewport's own focus ring would be clipped, so the ring is drawn on `[data-slot="photo-frame"]:has([data-slot="carousel-viewport"]:focus-visible)`.
- The thumbnails are plain buttons with `aria-pressed` (the Carousel docs' own thumbnail pattern), so no second Carousel is needed for a short strip; the strip scrolls with `overflow-x: auto`. The brief's open question on the current slide is closed: `page` and `onPageChange` exist.
- Image failure: `onError` adds the image id to a `failed` set held by `use-property-data`; failed images are filtered out of the list, so numbering stays contiguous (R05.2.6). A gallery with zero images renders a neutral placeholder (`--nd-ground-sunken` box with the reserved aspect ratio, `alt=""`).
- Paging: `onPageChange(page)` checks `loaded - page <= 3 && hasMore && !loadingNext` and requests the next page (R05.2.3).
- At Lights On `data-frame="plain"`: no clip, no edge, plain rectangular thumbnails 64 by 48 (`--nd-space-8` by `--nd-space-7`), `--nd-radius-1`.

### Image mosaic (amended 2026-11-22, image mosaic)

The owner asked for less text and more images on the overview. The House_Tab's first view of the photographs is now a mosaic; the carousel above stays for room panels and as "Browse every photograph" on the house.

```html
<div data-slot="house-gallery">
  <div data-slot="photo-mosaic" data-frame="gashes|plain" data-count="7" role="group" aria-label="Photographs of <hotel>">
    <button data-part="tile" data-area="a" data-hero="true" aria-label="Full size, <alt>"><img src=md alt=caption width=800 height=600 loading=eager fetchpriority=high /></button>
    <button data-part="tile" data-area="b" aria-label="Full size, <alt>"><img src=md alt=caption width=400 height=300 loading=lazy /></button>   <!-- up to g -->
  </div>
  <Button data-part="browse-all" aria-expanded aria-controls>Browse every photograph</Button>   <!-- only with more to browse -->
  <div data-part="viewer" hidden> <PhotoViewer galleryKey="house" /> </div>                       <!-- mounted while open -->
</div>
```

- `mosaic-layout.ts` (pure) turns a count N into `min(N, 7)` slots in gallery order, area names `a` to `g`, `a` the large one (property tests; `hidden` is what the viewer adds). The templates are in `photos.css`, one per `data-count`, and a test checks that each names exactly the areas the module assigns.
- Templates at 768 px and up (columns by rows; the container's `aspect-ratio` reserves its height before any image loads): 1 `a` (1 by 1, 4:3); 2 `a a b` (3 by 1, 2:1); 3 `a a b / a a c` (3 by 2, 2:1); 4 `a a b c / a a d d` (4 by 2, 2:1); 5 `a a b c / a a d e` (4 by 2, 2:1); 6 `a a b / a a c / d e f` (3 by 3, 4:3); 7 `a a b c / a a d e / f f g g` (4 by 3, rows 1, 1 and 1.3, 13:8). The large tile is two columns by two rows from 4 photographs up, and every template has one cell per photograph, so there is no empty frame.
- Below 768 px: two columns, the large tile across (4:3), the rest two to a row (4:3), an odd one out across at 2:1 (`:nth-child(even):last-child`). `grid-area` is `auto` there.
- A tile is a `button` with the photograph filling it from inside (`position: absolute; inset: 0; object-fit: cover`), so the image never sizes the tile. The `width` and `height` attributes are 4:3 hints only. Hover draws a brass outline inside the tile; focus draws the usual ring outside it.
- Witching Hour (`data-frame="gashes"`): the tile's ground is `--nd-raw-edge` with `--nd-shadow-2` under it, the photograph is inset by `--nd-space-1` and clipped at its corners by one of three small polygons (percentages, so raw wood shows at the clipped corners), and the photograph takes `--nd-photo-grade`, deepened by the same rule as the viewer's (`witching-hour.css`). Nothing is drawn into or over the photograph. Lights On: whole rectangles at `--nd-radius-1`, no grade, no edge.
- The grade's transition is `calc(var(--nd-dur-ambient) / 4 * var(--nd-motion-travel))`: zero at Lights On and under reduced motion. The mosaic has no other animation.
- Pressing a tile opens `PhotoDialog` on that photograph (the opener is the tile, so Escape returns focus to it) and sets the house gallery's current photograph, so the viewer behind "Browse every photograph" stands on it. Whether the viewer is open is `PageState.housePhotosOpen`, so a tab or dial change leaves it as the guest had it (R05.10.3).
- Failure and emptiness are the viewer's: `onError` goes to the same failed set, the mosaic closes up, and no photographs means the viewer's placeholder (no mosaic).
- The templates are written as `grid-template-areas`, `-columns` and `-rows` longhands; the `grid-template` shorthand did not take effect in Chrome with this build's CSS.

### Hotel overview (amended 2026-11-22, hotel overview)

Owner review of 2026-11-22: the page idled on the hotel's text and photographs and then, when the offers arrived, jumped to the first room plate; the overview was bland beside the room, the ledger and the payment page; and the mosaic had lost the room door's scratched, peeking-through photographs.

- **Landing and the wait.** The door opens on the House_Tab and stays there (R05.3.12 amended). While the first offers request (or the search by name) runs, the door is already the tabbed door with its house plate only (`RoomTabs` with no groups), and `RoomsWait` (`rooms-wait.tsx`) stands in the rooms' column: the hall's wait (spec ui-redesign R07.4, light under the doors) brought to one door. A shut leaf, lamplight breathing in the gap under it (opacity 0.55 to 1 over 4.5 s, alternate), and with full motion the shadow of two feet crossing behind it every 15 s (transform only). Its status line is aria-hidden: the door's live region announces "Checking the rooms", and the visible copy of that region is kept for assistive technology only while the wait is up. No spec described a themed wait for this page (only "Checking the rooms" in type, R05.3.9), so this one was designed in the hall's visual language. A wait the guest started with Check rates stays on the plain door, whose live region announces how the search ended.
- **Settling without a jump.** The rooms replace the wait in the same grid cell (`[data-area="offers"]`), the photographs and the text are the same elements before and after, the plate row is as tall with the house plate alone as with all plates (four-line minimum height, so a long room name on two lines still fits; every plate one definite width, a quarter of the strip between 128 and 448 px, a third of it and at least 112 px on a phone, whatever the number of plates, so the house plate alone keeps its size; plates past the fourth are reached by scrolling the strip), and the list fades in (`nd-rooms-settle`, `--nd-dur-3` times two, travel-scaled). Nothing scrolls the page.
- **Rooms beside the photographs.** `RoomList` (`room-list.tsx`): Requirement 2, criterion 26 (R05.2.11). "Open this room" and a rate's Button dispatch `tab` (and `select` for a rate), and focus follows to the plate or to the Key in hand.
- **The first four rooms (amended 2026-11-22, owner).** `RoomList` shows `ROOMS_ON_OVERVIEW` (4) rooms and a "More behind this door" Button (`aria-expanded`, `aria-controls` the list; costume words in a span, the plain "View more rooms (<n> more)" in a `small`, so the name is the visible words) that shows the rest in place; open, it reads "Fold the rest away Show fewer rooms". Its open state is the list's own `useState`. Showing the rest focuses the fifth room's `li` (`tabIndex=-1`, never a Tab stop); folding leaves focus on the Button. The page passes `keepShown`, the group of the Key in hand or else the open plate's group; when that room lies past the first four the list starts open, and opens (once per change, applied during render) when such a room is chosen on its plate or in the tabs, so a Key taken there is never folded away. This also keeps a tall list from pushing the Details_Box far down on a wide door.
- **Phone order (amended 2026-11-22, owner).** The house panel's DOM order is photographs, rooms, text, and so is the narrow grid (`overview.css`), so the photographs are on the first screen of a phone. The phone mosaic (`photos.css`) is a six-track grid: the large tile across at 16:9, the rest spanning two tracks (three to a row) at 4:3, and a last row of one (span six, 4:1) or two (span three, 2:1) shared out at the same height; seven photographs take well under half of a 375 x 812 screen.
- **Peek-through photographs.** `peek-geometry.ts` holds the openings in objectBoundingBox units (the door's four gashes from `gash-geometry.ts` for the large photograph; seeded torn holes for the small ones), `PhotoMosaic` puts one `clipPath` per tile in an aria-hidden SVG and clips the `img`, and `photos.css` draws the rim as four 1 px drop shadows plus a soft shade on the wrapper (`--peek-rim`, a raw wood edge). Requirement 2, criterion 25 (R05.2.11).
- **The claw-marked door.** `overview.css` holds the composition and the door's dress: the rooms as brass tags on hooks with their rates on fobs, the Details_Box as a nailed parchment notice, all hung off `[data-scenery="changing"]`; `wall-marks.tsx` draws the aria-hidden claw marks round the rooms, absent at Lights On. Lights On keeps the composition and drops every texture, rotation, mark and opening. Requirement 2, criterion 28 (R05.2.11).
- **One look (amended 2026-11-22, owner pick).** The review build offered three looks (the claw-marked door, the papered wall, the night register) switched with `?look=a|b|c`, kept in `sessionStorage` and set on the door as `data-look`, with links in the gallery and the hall passing the look on. The owner picked the claw-marked door on 2026-11-22; `look.ts`, the other two looks' styles, scenery, openings and waits, the gallery's "Hotel page looks" section and the hall's look memory were removed, and the door's rules were flattened to unconditional ones.

### Walk-in and walk-out

(amended 2026-11-21, UI redesign): the walk-in below is replaced, when a held hall exists, by the hall's camera move (walk to the door, `--hall-yaw` toward its side, `--hall-push`, the leaf swings, lamplight fill; at most 1.6 s, the same `walkPhases` split and `WALK_IN_MAX_MS` cap, the same `shouldWalkIn` mount rule, Back in reverse). The overlay described here stays as the fallback, and the page and `inert` rules below apply to both. The performance contracts (track transform within 100 ms, restore within 300 ms, `[data-slot="walk-in"]` gone within 3 s) are unchanged.

`WalkIn` renders only when all of these hold: the navigation type is `PUSH`, `readHotelNavState(location.state)` returns a valid state, the location key has not walked before (a module-level `Set` of walked keys, so a reload or a back-forward visit is a cut, R05.9.5), and the Motion_Flag is `full` (R05.9.4).

As built (amended 2026-11-21): the page mounts one door per history entry (the door and `WalkIn` are keyed by the entry), except that a search the door runs itself, which replaces the entry, keeps the same door mounted; the key is not the raw `location.key`. `useWalkInGate(location.state)` applies the rule above, and `walkOut(() => navigate(-1))` runs the walk-out.

```html
<div data-slot="walk-in" data-phase="turn|push" data-side="left|right" aria-hidden="true">  <!-- fixed, inset 0, z --nd-z-scene -->
  <div data-part="wall">                       <!-- perspective container -->
    <div data-part="door">                     <!-- wood grain leaf with a brass blade sign -->
      <span data-part="sign">Hotel name</span> <!-- from navigation state -->
      <span data-part="knob" />
    </div>
  </div>
</div>
```

- Phase `turn` (`var(--nd-dur-walk)`, `var(--nd-ease-walk)`): the wall turns from `rotateY(calc(90deg * var(--nd-motion-travel) * s))` to `rotateY(0)`, where `s` is -1 for a door on the left and 1 on the right, from `doorSideOf(doorIndex)` in `src/lib/handoff/door-signal.ts`.
- Phase `push` (`calc(var(--nd-dur-walk) * 0.6)`, `var(--nd-ease-swing)`): the door leaf swings in on its hinge (`rotateY` to about -100 degrees from the hinge edge), the overlay fades to transparent, and the page under it (`[data-walk="in"]`) scales from `calc(1 - 0.3 * var(--nd-motion-travel))` to 1 and from opacity 0 to 1.
- Timing in code uses the Web Animations API with the duration read from the computed `--nd-dur-walk` on `document.documentElement` (`walk-timing.ts`, `readDurationMs`), never from the fright level. A duration of 0 ends the phase at once. A hard cap timer of `WALK_IN_MAX_MS = 1600` ends the walk whatever happens (R05.9.1). On finish: unmount the overlay, remove `inert` from the page, focus the `h1` (R05.9.2).
- The page renders under the overlay from the first frame, and the requests are already running (preload), so nothing waits for data.
- `WalkOut` is the reverse of `push` only (page scales down and fades over `calc(var(--nd-dur-walk) * 0.6)`), then `navigate(-1)`. Browser back is a cut, since a pop cannot be delayed (R05.9.3).
- No full-viewport brightness change is shorter than 0.6 s at full motion. The overlay starts as dark wood over a dark hall, so its appearance is not a brightness jump.

## Components and Interfaces

### Shared pure modules (`shared/`)

```ts
// shared/money.ts
export function minorDigits(currency: string): number;          // Intl resolvedOptions().maximumFractionDigits
export function formatMoney(m: Money, options?: { whole?: boolean }): string; // Intl "en-GB", style currency, currencyDisplay "code", trailingZeroDisplay "stripIfInteger"; e.g. "USD 412", "USD 412.37"; U+00A0 between code and number (as built). (amended 2026-11-22, whole-number prices): `{ whole: true }` (the `WHOLE` constant) rounds to the nearest whole unit, halves away from zero, and never shows a minor part ("USD 412" for 41237, "USD 413" for 41250). Every screen but the payment page uses it; the payment page calls `formatMoney(m)` and keeps exact cents. `roundToWhole(m)` gives the rounded `Money`; `perNightAverageWhole`, `wholeClosetLines` (shared/price-breakdown.ts) keep the sums consistent.
export function majorWholeDigits(m: Money, options?: { whole?: boolean }): string; // "412" for 41237 USD; digits only, no separators; with `{ whole: true }` rounded, "413" for 41250 USD
export function minorPart(m: Money): string | null;             // ".37", or null when zero or the currency has no minor unit
export function addMoney(a: Money, b: Money): Money;            // throws on currency mismatch
export function subtractMoney(a: Money, b: Money): Money;

// shared/offer-terms.ts (lane 0, so that shared modules and src/components share them; as built it also holds
// ClosetBreakdownProps, CurseClauseProps and offerTermsCopy, which src/features/property/copy.ts re-exports)
export interface PriceBreakdown {
  beforeTax: Money | null; tax: Money | null; total: Money;     // beforeTax + tax = total when tax is present
  perNightAverage: Money; nights: number;
  dueAtHotel: string[];                                         // display lines, never summed
  dueAtHotelEmpty: boolean;                                     // true -> "None reported" (content present, nothing listed)
  dueAtHotelUnavailable: boolean;                               // true -> "Hotel fees could not be loaded..." (no content; 06 sets it when StayView.dueAtHotel is null)
}
export interface TimelineStep { kind: "free" | "fee"; from: string | null; to: string | null; fee: Money | null; text: string }

// shared/price-breakdown.ts
export function breakDown(offer: Pick<Offer, "total" | "tax">, property: Pick<PropertyContent, "fees" | "onsitePayments"> | null, nights: number): PriceBreakdown;
export function dueAtHotelLines(property: Pick<PropertyContent, "fees" | "onsitePayments"> | null): string[];
export function perNightAverage(total: Money, nights: number): Money;   // round half up to a whole minor unit

// shared/partner-time.ts
export const UNZONED_LABEL: string;                             // "(time zone not given)" as built; OQ2: verify on the developer portal
export interface PartnerTime { year: number; month: number; day: number; hour: number; minute: number; zone: string | null }
export function parsePartnerTime(raw: string): PartnerTime | null;      // literal fields, no Date conversion
export function formatPartnerTime(raw: string): string;                 // "8 Dec 2026, 18:00 UTC"; raw string when unparseable
export function partnerInstant(raw: string): number | null;             // epoch ms; no offset -> read as UTC+14 (earliest instant)

// shared/cancellation-timeline.ts
export function freeWindowEnd(offer: Pick<Offer, "freeCancellationDeadline" | "cancellations">): string | null;
export function freeWindowStatus(offer: Pick<Offer, "freeCancellationDeadline" | "cancellations">, nowMs: number): FreeWindowStatus;  // as built: none, open, ended or unconfirmed
export function toTimeline(offer: Pick<Offer, "freeCancellationDeadline" | "cancellations" | "total">): TimelineStep[];
```

### Feature pure modules (`src/features/property/`)

```ts
// offer-view.ts
export type BlockedReason = "expired" | "no_terms" | "non_refundable" | "no_free_window" | "deadline_passed";  // order amended 2026-11-21
export interface OfferView { offer: Offer; selectable: boolean; blockedReason: BlockedReason | null; label: string; groupName: string;
  board: string | null; endedDeadline: string | null }   // as built: board resolved in lane A; endedDeadline from endedDeadlineOf, for blockedReasonText
export function endedDeadlineOf(offer: Offer, nowMs: number): string | null;   // as built; null when the window is unconfirmed
export function blockedReasonOf(offer: Offer, nowMs: number, expired: boolean): BlockedReason | null;  // priority in the order of the union
export function toOfferView(offer: Offer, nowMs: number, expired: boolean, boardLabels: Record<string, string>): OfferView;
export function offerLabel(offer: Offer, groupName: string, nowMs: number, boardLabels: Record<string, string>): string;
export function bedSummary(rooms: OfferRoom[]): string | null;          // beds joined with " and ", null when none
export function boardOf(room: OfferRoom, boardLabels: Record<string, string>): string | null;  // boardBasis ?? boardLabels[boardCode] ?? null

// room-groups.ts
export const RAKED_PER_GROUP = 5;
export const KEY_BUDGET = 30;
export interface RoomGroup {
  key: string;                         // groupKeyOf(first offer)
  name: string;                        // room names in idx order joined with " and "
  rooms: OfferRoom[];                  // from the group's first offer, idx order
  occupancy: number | null;            // sum of rooms' occupancy, null if any is null
  images: string[];                    // union of rooms[].images, first room first, no duplicates
  offers: OfferView[];                 // total ascending, stable
  fromTotal: Money | null;             // lowest selectable total
}
export function groupKeyOf(offer: Offer): string;   // propertyRoomId values in idx order joined with "+"; a null id falls back to "n:" + name + "|" + beds
                                                    // as built: escaped, tagged parts with a "g:" prefix, e.g. "g:r:<id>+r:<id>", so a key never equals "house"
export function plateLabel(group: RoomGroup): string;   // as built: the Room_Tab name of R05.3.11 (P05.17)
export function groupOffers(views: OfferView[]): RoomGroup[];
export function initialTab(groups: RoomGroup[]): string;                // first group key with fromTotal !== null, else "house"
export function revealBatches(groups: RoomGroup[]): RoomGroup[][];      // consecutive runs, each with sum(min(5, offers)) <= 30, at least one group

// offer-expiry.ts
export function isExpired(nowMs: number, startedAtMs: number, saw410: boolean, lifetimeMs: number): boolean;
export function msUntilExpiry(nowMs: number, startedAtMs: number, lifetimeMs: number): number;   // >= 0
export function loadStartOf(nowMs: number, startedAtMs: number): number;   // as built: the start time a load uses (future clamped to now); injected into useOffers, applied once per load

// search-context.ts (reads only through src/lib/handoff/)
export interface SearchContext {
  state: SearchState;                  // decodeSearch(params, todayIso).state, location included
  currency: SupportedCurrency;         // state.currency ?? DEFAULT_CURRENCY
  searchId: string; startedAt: number; // HotelNavState.searchId exactly as received; searchStartedAt (epoch ms)
}
export type NavState = HotelNavState;  // re-exported from src/lib/handoff/hotel-nav-state.ts; valid means "reached from the hall"
export function readSearchContext(params: URLSearchParams, navState: unknown, todayIso: string): SearchContext | null;  // decodeSearch + readHotelNavState; null without a valid nav state; never throws; never reads sid or st
export function prefillOf(params: URLSearchParams, todayIso: string): Partial<SearchState>;   // decodeSearch(...).partial (or the state) for Check rates
export function contextHref(propertyId: string, state: SearchState | Partial<SearchState>): string;  // hotelHref from src/lib/handoff
export function nightsOf(ctx: Pick<SearchState, "checkIn" | "checkOut">): number;
```

### Ports (`types.ts`)

```ts
// Same shape as 06's CreateStayRequest in shared/schemas/stay.ts (POST /api/stays); currency is always sent.
export interface CreateStayInput {
  propertyId: string; searchId: string; offerId: string;
  search: { checkIn: string; checkOut: string; rooms: { adults: number; children: number[] }[]; currency: SupportedCurrency };
}
export type CreateStay = (input: CreateStayInput) => Promise<{ stayId: string }>;   // bound to createStay from src/lib/api/stays.ts (06); a StayView satisfies it; throws ApiClientError

export type PropertySearchResult =
  | { kind: "found"; searchId: string; startedAt: number }   // as built it also carries the location searched
  | { kind: "not_found" }
  | { kind: "unsearchable" };
export interface PropertySearchInput {
  propertyId: string; hotelName: string;
  location: SearchState["location"] | null;
  checkIn: string; checkOut: string; rooms: SearchState["rooms"]; currency: SupportedCurrency;
  signal: AbortSignal;
}
export interface SearchPort {                 // bound to the front-desk-search client in index.tsx
  search(request: SearchRequest, signal: AbortSignal): Promise<SearchPage>;   // one page; repeat while progress < 1
  places(q: string, signal: AbortSignal): Promise<PlacesResponse>;
}
export type PropertyApi = {
  getProperty(id: string, signal?: AbortSignal): Promise<PropertyContent>;
  getPropertyImages(id: string, page: number, signal?: AbortSignal): Promise<ImagesResponse>;   // as built: sends no perPage (Worker default)
  getRooms(searchId: string, propertyId: string, currency: string, signal?: AbortSignal): Promise<RoomsResponse>;
};
export interface Clock { now(): number }
export type RunPropertySearch = (input: PropertySearchInput, port: SearchPort, clock: Clock) => Promise<PropertySearchResult>;
```

The interfaces of `offer-view.ts`, `room-groups.ts` and `search-context.ts` above are implemented in lane A, but their types (`OfferView`, `BlockedReason`, `RoomGroup`, `SearchContext`, `NavState`) are declared in `types.ts` (lane 0) and re-exported, so lanes B, C and D compile against them before lane A lands.

### Data and state (Lane D)

```ts
// preload.ts
export function preloadProperty(input: { propertyId: string; searchId?: string; currency?: SupportedCurrency }, api?: PropertyApi, clock?: Clock): void;  // door-preload passes DoorOpened's searchId and currency
export function claimPreloaded(kind: "content" | "images" | "rooms", key: string): Promise<unknown> | null;  // one claim each; unclaimed entries dropped after 10 s

// use-property-data.ts
export interface PropertyData {
  content: { status: "loading" | "ready" | "not_found" | "failed" | "limited"; data: PropertyContent | null; error: ApiError | null; retry(): Promise<void> };
  images: { list: PropertyImage[]; hasMore: boolean; loadingNext: boolean; loadNext(): void; markFailed(id: string): void };
}
export function usePropertyData(propertyId: string, deps?: { api?: PropertyApi }): PropertyData;

// use-offers.ts
export type OffersStatus = "no_context" | "loading" | "ready" | "empty" | "expired" | "failed" | "limited" | "searching" | "unsearchable";
export interface OffersState {
  status: OffersStatus; views: OfferView[]; groups: RoomGroup[]; boardLabels: Record<string, string>;
  error: ApiError | null; context: SearchContext | null;
  reload(): Promise<void>; expireNow(): void; searchAgain(input: Partial<SearchContext>): Promise<void>;
}
// As built (2026-11-21): searchAgain(input: { hotelName: string; state?: Partial<SearchState> }); OffersState adds
// liveText ("Checking the rooms" or "") and cause (the thrown value, for classifyApiError); deps add
// loadStartOf. Content and image data also carry error, retry and cause.
// DeriveOffers is declared in types.ts (lane 0); index.tsx binds it to toOfferView and groupOffers (lane A),
// so lane D builds and tests use-offers with a stub and never imports lane A code.
export type DeriveOffers = (rooms: RoomsResponse, nowMs: number, expired: boolean) => { views: OfferView[]; groups: RoomGroup[] };
export function useOffers(propertyId: string, context: SearchContext | null, deps: { derive: DeriveOffers; isExpired: (nowMs: number, startedAtMs: number, saw410: boolean) => boolean; msUntilExpiry: (nowMs: number, startedAtMs: number) => number; api?: PropertyApi; clock?: Clock; search: SearchPort; runSearch: RunPropertySearch; onContext(ctx: SearchContext): void }): OffersState;

// page-state.ts (pure reducer)
export interface PageState {
  tab: string;                          // "house" or a group key
  selectedOfferId: string | null;
  closetOpen: boolean;
  revealedBatches: number;              // 1 at first
  expandedGroups: ReadonlySet<string>;  // groups whose "Show more rates" was pressed
  photoPage: Readonly<Record<string, number>>;  // gallery key -> page from 1
  housePhotosOpen: boolean;             // the viewer under the house mosaic is open (amended 2026-11-22, image mosaic)
  notice: "taken" | "reserve_failed" | null;
  tabChosenByGuest: boolean;
  selectableIds: ReadonlySet<string>;   // from the last offers_loaded; empty while Expired
}
export type PageEvent =
  | { type: "offers_loaded"; initialTab: string; selectableIds: ReadonlySet<string> }   // sets the tab only if the guest has not chosen one; drops a selection that is no longer selectable
  | { type: "tab"; tab: string } | { type: "select"; offerId: string } | { type: "clear_selection" }
  | { type: "closet"; open: boolean } | { type: "show_more_rooms" } | { type: "show_more_rates"; group: string }
  | { type: "photo"; gallery: string; page: number } | { type: "house_photos"; open: boolean } /* amended 2026-11-22, image mosaic */ | { type: "notice"; notice: PageState["notice"] };
export function pageReducer(state: PageState, event: PageEvent): PageState;   // ignores select of a non-selectable id

// reserve.ts
export type ReserveOutcome = { kind: "created"; stayId: string } | { kind: "taken" } | { kind: "expired" } | { kind: "limited"; retryAfter: number } | { kind: "too_many"; retryAfter: number } | { kind: "failed" };
export function reserve(view: OfferView, ctx: SearchContext, propertyId: string, port: CreateStay): Promise<ReserveOutcome>;

// property-search.ts
export type SearchStrategy = "property-id" | "destination";
export const SEARCH_STRATEGY: SearchStrategy;      // "destination" until OQ1 is decided
export function runPropertySearch(input: PropertySearchInput, port: SearchPort, clock: Clock): Promise<PropertySearchResult>;
```

### Presentation components

| Component | Props | Notes |
|---|---|---|
| `PropertyHeader` | `name: string; content: PropertyContent \| null; onBack(): Promise<void> \| void` | `h1 tabIndex={-1}`; facts line only from present fields; stars as "4 stars" text |
| `RoomTabs` | `groups: RoomGroup[]; visibleGroups: RoomGroup[]; tab: string; onTab(tab): void; hasMoreRooms: boolean; onShowMoreRooms(): void; house: ReactNode; panel(group): ReactNode` | `Tabs` controlled, `activation="manual"`; house tab first |
| `RoomRates` | `group: RoomGroup; selectedOfferId: string \| null; expanded: boolean; onSelect(id): void; onShowMore(): void; terms: ReactNode; markHeight: number` | One `Listbox`; first 5 drawn, rest typeset after "Show more rates"; plays `key-jingle` on selection |
| `RateOption` | `view: OfferView; selected: boolean; drawn: boolean; markHeight: number` | The one branch for totals on `presentation` |
| `DoorScenery` | `anchor: "selected-key"` | Renders nothing at `scenery === "none"` |
| `ReserveBar` | `selected: OfferView \| null; breakdown: PriceBreakdown \| null; fromTotal: Money \| null; groupName: string \| null; nights: number; guests: number; disabled: boolean; onReserve(): Promise<void>` | Typeset total; `Button variant="primary" aria-label="Take this key, reserve this room"` (amended 2026-11-21, WCAG 2.5.3) |
| `ClosetBreakdown` (components) | `breakdown: PriceBreakdown; open: boolean; onOpenChange(open: boolean): void; id?: string` | Disclosure; `dl` of lines; due at hotel list, "None reported" when `dueAtHotelEmpty`, "Hotel fees could not be loaded. Ask the hotel before you travel." when `dueAtHotelUnavailable`; brief 06 reuses |
| `CurseClause` (components) | `steps: TimelineStep[]; headingLevel?: 2 \| 3` | `CostumeHeading` plus `ol`; "No cancellation terms were provided" when `steps` is empty; brief 06 reuses |
| `HousePanel` | `content: PropertyContent \| null; failed: boolean; onRetry(): Promise<void>` | Parchment notice, `DescriptionSections`, lists |
| `DescriptionSections` | `descriptions: Record<string, string>` | Known keys first in the fixed order, then others |
| `PhotoViewer` | `galleryKey: string; name: string; photos: Photo[]; page: number; onPage(page): void; hasMore: boolean; onNeedMore(): void; onFailed(id): void; onFullSize(photo, opener): void` | The one branch for the frame on `presentation` |
| `PhotoMosaic` (amended 2026-11-22, image mosaic) | `name: string; photos: Photo[]; onFailed(id): void; onFullSize(photo, opener): void` | The House_Tab's tiles; the frame branch for the mosaic. Renders nothing for no photographs |
| `HouseGallery` (amended 2026-11-22, image mosaic) | `PhotoViewer`'s props without `galleryKey`, plus `open: boolean; onOpenChange(open): void` | Mosaic first, "Browse every photograph" and the viewer behind it; the viewer's placeholder for no photographs |
| `PhotoDialog` | `photo: Photo \| null; onClose(): void` | `Dialog`, returns focus to the opener (SDK default) |
| `WalkIn` | `hotelName: string; doorIndex: number; onDone(): void` | Mounted only per the rule above |
| `CheckRatesForm` | `initial: Partial<SearchContext> \| null; onSubmit(values): Promise<void>` (as built: `initial: Partial<SearchState>`, `values: CheckRatesValues`) | Date Picker range, rooms, adults, child ages; `validateSearchRequest` |

`Photo` is `{ id: string; src: string; fullSrc: string; thumbSrc: string; alt: string; caption: string | null }`, built from `PropertyImage` (`md`, `lg ?? md`, `sm ?? md`) or from a room image URL (all three the same).

## Data Models

The inputs are the shared schemas (`Offer`, `OfferRoom`, `CancellationStep`, `RoomsResponse`, `PropertyContent`, `PropertyImage`, `ImagesResponse`, `SearchRequest`, `SearchPage`, `Money`, `ApiError`). Everything else is derived and never stored beyond the page:

| Value | Derived from | Lifetime |
|---|---|---|
| `SearchContext` | URL query (search keys) and `HotelNavState` or the page's own search (`searchId`, start time) | URL and history entry, or page mount |
| `NavState` (`HotelNavState`) | router state | history entry |
| `OfferView[]`, `RoomGroup[]` | rooms response, clock, expiry | until the next offers load |
| `PriceBreakdown` | selected offer, content, nights | render |
| `TimelineStep[]` | selected offer | render |
| `PageState` | guest actions | page mount |
| preloaded promises | `DoorOpened` | one claim or 10 s |

### Algorithms

**Selectability** (`blockedReasonOf`, P05.3), first match wins:

1. `expired` when the offers are Expired.
2. `no_terms` when `freeCancellationDeadline` is null and `cancellations` is empty.
3. `non_refundable` when `refundable` is false.
4. Let `end = freeWindowEnd(offer)`. `no_free_window` when `end` is null.
5. `deadline_passed` when `partnerInstant(end)` is null or not after now. As built (amended 2026-11-21), through `freeWindowStatus`: also when the window is unconfirmed, that is, a paid entry may start before `end`, or a time without an offset straddles now. Such a key reads its reason, one of "could not be read", "terms disagree" or "has no time zone, so it may have passed", and for a contradiction the curse clause has no free step. (amended 2026-12-01, bugfix cancellation-unconfirmed: "a paid entry may start before `end`" became "certainly starts before `end`"; see `.kiro/specs/cancellation-unconfirmed/design.md`)
6. Otherwise null, and the offer is Selectable.

**Free window** (`freeWindowEnd`): `freeCancellationDeadline` when present; else the `to` of the zero-fee entry with the earliest `from`, when its `to` is not null; else null.

**Timeline** (`toTimeline`, P05.5):

1. `end = freeWindowEnd(offer)`. If not null (and, as built, not contradicted by a paid entry that may start before it), the first step is `{ kind: "free", from: null, to: end, fee: null, text: "Free to cancel until " + formatPartnerTime(end) }`.
2. Take the entries with `fee.amount > 0`. Sort by `partnerInstant(from)` (unparseable last), then by `partnerInstant(to)` with null last, then by fee amount, then by original index.
3. Each becomes `{ kind: "fee", from, to, fee, text: "From " + formatPartnerTime(from) + (to ? " to " + formatPartnerTime(to) : " until check-in") + ": " + formatMoney(fee) }`. A fee above the offer total is clamped to the total in the step and the clamp is logged once (P05.5 "no fee exceeds the total"; the partner data should never do this).
4. Zero-fee entries are dropped (folded into the free step).

**Breakdown** (`breakDown`, P05.1, P05.2, P05.11, P05.12): with `tax` present, `beforeTax = total - tax`, `tax`, `total`; else both null. `perNightAverage = floor((total * 2 + nights) / (2 * nights))` in minor units (half up). `dueAtHotel = mandatory lines, then "Optional: " + each optional line, then the payment line`; `dueAtHotelEmpty` when the property is present and all three sources are empty; `dueAtHotelUnavailable` when the property is null (and `dueAtHotel` is then empty). Exactly one of the two flags can be true.

**Grouping** (`groupOffers`, P05.4, P05.7): bucket by `groupKeyOf`, keep the first offer's rooms, sort each bucket by `total.amount` with a stable sort, compute `fromTotal` over selectable views, then sort groups by `fromTotal` ascending with null last (ties: lowest total of any offer, then first arrival).

**Reveal** (`revealBatches`, P05.9): walk the groups in order; start a new batch when adding the next group would make `sum(min(RAKED_PER_GROUP, group.offers.length)) > KEY_BUDGET` and the batch is not empty.

**Label** (`offerLabel`, P05.6): `[groupName, board, beds, cancellationPhrase, formatMoney(total) + " total"].filter(Boolean).join(", ")`. Phrases per R05.3.2 criterion 4, with `formatPartnerTime` for the deadline.

**Expiry** (`isExpired`, P05.14): `saw410 || now - startedAt > lifetimeMs`. `use-offers` sets one `setTimeout(msUntilExpiry)` per load and clears it on unmount or reload. A start time in the future is treated as now (clock skew), so a page never waits longer than the lifetime.

**Property search** (`runPropertySearch`): see "Reconciliation". The poll loop follows the partner-proxy contract (repeat the same request while `progress < 1`), stops at the first page containing the property, and gives up after 45 s with `not_found` (the same limit as R04 search timeout). It aborts on `signal`. As built: one request every 2 s (`POLL_INTERVAL_MS`, the same cadence as 04, to stay under the search rate limit), and without a location it tries each matching place in turn.

## Correctness Properties

| ID | Module and test file | Generators |
|---|---|---|
| P05.1, P05.2, P05.11, P05.12 | `shared/price-breakdown.test.ts` | money in 0 to 10^9 minor units, tax 0 to total or null, currencies from `SUPPORTED_CURRENCIES` plus JPY, KWD; nights 1 to 30; fee and payment string arrays |
| P05.3 | `src/features/property/offer-view.test.ts` | offers with random refundable, deadline before or after now, with and without offset, entries, expired flag; clock injected |
| P05.4, P05.7, P05.9, P05.10, P05.17 | `src/features/property/room-groups.test.ts` | offer lists of 0 to 60 with 1 to 4 rooms each, shared and null `propertyRoomId`, equal totals |
| P05.5 | `shared/cancellation-timeline.test.ts` | entries in any order, zero and non-zero fees, null `to`, missing deadline |
| P05.6, P05.8 | `src/features/property/offer-view.test.ts` and `rate-option.test.tsx` | offers with and without board, beds, minor part |
| P05.13 | `shared/partner-time.test.ts` | ISO strings with `Z`, `+HH:MM`, `-HH:MM`, no offset, seconds and fractions |
| P05.14 | `src/features/property/offer-expiry.test.ts` | now, start, lifetime, saw410 |
| P05.15 | `src/features/property/search-context.test.ts` | valid search states with `HotelNavState` values whose `searchId` is any string (dots, base64url); arbitrary query strings (including `sid` and `st` keys, which must be ignored) with and without a navigation state |
| P05.16 | `src/features/property/page-state.test.ts` | random event sequences interleaved with re-renders under each presentation flag |
| P05.18 | `src/features/property/rate-option.test.tsx` | totals, chosen, struck |

Each property test carries `// Feature: property-and-key-rack, Property N: <title>` and its ID in the title.

## Error Handling

| Condition | Costume line | Plain meaning | Recovery | Where |
|---|---|---|---|---|
| Content fails, offers load | (none) | "Hotel details are unavailable right now" | "Try again" for details only; rates still work; the closet says "Hotel fees could not be loaded. Ask the hotel before you travel." | `door-notices` above the plates |
| Content 404 | "No such door on this floor" | "Hotel not found" | "Back to results" link (or `/`) | replaces the page body |
| Offers fail (`partner_timeout`, `partner_unavailable`, `partner_contract`, `internal`) | "Nothing answers behind this door" | "Room prices could not be loaded" | "Try again" reloads offers only | in place of the plates |
| `search_expired` or lifetime passed | "The night has moved on" | "These prices have expired" | "Search again" (R05.7.3) | `door-notices`; keys struck, reserve disabled |
| No offers | "Nothing is raked on this door" | "No rooms left for these dates" | "Change dates" opens the Check rates form | in place of the plates |
| Offers, none selectable | (none) | "None of these rates can be booked here. Night Desk only books free-cancellation rates during the demo period." | "Back to results" | above the plates; each key states its reason |
| `offer_unavailable` on reserve | "That key has just been taken" | "This room is no longer available. Choose another key." | Offers reload once; selection cleared | `door-notices` |
| `rate_limited` anywhere | "The spirits are restless" | "Too many requests. Try again in N seconds." | `ApiErrorState` countdown, retry at zero | in the failed section |
| `too_many_stays` on reserve (06, R06.2.6) | "The desk can only hold three rooms for you" | "Wait until 21:40, when a hold lapses." (local time of now plus `retryAfter`; as built, `retryAfter` is 0 when the answer gives none) | Selection kept; Button stays enabled | `door-notices` |
| Reserve fails otherwise | "The desk could not hold this room" | "Something went wrong while reserving. Try again." | Button stays enabled | `door-notices` |
| Property search unsearchable | "This door cannot be searched on its own yet" | "Search for its city at the front desk" | link to `/` | in place of the plates |
| `session_required` / `session_rejected` | as `ApiErrorState` (cold key, turnstile) | as foundation | as foundation | whole page |
| Image fails | (none) | (none) | image dropped from the gallery | viewer |

Notices use `role="status"` (polite). Focus moves to a notice's action only when the guest's own action caused it (reserve); background expiry does not move focus.

## Testing Strategy

### Unit and property tests (Vitest, fast-check, jsdom)

- Pure modules: the properties above, plus examples from `fixtures/partner/rooms.refundable.json` (unordered cancellations with a zero-fee entry, which must become one free step first) and `property.default.json` (fees as lines, payment types).
- `shared/money.ts`: examples per currency, and an agreement test in a new file `worker/partner/money-agreement.test.ts` (the Worker may import `shared/`): for every supported currency plus JPY, KWD and ISK, `10 ** minorDigits(c)` equals `toMinorUnits(1, c)` from `worker/partner/normalize.ts`.
- Hooks with an injected `PropertyApi`, `SearchPort` and `Clock`: one offers request per mount (spy count), preload claim used once, expiry timer fires at the lifetime, `offer_unavailable` reloads once, 410 on rooms sets `expired`.
- Components with Testing Library and the UI SDK testing kit: Tabs and Listbox keyboard (manual activation, disabled keys skipped, `aria-disabled`), names and labels, the closet disclosure (`aria-expanded`, Enter and Space), dialog focus return, `key-jingle` played once per selection (spy on `useSound().play`), Lights On rendering (no `[data-mode="drawn"]`, no `[data-frame="gashes"]`, no scenery), dial change keeps state (P05.16).
- No test calls the network or depends on the real clock. Fast-check seeds that fail are saved as `examples`.

### End-to-end (Playwright plus axe, fixture mode)

- Main path from the hall: open a door, walk-in at Witching Hour (overlay or camera move present, then gone, focus on `h1`), first bookable plate selected, no key selected, select a key, closet and curse clause, "Take this key", ledger route (brief 06; until then the test stops at the `POST /api/stays` request, intercepted).
- Every level: `lights-on`, `witching-hour` (amended 2026-11-21, UI redesign): Dusk is removed; axe with zero serious or critical violations; every raked total has an equal text twin; at Lights On no drawing, no gashes, no scenery.
- `prefers-reduced-motion: reduce`: no walk-in overlay, no running animations.
- Keyboard only: from the `h1` through plates, keys, closet and reserve.
- Unhappy paths with `page.route` on `/api/search/*/rooms*` and `/api/stays` serving bodies built from the shared schemas: mixed offers (non-refundable, passed deadline, no terms, multi-room, two groups, more than 5 rates), empty offers, 410, 429 with countdown, `offer_unavailable`, content 404 (`nd-fixture-404`), direct load without context (Check rates form).
- The fixture client in `worker/partner/fixtures.ts` is not changed by this spec (it belongs to partner-proxy and brief 06 also extends it); browser-side interception covers the cases it lacks.

## Non-functional

As in requirements.md. Measured: offers render time from response (performance marks in a component test), first photo eager and later lazy (attribute checks), no layout shift from photos and marks (reserved aspect ratio and `rakedBox`), one offers request per load (request count in e2e).

## Security Considerations

- Partner text is rendered with React text nodes only; no `dangerouslySetInnerHTML` anywhere in the feature (a test greps for it).
- The `searchId` is opaque and bound to the session by the Worker, and it never enters a URL: a shared link carries only the search keys and opens on the Check rates form.
- No guest detail enters the URL. The navigation state (`HotelNavState`) carries only the `searchId`, the search start time, the hotel name and the door index.
- Image URLs are https only (the Worker filters them); `public/_headers` already allows `img-src https:`, so no CSP change is needed.

## Dependencies

- Foundation, design-system and partner-proxy specs: done.
- Front-desk-search spec (in progress): `src/lib/handoff/` (URL codec, `HotelNavState`, `hotelHref`, `resultsHref`, `DoorOpened` with `currency`), `SEARCH_LIFETIME_MS` in `shared/search-lifetime.ts`, the held-run return, and its search client in `src/lib/api/`.
- Guest-ledger-and-payment-page spec (in progress): `createStay` in `src/lib/api/stays.ts` (06 lane 0), the `/ledger/:stayId` page, reuse of `ClosetBreakdown` and `CurseClause` with `dueAtHotelUnavailable`.

## Decisions already made (do not change)

Copied from the brief.

- Key rack: each brass key is an offer, driven by live offers per property. Must-ship. (Amended 2026-11-19 by the owner: the keys now hang on the room door beside their raked totals, grouped by room, instead of on one rack. Each key is still exactly one offer.)
- "Skeletons in the closet" lists every tax and on-site fee from `price_info.tax_amount`, property `fees` and `onsite_payments`. Must-ship.
- "The curse clause" shows until when the stay can be cancelled for free and what it costs after, from `cancellations[]` and `free_cancellation_deadline`. Must-ship.
- Refundable offers only can be booked.
- Offers live only for minutes and are never cached.
- Never claim a real named hotel is haunted. The haunting lives in the frame (the desk, the staff, the UI).
- Room offers are rendered with UI SDK components, never as bare clickable divs; async buttons return their Promise.
- (Added 2026-11-19 by the owner) The room is the "raked" version: totals are drawn as claw marks, photographs show through gashes in the door, and everything else is typeset.
- (Added 2026-11-19 by the owner) Nothing is drawn into or over a hotel's photograph, and the whole photograph is always one action away.

## Open questions

- OQ1 (owner decision, recorded 2026-11-20): partner-proxy R5.16 rejects `property_id` by owner rule, so the brief's R05.7.3 search with `locationType` `property_id` is not built. This spec keeps the destination stopgap, which cannot search a hotel whose name the places lookup does not return (R05.8.4 then applies). Re-admitting `property_id` is the owner's call alone (one-line strategy switch here, plus a partner-proxy change to R5.16 and `LocationTypeSchema`).
- OQ2 (portal): the time zone of partner timestamps without an offset (`UNZONED_LABEL`), and whether such timestamps occur at all.
- OQ3 (decided by the coordinator 2026-11-20): `searchId` and the start time travel only in `HotelNavState`, never in the URL. A shared link, a new tab or a direct load opens on the Check rates form.
- OQ4 (decided by the coordinator 2026-11-20): `DoorOpened` carries `currency`, so the rooms preload starts with the signal.
- OQ5: WCAG 2.5.3 for "Take this key" / "Reserve this room" and "Back to the hall" / "Back to results". Decided by the coordinator 2026-11-21 (owner review): the accessible name is the visible costume words plus the plain meaning ("Take this key, reserve this room", "Back to the hall, back to results").
- OQ6: whether the Check rates form reuses front-desk-search fields promoted to `src/components/`, or keeps its own composition of the wrappers (this design).
- OQ7 (owner review): whether "Hotel fees could not be loaded. Ask the hotel before you travel." is the wanted wording for unavailable due-at-hotel lines, on both the room door and 06's payment page.

## Implementation notes (2026-11-21)

Spec 05 is built and merged on `main`. These are the places where the build differs from or adds to the text above, as reported by the lane agents and the coordinator. Each is also edited in place above; requirement IDs are unchanged and amended criteria carry "(amended 2026-11-21)".

### Coordinator decision (owner review): WCAG 2.5.3

- Costume controls take the accessible name "visible costume words, plain meaning": "Take this key, reserve this room" (R05.6.1) and "Back to the hall, back to results" (R05.9.3). The plan's plain-only names failed axe `label-content-name-mismatch` (serious). The House_Tab is named "The house, Photographs and details" the same way (R05.3.10). Closes OQ5.

### Lane 0 (tasks 0.1 to 0.5)

- `shared/offer-terms.ts` is not types only: it also holds `ClosetBreakdownProps`, `CurseClauseProps` and `offerTermsCopy`; `copy.ts` re-exports them.
- `formatMoney` puts U+00A0 between the currency code and the number.
- `OfferView.board: string | null` (filled by lane A).
- The property search result `found` also carries the location searched.
- `BlockedReason` order: `no_free_window` before `deadline_passed` (the selectability order of "Algorithms").
- `CheckRatesFormProps.initial` is `Partial<SearchState>`; a new `CheckRatesValues` type.
- `getPropertyImages` sends no `perPage`.
- Added `src/features/property/copy.test.ts`.

### Lane A (tasks 1.1 to 1.15)

- Stricter free window: when a paid cancellation entry may start before the free deadline, the window is unconfirmed. The key is blocked with `deadline_passed`, its label says why (amended 2026-12-01, bugfix cancellation-unconfirmed: "certainly" replaces "may" for a mix of times with and without an offset), and the curse clause shows no free step (R05.3.2, R05.5.2 amended).
- New exports: `freeWindowStatus`, `endedDeadlineOf` (passed to `blockedReasonText`), `loadStartOf` (applied once per load by `useOffers`), `plateLabel`.
- `UNZONED_LABEL` is "(time zone not given)", pending OQ2 (R05.5.5 amended).
- Group keys are escaped, tagged parts with a "g:" prefix (`g:r:<id>+...`).

### Lane B (tasks 2.1 to 2.10)

- The reserve Button's name is "Take this key, reserve this room" (see the WCAG decision).
- Keys are named by their visually hidden `view.label`, not an `aria-label` (axe); the option uses `data-part="key"` (R05.3.2 amended).
- `RateOption` mounts `DoorScenery` inside the selected key; the page mounts no other.
- Fob text is not uppercase; the selected total is labelled "Total charged now".
- `ClosetBreakdown` and `CurseClause` are not in the component gallery.
- Integration: the foot grid item itself is sticky; `door.css` adds scroll padding for the reserve bar.

### Lane C (tasks 3.1 to 3.8)

- The walk overlay uses viewport-unit geometry and a raw `perspective` value (possible token gap).
- Header styles live in `house.css`.
- "Back to the hall" is named "Back to the hall, back to results" (see the WCAG decision).
- Thumbnail nicks are 32 by 64 inside 44 px buttons (mockup 34 by 60, design 32 by 48).
- The house plate reads "The house" / "Photographs and details".
- A star rating of 0 and a review count of 0 are omitted (R05.1.2 amended).

### Lane D (tasks 4.1 to 4.8)

- `searchAgain` takes `{ hotelName, state?: Partial<SearchState> }`.
- The offers state adds `liveText` and `cause`; content and image data add `error`, `retry` and `cause`.
- The property search polls every 2 s and tries each matching place in turn.
- `too_many_stays` without a `retryAfter` is read as 0.
- Offers past the search lifetime are marked Expired without a request.
- Dismissed by the coordinator: `session_required` and `session_rejected` fold into `failed` (the page reads `cause`); key selectability is not re-derived at the deadline; search limits are duplicated from the shared schemas.

### Closing integration (tasks 5.1 to 5.4)

- One door per history entry, except when the door's own search replaces the entry (not the raw `location.key`).
- Wide layout: the photographs stick and the page scrolls, with the reserve bar sticky at the foot (the design had a rates column with its own scroll). R05.6.6 is still met.
- Phone: "Back to the hall" sits beside the hotel name; below 1024 px the fobs drop their letter spacing.
- `toOfferView` carries `endedDeadline`; `loadStartOf` is injected into `useOffers`.
- Not done: 5.5 (manual screen reader pass, contrast from real token values) and the 5.6 secret scan of the diff and the OQ hand-over.

### Open for owner

- OQ1 (owner decision, stopgap in place): the proxy rejects `property_id` (partner-proxy R5.16), so "Search again" and Check rates use the destination stopgap (`SEARCH_STRATEGY = "destination"`): the same destination with a name filter, or a places lookup by hotel name. A hotel the places lookup cannot find shows R05.8.4. Re-admitting `property_id` is a one-line switch here plus a partner-proxy change.
- OQ2 (portal): the time zone of partner timestamps without an offset, and the wording of `UNZONED_LABEL` (built as "(time zone not given)").
- OQ6: the Check rates form keeps its own composition of the wrappers; switch to front-desk-search fields if 04 promotes them to `src/components/`.
- OQ7 (owner review): the wording "Hotel fees could not be loaded. Ask the hotel before you travel." on the room door and 06's payment page.
- Follow-up (coordinator): a tax amount above the total should be flagged invalid (a new `PriceBreakdown` field and copy).
- Follow-up (partner-proxy): negative totals should be rejected in the Worker's normalisation.
- Follow-up (lane D hook): the image section's Turnstile failure cause and the image page 1 retry state.
- Token gaps: the walk overlay's raw `perspective` value and viewport-unit geometry; the thumbnail nick size.
- Copy: the curse clause subtitle follows the brief ("Cancellation terms"), not `copy-voice.md` ("Cancellation policy").
- Manual checks still owed (task 5.5): NVDA and VoiceOver pass, contrast of plate and fob text from the real token values, a speech-input check of the amended names.
- Data questions still open from `requirements.md`: the real search lifetime and whether offers carry their own tax amount; whether `propertyRoomId` is always present; whether `OfferRoom.images` is filled often enough; which staging destinations return refundable offers reliably.
