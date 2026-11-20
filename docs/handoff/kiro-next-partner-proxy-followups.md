Context: on 2026-11-20 the sync in `docs/handoff/kiro-sync-2026-11-20.md` was done, except that `.kiro/settings/permissions.yaml` still needs the owner to remove `capability: all` and the machine path. Follow-up F1 (stream 410) is fixed by `.kiro/specs/stream-new-search-410/`. Read `.kiro/steering/status.md` first.

Task: work through follow-ups F2 to F14 under "Follow-ups from 2026-11-20 audit" at the end of `.kiro/specs/partner-proxy/tasks.md`. Tick each one only when done. Do not start briefs 04 to 06 or any foundation or design-system follow-up.

Rules for this session:

- Follow the conventions at the top of the partner-proxy `tasks.md`: colocated tests, fast-check with at least 100 runs and a `P03.n` tag for new properties, injected clock, fixture mode only, no deleted or weakened tests.
- Re-read `https://developers.altovo.io` before changing any partner field, header, unit or status (F6, F8, F9, F14 depend on it). Do not use any private source.
- F6 (fee structure) cannot be confirmed against the live API because the key is not available. Build it from the public portal and the fixtures, and leave the `contract:live` check as an open item in `status.md`.
- Changing behavior that a requirement states (F2, F9, F11) means updating that requirement in `requirements.md` first, and recording the change in the log.
- F10 and F11 change the OpenAPI document and error headers. Keep them in one pass.
- F5 adds a rate limit binding. Check the Cloudflare docs MCP for the config key, then add it to `wrangler.jsonc` and the test miniflare bindings.
- Group related tasks into a few commits-worth of changes, but run `npm run typecheck`, `npm run lint` and `npm test` after each group.
- Append one row per group to `docs/kiro-log.md` (session type `spec`), including anything Kiro got wrong.
- At the end, update `.kiro/steering/status.md` (open findings list) and report what is done and what is open.
