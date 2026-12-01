---
inclusion: fileMatch
fileMatchPattern: ["src/**/*.tsx", "src/**/*.css"]
---

# Night Desk - design language

Tokens live in `src/theme/tokens.css`.

Direction: "The Residential Floor, raked". Decided by the owner over design rounds 3 to 9. It replaces the lamp-lit lobby. The working mockup is `docs/design/residential-floor-mockup.html`; open it in a browser to see every scene and state described here. Where this document and the mockup differ on a value, this document wins. Where they differ on a requirement, the handoff briefs win.

## Rules to apply first

1. Never edit `src/theme/tokens.css`, `tokens.ts`, `fonts.css` or `fonts/`. Use tokens only; no raw colour, spacing, radius, font or duration values. (amended 2026-11-21, UI redesign): the UI redesign workstream W1 edits `tokens.css`, `tokens.ts` and `fright.ts` once, to remove Dusk, under `THEME_CHANGE_APPROVED=true` (the owner's approval for the items in `docs/plans/2026-11-21-ui-redesign-plan.md`, "Rules changed"). After that the rule stands as written. (amended 2026-11-22, owner feedback, under `THEME_CHANGE_APPROVED=true`): one more face is added for the name signed in blood: `--nd-font-script` in `tokens.css`, `tokens.ts` and `global.css`, a note in `fonts.css`, and `fonts/nd-blood-script-*.woff2` with `fonts/OFL-meddon.txt`; its `@font-face` lives in `src/components/blood/blood-script.css`. After that the rule stands as written.
2. Every raked value is drawn by `RakedText` or `Tally` and has an equal plain-text twin in the DOM. The drawing is `aria-hidden`.
3. Never raked: labels, errors, counts, cancellation terms, tax lines, the reserve bar total, the ledger and payment pages. Those are typeset.
4. Anything that carries no data is scenery: `aria-hidden`, non-interactive, never over content, absent at Lights On.
5. Never draw on, caption or add invented text to a hotel's photograph or text, and never imply a count the data lacks.
6. Branch on `data-fright` only where this document allows, in one place per difference. Motion comes from tokens, not from level checks.
7. Style UI SDK parts through `data-slot` and state attributes. Keep their ARIA and keyboard behaviour.
8. Keep the flat list and keyboard path complete at every level. The haunting never blocks or slows the booking.

## Tokens are supplied externally

The design tokens are built outside Kiro, by the owner in Claude Code. These paths are read-only for you: `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css`, `src/theme/fonts/`.

- Never create, edit, reformat or regenerate them.
- They are the authority for token names and values. If a table below differs from the files, the files win and this document is out of date.
- If the files are missing, stop and ask the owner. Do not invent a substitute.
- If you need a token that does not exist, append the request to `docs/handoff/token-requests.md`, use the nearest existing token, and leave a `TODO(token)` comment. Never fall back to a raw value.

The tables below describe the intended direction, for understanding and review. Use token names, not the hex values, in code.

## Setting

One floor of a grand old hotel, long after something went wrong on it. A single corridor: damask wallpaper gone dark and torn, brass nobody polishes, a carpet with a trail down the middle, a lamp over each door. The guest is alone in it. Every door is a hotel. Behind each door is something that answers by raking its replies into the wood.

The night staff still do the talking (see `copy-voice.md`): dry, exact, unbothered. What they are describing is no longer calm. The pictures carry the horror; the words stay deadpan.

Blood, damage and a presence in the house are part of this direction. They are set dressing for the house only. See "What the house may touch". (amended 2026-11-21, UI redesign): blood is also an interface material on the pages after the hall (entries written in running blood, prints on the glass, a signed deed). See "Blood as a material".

## The three scenes

| Scene | Route | What the guest sees |
|---|---|---|
| The search door | `/` | A door, close up, at the mouth of the hall. The place, dates, guests and filters are raked into it. |
| The hall | `/results` | A first-person corridor. One door per property, alternating left and right, each under a brass blade sign. Walking is browsing. |
| The room door | `/hotel/:id` | The inside of that property's door, close up. Photographs show through four gashes. Offers are keys beside raked totals. |

Moving from the hall to a room is one continuous move: the view turns to the door, the door swings in, the view pushes through. (amended 2026-11-21, UI redesign): that move is the hall's own camera, not a copy of the door drawn over the room page (see "The redesigned scenes"). The ledger and payment pages keep the parchment and ink surfaces from the tokens below, with no hall imagery, and now carry the signed-in-blood motif.

## The redesigned scenes (amended 2026-11-21, UI redesign)

Owner UAT 2026-11-21 picked these. The spec is `.kiro/specs/ui-redesign/`; the plan is `docs/plans/2026-11-21-ui-redesign-plan.md`. At Lights On none of them is drawn: the same controls appear plain.

| Scene or motif | What the guest sees | Data it carries |
|---|---|---|
| The talking board (search door) | An arc of letters over the real destination field; a planchette glides to each typed letter, and the matches lie along the bottom edge. Nights are moons, darker inside the stay. Guests are candles (tall per adult, tapered per child, one candelabra per room). Stars are pricked into a corner; sort is set as corner words. | The typed destination, the stay dates, the guest counts, the checked stars. The real Combobox, date inputs, number inputs, checkboxes and select stay and keep their keyboard behaviour. |
| Light under the doors (hall, while it searches) | Six shut doors with a strip of light under each; a pair of feet shadows crosses the strips; a strip stays warm once its hotel has answered. The waiting doors become the real doors without a cut. | Hotels received so far, and search progress. The creep stays off until the search is complete. |
| The camera walk-in (hall to room) | One move in the hall: walk to the opened door, turn to its side, the leaf swings, push through into lamplight, and the room rises out of the light. Back plays it in reverse. | The opened door and its side. At most 1.6 s; a cut under reduced motion, on a reload or a shared link. |
| Hands on the glass (between later pages) | Up to four bloody prints on a glass layer, then a smear wipe to the next page. | None. It covers the screen while the route changes and never blocks a press. About 1.4 s; a cut under reduced motion. |
| Signed in blood (ledger, payment, deed) | The ledger is the "Terms of residence": what the guest types is also written in running blood above the field; the other guests are "With" lines; Continue is a thumbprint held to sign (Enter or Space signs at once). Payment is the same contract, countersigned. The confirmation is the "Deed of stay", with the same words in the confirmation email. (amended 2026-11-22, ledger and payment layout, the owner's pick option D): the ledger is one parchment sheet, a short contract: its heading in small capitals over a heavy ink rule, one sentence of contract from the held stay's real room, hotel and nights, then entries as rows (a small mono label on the left: Name, Letters to, With; the value on an ink rule to its right), each value written in blood on its rule with drips from the letters, and at the foot a thumbprint of concentric ridges that forms in blood while held, with "Press and hold your thumb here to sign and go to payment" beside it. Errors are dried-brown notes in the margin. Payment is the same sheet with the entries dried, then the money, dates and terms in normal type, and the guest's thumbprint beside "Countersigned by the night desk". (amended 2026-11-22, owner feedback): the guest's name is written in a handwritten blood script (`--nd-font-script`, with the blood ink filter's soaked edge and wet sheen, and the drips); the thumbprint is a real thumb press: a thumb pad's print presses in at the contact point, sized by the reported contact and pressure, the paper dents, blood spreads from the ridges over the hold, and a smudged print stays on the sheet. Payment is now its own page, a leaf of the hotel's old book of accounts by candlelight: a vignette and a wavering flame, foxed ruled paper with a double margin rule in old blood, faint notes coming up in the margins, the name in the blood script, the total as "Balance owing" over a double rule, and the desk's countersignature sealed in wax with blood running from it. While payment is closed, "Skip payment (demo)" shows the Deed as a demonstration, stamped "Demonstration - not a booking", booking and charging nothing. | The typed lead guest values; the deed's facts (hotel, dates, total, code, terms) stay typeset. |

- Money, dates, deadlines, policy terms and anything else the guest must read exactly stay typeset in ink, never in blood.
- The page turn covers the screen, which the Accessibility rule "nothing appears unprompted over the content" would otherwise forbid. It is allowed because the guest's own step prompts it, it ends on a timer cap, it never swallows a press, it never flashes more than once per second or to white, and it is a cut under reduced motion and at Lights On.
- A typed field always shows exactly what the guest typed in plain type. The blood is an `aria-hidden` echo above it, as a raked word is. (amended 2026-11-22, ledger and payment layout): the blood echo now sits on the entry's own rule, in the place of the control's text. The control is still the real `Input` or `Select`, focusable, named and with every attribute, with its glyphs made clear at Witching Hour only (never at Lights On or in forced colours, where its own ink text is the entry). What the echo draws is exactly what was typed, never altered, never cased.
- (amended 2026-11-22, ledger and payment layout) An error on the ledger is a dried-brown note in the margin under its entry (italic, a bar on its inner edge, words carrying it), never ember text under a boxed field; the ember token stays for errors elsewhere.
- The Deed and its email are designed now and wired in phase 2 (owner decision 1, 2026-11-21); they are viewable in `/gallery` and through a fixture-only booked demo.

## Blood as a material (amended 2026-11-21, UI redesign)

Blood used to be scenery marks only. It is now also a material for the interface, under these rules.

- Shapes are beads, runs, sheets, prints and smears. Never a face, a wound, a body or a person. (amended 2026-12-01, owner): faces, wounds and detailed bodies are now allowed in the house's imagery and in scares at Witching Hour, never over a hotel's photograph or text, never over the money, dates or terms, and absent at Lights On. See the scare rule in `product.md`.
- It is drawn in `src/components/blood/` only, by one engine (a pure seeded drip simulation), one canvas and one SVG filter. No feature draws its own blood.
- Colours come from `--nd-blood`, `--nd-blood-wet` and `--nd-blood-dry`, read through computed style and CSS `var()`. No colour literal in a component.
- It is `aria-hidden`, non-interactive, below content and never over a control. It is never drawn on or over a hotel's photograph or text, and never placed so that it reads as part of a named hotel.
- It runs only at full motion with a visible document. Under reduced motion it is still (a dried state) or absent; at Lights On it is absent.
- Raked marks (`RakedText`, `Tally`) still never use a canvas, a typeface or an image file.
## Colour tokens

| Token | Value | Use |
|---|---|---|
| `--nd-ground` | `#050303` | Page and stage background, the dark at the end of the hall |
| `--nd-ground-raised` | `#120a07` | Bars, panels, popovers, the top strip of a scene |
| `--nd-ground-sunken` | `#0b0605` | Wells, inputs, the gap under a door |
| `--nd-line` | `#3a2114` | Borders and dividers on dark surfaces |
| `--nd-bone` | `#e9dcc0` | Primary text on dark |
| `--nd-bone-dim` | `#cdbf9f` | Secondary text on dark |
| `--nd-brass` | `#b08a3e` | Plates, signs, studs, keys, fittings |
| `--nd-brass-bright` | `#d4b160` | Labels on dark, hover and active on brass |
| `--nd-brass-dim` | `#6a5020` | Disabled brass, thin rules |
| `--nd-parchment` | `#e6d9bc` | Paper surfaces: notices, the ledger |
| `--nd-ink` | `#1d130b` | Text on parchment and on brass |
| `--nd-wood` | `#2e1a10` | Door and panel wood, top of the grain gradient |
| `--nd-wood-deep` | `#180c06` | Door and panel wood, bottom of the grain gradient |
| `--nd-raw` | `#e6c98f` | Raw wood under the varnish. The colour of every raked mark at rest. |
| `--nd-damask` | `#4b4a22` | Wallpaper ground |
| `--nd-damask-figure` | `#58572c` | Wallpaper figure |
| `--nd-blood` | `#7d0b10` | The primary action button. Old stains. A signed name or print drawn dry on a page (amended 2026-11-21, UI redesign). |
| `--nd-blood-wet` | `#d91822` | A raked mark the guest has chosen, or a filter that is on. Marks only, never running text. (amended 2026-11-21, UI redesign): also allowed in `src/components/blood/` and in the ledger, payment and confirmation features, for blood drawn as a mark (a running line, a print, a drip). Never body text, never money or terms. (Was `#cf1420`, which gave 2.97:1 on `--nd-wood`; now 3.23:1.) |
| `--nd-blood-dry` | `#4a0508` | Trails, handprints, pooled blood in the scenery |
| `--nd-ecto` | `#9df2c4` | Focus rings. Nothing else. |
| `--nd-ember` | `#e8834f` | Errors and warnings |
| `--nd-nail` | `#1a100a` | Nail and screw heads on plates |
| `--nd-gouge` | `#050201` | The dark copy under each raked sliver |
| `--nd-damask-shade` | `#34351a` | Wallpaper leaf, the darker figure |
| `--nd-lamp`, `--nd-lamp-core`, `--nd-lamp-dying` | `#ffb464`, `#ffe0a8`, `#dc5032` | Lamplight in the hall (scenery). Apply alpha with `color-mix()`. |
| `--nd-shade` | `#000000` | Vignettes and cast shadow in the hall, at low alpha through `color-mix()` |
| `--nd-carpet`, `--nd-carpet-trim`, `--nd-ceiling` | `#2a0a0d`, `#3a2b12`, `#1c150f` | Hall runner, its border stripes, the ceiling |
| `--nd-scrim` | `rgb(3 1 1 / 0.92)` | Dialog backdrop |
| `--nd-veil` | `rgb(8 4 3 / 0.74)` | A dark well over wood: inputs and chips on a door |

- `--nd-neon` is retired with the VACANCY sign. It is not defined. Do not use it.
- Brass surfaces use `--nd-brass-plate`, never a flat fill. Its darkest stop keeps `--nd-ink` at 4.5:1.

### Surfaces

Recipes that need raw colour live in the tokens as whole background values. Use them as background layers; add your own lamplight layer on top with `color-mix(in srgb, var(--nd-lamp) 16%, transparent)`.

| Token | What it is |
|---|---|
| `--nd-brass-plate` | The three-stop brass gradient for plates, signs, studs and keys |
| `--nd-brass-stud` | Radial brass for knobs and round fittings |
| `--nd-wood-grain` | Varnished door wood: vignette, grain and the `--nd-wood` to `--nd-wood-deep` gradient |
| `--nd-raw-edge` | Raw wood at a broken edge (round the gashes) |
| `--nd-damask-pattern` with `--nd-damask-tile` | The wallpaper tile. Use as `var(--nd-damask-pattern) 0 0 / var(--nd-damask-tile), var(--nd-damask)` |
| `--nd-photo-grade` | The `filter` that grades a hotel photo like lamplight. It is `none` at Lights On, so components never branch on the level for it. |
- Do not introduce new accent hues. Blue, green and purple belong to nothing in this house except the focus ring.

## Typography

All fonts are open-licensed and self-hosted (no third-party font requests).

| Token | Font | Use |
|---|---|---|
| `--nd-font-display` | Bodoni Moda | Headings, brass plates and signs, labels in small capitals, totals in the reserve bar |
| `--nd-font-ui` | Newsreader | Body, controls, captions, all small print |
| `--nd-font-mono` | IBM Plex Mono | Ledger entries, booking codes |
| `--nd-font-script` (amended 2026-11-22, owner feedback) | Night Desk Blood Script (a subset of Meddon, renamed, SIL OFL 1.1) | Only the lead guest's name signed in blood (the ledger's Name row, the payment page's name, the Deed's signature) and the payment page's `aria-hidden` margin notes. One weight, never synthesised, loaded lazily with the blood components. Never a label, a heading, money, a date or a term. |

- Raked marks are not a font. They are drawn. See "Raked marks".
- Do not use a novelty horror typeface (dripping, scribbled or distressed display faces) anywhere. The round 7 mockup tried one and it was rejected.
- Body text is at least 16px. Nothing is smaller than 14px. Line length stays under 75 characters.
- Weights shipped: Bodoni Moda 500 and 700, Newsreader 400 and 600, IBM Plex Mono 400 and 600, through `--nd-weight-regular` 400, `--nd-weight-medium` 500, `--nd-weight-semibold` 600, `--nd-weight-bold` 700. No italics are shipped.
- Type size: `--nd-text-1` to `--nd-text-8` = 14, 16, 18, 20, 24, 30, 36, 48 px (set in rem). Body is `--nd-text-2`; nothing goes under `--nd-text-1`.
- Leading: `--nd-leading-tight` 1.05 (display), `--nd-leading-snug` 1.2 (labels, plates), `--nd-leading-body` 1.5. Tracking: `--nd-tracking-caps` 0.14em for small capitals, `--nd-tracking-label` 0.08em. Line length: `--nd-measure` 68ch.
- Raked mark height: `--nd-mark-1` to `--nd-mark-4` = 40, 56, 80, 112 px.

## Scales

- Spacing: `--nd-space-1` to `--nd-space-8` = 4, 8, 12, 16, 24, 32, 48, 64 px.
- Sizes: `--nd-target-min` 44px, `--nd-focus-width` 2px, `--nd-focus-offset` 2px.
- Radius: `--nd-radius-1` 2px, `--nd-radius-2` 4px, `--nd-radius-3` 8px, `--nd-radius-pill`.
- Duration: `--nd-dur-1` 120ms, `--nd-dur-2` 240ms, `--nd-dur-3` 480ms, `--nd-dur-walk` 1s, `--nd-dur-ambient` 6s or longer.
- `--nd-dur-walk` is for scene moves only: one step down the hall, and each of the two phases of walking in (the turn, then the push through). Walking in takes at most 1.6s in total.
- Easing: `--nd-ease-out` (arriving), `--nd-ease-in-out` (ambient light), `--nd-ease-walk` (a step down the hall), `--nd-ease-swing` (a door swinging in).
- Opacity: `--nd-opacity-struck` 0.55 for a raked mark that cannot be chosen (4:1 on wood).

### Shadow

| Token | Use |
|---|---|
| `--nd-shadow-1` | Small fittings: knobs, door numbers |
| `--nd-shadow-2` | Plates and tabs nailed to wood |
| `--nd-shadow-3` | Signs, notices, boards |
| `--nd-shadow-4` | Popovers, menus, floating chips |
| `--nd-shadow-up` | Bars pinned to the bottom edge |
| `--nd-shadow-bevel` | The edge of a brass plate. Combine with an elevation: `box-shadow: var(--nd-shadow-bevel), var(--nd-shadow-2)` |
| `--nd-shadow-keyline` | A 1px `--nd-line` keyline inside a control |
| `--nd-shadow-panel` | Door panel moulding |
| `--nd-shadow-ring` | Brass ring round a bored hole (room thumbnails) |
| `--nd-shadow-focus` | Dark halo behind the focus ring. See "Accessibility". |

### Layers

`--nd-z-below` -1, `--nd-z-scenery` 1, `--nd-z-content` 2, `--nd-z-raised` 3, `--nd-z-scene` 10, `--nd-z-bar` 20, `--nd-z-popover` 30, `--nd-z-dialog` 40, `--nd-z-toast` 50. Scenery always sits under content.

### Motion per level

`tokens.css` changes these values by `data-fright` (and the `data-motion="reduced"` block, which `fright.ts` writes only at Lights On; amended 2026-11-22, owner ruling: there is no `prefers-reduced-motion` block any more). Components use the tokens and never check the level.

| Token | Witching Hour (amended 2026-11-21, UI redesign; whatever the OS motion setting, amended 2026-11-22) | Lights On (the only motion-free profile, amended 2026-11-22) |
|---|---|---|
| `--nd-dur-1` | 120ms | 120ms |
| `--nd-dur-2` | 240ms | 120ms |
| `--nd-dur-3` | 480ms | 120ms |
| `--nd-dur-walk` | 1s | 0s (a cut; do not wait for `transitionend`) |
| `--nd-ambient-state` | `running` | `paused`. Use as `animation-play-state` on every ambient animation. |
| `--nd-motion-travel` | 1 | 0. Multiply every movement distance by it, so Lights On is opacity only. |

`tokens.ts` exports the same values as numbers for timers in `motionByLevel` (amended 2026-11-22: `reducedMotion` is removed; Lights On's profile is the motion-free one).

(amended 2026-11-21, UI redesign) Motion audit: movement is still `transform` and `opacity` only, with one exception. Canvas animation is allowed in `src/components/blood/` only, and only while the motion flag is `full` and the document is visible; it is still and absent under reduced motion and at Lights On. A guard test keeps `getContext(` and `requestAnimationFrame` out of the rest of `src/`.

Corners in this house are square or nearly so: `--nd-radius-1` for buttons and plates, `--nd-radius-pill` only for studs and key fobs.

## Token rule

Every colour, spacing value, radius, font and duration in a component comes from a token. No raw hex, rgb, px spacing or ms values in `.tsx` or component CSS. `npm run lint:tokens` enforces this.

The hall's 3D geometry (segment depth, wall height, perspective) is the one exception. Those numbers live as named constants in a single module of the search feature, and nowhere else.

## Raked marks

The signature of this direction. A raked mark is a claw gouge through dark varnish into raw wood.

What is raked:
- On the search door: the place the guest typed and the dates. Guests are tally marks, one per guest. Filters are typeset controls. (The price ceiling field was removed from the door; amended 2026-11-21, owner UAT.) The mockup also rakes a rating and a breakfast filter and papers over the doors of filtered hotels; those are illustrations only. Brief 04 lists the real filters, which the partner API applies, so a filtered search simply has fewer doors.
- On the room door: the total of each offer.

What is never raked: labels, captions, errors, counts, cancellation terms, tax lines, the total in the reserve bar, anything on the ledger or payment pages. Those are typeset.

How a mark is drawn:
- A digit is up to seven strokes and a letter up to fourteen, on the skeleton of a segment display. A to Z, 0 to 9 and the plus sign are supported.
- Each stroke is three parallel slivers, tapered to a point at both ends, the middle one longest. Each has a dark copy offset down and right as its shadow.
- Strokes overshoot their ends and wobble by a few degrees. The wobble is seeded by the text, so the same text always looks the same.
- The whole word leans about 11 degrees.
- Resting colour is `--nd-raw`. A mark the guest has chosen, or a filter that is switched on, is `--nd-blood-wet`. A mark that cannot be chosen is raked through again corner to corner and dimmed.
- When a value first appears or changes, its strokes arrive one after another. At Lights On and under reduced motion they are simply there.

Rules:
- One shared component draws every mark (`RakedText`, with `Tally` for counts). No feature draws its own.
- Every raked value has the same value as real text in the DOM for assistive technology, and the drawing is `aria-hidden`. Where a sighted guest could misread it (currency, units, a date), a typeset caption sits beside it.
- A typed field always shows exactly what the guest typed in plain type. The raked word is an echo of the field, never the field itself.
- Draw at most 12 characters. Longer text is shown in type only.
- Accents are dropped in the drawing only, never in the text.
- Marks are at least 40px tall. They are graphics, so they need 3:1 contrast against the wood, not 4.5:1.

## What the house may touch

The haunting belongs to the Night Desk's house. It never belongs to a partner's hotel.

- Never add to, alter or caption a hotel's name, description, amenities, policies or prices with anything invented.
- A hotel's photograph may be framed or masked by the house (the gashes in the door) and graded like lamplight. Nothing may be drawn into it or over it.
- The whole, ungraded photograph is always one action away (the full-size dialog), and is the default at Lights On.
- No figure, blood or damage is ever placed so that it reads as part of a named hotel.
- Never imply a count the data does not contain: rooms left, sold-out rooms, other guests looking.

## Scenery

Scenery is everything in the house that carries no data: the figure at the far end of the hall, the trail on the carpet, footprints, handprints, torn wallpaper, scratches, the slumped shape by a door, fingers at an edge.

- It is `aria-hidden`, never focusable, never interactive.
- It never covers content or a control, and never moves across content.
- It may change while the light is down or while the guest is looking elsewhere. It never jumps at the guest. (amended 2026-12-01, lift scare): a scare is the exception, under the scare rule in `product.md`: at Witching Hour only, over a page that is already loaded, announced and usable, ended by any click or key, at most 2.5 s (amended 2026-12-01, owner: was 1.5 s). The first one is the lift's scare on `/confirmation/:stayId` (`.kiro/specs/lift-scare/`).
- It is absent at Lights On.
- No faces, no wounds, no bodies in detail. Silhouettes, hands, marks and stains only. (amended 2026-12-01, lift scare): faces, wounds and detailed bodies are allowed at Witching Hour (owner, 2026-12-01, see `product.md`), never on or over a hotel's photograph or text and never over the money, dates or terms. The lift's scare shows a face behind the gate bars.
- It is never aimed at the guest in words. `copy-voice.md` still bans threats, gore in copy and anything about not leaving.

## The fright levels (amended 2026-11-21, UI redesign)

Set as `data-fright` on `<html>`. There are two levels, Lights On and Witching Hour; Dusk is removed, and a stored `dusk` reads as Witching Hour. The token values for motion change per level; components never branch on the level for motion. Presentation differences listed here are the only branches allowed, and each lives in one place.

| Level | Value | Presentation | Motion | Sound default |
|---|---|---|---|---|
| Lights On | `lights-on` | Results are a flat list, not a hall. Prices and search values are typeset, not raked. Photographs are whole and ungraded. No scenery, no blood. | No ambient motion. Opacity transitions only, at most `--nd-dur-1`. | Off |
| Witching Hour (default) | `witching-hour` | The hall, the raked marks, the gashes, and the scenery changes, on every page (amended 2026-11-21, owner UAT). The hall: the figure stands nearer from the first door with its eyes clearly lit, steps nearer while the guest is idle and the fog closes in behind it (doors beyond it are not drawn); one bare lamp near the figure, not a door's Lamp, dies once. The room door, the ledger and the payment page: a guttering lamp glow and a darker edge on the scene; the room door's photographs take a deeper grade; the ledger and payment paper is aged at the edge and scratched in its margin; parchment notices are scorched at the edge. The chosen mark runs. | Slow ambient light, cycle of 4s or longer. Control transitions up to `--nd-dur-2`. Scene moves use `--nd-dur-walk`. Plus the changes above. Every glow cycle and fade takes at least a second; all of it is still under reduced motion. | On after first gesture |

- (amended 2026-11-21, owner UAT) The Witching Hour page touches are scenery: decoration only, never over content or a control, absent at Lights On. They branch on the scenery flag, which the Shell mirrors as `data-scenery` on `<main>`, in one stylesheet (`src/app/witching-hour.css`); the hall's own changes live in the hall. The ledger and payment pages stay typeset: nothing on them is raked.
- (amended 2026-11-22, owner ruling: "ignore the OS setting, always animate") The operating system's reduced-motion setting is ignored. `prefers-reduced-motion: reduce` changes nothing: a first visit starts at Witching Hour with full motion, and Witching Hour always plays its motion. Lights On, behind the brand lamp, is the documented way to stop the motion: it is the only level with the motion-free profile, where walking and walking in become cuts. Accessibility trade-off, accepted by the owner: a guest whose system asks for reduced motion sees the full motion until they turn the lights on; the lamp's name says it stops the motion. Wherever this document says "under reduced motion" it now means at Lights On (the motion flag is `reduced` only there).
- At every level: nothing flashes more than once per second, no full-screen brightness change faster than half a second, no sudden loud sound, nothing appears unprompted over the content. (amended 2026-12-01, lift scare): at Witching Hour a scare under the scare rule in `product.md` may break the last three: it may cover the page for at most 2.5 s (amended 2026-12-01, owner: was 1.5 s), change the full-screen brightness quickly and play a sudden loud cue, but never more than three brightness changes in any one second (so under three flashes, WCAG 2.3.1), never a flash to white, and any click or key ends it. At Lights On the rule stands as written.
- The brand lamp and a mute control are always in the header. (amended 2026-11-21, UI redesign): the lamp is a real `<button>` over the dot of the i in "Night Desk", named "Lights on, plain list, no motion" at Witching Hour (amended 2026-11-22: the name says it also stops the motion) and "Lights off, the hall" at Lights On (the name says the next action, so it has no `aria-pressed`; the dot is lit through `data-on`). It is hidden in plain sight (a drawn dot) but always in the tab order, always focusable, and never removed. There is no segmented dial.
- The hall is one view of the results list. The flat list is the same data and the same controls, and is what keyboard and screen reader users operate at every level.

## Styling UI SDK parts

- Target `data-slot` and state attributes (`data-open`, `data-selected`, `data-invalid`, `data-disabled`). Do not rely on generated class names.
- Popups (menu, select, combobox, date picker content) keep browser defaults until styled. Style every one. Popups are `--nd-ground-raised` with `--nd-bone` text and a `--nd-brass-dim` rule.
- Use `data-starting-style` and `data-ending-style` for enter and exit transitions.
- Never remove a part's ARIA attributes or keyboard handling to achieve a look.
- A raked value is a display laid over an ordinary SDK control. The control keeps its own text, role and keyboard behaviour.

## Accessibility

- Focus is always visible: a 2px `--nd-ecto` ring with a 2px offset, over the dark `--nd-shadow-focus` halo (`outline: var(--nd-focus-width) solid var(--nd-ecto); outline-offset: var(--nd-focus-offset); box-shadow: var(--nd-shadow-focus)`). Without the halo the ring is 1.06:1 on parchment.
- Text contrast meets WCAG AA at every fright level. `--nd-blood-wet` is approved for marks only. `--nd-brass-bright` is approved for text on `--nd-ground`, `--nd-ground-raised` and wood. Text on brass or parchment is `--nd-ink`.
- Every themed label has a plain accessible name. See `copy-voice.md`.
- State is never shown by colour alone. A chosen mark also says so in type; a mark that cannot be chosen also says why.
- Touch targets are at least 44 by 44 px. (amended 2026-11-21, UI redesign): the one exception is the brand lamp, whose hit area is 24 by 24 px (it sits on a dot); its keyboard path is first-class, and it must pass axe at both levels. In the hall on a narrow screen, the whole side of the view that the current door is on opens that door.
- Everything the hall can do is available without it: walk on, step back and open the door are buttons, and the results list exists in the DOM.
- A scene change moves focus to that scene's heading. Leaving a room returns focus to the door the guest came through.

## Costume mechanics and their data

| Element | Shows | Data source |
|---|---|---|
| Lamps down the hall | Search progress, one lamp per door found | Streaming search `progress` 0 to 1, exposed as `role="progressbar"` |
| Door and blade sign | One property: name, lowest bookable total, guest rating | Search results |
| Raked word and dates | What the guest searched for | The search form's own values |
| Tally marks | Number of guests | The search form's own values |
| Gashes in the room door | The photo viewport | Property and room images |
| Room plates | Groups of offers that share the same room | Offers, grouped by room |
| Key beside a raked total | One offer | Offers for the property |
| Total raked through | An offer that cannot be booked | `non_refundable`, passed deadline, missing terms, expiry |
| Closet | Taxes and on-site fees | `price_info.tax_amount`, property `fees`, `onsite_payments` |
| Curse clause | Free-cancel deadline and later costs | `cancellations[]`, `free_cancellation_deadline` |
| Price shift | Changed price needing acknowledgement | `price_changed`, prebook re-check |
| Guest ledger | Required guest fields | Dynamic fields from the API |
| Restless spirits | Wait with countdown | 429 `Retry-After`, timeouts |
| Threshold strips (hall, waiting) (amended 2026-11-21, UI redesign) | Hotels that have answered so far | Hotels received, `min(count, 6)` |
| Planchette letters (amended 2026-11-21, UI redesign) | The typed destination | The destination field |
| Moons (amended 2026-11-21, UI redesign) | The nights of the stay | The stay dates |
| Candles (amended 2026-11-21, UI redesign) | Adults and children per room | The guests fields |
| Signed entries (amended 2026-11-21, UI redesign) | The lead guest's typed values | The ledger's own fields |

Anything not in this table is scenery and follows the scenery rules.

## Good and bad

Good:
- The lamp over each door comes on as that result arrives, and a `role="progressbar"` carries the real value.
- The guest types "Lisbon". The field shows "Lisbon" in type, and LISBON is raked into the door above it, hidden from screen readers.
- An offer's total is raked beside its key, with the same total as real text, the currency in type, and "Free cancellation until 12 Dec, 23:59" in type under it.
- The closet button reads "Skeletons in the closet", with the plain subtitle "Taxes and fees", and the total is visible before it is opened.
- A non-refundable offer is visible and priced, raked through, not selectable, and says why in type.
- At Lights On the same page is a plain list with typeset prices and whole photographs.
- The guest types "Anna" in the ledger. The field shows Anna in plain mono type and ANNA runs in blood above it, hidden from screen readers. The total beside it is typeset ink. (amended 2026-11-21, UI redesign)

Bad:
- A raked label, a raked error message, or a raked total in the reserve bar.
- A price or a cancellation term that can only be read from a drawing.
- Blood, a figure or a handprint drawn into a hotel's photograph, or placed where it reads as that hotel's.
- Scenery that crosses the content, blocks a button, or lunges at the guest.
- A dripping or scribbled display font. (amended 2026-11-22, owner feedback): the blood script `--nd-font-script` is a handwritten face, not a display font: it signs the guest's name and nothing else, and its drips are drawn by the blood canvas, never part of the face.
- `color: #cf1420` in a component instead of `var(--nd-blood-wet)`.
- A door that says "2 left" when the search returned no such number.
- A total, a date or a cancellation term written in blood. A face, a wound or a body in the blood. Blood across a hotel's photograph. Canvas animation outside `src/components/blood/`. (amended 2026-11-21, UI redesign)
- A modal that resists closing, or copy that pretends the booking failed.
