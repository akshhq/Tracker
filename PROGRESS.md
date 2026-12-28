# Progress · 28 December 2026

## Local implementation

Started with an empty main checkout. Created the React/TypeScript PWA, local font and icons, shared planning and session logic, Worker and D1 migration, OIDC redirect and private session handoff, scheduled Web Push, CSV companion, loopback history, release workflows and operating guides. Generated a separate private initial profile outside the checkout. No timetable or personal deadlines were inferred. The repository contains synthetic fixtures only.

The initial GitHub update runs verification on push. Pages publishing requires a separate manual release. The production site URL, API origin and account configuration remain unset.

The initial [Linux verification run](https://github.com/akshhq/Tracker/actions/runs/52320729524) passed on GitHub Actions. On Windows the per-user Tracker Companion logon task was registered with limited privileges. A manual test through Task Scheduler returned 0 with the production profile unconfigured and created no production data. The next real sign-in and authenticated production sync still need verification.

## Verification on Windows

| Check run | Result |
|---|---|
| npm run verify | Passed with ESLint, strict TypeScript, both test suites, production build, static allowlist and Playwright |
| TypeScript tests | 10 passed. IST boundaries, exact deadlines, windows, balance, blocked tasks, carry, recurrence, race and replay, time conflicts, scopes, quiet hours and encrypted push retry with fake transport |
| Python unittest | 7 passed. CSV round trip and invalid lines, interrupted writes, response and acknowledgement loss, new offline edits, revision conflict, backup and restore, authenticated loopback history |
| Playwright Chromium | 5 passed. Desktop and 390px screenshots, task dialog focus and Escape, create and edit, exclusive tab, timer recovery, offline completion, responsive navigation, permission denied, Today axe checks, offline subpath shell and companion round trip |
| npm run worker:check | Passed. Example config dry run and bundled Worker in local Miniflare D1. Locally signed OIDC fixture tested allowed and denied identities, ticket reuse rejection, sync read, terminal acknowledgement and session revocation |
| Python Ruff format and check | Passed on companion and tests with the local verification tool |
| Production audit | Test path /test-path/ and reserved invalid API origin. Approximately 84 KB gzip JS. Static allowlist passed. No sensitive file types or known secret/profile markers found in candidate Git files. This is a targeted scan. |

Review and test fixes included serializing browser writes across tabs, preserving offline completion time, preventing new work from being planned before creation, prioritizing deadline slack, handling transient retries, staging interrupted CSV replacements, validating subpath preview, restoring keyboard focus and repairing backup restoration.

## Release boundary

The local API uses a Node SQLite adapter. The Worker integration test uses workerd with emulated D1, a synthetic identity provider and no live push provider. Real URLs, credentials, device delivery, performance under actual Free limits and account-level policies have not been verified. See [TODO.md](TODO.md) for the remaining acceptance checklist and [DEPLOYMENT.md](DEPLOYMENT.md) for procedures.
