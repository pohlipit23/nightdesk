---
inclusion: fileMatch
fileMatchPattern: ["src/**/*.tsx", "src/**/*.css"]
---

# Night Desk - design language

Tokens live in #[[file:src/theme/tokens.css]].

## Tokens are supplied externally

The design tokens are built outside Kiro, by the owner in Claude Code. These paths are read-only for you: `src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css`, `src/theme/fonts/`.

- Never create, edit, reformat or regenerate them.
- They are the authority for token names and values. If a table below differs from the files, the files win and this document is out of date.
- If the files are missing, stop and ask the owner. Do not invent a substitute.
- If you need a token that does not exist, append the request to `docs/handoff/token-requests.md`, use the nearest existing token, and leave a `TODO(token)` comment. Never fall back to a raw value.

The tables below describe the intended direction, for understanding and review.

## Setting

The lamp-lit lobby of a grand old hotel, long after midnight. Polished wood, brass fittings, a paper ledger, one neon sign outside the window. The staff are courteous, unhurried and slightly too calm. Deadpan and eerie, never gory, never loud.

## Colour tokens

| Token | Value | Use |
|---|---|---|
| `--nd-ground` | `#14101a` | Page background, near-black aubergine |
| `--nd-ground-raised` | `#1e1826` | Cards, panels, popovers |
| `--nd-ground-sunken` | `#0d0a12` | Wells, inputs, the closet interior |
| `--nd-line` | `#3a3044` | Borders and dividers |
| `--nd-bone` | `#e9e1cf` | Primary text |
| `--nd-bone-dim` | `#b5ac9a` | Secondary text |
| `--nd-brass` | `#b8924a` | Primary actions, keys, fittings |
| `--nd-brass-bright` | `#d9b66b` | Hover and active on brass |
| `--nd-brass-dim` | `#7a6234` | Disabled brass, empty key hooks |
| `--nd-parchment` | `#efe6d0` | Ledger and deed surfaces |
| `--nd-ink` | `#1a1420` | Text on parchment |
| `--nd-neon` | `#ff4d6d` | The VACANCY sign only. Nowhere else. |
| `--nd-ecto` | `#9df2c4` | Focus rings and the selected state |
| `--nd-ember` | `#e8834f` | Errors and warnings |

Do not introduce pine green, gold plus wine red, or blood red as a theme colour.

## Typography

All fonts are open-licensed and self-hosted (no third-party font requests).

| Token | Font | Use |
|---|---|---|
| `--nd-font-display` | Fraunces | Headings, the sign, prices |
| `--nd-font-ui` | Instrument Sans | Body, controls, labels |
| `--nd-font-mono` | IBM Plex Mono | Ledger entries, booking codes, ticket text |

Do not use Crimson Text or Space Grotesk. Body text is at least 16px. Line length stays under 75 characters.

## Scales

- Spacing: `--nd-space-1` to `--nd-space-8` = 4, 8, 12, 16, 24, 32, 48, 64 px.
- Radius: `--nd-radius-1` 2px, `--nd-radius-2` 4px, `--nd-radius-3` 8px, `--nd-radius-pill`.
- Duration: `--nd-dur-1` 120ms, `--nd-dur-2` 240ms, `--nd-dur-3` 480ms, `--nd-dur-ambient` 6s or longer.

## Token rule

Every colour, spacing value, radius, font and duration in a component comes from a token. No raw hex, rgb, px spacing or ms values in `.tsx` or component CSS. `npm run lint:tokens` enforces this.

## The fright dial

Set as `data-fright` on `<html>`. The token values for motion change per level; components never branch on the level themselves.

| Level | Value | Motion | Sound default |
|---|---|---|---|
| Lights On | `lights-on` | No ambient motion. Opacity transitions only, at most `--nd-dur-1`. Sign is steady. | Off |
| Dusk (default) | `dusk` | Slow ambient glow, cycle of 4s or longer. Transitions up to `--nd-dur-2`. | Off until enabled |
| Witching Hour | `witching` | Fog drift, sign buzz, ink bleed on the ledger. Transitions up to `--nd-dur-3`. | On after first gesture |

- `prefers-reduced-motion: reduce` forces the Lights On motion profile at every level.
- At every level: nothing flashes more than once per second, no full-screen brightness change, no sudden loud sound, nothing appears unprompted over the content.
- The dial and a mute control are always visible in the header.

## Styling UI SDK parts

- Target `data-slot` and state attributes (`data-open`, `data-selected`, `data-invalid`, `data-disabled`). Do not rely on generated class names.
- Popups (menu, select, combobox, date picker content) keep browser defaults until styled. Style every one.
- Use `data-starting-style` and `data-ending-style` for enter and exit transitions.
- Never remove a part's ARIA attributes or keyboard handling to achieve a look.

## Accessibility

- Focus is always visible: a 2px `--nd-ecto` ring with a 2px offset.
- Text contrast meets WCAG AA at every fright level. `--nd-neon` and `--nd-brass` are approved on `--nd-ground` only.
- Every themed label has a plain accessible name. See `copy-voice.md`.
- State is never shown by colour alone. Empty key hooks also say "Unavailable".
- Touch targets are at least 44 by 44 px.

## Costume mechanics and their data

| Element | Shows | Data source |
|---|---|---|
| VACANCY sign | Search progress; NO VACANCY on empty results | Streaming search `progress` 0 to 1 |
| Key rack | Room offers; empty hooks are unavailable | Offers for the property |
| Closet | Taxes and on-site fees | `price_info.tax_amount`, property `fees`, `onsite_payments` |
| Curse clause | Free-cancel deadline and later costs | `cancellations[]`, `free_cancellation_deadline` |
| Price shift | Changed price needing acknowledgement | `price_changed`, prebook re-check |
| Guest ledger | Required guest fields | Dynamic fields from the API |
| Restless spirits | Wait with countdown | 429 `Retry-After`, timeouts |

## Good and bad

Good:
- The sign lights V, A, C as progress passes 1/7, 2/7, 3/7, and exposes `role="progressbar"` with the real value.
- The closet button reads "Open the closet", has the accessible name "Show taxes and fees", and the total is visible before it is opened.
- A sold-out room is a dimmed hook with the text "Unavailable".

Bad:
- A decorative ghost that drifts across the results and carries no data.
- A price hidden until the guest clicks a themed control.
- `color: #b8924a` in a component instead of `var(--nd-brass)`.
- A modal that resists closing, or copy that pretends the booking failed.
- Neon pink used for a button because it looks good.
