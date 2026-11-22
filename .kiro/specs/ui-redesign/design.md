# Design Document

## Overview

The redesign is five workstreams over one codebase. W1 changes the foundation (two levels and the hidden lamp) and lands first; W2, W3 and W4 touch disjoint files and run in parallel worktrees; W5 integrates. Nothing in `worker/` or the API contract changes.

| Workstream | Owns | Main files |
|---|---|---|
| W1 | Two fright levels, `BrandLamp`, sound gains | `src/theme/`, `src/components/brand-lamp.tsx`, `src/app/Shell.tsx`, `src/sound/` |
| W2 | Talking board search door | `src/features/search/board/`, `search-door.tsx`, `stay-dates-field.tsx`, `guests-field.tsx` |
| W3 | Waiting hall, camera walk-in | `src/features/search/waiting-doors.tsx`, `hall*.tsx`, `use-open-door.ts`, `src/app/routes.tsx`, `src/features/property/walk-in.tsx` |
| W4 | Blood engine, page turns, ledger, payment, deed, email | `src/components/blood/`, `src/components/deed/`, `src/features/ledger/`, `src/features/payment/`, `src/features/confirmation/`, `shared/email/`, `src/features/gallery/` |
| W5 | Merge, docs, full verification | `docs/design`, `status.md`, tests, e2e |

Disjointness: W2 edits only the search door files (not the hall); W3 edits only the hall, the router and the property walk files (not the door); W4 edits ledger, payment, confirmation, gallery, new component folders and the sound engine's cue list. The two files W2 to W4 may all want, `src/sound/cues.ts` and `src/features/gallery/gallery.tsx`, are owned as follows: W4 adds all three new cues (`hand-slap`, `thumb-press`, `door-tap`) in its own commit and W3 consumes `door-tap`, so W3 stubs the id behind its own prop until W4 merges; the gallery's new sections are W4's, and W5 resolves any textual conflict.

## What the code fixes (read 2026-11-21)

| Topic | Fact | Effect |
|---|---|---|
| Levels | `FRIGHT_LEVELS = ['lights-on', 'dusk', 'witching-hour']`, `DEFAULT_FRIGHT_LEVEL = 'dusk'`, `motionByLevel` has `dusk` and `'witching-hour': dusk`. `fright.ts` has `viewOf` with scenery `none/still/changing`, `GAINS` per level, `resolveLevel(stored, reduced)`, `createFrightStore`, `setFrightLevel`, `useFrightView`, `useFrightLevel`. | W1 shrinks all of it to two levels; `scenery` loses `still`. |
| Dial | `src/components/fright-dial.tsx` is a `SegmentedControl` named "Fright level", rendered in `Shell.tsx` inside `data-slot="fright-dial"`. | Replaced by `brand-lamp.tsx`. |
| Brand | `Shell.tsx` renders `<span data-part="brand">Night Desk</span>`. | The lamp lives in that span's place. |
| Sound | `SoundCue = "door-knock" \| "key-jingle" \| "pen-scratch"`; `soundStateOf(level, choice)`; `engine.ts` starts at `let level: FrightLevel = "dusk"`; `CUES` built with `thud()` and `noiseBuffer`; `engine.play(cue)` takes no options. | New cues are new ids, not options. Engine initial level becomes `witching-hour`. |
| Hall | `Hall` takes `HallProps` (`hotels`, `lit`, `current`, `status`, `statusLine`, `opened`, `cut`, `searchKey`, `nights`, `onWalkTo`, `onOpen`, ...). Parts: `data-part="eye"`, `"track"` with `--current`, `"view"`, `"leaf"` with `data-opening`; root `data-opened`; CSS custom properties `--hall-tilt-x`, `--hall-tilt-y`, `--hall-top`. The handprint path is `handprint()` in `hall-scenery.tsx`. | W3 adds `progress`, `--hall-yaw`, `--hall-push`. |
| Open | `useOpenDoor` holds the run, emits `emitDoorOpened`, navigates with `HotelNavState` (`v: 1, searchId, searchStartedAt, hotelName, doorIndex`). `doorSideOf(doorIndex)` returns `"left"` for even. | Unchanged contract; the hall reacts to `opened`. |
| Walk-in | `src/features/property/walk-in.tsx` is a portal overlay with phases turn and push, `walkPhases(walkMs)` (turn = walk, push = 0.6 of it, total capped by `WALK_IN_MAX_MS = 1600`), `shouldWalkIn` (PUSH, full motion, unseen key, valid nav state), `walkOut`. | The move is re-homed in the hall; the overlay stays as fallback. |
| Routes | `routeObjects` has one element route (`Shell` inside `ErrorBoundary`) with children `/`, `/results`, `/hotel/:id`, `/ledger/:stayId`, `/payment/:stayId`, `/gallery`, `*`; pages are `lazy`. | W3 inserts a pathless layout route around the first two of those. |
| Search door | `SearchDoor` -> `SearchForm` with `DestinationField` (Combobox), `StayDatesField` (`DatePicker`, `openDatePickerKeepingFocus`, `MIN_RANGE_DAYS`, `MAX_RANGE_DAYS`), `GuestsField` (`NumberInput`, `Tally`, `RoomInputs`), `SortAndFilters`. `RakedText` echoes the typed values. | The board dresses these; it does not replace them. |
| Ledger | `LedgerPage` -> `LedgerSheet`; `LedgerField` renders `Input`/`Select` plus `PenStroke` and `InkBlot`; `LeadBlock` (four lines), `PartyList`; `createPenGate` (500 ms); Continue is a `Button variant="primary"` with `ledgerCopy.continue` and `pendingAnnouncement`. | W4 re-skins; `ledger-form.ts` untouched. |
| Payment | `PaymentPage` with `PayButton` (`aria-disabled`, `data-agent-confirm`), `ClosetBreakdown`, `CurseClause`, `ChangeDetails`, `PaymentProvider`. | Re-skin only. |
| Gallery | `src/features/gallery/gallery.tsx` has a `CUES` table and sections (`Section`, `State`). | W4 adds the Deed, email and cue rows. |
| Motion audit | `src/theme/theme.test.ts` "motion audit" greps CSS for per-level tokens and movement without `--nd-motion-travel`; R02.8.17 bans canvas for raked marks. `docs/handoff/02-design-system.md`: transform and opacity only, one animating full-viewport layer. | The blood folder is the one allowance (below). |
| CSP | `public/_headers`: `frame-src` only Cloudflare Turnstile, `style-src 'self' 'unsafe-inline'`, `img-src 'self' https: data: blob:`. | The email preview is a `srcdoc` iframe; check it renders under the CSP before merge (design, W4). |
| Lint scope | `scripts/lint-tokens.mjs` walks `src/` only. | `shared/email/` may hold literal colours. |

## W1. Two levels and the hidden lamp

### Theme and tokens

- `tokens.ts`: `FRIGHT_LEVELS = ['lights-on', 'witching-hour'] as const`, `DEFAULT_FRIGHT_LEVEL = 'witching-hour'`; `const dusk` is renamed `witchingHour`; `motionByLevel = { 'lights-on': ..., 'witching-hour': witchingHour }`; comments say "Witching Hour values".
- `tokens.css`: the header comment lists `lights-on | witching-hour; no attribute means witching-hour`; the section "Motion: Dusk values" is renamed; the comment "Witching Hour keeps the Dusk motion values" is removed. `:root[data-fright="lights-on"]` and the reduced-motion block are unchanged. `motion.css` comment updated. Needs `THEME_CHANGE_APPROVED=true`.
- (amended 2026-11-22, owner ruling: "ignore the OS setting, always animate") `tokens.css` loses its `@media (prefers-reduced-motion: reduce)` block; the `:root[data-motion="reduced"]` block stays as the Lights On motion profile and `fright.ts` writes `data-motion="reduced"` only at Lights On. `tokens.ts` drops `reducedMotion`. `fright.ts` reads no media query: `resolveLevel(stored)`, `viewOf(level)` and `profileOf(level)` take the level only, the store has no `reducedQuery` and no `getReduced`. Witching Hour always plays full motion; Lights On is the documented way to stop it, and the lamp's name says so ("Lights on, plain list, no motion"). Accessibility trade-off: a guest whose system asks for reduced motion gets the full motion at first visit and must use the lamp; every component keeps its motion-free path, now reached through Lights On.
- `fright.ts`:

```ts
// Superseded 2026-11-22 (owner ruling): resolveLevel(stored) takes no reduced-motion flag and falls back to Witching Hour.
export function resolveLevel(stored: string | null, reduced: boolean): FrightLevel {
  if (stored === "dusk") return "witching-hour"; // migration (R07.1.2)
  if (isFrightLevel(stored)) return stored;
  return reduced ? "lights-on" : DEFAULT_FRIGHT_LEVEL;
}
```

`createFrightStore` computes `hasStored` from `resolveLevel` accepting `dusk` (a stored `dusk` counts as stored); `viewOf` returns scenery `level === "lights-on" ? "none" : "changing"`; `FrightView.scenery` is `"none" | "changing"`; `GAINS` has two keys. `isFrightLevel` stays strict so a bad value is never written.
- Every reader of `scenery === "still"` is removed (grep `still` in `src/app/witching-hour.css` comments, `HallDoor`, `Shell`). The Shell still mirrors `data-scenery={scenery}`.

### Brand lamp

`src/components/brand-lamp.tsx`:

```tsx
export default function BrandLamp() {
  const level = useFrightLevel();
  const on = level === "lights-on";
  return (
    <span data-part="brand">
      <span aria-hidden="true">N<span data-part="i">ı<i data-part="tittle" data-on={on ? "" : undefined} /></span>ght Desk</span>
      <span data-part="plain-name">Night Desk</span>
      <button type="button" data-part="lamp" data-on={on ? "" : undefined}
        aria-label={on ? "Lights off, the hall" : "Lights on, plain list, no motion"}
        onClick={() => setFrightLevel(on ? "witching-hour" : "lights-on")} />
    </span>
  );
}
```

- The dotless i is the character U+0131 (written `&#305;` in the source so the file stays ASCII-safe) or a stroke drawn in CSS; the tittle is a separate element so the button can sit exactly over it. The visible name is `aria-hidden` and the screen-reader name is the one visually hidden text "Night Desk" (`data-part="plain-name"`), so assistive technology reads the brand once. The visually hidden rule is one clip rule in `shell.css`; reuse the pattern the assistive hotel list already uses (`results.css`, `data-presentation="assistive"`) if it can be shared, rather than adding a second variant.
- The button's box is `min-inline-size`/`min-block-size` 24 px (a `--nd-space-5` token), positioned over the tittle with `position: absolute`; it is transparent with the tittle drawn beneath. The 44 px rule's exception is documented in `night-desk-design.md` (Accessibility). The focus ring is the base `:focus-visible` rule, widened by a `--nd-focus-offset` so the ring is not clipped by the header.
- The dot colour: dim (`--nd-bone-dim`) at Witching Hour; bright (`--nd-lamp`, with a `color-mix()` halo) at Lights On. A `transition` on opacity only, duration `--nd-dur-2`.
- DOM order in `Shell.tsx`: skip link, brand (with the lamp), sound control. The `data-slot="fright-dial"` wrapper goes; `shell.css` rules for it are removed or folded into the brand's. `header-controls.css` keeps what the sound toggle uses.
- The boundary test: `src/theme/fright-boundary.test.ts` lets `fright-dial.tsx` write the level attribute through `setFrightLevel`; it now names `brand-lamp.tsx`.

### Sound

- `sound-state.ts`: `GAINS` has no dusk; `soundStateOf` unchanged for the two levels. `engine.ts` initial `level` is `"witching-hour"`. `sound-toggle.tsx`'s `SILENT_AT_LIGHTS_ON` says "Silent at Lights On. Switch the lights off for sound." (the plain words, naming the lamp).
- Tests: every `FRIGHT_LEVELS` loop in unit and e2e shrinks to two; `engine.test.ts`, `sound-state.test.ts` and `use-sound.test.ts` swap `"dusk"` for `"witching-hour"` or drop the case; `fright.test.ts` gains the migration property (P07.1); `fright-dial.test.tsx` becomes `brand-lamp.test.tsx`; `shell.test.tsx` checks the header; `e2e/*.spec.ts` replace `"dusk"` seeds and the `radio` named "Dusk" with the lamp button (`getByRole("button", { name: /lights/i })`).

## W2. Talking board search door

### Components

```
src/features/search/board/
  talking-board.tsx    SVG letter arc, planchette, matches along the bottom edge
  board-path.ts        pure: destination text -> ordered list of letter positions (P07.3)
  moon-calendar.tsx    Calendar range mode with moon CalendarDays, inside DatePickerContent
  moon.tsx             one moon, phase from the day's position in the range (decoration)
  candelabra.tsx       candles for one room
  candle.ts            pure: rooms, adults, children -> candle list (P07.4)
  stars.tsx            stars pricked in a corner, mirrors the checked stars
  board.css            token-only styles
  index.ts             the one lazy entry (default export of the costume)
```

- `board-path.ts`: `boardPath(text: string): { char: string; x: number; y: number }[]`. Uses the same letter filter as `RakedText` (A to Z, 0 to 9; accents dropped in the drawing only; stop at 12). The arc is two rows of letters, the digits below, laid out on constants in the module (like the hall's geometry constants, one module only).
- `talking-board.tsx`: props `{ text: string; matches: readonly string[]; motion: "full" | "reduced" }`. The planchette is an SVG group translated by a CSS custom property per step; the glide runs through `transform` with `--nd-dur-2` and `--nd-ease-out`; under reduced motion it jumps to the last position. `matches` are the Combobox's current place names as plain `text` along the bottom edge (decoration, truncated by the board; the Combobox listbox is the real list).
- The echo of the destination in `RakedText` stays on the door where the existing tests expect it; the board is added, not substituted. W2 removes the raked echo only if the board visually replaces it and the tests are updated in the same task; the plain typed field is never removed.
- `moon-calendar.tsx`: the SDK's `CalendarGrid`, `CalendarWeeks`, `CalendarDay` (exported from `src/components/date-picker.tsx`) with `inRange`, `selected` and `outside` states read from `data-*` attributes. Each day renders its number as text (the accessible name stays the SDK's) and an `aria-hidden` moon behind it: full moon for a free day, a darkened disc for `[data-in-range]`, a crescent edge for the range ends. The month heading, previous and next stay SDK parts. The nights count is typeset below ("3 nights") from the draft range, as today.
- `candelabra.tsx`: props `{ room: number; adults: number; children: number }`, rendering `candle.ts` output. A candle is `aria-hidden`; the real `NumberInput` with its steppers sits under it. One candelabra per room, row wraps on a narrow screen. Flames are still (no flicker) at both levels; at most a slow opacity glow at full motion.
- `stars.tsx`: pricks N stars into the top-right corner for the checked star values (decoration; the `CheckboxGroup` keeps its own checked state). Sort words ("price, rating" etc.) are set as corner words by the `Select` and are typeset, not raked.
- Lazy costume: `search-door.tsx` renders `<Suspense fallback={null}>` around `lazy(() => import("./board"))` only when `presentation === "full"`. The fields render in the first paint; the costume arrives after. `door-preload.ts` (which preloads the search chunk) may also preload the board chunk on idle.

### Budget

The search chunk is preloaded and about 15 KB of initial JS is left. Plain SVG and no library. Measure with `npm run build` (the check script prints each chunk). If the board's code lands in the initial graph, split it as above; only if the initial total still exceeds 200 KB gzip raise `BUDGET_BYTES` in `scripts/check-bundle-size.mjs` to `215 * 1024` (Owner decision 2) and record it in the log.

### Tests

`search-door.test.tsx` (door renders real controls with the costume present; Lights On has none), `stay-dates-field.test.tsx` (the open-on-focus workaround still passes; moon days carry the SDK names), `board-path.test.ts` (P07.3), `candle.test.ts` (P07.4), `moon-calendar.test.tsx` (arrow-key navigation, range pick by keyboard), `e2e/search.spec.ts` selectors updated for the lamp and any renamed parts.

## W3. Hall: light under the doors, then the camera

### Waiting doors

`src/features/search/waiting-doors.tsx`, rendered by `Hall` when `status === "searching"` and `hotels.length === 0`, and while fewer than six doors exist:

```ts
export interface WaitingDoorsProps {
  /** Hotels received so far; strips warm to min(answered, 6). */
  answered: number;
  /** 0 to 1, from run.progress. Paces the walker. */
  progress: number;
  motion: "full" | "reduced";
}
export const WAITING_DOORS = 6;
export function warmStrips(answered: number): number { return Math.min(Math.max(answered, 0), WAITING_DOORS); }
```

- Six doors, alternating left and right in the hall's own segment geometry (`hall-geometry.ts` constants; no new geometry numbers outside that module). Each has a Threshold_Strip: a thin lit bar under the leaf, cold (a pale `--nd-bone` line over `--nd-ground-sunken`, with a faint halo and a pale pool on the floor, bright enough to see on the dark leaf; amended 2026-11-22 after the owner saw an empty corridor) until warm (`--nd-lamp`, alpha through `color-mix()`).
- The Walker is a feet-shadow pair (two ellipses, `--nd-shade` at low alpha) moving along the strips by `transform: translate`; its position is `progress` mapped across the six doors, advancing with a `--nd-dur-walk` transition per door step; with no progress it loops at `--nd-dur-ambient`, under `--nd-ambient-state` and `--nd-motion-travel`, so Lights On and reduced motion are still.
- `HallProps` gains `progress: number`. `ResultsScene` passes `search.run.progress`. `HallProps.statusLine` already exists; `copy.ts` gains `waitingStatus(n)`: "Checking the rooms. No hotels have answered." / "Checking the rooms. 1 hotel has answered." / "Checking the rooms. N hotels have answered." It replaces the statusLine only while `searching`; the live region (`use-live-region.ts`) announces it politely and not on every progress tick (only when N changes).
- Handover: `Hall` keeps one `doors` list. While searching and `hotels.length < WAITING_DOORS`, the door slots without a hotel render as waiting doors in the same `HallDoor` positions (same keys `i`), so when a hotel lands, the slot's blade sign, number plate and `lampLit` appear on the same element. No unmount, no cut. When `hotels.length >= WAITING_DOORS` the waiting doors are gone. After `complete`, slots beyond `hotels.length` follow today's rules (tail, mouth).
- The creep: `useCreep({ enabled })` is passed `enabled = status !== "searching"` (it already stays off before the first hotel; this holds it off until complete, R04.11 and R07.4.6).
- Sound: `use-hotel-search` or `ResultsScene` plays `door-tap` once per newly arrived hotel (paced at one per 300 ms by `arrival-taps.ts`; the strips, not the cue, stop at six), through `sound.play("door-tap")`, never at Lights On (the engine already drops it). One effect keyed on `hotels.length`.

### Camera walk-in

Routing (`src/app/routes.tsx`):

```tsx
{
  element: <HallStage />, // lazy, from features/search/hall-stage
  children: [
    { path: "/results", element: <ResultsPage /> },
    { path: "/hotel/:id", element: <PropertyPage /> },
  ],
},
```

placed inside the Shell route's `children`. `hall-stage.tsx` renders `<Outlet />` and, while a move is playing, a frozen copy of the hall:

- `useOpenDoor` is unchanged. `Hall` already receives `opened`; it sets `data-opened` on its root and `data-opening` on the leaf. W3 adds the move on that attribute change: the `eye` transform reads `--hall-yaw` (a signed angle token-derived from `doorSideOf(opened)`: left negative, right positive) and `--hall-push` (0 to 1, translating along the hall axis and scaling), and the leaf's swing and the lamplight fill use `--nd-ease-swing`. The numbers live in `hall-geometry.ts`.
- Keeping the hall alive: `ResultsPage` and `PropertyPage` are siblings under the layout, so `ResultsPage` unmounts when the URL changes. The stage therefore does not rely on the page; it reads the held run that `hold(currentDoor)` stored in `heldRuns` (`held-run.ts`: the newest entry of `heldRuns.entries`, whose insertion order is age order, taken through `takeHeldRun(heldRuns, key, now)`; W3 may add a small `latestHeldRun(store)` helper beside it) and renders a presentational `Hall` from it (`status: "stopped"`, `opened: doorIndex`, `cut: true`, inert, `aria-hidden`, no handlers) for the length of the move. This is the "frozen ResultsScene": `HallStage` renders `HeldHallPreview` (new, `src/features/search/held-hall-preview.tsx`) from the held run, not a live `ResultsScene` with its own effects (R07.5.9).
- The move runs from `walk-timing.ts` unchanged: `walkPhases(readDurationMs("--nd-dur-walk"))`, cap `WALK_IN_MAX_MS`; a cap timer removes the preview. The room page (`PropertyPage`) renders from its first frame under a lamplight fill layer that fades out (opacity) over the push, `inert` until the move ends, then focus goes to the `h1` as today (`useWalkInGate` becomes `useCameraGate` and returns `{ walking, finish }` from the same `shouldWalkIn` rule).
- The mount rule (`shouldWalkIn`) is unchanged: PUSH, full motion, unseen location key, valid `HotelNavState`. A held hall that is absent (a reload, a shared link) gives `takeHeldRun` kind `none` or `expired`, so the stage renders nothing and the room shows at once. A PUSH with a valid nav state but no held hall falls back to the existing `WalkIn` overlay (kept, rendered by `PropertyPage` as now; `walk-in.tsx` stays and its test stays).
- Back: `walkOut(article, () => navigate(-1))` plays the move in reverse on the room, and on the hall's return `restored === "fresh"` shows the held door with a cut (R04.12.7). The reverse of the camera is the preview's reversed animation, played during the walk-out and ended by the same cap.
- Performance: the hall track keeps its `transform` transition with no extra work before it; the preview mounts only after navigation, never before the first paint of the room.
- `HallProps` already carries `cut`; W3 does not add props other than `progress`.

### Tests

`waiting-doors.test.tsx` (warm strip count P07.5, never decreases, walker paced by progress, reduced is still), `hall.test.tsx` (handover keeps the element; status copy), `copy.test.ts` (waiting copy), `hall-stage.test.tsx` and `walk-timing.test.ts` (phases within the cap, P07.6; gate cases), `use-open-door.test.tsx` (still synchronous, the order, ignores a second), `results-page.test.tsx`, `e2e/performance.spec.ts` (contracts unchanged), `e2e/property.spec.ts` (the walk).

## W4. Blood, page turns, ledger, payment, deed, email

### Blood engine

```
src/components/blood/
  blood-engine.ts      pure simulation
  blood-engine.test.ts deterministic frames and caps (P07.7)
  blood-canvas.tsx     canvas + one SVG filter
  use-blood.ts         the frame loop, gated by motion and document visibility
  handprint.tsx        the shared handprint path (moved from hall-scenery.tsx)
  page-turn.tsx        hands on the glass
  blood.css            token-only
  index.ts
```

`blood-engine.ts` API:

```ts
export interface BloodConfig {
  width: number; height: number;       // canvas units
  maxBeads: number;                    // named cap
  gravity: number; stick: number; merge: number; spread: number; drain: number;
}
export interface Bead { id: number; x: number; y: number; r: number; vy: number; stuck: boolean; wet: number; }
export interface BloodFrame { beads: readonly Bead[]; sheet: readonly { x: number; y: number; w: number; h: number; a: number }[]; }
export type Rng = () => number;                         // injected, seeded (mulberry32 in the test)
export interface Source { x: number; y: number; rate: number; }  // where a letter or a hand releases blood
export function createBlood(config: BloodConfig, sources: readonly Source[], rng: Rng): { step(dtMs: number): BloodFrame; reset(): void };
```

The simulation is deterministic for a given `rng`, `sources`, `config` and `dtMs` sequence. Bead rules: a source emits a bead at its rate; a bead has a stick threshold (`stick`) it must overcome (stick-slip: it holds, then slips a step); two beads closer than the sum of radii merge (volume conserved); a bead that runs long enough leaves a thin sheet trail; wet beads dry to `--nd-blood-dry` over `drain`; the total is capped at `maxBeads` (the oldest drains first). The engine takes `dtMs` from the caller's step, reads no clock, no DOM and no `Math.random`.

`blood-canvas.tsx` props `{ sources, seed, className?, onSettled? }`. It sizes the canvas to its box at `min(devicePixelRatio, 2)`, reads `--nd-blood`, `--nd-blood-wet`, `--nd-blood-dry` once per mount through `getComputedStyle(root)` and again when `data-fright` changes (colours are never literals), draws the frame with a `<filter>` (feGaussianBlur then feColorMatrix for the goo, feSpecularLighting for the shine) defined in a hidden `<svg>` in the component, and exposes nothing to assistive technology (`aria-hidden`, `role="presentation"`).

`use-blood.ts`: `useBlood(canvasRef, { sources, seed })` returns nothing. Runs `requestAnimationFrame` only when `useFrightView().motion === "full"` and `document.visibilityState === "visible"`; one loop per canvas; cleans up on unmount; at `reduced` it steps the engine once to its settled state and draws a single frame, or draws nothing. A settled engine stops the loop.

Allowance and guard: `requestAnimationFrame` and canvas `getContext("2d")` are allowed only under `src/components/blood/`. A new test (`src/components/blood/canvas-guard.test.ts`) walks `src/**/*.ts(x)` and fails on `getContext(` or `requestAnimationFrame` outside that folder plus an explicit list of the files that use them today (the hall scenery's creep, if it does; check `Grep` before writing the list). `theme.test.ts`'s CSS motion audit is unchanged, and `blood.css` is held to it (no per-level tokens, movement scaled by `--nd-motion-travel`).

### Page turn

`page-turn.tsx` exports `PageTurnLink`-style helpers rather than a global router hook, to keep features free of each other: `usePageTurn()` returns `turn(navigateFn: () => void)`; the component `<PageTurnLayer />` is mounted once, by the Shell, over the main area. Features call `const { turn } = usePageTurn(); turn(() => navigate(...))` at the three points: the room's `createStay` success handler (property feature), the ledger's continue success, the payment's phase 2 navigation. In reduced motion or at Lights On `turn` calls `navigate` directly.

Sequence at full motion, total about 1.4 s (`PAGE_TURN_MS`, a named constant read against `--nd-dur-walk` in the same way `walkPhases` is):

1. 0 ms: `navigate` is requested (the route changes), the layer mounts covering nothing.
2. 0 to 600 ms: up to four prints (the plan lands three, at 0, 300 and 600 ms, so the sound engine's 300 ms cue gap voices every one; `handprint.tsx`) are placed one after another on a whole-screen glass layer, each with a `hand-slap` cue, using `--nd-blood-dry` and a wet edge from the canvas.
3. 600 to 1000 ms: the smear wipe crosses the layer (a canvas run with the engine's sheet) and covers the screen.
4. By 1000 ms the new page is rendered underneath; the layer fades by opacity to reveal it; the layer unmounts at 1400 ms or when the cap timer fires.

No flash: opacity changes at most once per second across the whole screen and never to white. The layer is `aria-hidden`, `inert`, `pointer-events: none` while idle and during the fade; during the cover it is `pointer-events: none` too (it must not swallow a press). Focus moves to the new page's heading by `use-route-announcer`, unchanged.

### Signed in blood: the ledger

Edits in `src/features/ledger/`:

- `ledger-copy.ts`: `plate` keeps `{ costume: "Sign the ledger", plain: "Guest details" }`; new `sheet: { costume: "Terms of residence", plain: "Guest details" }`; `with: (heading: string) => \`With ${heading}\``; `signName: "Sign, continue to payment"` (visible "Sign", accessible name starts with it); `signHint: "Hold to sign, or press Enter or Space"`. `continue` stays for the plain Lights On button.
- `ledger-field.tsx`: the `PenStroke` and `InkBlot` are replaced by `BloodEcho` (the typed text drawn in blood, with drips from the letters, from `src/components/blood`) and `BloodUnderline` (accepted) / a blot in ember text (invalid). Each takes `value`, `good`, `invalid` and `motion` and is `aria-hidden`; the `Input` and `Select` and every `data-part` they have stay. At `reduced` motion the echo is a still SVG text path in dried blood.
- `party-list.tsx`: member lines become "With Adult 2".
- `sign-button.tsx` (new): the Hold_To_Sign button.

```ts
export const SIGN_HOLD_MS = 900;
export interface SignGate { down(nowMs: number): void; up(nowMs: number): boolean /* true when the hold completed */; key(): boolean /* always true: Enter or Space signs */; }
export function createSignGate(holdMs?: number): SignGate;
```

`SignButton` props `{ onSign: () => Promise<unknown>; pending: boolean; describedBy: string; name: string }`. It renders the `Button variant="primary"` with `onPointerDown` starting the fill (CSS `transform: scaleX` on a child, `--nd-dur-walk` based or a `SIGN_HOLD_MS` custom property, never a `width` animation), `onPointerUp`/`onPointerCancel`/`onPointerLeave` ending it, and `onKeyDown` for Enter and Space signing at once. A `click` with `event.detail === 0` (keyboard and assistive technology) signs at once. `aria-describedby` points to a visually shown hint. `ledger-page.tsx` replaces its Continue `Button` with `SignButton` at Witching Hour (`useFrightView().presentation === "full"` and `motion === "full"`) and keeps the plain `Button` otherwise. `onSign` is the existing continue handler, so the validation, saves and prebook do not change. `playThumb` calls `sound.play("thumb-press")` at the completion.

Reduced motion at Witching Hour: the SignButton shows no fill and signs on activation (no hold), which is exactly the keyboard path.

Fields stay disabled during a save as now. Nothing in `ledger-form.ts` changes.

#### The contract sheet (amended 2026-11-22, ledger and payment layout)

The owner's UAT pass said the ledger "is not as we decided" and the payment page "is incorrect": both had been built as a standard form (brass boxes, a label over each box, a big blood echo as a second line above each field, a dark summary column) and a standard bill. The decided design is option D, "Signed in blood", from the owner's choices page, and this section replaces the layout in the paragraphs above where they disagree (the behaviour in them is unchanged). Requirements 12 to 18 of R08 and 7 to 9 of R09 carry the acceptance criteria.

```
[ plate: Sign the ledger / Guest details ]            (h1, unchanged, takes focus)
+- one parchment sheet -----------------------------+   +- stay summary, small (15rem) -+
| TERMS OF RESIDENCE  Guest details                  |   | Your stay ... Total, hold     |
| =================================== (3px ink rule) |   +-------------------------------+
| The undersigned takes Trial Twin at The Trial      |
| Rooms for two nights and agrees to the house       |
| rules, which are few and are enforced.             |
| (the desk's plain guidance, small)                 |
| NAME      Ms v    Ada       Lantern     (blood)    |   <- label | three lines on one rule each
|           ____    ____      ________               |
| LETTERS   ada@example.test               (blood)   |
| TO        ______________________________           |
|           your confirmation goes to this address   |
| WITH      Adult 2                       (ink)      |
|           ______________________________           |
| (thumb)   Press and hold your thumb here to sign   |
|  SIGN     and go to payment                        |
+----------------------------------------------------+
```

- Rows are `[data-part="entry"]` grids: `--label-col` (5.5rem, 4.5rem below 45rem) and the value. The Name row's value is a flex-wrap row of the three `LedgerField`s (each `display: contents`, so its `ink`, `help` and `error` are the row's flex items: inks first, then errors and help in flex `order`, each on its own line). Narrow: title and given name share a line, family name takes the next.
- Each entry's rule is the `[data-part="ink"]` box (`border-block-end: 1px solid var(--nd-ink)`, `isolation: isolate`). The real `Input` or `Select` trigger fills it with no border, no fill and no shadow (its focus ring is the page's usual one), `color: transparent` at Witching Hour so the echo is the one thing drawn, ink at Lights On. `BloodEcho` is positioned absolutely over the same box with room below the rule for its drips (`--entry-h` plus `--nd-space-5`); the font is the shared `--entry-font` custom property, so the control's glyphs and the echo's sit in the same place. Casing is as typed (`casing="none"`). `BloodUnderline` inks the rule in blood along its whole width when the line is accepted; `BloodBlot` is no longer used by the ledger.
- A caption (`[data-part="caption"]`, `aria-hidden`) shows the empty line's own name and "(required)". Each control's accessible name is "<row label>: <field label> required" (WCAG 2.5.3); the row label is `aria-hidden`.
- An error is the Field's `FieldError` (still linked by `aria-describedby`), styled as a margin note: `--note` colour (a `color-mix` of `--nd-blood-dry` and `--nd-brass-dim`), italic display face, a 3px inner bar, negative inline margin of the label column. The rule goes dashed in `--note`. No ember, no blot.
- `PartyList` shows only the other members as "With" entries (ink, display face, on a rule), names a room only when the party spans several, and renders nothing for a party of one.
- `SignButton` keeps its whole behaviour and markup contract (Button, `data-sign`, `data-hold`, `data-holding`, `aria-label`, `aria-describedby` = the hint and the held note) and changes only its drawing and words: `src/components/blood/thumbprint.tsx` draws concentric ridges (`THUMB_RIDGES`, 64x72); `sign-thumb` is the bare print (ink at `--nd-opacity-struck`), `sign-fill` the same ridges in wet blood clipped from the bottom up; the control has no plate or fill of its own; `[data-part="sign-text"]` beside it holds the prompt ("Press and hold your thumb here to sign and go to payment", "Press your thumb here ..." at reduced motion) and, under it, the hint, which is still the control's description.
- The opening sentence is `termsClause(view)` in `src/lib/stay/terms-clause.ts`, shared with the payment page: `The undersigned takes <room or "2 rooms (A and B)" or "a room"> [at <hotel>] for <n nights> and agrees to the house rules, which are few and are enforced.`, from `view.offer.rooms`, `view.hotel.name` and `view.search.nights`, nothing else. Nights are words to twelve and figures after.
- The stay summary stays (`StaySummary`, unchanged markup) but is a 15rem note in `ledger.css` (smaller type, no lift); below 45rem it is the existing pinned bar. The sheet is the centred column (`max-inline-size: 58rem` for sheet plus summary).
- Lights On: the same rows with the controls' own ink text (mono), no echo, underline or print, a plain Continue button. Reduced motion: still dried echoes, no canvas. Forced colours: the echo, underline and caption are hidden and the system draws the control's text.

### Payment

`payment-page.tsx` gets a `Countersign` block (new `countersign.tsx`): the lead guest's name drawn as signed (blood), the line "Countersigned by the night desk" and a second signature mark; at `reduced` motion drawn once, still. `payment.css` re-skins the sheet's edge and spacing. `PayButton`, `copy.ts`'s inactive note, `ClosetBreakdown`, `CurseClause`, the hold badge, `ChangeDetails` and the `PaymentProvider` seam are untouched. Money and policy lines stay ink. The hook for the payment-to-confirmation Page_Turn is `PaymentProvider`'s result handler (`followPaymentStart`), which phase 2 fills; in phase 1 it is only called by the Booked_Demo test.

#### The contract sheet, countersigned (amended 2026-11-22, ledger and payment layout)

The payment page is "the same contract sheet, now countersigned" (option D). `payment-page.tsx` now orders the sheet: the heading (`copy.sheet`: "Terms of residence", plain "Your stay and its terms") over the 3px ink rule; the same `termsClause(view)` sentence; the guest's entries (`<dl data-part="entries">` of `[data-part="entry"]` rows, "Name" and "Letters to", each with an `sr-only` plain meaning "lead guest" and "contact email") in dried blood (`--nd-blood`, display face, bold, on a 1px ink rule) at Witching Hour and mono ink at Lights On, as real text; `ChangeDetails`; then the stay, the total, the closet and the curse clause exactly as before, in normal type with exact decimals; then `Countersign`. Entries are text and not a `BloodEcho`: a dried value needs no drips and must stay readable, selectable and scalable. A missing value ("Not recorded") is `data-missing` and plain ink.

`Countersign` takes no props now (the name is in the entries): the lead guest's thumbprint (`Thumbprint part="signed-thumb"`, dried `--nd-blood` stroke, still) with "Signed by the lead guest", and beside it the desk's line "Countersigned by the night desk" over `DeskMark` on a rule. At Lights On the two lines stand with nothing drawn. The fare column (hold fob, total, judge notice, `PayButton`, its note) is unchanged in behaviour and sits at 15rem beside the sheet, or pinned to the bottom edge on a phone.

#### The book of accounts by candlelight (amended 2026-11-22, owner feedback: "a much creepier overhaul")

The sheet becomes a leaf of the hotel's old book of accounts (`copy.sheet`: "The book of accounts", plain "Your stay and its price"); its order and its components are the countersigned sheet's above. Witching Hour only, all decoration and all tokens:

- Candlelight: `[data-part="candlelight"]`, a fixed layer under the page's content (the page is `isolation: isolate`, the layer `--nd-z-below`): a vignette of `--nd-shade` towards the viewport's edges and a warm `--nd-lamp` glow whose `::after` flickers (`nd-candle-flicker`, an ambient animation of opacity with `animation-play-state: var(--nd-ambient-state)`).
- Paper: foxing at the corners (`--nd-blood-dry`, `--nd-brass-dim` mixed to transparent), a darker inner edge, faint ledger ruling every `--nd-space-6`, and the margin rule doubled in `--nd-blood`. The sheet clips its overflow so running blood stays on the paper.
- Marginalia: `copy.marginalia`, four short notes about the book and the house in the blood script, `aria-hidden`, written vertically in the margins (physical `left`/`right`/`top`, since logical insets turn with vertical writing), faint (`--nd-blood-dry` into parchment), fading in one after another (`nd-margin-note`, durations and delays times `--nd-motion-travel`, so at reduced motion they are simply there); hidden below 45rem.
- The name: `BloodInk` (`src/components/blood/blood-ink.tsx`) around the real text, dried, in `--nd-font-script` at `--nd-text-7`.
- The total: "Balance owing" (`copy.total.costume`) beside "Total charged now", the amount in ink, a `--nd-space-1` double rule under it in `--nd-blood` (ink at Lights On).
- The foot: the guest's print is the ledger's thumb (`GUEST_THUMB`), dried, with a blurred smudge copy (`signed-smudge`); the desk's mark is `DeskSeal` (`src/components/blood/desk-seal.tsx`): `DeskMark`, a wax seal (`--nd-blood` disc, `--nd-blood-dry` rim and the house's key) and a `BloodCanvas` of three slow drips from the scrawl's rule at full motion only.
- The demo way (R07.9.12): `skip-payment.tsx` under the fare's foot, outside the bar pinned on a phone (it follows the sheet there, the foot keeps `order: 1`), an outlined control in dim brass with its note. On press it builds `demoDeedFrom(view)` (`demo-deed.ts`: `BOOKED_DEMO` with the stay's hotel, dates, party, lead guest, total and the curse clause's lines) and calls `turn(() => navigate(DEMO_CONFIRMATION_PATH, { state: { demoDeed } }))`. Shown only while `provider.isAvailable()` is false.

### Deed of stay and the email

`src/components/deed/deed-of-stay.tsx`:

```ts
export interface DeedProps {
  hotelName: string;
  checkIn: string; checkOut: string; nights: number;
  party: { adults: number; children: number; rooms: number };
  leadGuest: string;
  total: Money;                     // from shared/money.ts
  bookingCode: string;
  cancellation: string;             // already typeset text from the data
  countersigned: boolean;
}
```

It renders the heading "Deed of stay" with the plain "Booking confirmation", the facts as a typeset list (never blood), the lead guest's name signed in blood (`BloodEcho`), the desk's countersignature and the booking code in `--nd-font-mono`. No stay, `StayView` or API type is imported; the page maps to `DeedProps`.

`src/features/confirmation/index.tsx` is the lazy route page (`/confirmation/:stayId`), added to `routes.tsx` by W4 (a one-line child; the only file W4 shares with W3, resolved in W5). In phase 1 it loads the stay through the existing `useStay` and renders `DeedOfStay` only when a state of `confirmed` exists (phase 2); otherwise it shows the existing lapse or not-found state.

(amended 2026-11-22, owner feedback) The demo confirmation: `demo-state.ts` holds `DEMO_CONFIRMATION_PATH` (`/confirmation/demo`, under the existing route, so `routes.tsx` is unchanged) and `demoDeedOf(location.state)`, which checks every field of a `DeedProps` in history state. With one, the route renders `confirmation.css`'s note slip ("Nothing was booked and nothing was charged"), `DeedOfStay demo` (the heading's plain meaning "Booking confirmation, demonstration" and the stamp "Demonstration - not a booking", both from `deedWords.demo`) and a link to a new search, focuses the Deed's heading and sets the title; it makes no request. Without one it is the not-found notice. `DeedOfStay` now signs with `BloodEcho hand="script"` and seals with `DeskSeal`.

The blood script (R07.8.19): Night Desk Blood Script, `src/theme/fonts/nd-blood-script-latin-400-normal.woff2` (27.8 KB) and `-latin-ext-` (17.0 KB), subset from Fontsource 5.3.0's Meddon with fontTools and renamed (Meddon is a Reserved Font Name), licence `OFL-meddon.txt`. Its token `--nd-font-script` is in `tokens.css`, `tokens.ts` and `global.css` (`--font-script`); its `@font-face` is in `src/components/blood/blood-script.css`, which ships in a lazy CSS chunk with the blood components, so the face is fetched only when a name is drawn. `BloodEcho` gains `hand: "display" | "script"`; the script runs its text through `BloodInkFilter` (feTurbulence and feDisplacementMap for the soaked edge, feMorphology and the goo matrix for pooled strokes, and while wet the canvas filter's specular lighting). The ledger's Name row sets `--entry-font` to the script, so the clear control and the echo share metrics; forced colours put it back to the display face.

The thumb press (R07.8.20): `thumb-ridges.ts` (pure, seeded, a 100 by 120 box: a loop core, a spiral whorl flattening towards the joint, arches below it, breaks and minutiae), `thumbprint.tsx` (the pad's soft rim as an alpha mask, a turbulence filter for wobble and patchy ink), `thumb-press.tsx` (`pressGeometry` from `PointerEvent.width`, `height` and `pressure`; `ThumbPress` with phases pressing, signed, lifted and faded: the dent, the skin's ridges in ink, the blood copy clipped by a circle from the core over the hold, the smudge copy, and a small drip canvas when signed at full motion) and `thumb-press.css`. `sign-button.tsx` keeps the gate and the one activation path and only adds the press state: placed from the pointer on down, updated on move, lifted on an early release, cancel, leave or a hold cut off, signed on the click that signs (a key or a reduced motion tap creates it signed), faded when the sign Promise settles while the page is still up.

`shared/email/deed-email.ts`:

```ts
export function deedEmail(props: DeedProps & { bookingUrl: string }): { subject: string; html: string; text: string };
```

Pure, table layout, 600 px column, inline styles, literal colours (the `--nd-*` hex values from the steering tables), system font stack with the serif fallback (no web fonts), no script, no remote image, the lead guest's name in a blood-coloured script-free span (a CSS colour; no image). `text` repeats every figure. Escaping of every prop is by one `esc()` helper tested with hostile strings.

Gallery: `src/features/gallery/gallery.tsx` gains a `DeedSection` ("Deed of stay and email") that builds `DeedProps` from `src/features/gallery/booked-demo.ts` (invented data: a fictional hotel name that is not a real brand, fictional guest name, fixed dates) and renders the `DeedOfStay` and an `<iframe sandbox="" srcDoc={deedEmail(...).html} title="Confirmation email preview">`. An empty `sandbox` attribute blocks scripts and forms. The CUES table gains the three new cues. The Booked_Demo makes no request.

CSP check: the `srcdoc` iframe has no `src`, so `frame-src` does not apply; its inline styles inherit the page's `style-src 'unsafe-inline'`. Verify in the browser pane before W5 closes; if a browser blocks it, render the email into a `<div>` in shadow DOM instead.

### Sound

`cues.ts` adds three definitions built from `thud()` and `noiseBuffer`: `hand-slap` (a damp thud plus a short noise slap, 0.3 s), `thumb-press` (a low soft press, 0.25 s), `door-tap` (one soft thud at reduced level, 0.25 s). `sound-state.ts` extends `SoundCue`. Tests: `engine.test.ts`'s op list, `sound-state.test.ts`, the gallery's `CUES`.

### Tests (W4)

`blood-engine.test.ts` (P07.7: equal frames for equal seeds; bead cap; merge conserves volume), `blood-canvas.test.tsx` (aria-hidden, no loop at reduced), `use-blood.test.ts` (loop stops on hidden and unmount), `canvas-guard.test.ts`, `page-turn.test.tsx` (navigates at once; cut at reduced; cap timer), `sign-button.test.tsx` and `sign-gate.test.ts` (P07.8), `ledger-page.test.tsx` and `ledger-field` cases (the echo is `aria-hidden`; the `Input` unchanged; `ledger-form.test.ts` untouched and green), `payment-page.test.tsx` (Pay still inactive; totals in ink), `deed-of-stay.test.tsx`, `deed-email.test.ts` (P07.9), `gallery` e2e.

## W5. Integration

Merge W2, W3, W4 into main in that order (W3 before W4 if the `door-tap` cue is wanted by the hall test; otherwise any order), resolve the shared files (`routes.tsx`, `gallery.tsx`, `cues.ts`, `sound-state.ts`, `search-door.css` if both W2 and W3 touch scene tokens), then:

1. Update `docs/design` notes and the steering that W0 amended so they describe what was built; update `status.md` and `docs/kiro-log.md`.
2. Run `npm test`, `npm run test:worker`, `npm run typecheck`, `npm run lint` (including `lint:tokens`), `npm run build` (bundle check; apply Owner decision 2 only if needed), `npm run e2e`.
3. Run axe at both levels on every page, a keyboard-only run through the whole flow, and Lights On runs in which every transition is a cut (amended 2026-11-22: reduced motion is Lights On only; a run with `prefers-reduced-motion: reduce` emulated shows Witching Hour still moving).
4. Manual: preview build in the browser pane, a screenshot of each scene at Witching Hour and at Lights On, and at phone width.
5. `ocr review --from main --audience agent` on the merged result; fix what applies.

## Testing strategy

- Property tests (fast-check, at least 100 runs, tagged `// Feature: ui-redesign, Property N: <title>`, identifier in the title, seeds saved as `examples`): P07.1 to P07.9 in the Requirements.
- Unit and component tests: blood engine, brand lamp, moon calendar keyboard, candle steppers, waiting hall states, camera timing, ledger hold-to-sign.
- e2e (Playwright, fixture mode): search to confirmation at both levels; Lights On cuts every transition, and the OS reduced-motion setting cuts none (amended 2026-11-22); keyboard-only through the whole flow; the performance spec's contracts unchanged.
- No test calls the live partner API; seeded generators, injected clock.

## Open for owner

Recorded at W5 (2026-11-21): what was built for each question. Items marked "still open" need the owner.

- Built: `door-tap` is its own cue (a third new cue beyond `hand-slap` and `thumb-press`), played through the shared `thud` helper at `DOOR_TAP_LEVEL` (0.35) so it adds no node outside the helper's cleanup. The waiting hall plays it for each arrival (paced one per 300 ms, queue bounded at 12 in `arrival-taps.ts`, and the cooldown survives a reset or remount), not only up to the sixth door as first written; the separate completion knock is unchanged. The gallery lists it as "A hotel answered". The existing `door-knock` was not reused.
- Built: the held hall is frozen. `HallStage` renders an inert, `aria-hidden` `Hall` from the held run (`findHeldRun`, a non-mutating lookup keyed on the room's own search, hotel and start time) with no effects, requests or cues. It also freezes the layout captured when the door opened (waiting slot count, creep, track offset, tilt in `hall-box.ts`) so nothing jumps at the start of the move, and it has no Walker. A live `ResultsScene` is not kept. A snapshot taken at another viewport size is stale and the move becomes a cut. The move has one lifecycle: the room signals ready (`useRoomReady`, `src/features/property/stage-signals.ts`) and later hands off (`StageReverse.handoff()`), and only a copy that ended and was handed off is kept over the restored hall. These signals live in `stage-signals.ts` and not in `HallStageApi`, so the shared `src/app` contract is unchanged.
- Built: the Deed of stay email lives in `shared/email/deed-email.ts` (with `shared/deed.ts` for the copy and date format), so the Worker can import it in phase 2. It is not wired to any send path yet. The gallery shows it in `src/features/gallery/email-preview.tsx` as `<iframe sandbox="" srcDoc>` with no `src`, so `frame-src` does not apply; it renders under `public/_headers` (checked in `e2e/gallery.spec.ts` at both levels). The frame is in the Tab order with a visible focus ring so a keyboard guest can scroll it. The email uses a serif system font stack in place of the house fonts, since email clients load none of them.
- Built: the page turn requests navigation at once, so the new page is already in place and paints under the cover. The cover is a veil that fades by opacity (`--nd-dur-2`) starting at 1080 ms, a smear wipe crosses from 600 ms, and a cap timer ends the whole turn at 1400 ms. Hands are printed at 0, 300 and 600 ms (three prints, spaced by the sound engine's 300 ms cue gate so each `hand-slap` is voiced; the spec's "up to four" is the ceiling). The turn is cut at reduced motion and at Lights On, ends on a Tab keydown, and a stage that mounts after the smear starts plays nothing.
- Still open: the hidden lamp's 24 px hit area is the documented exception to 44 px; the keyboard path is first-class. Confirm the owner accepts that on touch. The lamp's name says the next action, so it has no `aria-pressed` (R07.2.2, R07.2.4 amended at W5).
- Still open: whether the countersignature on the payment page counts as "the desk's" voice in words ("Countersigned by the night desk"). It is built that way.
- Still open: payment to confirmation. The page turn is wired in `payment-page.tsx` behind `staysInApp(start)`, which is false for a hosted checkout (a full-page redirect cannot carry the turn), so in phase 1 the turn there is unreachable until phase 2 wires the provider return and the confirmation route.
