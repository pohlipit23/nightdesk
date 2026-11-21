# Night Desk - hooks to create in Kiro

Create each hook inside Kiro with "Ask Kiro to create a hook", then commit the file Kiro writes under `.kiro/hooks/`. Do not hand-write hook JSON: the exact schema must come from Kiro.

Notes that apply to all hooks:

- Hook commands call npm scripts or Node scripts in `scripts/`, so they run on Windows PowerShell and in CI. No bash.
- A command hook that exits non-zero sends its error output back to the agent, which should then fix the problem.
- File triggers are expected to fire on changes the agent makes. Confirm this in the Kiro hooks docs when creating the first hook.
- After creating each hook, add a line to `docs/kiro-log.md` saying what it caught the first time it fired.

## 1. Token lint

| | |
|---|---|
| Trigger | File save |
| Matcher | `src/**/*.tsx`, `src/**/*.css` (excluding `src/theme/tokens.css`) |
| Action | Command: `npm run lint:tokens` |
| Why | Enforces the design language. The script (`scripts/lint-tokens.mjs`) fails on raw hex or rgb colours, raw px spacing, raw ms durations, any use of `--nd-neon` (the token is retired with the VACANCY sign), and any use of `--nd-blood-wet` outside the `RakedText` and `Tally` components. The error lists file, line and the token to use instead, so the agent self-corrects. |

## 2. Worker tests on save

| | |
|---|---|
| Trigger | File save |
| Matcher | `worker/**/*.ts`, `shared/**/*.ts` |
| Action | Command: `npm run test:worker` |
| Why | The backend holds the state machine and the partner client. A broken transition or schema should surface in the same session that caused it. |

## 3. Secret guard

| | |
|---|---|
| Trigger | Pre tool use, write tools |
| Matcher | Writes to `src/**`, `worker/**`, `shared/**`, `fixtures/**`, `docs/**`, `.kiro/**`, `wrangler.*`, `package.json`, `.github/**` |
| Action | Command: `node scripts/secret-guard.mjs` (reads the pending write from the hook input) |
| Why | The repo and `.kiro` are public. The script blocks the write if the content contains key-shaped strings, a bearer token, `.dev.vars` content, or a hostname from a deny list. Blocking before the write is safer than scanning after. |

The same script also blocks any agent write to the externally supplied token paths (`src/theme/tokens.css`, `src/theme/tokens.ts`, `src/theme/fonts.css`, `src/theme/fonts/**`) and tells the agent to file a request in `docs/handoff/token-requests.md` instead.

## 4. Deploy gate

| | |
|---|---|
| Trigger | Pre tool use, shell tools |
| Matcher | Commands containing `wrangler deploy` or `npm run deploy` |
| Action | Command: `node scripts/deploy-gate.mjs`, which runs typecheck and the full test suite and exits non-zero on any failure |
| Why | The live URL is what judges open. Nothing reaches it unless typecheck and tests pass. Show a blocked deploy in the demo video. |

## 5. Kiro log entry

| | |
|---|---|
| Trigger | Post task execution (spec tasks) |
| Matcher | All spec tasks |
| Action | Command: `node scripts/kiro-log.mjs`, which appends a row to `docs/kiro-log.md` with the date, spec name, task id and test result |
| Why | The submission write-up must describe how Kiro was used. The log is the evidence, written as the work happens. |

## 6. Accessibility check on agent stop (optional)

| | |
|---|---|
| Trigger | Agent stop |
| Matcher | Sessions that changed files under `src/` |
| Action | Agent prompt: "Review the changed UI files against `.kiro/steering/night-desk-design.md` and `.kiro/steering/copy-voice.md`. List any themed label without a plain accessible name, any state shown by colour alone, and any motion that ignores the fright dial." |
| Why | Catches theme rules that a script cannot check. Agent actions cost credits, so keep this one optional and disable it if credits run low. |

## 7. Daily UI SDK bump (not a file hook)

This is a GitHub Action plus a Kiro task, not a `.kiro/hooks` file.

| | |
|---|---|
| Trigger | Scheduled GitHub Action, once a day, until Dec 2 |
| Action | Update `@ui-sdk/react` and `@ui-sdk/core` to the latest beta, run typecheck, unit, Worker and e2e tests, and open a pull request with the result |
| On failure | Open the pull request as failing. In Kiro, start a session with the failing output and the changed docs under `node_modules/@ui-sdk/react/docs/`, and fix or pin back. |
| Why | The owner wants every UI SDK improvement before the freeze, without an untested upgrade breaking the app. Disable the workflow on Dec 2. |

## Created so far

Hooks 1 to 5 exist in `.kiro/hooks/`. Hook 6 is not created. Hook 7 has only its script, `scripts/sdk-bump.mjs`. A sixth file, `update-documentation-after-task.json`, runs an agent after each spec task to keep `.kiro/steering/status.md` current.
