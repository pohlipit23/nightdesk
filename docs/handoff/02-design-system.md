# 02 - Design system

## Goal

Give Night Desk its costume as a system, not as one-off styling: themed wrappers over UI SDK components built on externally supplied design tokens, the fright dial that scales motion and sound, a synthesized sound engine, and a lint script that keeps every screen on-token. Every later screen is built only from these parts, and every costume element keeps a plain accessible name.

## Out of scope

- The design tokens themselves. `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` are built outside Kiro (in Claude Code, by the owner) and are read-only here. See section 10 of `00-plan.md`.
- Feature screens (briefs 04 to 06). This brief ships parts and a gallery route, not flows.
- The coin drop cue and ferry animation (phase 2 payment).
- Stretch visuals: guest ghosts, moon almanac, fog map (brief 04 stretch list).

## Requirements

### Story 1 - Consume the supplied design tokens
As Kiro, I want to build on one externally supplied source of truth for every visual value so the look stays coherent across specs.

- R02.1.1 THE SYSTEM SHALL treat `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css` and `src/theme/fonts/` as externally supplied and read-only, and SHALL NOT create, edit, reformat or regenerate them.
- R02.1.2 THE SYSTEM SHALL expose the supplied tokens to Tailwind v4 through its theme layer in `src/theme/global.css` so utilities resolve to tokens, not to Tailwind defaults.
- R02.1.3 THE SYSTEM SHALL use the token names exactly as they appear in the supplied files (prefix `--nd-`) and SHALL NOT rename, alias or duplicate them.
- R02.1.4 IF the token files are missing when this spec starts THEN THE SYSTEM SHALL stop and ask the owner; IF a component needs a token that does not exist THEN THE SYSTEM SHALL append the request to `docs/handoff/token-requests.md`, use the nearest existing token, and mark the spot with a `TODO(token)` comment instead of using a raw value.
- R02.1.5 THE SYSTEM SHALL use only the font families declared in the supplied `fonts.css` and SHALL NOT add a font family or a third-party font request.

### Story 2 - Themed wrappers over UI SDK
As a feature author, I want ready-made Night Desk components so I never style a raw primitive in a feature folder.

- R02.2.1 THE SYSTEM SHALL provide wrappers in `src/components/` for Button, Field, Input, Combobox, Date Picker, Number Input, Select, Listbox, Carousel, Dialog, Alert Dialog, Tabs, Toast and Progress.
- R02.2.2 THE SYSTEM SHALL style wrappers only against UI SDK `data-slot` and state attributes (such as `data-open`, `data-selected`, `data-invalid`) and SHALL NOT change component behavior, keyboard handling or ARIA output.
- R02.2.3 WHEN a wrapper renders a popup part (Combobox list, Select list, Date Picker content, Dialog) THE SYSTEM SHALL fully style it so no browser default popover styling is visible.
- R02.2.4 THE SYSTEM SHALL import `@ui-sdk/*` packages only inside `src/components/`; feature folders import the wrappers.
- R02.2.5 WHEN a Button `onClick` returns a Promise THE SYSTEM SHALL show a pending state until it settles and SHALL ignore further presses while pending.

Kiro: read the docs bundled with the installed version (`node_modules/@ui-sdk/react/docs/llms.txt` and the skill under `node_modules/@ui-sdk/core/skills/`) before writing any wrapper. The library is a fast-moving beta; do not rely on memory or invent props.

### Story 3 - Fright dial
As a guest, I want to choose how much atmosphere I get, and to be safe by default if I prefer reduced motion.

- R02.3.1 THE SYSTEM SHALL offer three dial levels: `lights-on`, `dusk` and `witching-hour`, shown in the header on every route as a single control with the accessible name "Fright level" and visible labels "Lights On", "Dusk", "Witching Hour".
- R02.3.2 THE SYSTEM SHALL default to `dusk`, and SHALL default to `lights-on` when `prefers-reduced-motion: reduce` matches and no choice is stored.
- R02.3.3 WHEN the guest changes the level THE SYSTEM SHALL set `data-fright="<level>"` on the root element before the next paint and persist the choice under the localStorage key `nd-fright` (all storage access wrapped in try/catch).
- R02.3.4 WHILE `prefers-reduced-motion: reduce` matches THE SYSTEM SHALL set `data-motion="reduced"` on the root and apply the Lights On motion profile at every dial level; sound still follows the dial.
- R02.3.5 THE SYSTEM SHALL apply the per-level behavior in the Design table (ambient motion, transition length, cue volume, ambient bed volume).
- R02.3.6 THE SYSTEM SHALL never, at any level, change the luminance of any region more than 3 times in one second, and SHALL never show a full-screen sudden image or sound.

### Story 4 - Sound engine
As a guest, I want quiet sounds that tell me what just happened, and a mute control I can always find.

- R02.4.1 THE SYSTEM SHALL create the `AudioContext` lazily on the first user gesture (pointer down or key down) and SHALL produce no sound before it.
- R02.4.2 THE SYSTEM SHALL synthesize all phase 1 cues in code with Web Audio nodes, with no audio files: `desk-bell`, `key-jingle`, `pen-scratch` (each 1.5 seconds or shorter) and the looping `ambient-lobby` bed.
- R02.4.3 THE SYSTEM SHALL show a sound control in the header on every route with the accessible name "Sound" and a pressed state; WHEN muted THE SYSTEM SHALL bring master gain to zero within 100 ms.
- R02.4.4 THE SYSTEM SHALL persist the mute state under `nd-sound`; the default is unmuted, with cue and bed volumes taken from the dial level.
- R02.4.5 WHILE the document is hidden THE SYSTEM SHALL suspend the ambient bed, and SHALL resume it with a 2 second fade when the document is visible again and sound is unmuted.
- R02.4.6 THE SYSTEM SHALL cap master gain at 0.5 and SHALL play the same cue at most once per 300 ms.
- R02.4.7 IF Web Audio is unavailable or `resume()` is rejected THEN THE SYSTEM SHALL turn every `play` call into a no-op without throwing or logging an error to the guest.

### Story 5 - Token lint
As the entrant, I want off-token styling caught by a script that an agent hook and CI can both run.

- R02.5.1 WHEN `npm run lint:tokens` runs THE SYSTEM SHALL scan `src/**` outside `src/theme/` and exit 1 if it finds a raw color literal (hex, `rgb()`, `hsl()`, `oklch()` or a named color in a style value).
- R02.5.2 THE SYSTEM SHALL also exit 1 when a file outside `src/components/` imports from `@ui-sdk/`.
- R02.5.3 WHEN violations exist THE SYSTEM SHALL write one line per violation to stderr as `path:line: message`, so a hook can feed the output back to the agent.
- R02.5.4 THE SYSTEM SHALL run the token lint in CI as part of `npm run lint`.

### Story 6 - Focus, contrast and plain names
As a guest using a keyboard or screen reader, I want the costume to never hide what a control is.

- R02.6.1 THE SYSTEM SHALL draw a visible focus ring at least 2 px thick in the `ectoplasm` token on every focusable element, with at least 3:1 contrast against adjacent colors, at every dial level.
- R02.6.2 THE SYSTEM SHALL keep body text contrast at 4.5:1 or higher and large text and control boundaries at 3:1 or higher, at every dial level.
- R02.6.3 THE SYSTEM SHALL give every interactive target a hit area of at least 44 by 44 CSS pixels.
- R02.6.4 THE SYSTEM SHALL give every control a plain accessible name that states its function ("Search hotels", not "Ring the bell"); costume wording may appear as visible decoration next to it.
- R02.6.5 WHEN a costume heading is shown THE SYSTEM SHALL show its plain meaning next to it ("Skeletons in the closet" with "Taxes and fees").
- R02.6.6 THE SYSTEM SHALL mark purely decorative costume elements `aria-hidden="true"` and keep them out of the tab order.

### Story 7 - Component gallery
As a reviewer, I want one page that shows every part in every state.

- R02.7.1 THE SYSTEM SHALL serve a `/gallery` route (marked `noindex`) that renders every wrapper in its default, hover, focus, pending, invalid, disabled and open states.
- R02.7.2 THE SYSTEM SHALL include the fright dial, the sound control and one button per sound cue on the gallery.
- R02.7.3 WHEN the e2e suite runs THE SYSTEM SHALL open `/gallery` at each dial level and assert zero serious or critical axe violations.

## Design

### Files

```
src/theme/tokens.css, tokens.ts, fonts.css, fonts/   (supplied externally, read-only)
src/theme/global.css, motion.css                     (Tailwind theme mapping, base styles, keyframes)
src/theme/fright.ts            (level store, root attributes, media query listener)
src/components/*.tsx           (one wrapper per UI SDK component)
src/components/FrightDial.tsx, SoundToggle.tsx, CostumeHeading.tsx
src/sound/engine.ts, cues.ts, useSound.ts
src/features/gallery/Gallery.tsx
scripts/lint-tokens.mjs
```

### Palette and type

Not defined here. The supplied token files are the authority for names and values, and the design-language steering file describes the intended direction (lamp-lit lobby at night; deliberately not pine and gold, and not a wine-red scale). Wherever this brief says `neon`, `ectoplasm`, `brass` or `danger`, read it as the role and use the matching `--nd-` token from the supplied files.

### Per-level behavior

| | Lights On | Dusk | Witching Hour |
|---|---|---|---|
| Ambient motion (fog, flicker, sway) | off | subtle | full |
| Transitions | opacity only, 150 ms max | 250 ms | up to 400 ms |
| Cue volume (of master) | 40% | 70% | 100% |
| Ambient bed volume | off | 20% | 40% |

### Data shapes

```ts
export type FrightLevel = "lights-on" | "dusk" | "witching-hour";
export type SoundCue = "desk-bell" | "key-jingle" | "pen-scratch";   // phase 2 adds "coin-drop"
export interface SoundEngine {
  unlock(): void;                     // called from the first gesture
  play(cue: SoundCue): void;          // no-op if locked, muted or unavailable
  setAmbient(on: boolean): void;
  setMuted(muted: boolean): void;
  setLevel(level: FrightLevel): void;
}
export interface FrightProfile { ambientMotion: "off" | "subtle" | "full"; maxTransitionMs: number; cueGain: number; bedGain: number }
```

### Sound engine states

```mermaid
stateDiagram-v2
  [*] --> Locked
  Locked --> Ready: first user gesture (unlock)
  Locked --> Unavailable: no Web Audio
  Ready --> Muted: setMuted(true)
  Muted --> Ready: setMuted(false)
  Ready --> Suspended: document hidden
  Suspended --> Ready: document visible, 2 s fade in
  Ready --> Unavailable: resume rejected
  Unavailable --> [*]
```

### Error handling

| Condition | What the guest sees in costume | Plain meaning | Recovery |
|---|---|---|---|
| Web Audio missing or blocked | Sound control shows "Sound unavailable" | Browser cannot play audio | None needed; all cues are silent no-ops |
| localStorage blocked | Nothing | Preferences are not remembered | Defaults apply on each visit |
| A web font fails to load | Nothing | Fallback font shown | Automatic through `font-display: swap` |
| UI SDK part renders with unstyled popup after a beta bump | Gallery e2e check fails | Styling drifted | Fix wrapper against the new `data-slot` names; bump stays unmerged |

## Non-functional

- Tokens and global CSS under 20 KB gzipped. No animation runs on layout properties; use `transform` and `opacity`.
- Ambient effects pause when the tab is hidden and use no more than one continuously animating full-viewport layer.
- Sound synthesis uses under 5% of one CPU core on a mid-range laptop while the bed plays.
- WCAG 2.2 AA for contrast, focus visibility, target size, and no flashing above 3 per second.

## Correctness properties

- P02.1 (R02.3.2, R02.3.4) For any combination of stored level, reduced-motion setting and dial input, the resolved motion profile is Lights On whenever reduced motion is set, and the resolved level is always one of the three levels.
- P02.2 (R02.3.5, R02.4.6) For any level and mute state, effective cue gain and bed gain are within 0 to 0.5, and both are 0 when muted.
- P02.3 (R02.4.1, R02.4.7) For any sequence of `play`, `setMuted`, `setAmbient` and `setLevel` calls made before `unlock` or after failure, no audio node is created and no call throws.
- P02.4 (R02.5.1) For any generated source line containing a raw color literal outside `src/theme/`, the lint script reports it; for any line using only token references, it reports nothing.
- P02.5 (R02.4.6) For any timed sequence of `play(cue)` calls, the same cue starts at most once per 300 ms.

## Dependencies

- Brief 01 (shell header slots, test stack, CI).
- The externally supplied token files in `src/theme/` (section 10 of `00-plan.md`). This spec cannot start without them.
- Used by briefs 04, 05 and 06.

## Decisions already made (do not change)

- UI SDK (`@ui-sdk/react`) for all interactive components; Tailwind v4; one design-tokens file.
- Design tokens and fonts are built outside Kiro and are read-only in this repo for Kiro.
- Tone: eerie and witty. Zero jump scares, zero strobes. The haunting never slows the booking.
- Fright dial with three levels: Lights On, Dusk, Witching Hour, driven by `prefers-reduced-motion` and user choice.
- Sound is synthesized with Web Audio or CC0 samples only, silent until the first user gesture, mute always visible.
- Never use: a light/dark reveal as the concept, a flashlight cursor, a skull favicon swap, a red "RUN" flash, or the prior entry's pine, gold and wine-red look.

## Open questions

- None on palette or typefaces: they arrive with the supplied token files. Missing tokens go to `docs/handoff/token-requests.md`.
- Sound defaults to unmuted after the first gesture (R02.4.4). Confirm with the owner, or switch the default to muted.
