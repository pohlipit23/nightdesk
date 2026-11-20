# Token requests

Requests from Kiro for tokens that do not exist yet. Tokens are supplied by the owner; Kiro never edits the token or font files under `src/theme/`.

| Date | Requested by | Need | Nearest token used now | Status |
|---|---|---|---|---|
| 2026-11-20 | Kiro, design-system F3 | The dialog backdrop darkens the whole viewport, so it falls under R02.3.6 (no full-screen brightness change faster than half a second, at any level). It now fades over `--nd-dur-walk`, which is 1s at Dusk and Witching Hour but 0s (a cut) at Lights On and under reduced motion. Owner to decide: a duration token of at least 500ms that stays non-zero at Lights On and under reduced motion (an opacity fade, not movement), or an amended R02.3.6 that allows a cut for the scrim. | `--nd-dur-walk` | Open |
