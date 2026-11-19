# Kiro log

One row per meaningful Kiro session. This is the evidence for the hackathon write-up, so write what actually happened, including what Kiro got wrong and how it was corrected.

- Session type: `spec`, `vibe`, `bugfix spec`, `hook`, `mcp`, or `external` (work produced outside Kiro, such as the design tokens; see section 10 of `docs/handoff/00-plan.md`).
- Keep each cell to one sentence.
- The post-task hook appends rows for spec tasks automatically. Add rows by hand for vibe sessions.

| Date | Session type | Feature | What Kiro did | What was corrected |
|---|---|---|---|---|
| 2026-11-19 | spec | 01 foundation | Ran all foundation tasks: repo scaffold, Worker (session, rate limit, errors, health), SPA shell, API client, Vitest and Playwright stacks, CI, deploy and SDK bump workflows. Confirmed config keys against Cloudflare docs (cloudflareTest, ratelimits, secrets.required, SPA fallback). | Hono sends non-Error throws past onError, so a catchAll middleware was added after a property test found it. ESLint pinned to 9 for the jsx-a11y peer range. E2E needed ND_E2E and CLOUDFLARE_ENV because process.env does not override built vars. 'npm run dev' is one Vite process, since the Cloudflare plugin runs the Worker. |

