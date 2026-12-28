# Tracker

A single-owner scheduler for planning the day, tracking focus and keeping completed work on a laptop. React, TypeScript and Vite build a static PWA. A Cloudflare Worker and D1 coordinate active state, Google OIDC and scheduled Web Push. A Python companion maintains the CSV register, archive, logs and offline analytics.

![Today with synthetic tasks](docs/today.png)

[Phone screenshot](docs/mobile.png) · [Architecture](ARCHITECTURE.md) · [CSV and Dot](CSV-SCHEMA.md) · [Deployment](DEPLOYMENT.md) · [Verification](PROGRESS.md)

## Run locally

From the project root with Node 24, npm and Python 3.12 or newer on PATH, use PowerShell.

```powershell
npm ci
npx playwright install chromium
npm run dev
```

Open http://127.0.0.1:5173/ exactly. The API accepts that loopback origin only. The local workspace uses synthetic records and a private SQLite file named .tracker-synthetic.sqlite in the home directory. The production Worker has no mock login. Ctrl+C stops both processes. Restart with the same account to recover the synthetic workspace.

- **Today** shows the next block, today's progress, upcoming deadlines and review. Use the circle beside a task to complete it. Select the title to edit.
- **All tasks** searches notes, labels and projects. Filter by group or status and sort by deadline, priority, duration or creation time.
- **Planner** explains each choice. Adjust order with arrows, drag a task onto a time, or use the editor for an exact date and lock. Regenerate replans unlocked work from now. **Calendar** gives a rolling week and deadline list.
- **Focus timer** handles start, pause, resume, stop and manual entries. It uses device timestamps. Keep device clocks accurate.
- **Projects & groups** manages categories. Configure the timetable, daily anchors and notification preferences in **Settings**. Enter class hours and free periods as HH:MM-HH:MM, select Set hours, then Save changes. **Notifications** works as an inbox even if push permission is denied.
- **Local history** opens the separate loopback dashboard when the companion history command is running. The hosted app cannot query its data.

## Exercise the companion against synthetic tasks

For manual end-to-end sync, stop the simple development command above. In the first PowerShell window run the following. Use a fresh directory and keep this local test token separate from production.

```powershell
$dir = Join-Path $HOME 'TrackerSynthetic'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$env:LOCAL_SYNC_TOKEN = python -c "import secrets; print(secrets.token_urlsafe(32))"
Set-Content -LiteralPath (Join-Path $dir 'dev-token') -Value $env:LOCAL_SYNC_TOKEN
npm run dev
```

In a second PowerShell window in the same checkout run the following.

```powershell
$env:TRACKER_DIR = Join-Path $HOME 'TrackerSynthetic'
$env:TRACKER_API = 'http://127.0.0.1:8787'
$env:TRACKER_TOKEN = (Get-Content -Raw (Join-Path $env:TRACKER_DIR 'dev-token')).Trim()
python -m companion init
python -m companion sync
$id = python -m companion add "Review synthetic brief" --group Personal --estimate 30
python -m companion update $id priority=high "description=Read the sample"
python -m companion sync
python -m companion finish $id
python -m companion sync
python -m companion status
python -m companion backup
python -m companion report
python -m companion history
```

Use the temporary credentials printed by history at http://127.0.0.1:8765/. Stop with Ctrl+C. The dashboard and report read local files without network access. To sync periodically run `python -m companion watch`. New CLI edits enter tasks.csv immediately and the durable queue on the next sync. The app refreshes every minute in the foreground. No Dot account or automation is connected. See [CSV-SCHEMA.md](CSV-SCHEMA.md) for direct edits, sample data and conflict resolution.

## Verification

| Command | Purpose |
|---|---|
| npm run lint | ESLint |
| npm run typecheck | TypeScript strict checks |
| npm test | Domain, Worker and Python tests |
| npm run build | Static build, service worker generation and artifact allowlist |
| npm run preview | Serve the last built shell at the configured path |
| npm run e2e | Playwright using isolated ports 5181, 5182 and 8788 after build |
| npm run verify | Lint, types, tests, build and browser tests |
| npm run worker:check | Wrangler dry run and local Miniflare with D1 and signed OIDC fixture |

Offline installation and production login are build features. The default build uses reserved invalid hosts and a test subpath. Configure the real URL only during approved deployment. Live Android delivery, account setup, production limits and Linux verification remain open. See [TODO.md](TODO.md).
