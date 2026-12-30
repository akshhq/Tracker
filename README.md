# Tracker

A single-owner scheduler for planning the day, tracking focus and keeping completed work on a laptop. React, TypeScript and Vite build a static PWA. A Cloudflare Worker and D1 coordinate active state, Google OIDC and scheduled Web Push. A Python companion maintains the CSV register, archive, logs and offline analytics.

![Today with synthetic tasks](docs/today.png)

[Phone screenshot](docs/mobile.png) · [Architecture](ARCHITECTURE.md) · [CSV and Dot](CSV-SCHEMA.md) · [Deployment](DEPLOYMENT.md) · [Verification](PROGRESS.md)

## Planning and routines

Use **Today** for your next task, a sentence or voice entry, the daily schedule and routine controls. **All tasks** searches work, events and repeating entries. **Planner** shows them together by day. Select a task from Calendar to edit it with the same fields used everywhere else.

| Screen | Tools |
| --- | --- |
| Today | Type multiple items or changes in a sentence, preview them, or use voice input in a supported browser. Track glasses of water, habits, workouts and focus. Browse the next two weeks. |
| Calendar | Add event, list, hour grid, month, Later, drag and resize, search across sections, summary, multi-day events and repeating series with exceptions. |
| Goals | Annual overview, reasons, target amounts, steps, months, habit links and progress. |
| Habits | Choose weekdays, mark past dates, check streaks and review water history. |
| Workout | Routines, custom exercises, weekly scheduling, muscle maps, set logging, rest timers, history and personal bests. |
| Focus timer | Task stopwatch with CSV time logs, or a countdown with presets, task selection, pause, resume, chime and a private session log. |
| Journal | Daily notes and moods, earlier entries and search. |
| Settings | Name, clock, first weekday, units, targets, reminders, JSON backup and restore, calendar import and export, reset. |

Plain single tasks entered in a sentence use the first group and the normal scheduling, completion and CSV archive workflow. **Calendar → Add event** supports multi-day events and custom repetition. Calendar imports, repeating series, broad time-of-day entries and previous planner records retain their own dates and history. They sync with personal records and do not generate CSV tasks. Calendar exports include dated work. Keep exported files private.

Press **Ctrl+K** for quick entry, **1–7** for Today, Calendar, Goals, Habits, Workout, countdown and Journal, **/** for search and **Ctrl+Z** for the visible Undo action. Speech recognition depends on the browser and may use its online speech service. Event reminders require an open Tracker session and notification permission. Task push works independently.

Existing synced records load automatically. To import from a standalone file, download its JSON backup and load it in **Settings**. Review the replacement prompt first. This replaces personal records across devices and leaves the task register intact. [Asset credits and licenses](public/planner-credits.txt).

### Linked goals

**Today** shows your current percentage. In **Goals**, expand **Review linked tasks** and select a project to check topics directly. A matching label links a task to the goal. Each checklist item is one unit. Each task without a checklist counts as one unit when completed. Parent blocks, manual percentages and cancelled tasks add no credit. Repeated practice in different blocks counts separately. The denominator changes as you add, remove or relabel work.

Unchecked items remain unearned if a block is archived. Review the checklist before marking a block complete. The private goal retains only totals for archived work. A reopened copy is new work. Personal goal backups do not alter these totals.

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
- **Planner** explains each choice. Adjust order with arrows, drag a task onto a time, or use the editor for an exact date and lock. Regenerate replans unlocked work from now. **Calendar** includes a deadline list below the calendar.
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

Offline installation and production login are build features. The default build uses reserved invalid hosts and a test subpath. The release workflow uses the approved production URLs. See [TODO.md](TODO.md) for device checks and [DEPLOYMENT.md](DEPLOYMENT.md) for operations.
