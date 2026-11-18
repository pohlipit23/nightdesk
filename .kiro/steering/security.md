---
inclusion: always
---

# Night Desk - security

This repo is public and the `.kiro` folder is committed. Treat every file as readable by anyone.

## Secrets

- The partner API key never reaches the browser, the repo, a log line or an error message. It exists only as the `PARTNER_API_KEY` Worker secret and in the local `.dev.vars` file.
- No secrets in `.kiro/` (including `.kiro/settings/mcp.json`), Wrangler `vars`, source, tests, fixtures, docs, commit messages or CI logs.
- MCP servers that need a token use `${VAR}` interpolation. The value stays in the local environment.
- `.dev.vars*` and `.env*` are gitignored. Never commit them. Never weaken those ignore rules.
- Never add `.kiro` or any sub-folder of it to `.gitignore`. The hackathon rules disqualify entries that do.
- If a secret is ever committed, stop and tell the owner. The key must be rotated; removing the commit is not enough.

## Private sources

- Never copy code, data, hostnames, identifiers, comments or examples from any private repository into this one.
- The partner API client is written only from the public developer portal at `https://developers.altovo.io`.
- Do not commit recorded responses from the live partner API. Fixtures are written by hand with invented data.
- Do not commit real booking codes, supplier references or correlation ids.

## Guest data

- Do not log request or response bodies that contain guest details (names, email, phone, address). Log route, status, duration and correlation id only.
- Guest details are stored only where the flow needs them: in the `StaySession` Durable Object for the life of the stay. Do not copy them to caches, analytics or error reports.
- Responses containing guest details carry `Cache-Control: no-store`.
- Payment card data is never handled by Night Desk. Card entry happens on the payment provider's hosted page (phase 2). Do not add card fields.

## Abuse control

- Every `/api/*` route except `POST /api/session` and `GET /api/health` requires a Turnstile-verified, signed session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`).
- Apply the Rate Limiting binding keyed on the session id.
- Creating a stay places a supplier hold. Limit how many stays one session can create per hour.
- Validate every input with a schema. Reject unknown fields on write routes.

## Content and assets

- Fixtures contain invented people and invented hotels only.
- No real hotel brand names, logos or photos in committed assets, fixtures, screenshots or docs. Live content from the partner API is shown at runtime only.
- Sounds are synthesized or CC0. Fonts are open-licensed and self-hosted. Record the licence of any third-party asset in `docs/asset-licences.md`.
- Never state that a real named hotel is haunted.

## Browser

- Set a Content Security Policy that allows only our own origin, the Turnstile script origin, and image hosts used by the partner API content.
- Do not put the session id, guest details or stay ids in URLs that could be shared, except the stay id on the stay's own pages.
- Text from the partner API (hotel names, descriptions, policies) is untrusted. Render it as text, never as HTML.

## Before finishing any task

Check that the diff contains no key-shaped strings, no `.dev.vars` content, no private hostnames and no real personal data.
