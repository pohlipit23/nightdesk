# Night Desk - follow-up plan from the end-to-end review (2026-11-26)

The review compared the product at `bfb16e3` (live at `https://nightdesk.09-09-09.com`, `/api/health` status ok, `fixtureMode` false, `paymentProvider` `stripe-test`) against `docs/handoff/00-plan.md`, the steering files and every spec in `.kiro/specs/`. It was read-only. Nothing was fixed.

Gate on this tree: `typecheck` and `lint` clean; `npm run test:worker` 711 passed; `npm test` 3133 passed and 2 failed under load (both passed when rerun alone); `npm run test:e2e` was not run here, but the live build is `bfb16e3`, so its CI deploy gate passed.

## Findings

### Not built (plan items)

- F1. Night Audit job (plan section 3 "Bookings", section 6 phase 2): staging bookings are never cancelled automatically. There is no cron trigger, no `scheduled` handler, no partner cancel call and no `cancelled` state. Every Stripe test payment on the live site now creates a real staging booking that stays booked. It is still open whether staging bookings reach a real hotel (plan section 9).
- F2. Partner API MCP server packaged as a Kiro Power (plan section 6 phase 2): not started. It counts toward the Technological Implementation criterion.
- F3. "Pay the ferryman" wait mechanic (plan section 4, M, phase 2): no ferry crossing while the booking confirms. The waiting notice on `/confirmation/:id` replaces it.
- F4. Coin drop cue on payment (plan section 4, sound row, M): there is no coin cue in `src/sound/cues.ts`.
- F5. Night porter (phase 2 "if time allows"), stretch items S2 to S5 (front-desk-search task 6), the confirmation email send path and hook 6 (accessibility check on agent stop) are not built.

### Docs and specs that contradict the build

- F6. `00-plan.md` wins over every steering file but still says: three fright levels with Dusk as the default (sections 3 and 4, retired by the UI redesign); "Refundable offers only" (section 3, the owner ruled that any rate can be booked); the booking saga runs on a Workflow (it runs on the Durable Object alarm).
- F7. `status.md`, `00-plan.md` (deploy note), `tech.md` (`PAYMENT_PROVIDER` row) and payment `tasks.md` (2.5, 3.5) say `test-balance` and "not deployed". Commit `a33b58d` switched `wrangler.jsonc` to `stripe-test` and that build is live, so a Stripe test key is set. Whether the live Stripe run (3.5) and the real staging booking (2.6) happened is not recorded. `status.md` also lists three uncommitted motion-audit files that are now committed.
- F8. Front-desk-search tasks 7.1 to 7.5 are unticked, but the code and tests are in place (the R04.8.2 test, `onFocus` in `stay-dates-field.tsx`, `goBack` in `e2e/search.spec.ts`).
- F9. Specs 05 and 06 requirements still need the "any rate can be booked" amendment that `status.md` calls for. UI redesign requirement R07 (line 211) still says Pay stays inactive with "Card payment opens in the next release".
- F10. `README.md`: "Judge instructions" is a placeholder, and the Status table says phase 2 is "Not started".
- F11. The Pay control's `data-agent-confirm` says "Charges the card and books the room", which is wrong for `test-balance`, where no card is used.
- F12. `docs/handoff/hooks.md` does not list the status-update hook (`update-documentation-after-task.json`).

### Security and compliance

- F13. `docs/asset-licences.md` does not exist. `security.md` requires it, and the build ships third-party fonts (Bodoni Moda, Newsreader, IBM Plex Mono, Meddon).
- F14. The live CSP has `img-src 'self' https: data: blob:`. `security.md` allows only our origin and the partner's image hosts.
- F15. The kiro-log hook (`scripts/kiro-log.mjs`) writes rows that name "unknown task" and an absolute local Windows path. The uncommitted change to `docs/kiro-log.md` deletes the 13 such rows, but the hook will write more.

### Test stability

- F16. Unit tests that fail only under load: `confirmation/index.test.tsx` (booking refused) and `payment/index.test.tsx` (payment did not go through) on this run, and `stay-gate` and `shell` earlier. The e2e load flakes are listed in payment `tasks.md` 4.2.

### Owner-only items still open

- F17. One real staging booking that checks non-lead guests with `title` and `last_name` null (spec 06 supplier risk). Manual browser pass at both levels and phone width (spec 05 task 5.5, UI redesign 5.5). Screen reader pass and contrast check (spec 05). The `BUMP_TOKEN` secret. Kiro credits before Dec 1. Staging destinations with refundable hotels.
- F18. Submission: the write-up (built from `docs/kiro-log.md`, covering specs, steering, hooks, MCP, property tests, custom agents and powers), the demo video under 3 minutes, and the Devpost entry. The freeze is Dec 2 and the deadline is Dec 4, 2:00 pm PT.

## Plan

### Task 1. Ferry crossing and image policy - F3, F14

- Build "Pay the ferryman" (plan section 4): the ferry crosses on `/confirmation/:id` while the stay is `paying` or `booking`, driven by the real stay state, at Witching Hour only (Lights On shows the plain waiting notice, no animation). It never delays the Deed.
- Tighten `img-src` in `public/_headers` to the partner image hosts.
- Tests: component tests for each state at both levels; extend `e2e/payment-flow.spec.ts` (axe, Lights On motion assertions).
- F4 (coin drop cue): open, see below.

F1 is dropped (owner, 2026-11-26): staging bookings do not need to be cancelled. F2 is dropped (owner, 2026-11-26): no partner API MCP server or Kiro Power. Record both in `00-plan.md` (section 3 "Bookings", the section 5 architecture diagram and section 6) and in `product.md` (phase 2 row) in task 2.

### Task 2. Make the docs match the build - F6 to F13, F15

- Amend `00-plan.md` (two levels, any rate bookable, Durable Object alarm instead of a Workflow, deploy note, the ferryman row), `status.md`, `tech.md`, payment `tasks.md`, front-desk-search `tasks.md` (verify, then tick 7.x), specs 05, 06 and 07 requirements, `README.md` (Status table and judge instructions with the test card), `hooks.md`, and the `data-agent-confirm` copy.
- Write `docs/asset-licences.md`.
- Fix `scripts/kiro-log.mjs` so it records a task name and a repo-relative path, then commit the log cleanup.

### Task 3. Test stability - F16

- Make the load-sensitive unit and e2e tests deterministic without weakening them. Pass: two full `npm test` and `npm run test:e2e` runs in a row with no failures.

### Task 4. Owner live checks and submission - F17, F18

- Run the live checks in F17 and record the results with no real booking code. Then freeze on Dec 2, record the video, and submit.

### Open decisions

- F4 (coin drop cue): "build the ferry crossing and drop sound" can mean build the coin drop cue or drop the sound item. Needs the owner's answer.

### Out of scope unless you say otherwise

- F5: night porter, stretch S2 to S5, the email send path, hook 6, and a Stripe webhook.
