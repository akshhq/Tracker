# Progress · 30 December 2026

## Linked preparation goals

Added an owner-only label link, topic and standalone counters, a Goals checklist grouped by project and a Today shortcut. The UI uses current task state, including offline changes. The acknowledgement transaction moves counts into the goal only after the companion verifies the local archive. No task text or history was added to the goal table.

Ran `npm ci`, `npx playwright install chromium`, Prettier, `npm run verify` and `npm run worker:check` on Windows with Node 24, telemetry disabled and the example configuration for the emulator. Passed 15 TypeScript, 10 Python and 8 Chromium tests plus Miniflare. Verified offline check and uncheck on mobile, responsive layout, reconnection, partial failure rollback, stale acknowledgement, replay and owner-only visibility. Checked the private backup and companion sync separately from development data.

## Unified workspace

Replaced the secondary document, toolbar and onboarding with Tracker routes and one workspace. Today combines quick entry, routines and a timeline. Calendar uses the task editor and includes event creation, search, hours and month views. The daily planner, All tasks, countdown, stopwatch and personal settings reuse existing data. Plain one-off entries use task revisions and the archive workflow. Existing series and calendar records keep the private sync format. No changes to D1, the Worker or the companion are needed for this release.

Used Node 24 on Windows in a clean directory. Ran `npm ci`, `npx playwright install chromium`, Prettier, `npm run verify` and `npm run worker:check` with metrics disabled and the example Worker configuration. The local checks passed 13 TypeScript, 10 Python and 8 Chromium tests plus Miniflare. Reviewed synthetic phone and desktop screenshots. Tested quick entry through All tasks and Calendar, event creation through Today, completion and reopening, conflict recovery, an offline subpath reload, calendar files, backups and archival.

## Earlier planner import

Integrated the supplied planner as a second Vite entry inside the locked Tracker workspace. Ported all eight screens, local assets, text and voice controls, dates, workouts, timers, reminders, backups and calendar tools. Added task projection, explicit task drafts, a private planner API, offline revisions, retries and conflict resolution. No owner profile, journal, real task or device state is included in the public build.

On Windows in a clean release directory with Node 24, ran `npm ci`, `npx playwright install chromium`, Prettier, `npm run verify` and `npm run worker:check` with telemetry disabled and the example config. Passed 13 TypeScript, 10 Python and 8 Chromium tests plus Miniflare. Checked synthetic desktop and mobile views, two independent browser contexts, conflict recovery, backups, ICS deduplication, linked task completion and reopening, and an offline reload of the built planner under the configured project subpath. Listed the remote migrations separately before rollout.

## Reopening completed tasks

Added Undo, the Completed filter and owner-only reopening before archival. The companion delays browser archival for a minute and reconciles interrupted acknowledgements. Local History supplies a command for creating a fresh copy after archival.

On Windows with Node 24, used a clean release directory with `npm ci` and `npx playwright install chromium`. Ran `npm run verify` (11 TypeScript, 10 Python and 6 Chromium tests), Prettier, Ruff and `npm run worker:check` with metrics disabled and the example config. Tested offline undo and reload, recurrence, archived copies, stale acknowledgement and interrupted sync. The Miniflare test checks owner and companion permissions and rejects reopening an acknowledged ID.

The checklist release passed [Linux CI](https://github.com/akshhq/Tracker/actions/runs/52415262321) and [Pages publishing](https://github.com/akshhq/Tracker/actions/runs/52415323539).

## Inline checklists and system reminders

Show topics beneath their parent tasks in the task list, plan and timer. Search includes checklist titles. Repeated slots share a single checklist and expand on demand. Saved topics, manual progress and task identities are unchanged. Online and offline edits use the existing revision queue. A confirmation guards against archiving a task with unchecked items.

Desktop push returned HTTP 201 after the Worker fix. The updated service worker requests persistent system notifications where supported, preserves private lock-screen text and restores the inbox after sign-in. The browser test injects a synthetic push into the installed worker and intercepts the system notification call. This checks notification content and options independently of actual OS display.

## Production rollout

The [Linux verification](https://github.com/akshhq/Tracker/actions/runs/52412369178) and [manual Pages release](https://github.com/akshhq/Tracker/actions/runs/52412455142) passed for 239961f. Verified HTTP 200 for all static files, the manifest scope, a real owner sign-in, the dashboard and the companion heartbeat. Checked the private CSV against the API and the new backup, confirmed an empty queue, generated an analytics report and started Windows logon sync. The loopback history server returned 401 without authentication and 200 for its session owner.

Chrome subscribed successfully. The initial push test never reached the provider. Reproduced the failure with synthetic keys in Miniflare and fixed the unsupported redirect mode. The new Worker integration check expects an encrypted request to reach the simulated provider and records its 201 response.

Configured the approved Pages variables, applied the first D1 migration, verified the owner using a signed Google token, removed the temporary callback, and deployed the Worker with private bindings and a five-minute schedule. Live checks confirmed anonymous denial, origin checks, preflight, sync authentication and denial of settings edits with sync credentials. Ran `python -m companion init`, `sync`, `status` and `backup` in the separate production directory.

In a clean Windows checkout, ran `npm ci`, `npx playwright install chromium`, `npm run verify` with the release URLs and `npm run worker:check` with the example configuration. The early morning run exposed a future-dated sample session. Anchoring sample history to startup fixed the overlap, and the suite passed. The live companion now identifies its HTTP client explicitly.

## Local implementation

Started with an empty main checkout. Created the React/TypeScript PWA, local font and icons, shared planning and session logic, Worker and D1 migration, OIDC redirect and private session handoff, scheduled Web Push, CSV companion, loopback history, release workflows and operating guides. Generated a separate private initial profile outside the checkout. No timetable or personal deadlines were inferred. The repository contains synthetic fixtures only.

GitHub runs verification on push. Pages publishing requires a separate manual release.

The initial [Linux verification run](https://github.com/akshhq/Tracker/actions/runs/52320729524) passed on GitHub Actions. On Windows the per-user Tracker Companion logon task was registered with limited privileges. A manual test through Task Scheduler returned 0 with the production profile unconfigured and created no production data.

## Verification on Windows

| Check run | Result |
|---|---|
| npm run verify | Passed with ESLint, strict TypeScript, both test suites, production build, static allowlist and Playwright |
| TypeScript tests | 10 passed. IST boundaries, exact deadlines, windows, balance, blocked tasks, carry, recurrence, race and replay, time conflicts, scopes, quiet hours and encrypted push retry with fake transport |
| Python unittest | 8 passed. Companion identification, CSV round trip and invalid lines, interrupted writes, response and acknowledgement loss, new offline edits, revision conflict, backup and restore, authenticated loopback history |
| Playwright Chromium | 6 passed. Desktop and mobile screenshots, task dialog focus and Escape, create and edit, exclusive tab, timer recovery, offline completion, topic search and offline checklist sync, responsive navigation, denied permission, synthetic background push, Today axe checks, offline subpath shell and companion round trip |
| npm run worker:check | Passed. Example config dry run and bundled Worker in local Miniflare D1. Locally signed OIDC fixture tested allowed and denied identities, ticket reuse rejection, sync read, terminal acknowledgement and session revocation |
| Python Ruff format and check | Passed on companion and tests with the local verification tool |
| Production audit | Test path /test-path/ and reserved invalid API origin. Approximately 84 KB gzip JS. Static allowlist passed. No sensitive file types or known secret/profile markers found in candidate Git files. This is a targeted scan. |

Review and test fixes included serializing browser writes across tabs, preserving offline completion time, preventing new work from being planned before creation, prioritizing deadline slack, handling transient retries, staging interrupted CSV replacements, validating subpath preview, restoring keyboard focus and repairing backup restoration.

## Release boundary

The local API uses a Node SQLite adapter. The Worker integration test uses workerd with emulated D1, a synthetic identity provider and no live push provider. Device delivery and sustained performance under actual Free limits need separate verification. See [TODO.md](TODO.md) for the remaining acceptance checklist and [DEPLOYMENT.md](DEPLOYMENT.md) for procedures.
