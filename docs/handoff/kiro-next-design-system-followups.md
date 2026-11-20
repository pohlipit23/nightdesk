Context: on 2026-11-20 Claude Code audited spec 02 design-system and committed it (see the `external` rows in `docs/kiro-log.md` and `.kiro/steering/status.md`). Do not redo or revert that work.

Task: work through follow-ups F1 to F10 under "Follow-ups from 2026-11-20 audit" at the end of `.kiro/specs/design-system/tasks.md`. Tick each one only when done. Do not start briefs 04 to 06, and do not touch the partner-proxy or foundation follow-ups.

Do F7 first. Features 04 to 06 will use the Tailwind utility names, so fix them before anything else builds on them.

The ten tasks:

- F7. Fix the double-prefixed Tailwind utility names (`--radius-radius-1`, `--font-font-ui` and so on), R02.1.2.
- F1. Gallery: show hover, focus, invalid and disabled states for every wrapper, and show Combobox, Date Picker and Alert Dialog open, R02.7.1.
- F2. Marks at height 40 draw a glyph only about 28 px tall, because padding and trail room are counted in the height. Make the glyph the stated height, R02.8.15.
- F3. The dialog backdrop fades over `--nd-dur-2`. Whole-viewport changes need `--nd-dur-walk`, R02.3.6.
- F4. Audio unlock uses the first `pointerdown`, which is not user activation on touch devices. Unlock on `click`, `keydown` and `touchend` too, R02.4.4.
- F5. The carousel indicator has no target size, and tabs and toast actions have no minimum width, R02.6.3.
- F6. Scope the global `header` and `main` selectors in `global.css` to the shell.
- F8. Token lint gaps: test files and fixtures are skipped, multi-line declarations are missed, `.jsx` files are not scanned, and HTML entities are flagged as hex.
- F9. `DialogContent` always adds a Close button. Let a caller omit it.
- F10. The gallery toast "The total is now 412." has no currency.

Rules for this session:

- Before writing or changing any UI SDK code, read `node_modules/@ui-sdk/react/docs/llms.txt` and the skill in `node_modules/@ui-sdk/core/skills/`. Do not write UI SDK code from memory.
- `src/theme/tokens.css`, `tokens.ts`, `fonts.css` and `fonts/` are read-only. If a token is missing, file a request in `docs/handoff/token-requests.md`. The secret guard hook blocks writes to those paths.
- Follow the conventions in the design-system `tasks.md`: colocated tests, property tests with fast-check at least 100 runs, no deleted or weakened tests.
- Changing a requirement's stated behavior (F2, F3, F5) means updating `requirements.md` first and recording it in the log. The lint exemptions in F8 must stay limited to `tokens.css` and `tokens.ts` for the restricted tokens.
- The three open design questions in `.kiro/steering/status.md` (`--nd-gouge` versus R02.8.9, the RakedText motion flag, the primary Button using `--nd-blood` at Lights On) belong to the owner. Do not decide them. If a task touches one, stop and ask.
- Check every change at all three fright levels (`lights-on`, `dusk`, `witching-hour`) and with `prefers-reduced-motion: reduce`. Run axe on the gallery.
- Run `npm run typecheck`, `npm run lint` and `npm test` after each group, and `npm run test:e2e` after F1, F2, F5 and F9.
- The CPU use of the ambient bed is still a manual check. Leave it open in `status.md` unless you can measure it.
- Append one row per group to `docs/kiro-log.md` (session type `spec`), including anything Kiro got wrong.
- At the end, update the open findings list in `.kiro/steering/status.md` and report what is done and what is open.
