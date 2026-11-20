Context: on 2026-11-20 Claude Code audited spec 01 foundation and fixed several issues outside Kiro (see the `external` rows in `docs/kiro-log.md` and `.kiro/steering/status.md`). Do not redo or revert that work.

Task: work through follow-ups F1 to F7 under "Follow-ups from 2026-11-20 audit" at the end of `.kiro/specs/foundation/tasks.md`. Tick each one only when done. Do not start briefs 04 to 06, and do not touch the partner-proxy or design-system follow-ups.

The seven tasks:

- F1. `/api/openapi.json` is not in `SESSION_EXEMPT`. Add it, cache the generated document, and rate-limit the route.
- F2. Add an e2e for Turnstile, then session, then retry.
- F3. Build the guest-facing error states from `design.md`: Turnstile help after 3 failures, room key gone cold, the 429 countdown. Read `.kiro/steering/night-desk-design.md` and `.kiro/steering/copy-voice.md` first, and load the UI SDK docs before writing any UI SDK code.
- F4. Make the ErrorBoundary cover the Shell itself.
- F5. Make siteverify check hostname and action.
- F6. Make `isLocalHost` accept `[::1]`.
- F7. Stop CI running twice on every push to main.

Rules for this session:

- Follow the conventions in the foundation `tasks.md`: colocated tests, property tests with fast-check at least 100 runs, fixture mode only, no deleted or weakened tests.
- Check the Cloudflare docs MCP before using any Cloudflare API, config key or package name (F1 rate limit binding, F5 siteverify response fields, F7 workflow triggers are GitHub, so check the GitHub Actions docs there).
- F1 and F5 change behavior a requirement states. Update the requirement in `requirements.md` first and record it in the log.
- Turnstile keys come only from `wrangler.jsonc` vars. Dev and e2e builds use Cloudflare's published test keys. Do not change that.
- F3 changes visible text. Use plain staff voice per `copy-voice.md`, keep each themed label paired with a plain accessible name, and obey the fright dial.
- The e2e for F2 must run at all three fright levels where it touches the shell.
- Run `npm run typecheck`, `npm run lint` and `npm test` after each group, and `npm run test:e2e` after F2 and F3.
- Append one row per group to `docs/kiro-log.md` (session type `spec`), including anything Kiro got wrong.
- At the end, update the open findings list in `.kiro/steering/status.md` and report what is done and what is open.
