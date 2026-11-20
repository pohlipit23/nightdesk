# Token requests

Requests from Kiro for tokens that do not exist yet. Tokens are supplied by the owner; Kiro never edits the token or font files under `src/theme/`.

| Date | Requested by | Need | Nearest token used now | Status |
|---|---|---|---|---|
| 2026-11-20 | Kiro, design-system F3 | The dialog backdrop darkens the whole viewport, so it falls under R02.3.6 (no full-screen brightness change faster than half a second, at any level). It now fades over `--nd-dur-walk`, which is 1s at Dusk and Witching Hour but 0s (a cut) at Lights On and under reduced motion. Owner to decide: a duration token of at least 500ms that stays non-zero at Lights On and under reduced motion (an opacity fade, not movement), or an amended R02.3.6 that allows a cut for the scrim. | `--nd-dur-walk` | Open |
| 2026-11-21 | Kiro, guest-ledger-and-payment-page lane B | 15px type for the stay summary rows and the curse clause (mock `.d-facts`, `.d-bill`). | `--nd-text-2` (16px) | Open |
| 2026-11-21 | Kiro, guest-ledger-and-payment-page lane B | 17px button type for the primary stay action (mock `.d-book`). | `--nd-text-3` (18px) | Open |
| 2026-11-21 | Kiro, guest-ledger-and-payment-page lane B | The mock's hot total colour `--hot` (#ff6a58) for the stay total and the charging step; it fails contrast on parchment. | `--nd-ink` on parchment, `--nd-bone` on the dark | Open |
| 2026-11-21 | Kiro, guest-ledger-and-payment-page lane B | Flat key-fob colours for the hold badge (mock `.d-fob.ok`: #8a6a2c ground, #fff7e6 text). | `--nd-brass-plate` with `--nd-ink` | Open |
| 2026-11-21 | Kiro, guest-ledger-and-payment-page lane B | A warning surface for a hold under five minutes and for the price shift banner. | None: the words carry the urgency, the banner uses parchment with a `--nd-blood` rule; no new hue | Open |
| 2026-11-21 | Kiro, guest-ledger-and-payment-page lane B | A rule width for the 3px double and solid rules (summary foot `.d-foot`, section messages, banner edge). | Raw `3px` as in the mock | Open |
| 2026-11-21 | Kiro, guest-ledger-and-payment-page lane B | A nail-head size for the nail on brass plates (3px head, 1px soft edge), shared with the search door plate. | `calc(var(--nd-space-1) - 1px)` inside `var(--nd-space-1)` | Open |
