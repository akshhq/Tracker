# Deployment runbook

The initial production Worker, D1 migration, five-minute schedule and Pages variables are configured. For future releases confirm the approved HTTPS application URL, including case and final slash, and the Worker origin. Never recreate existing resources or regenerate credentials during a routine update.

## Costs and constraints

Checked official documentation on 28 Dec 2026. Recheck before rollout.

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) show Free includes 100,000 requests a day and 10 ms CPU per request or Cron invocation. One [Cron Trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/) every five minutes is 288 runs per day. A foreground one-minute refresh adds at most 1,440 requests per device per day. No paid resources are required by the design. CPU for signing, JSON processing, push encryption and large backlogs needs live measurement. Reduce batch size or optimize hot paths if necessary. Do not upgrade automatically.
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [limits](https://developers.cloudflare.com/d1/platform/limits/) list 5 million rows read and 100,000 rows written daily, 5 GB total storage and 500 MB per Free database. At 100 active tasks, 288 scheduled snapshots cost around 28,800 task-row reads per day before UI, indexes, housekeeping and mutations. The example uses one database. Monitor D1 metrics, especially while the PC is offline.
- [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits/) include a 1 GB published site and 100 GB/month soft bandwidth limit. Publish only dist using the [custom workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages). Use included public-repository Actions runners. Check account allowances if visibility changes. No new subscription or domain purchase is assumed.
- Browser push uses the [Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API), the browser's delivery provider and VAPID. Android Chromium is the primary target. Browser, OS, network and device battery settings may delay or suppress display.

## Local verification before any release

Install Node 24, npm and Python 3.12+ with the python command available. Run in PowerShell in the project root.

```powershell
npm ci
npx playwright install chromium
npm run verify
$env:WRANGLER_SEND_METRICS = 'false'
npm run worker:check
```

The last script bundles the example Worker with Wrangler dry-run, then runs Miniflare with synthetic keys and a local OIDC provider fixture. No cloud credentials are needed. The build uses https://example.invalid/test-path/ and an invalid API host unless overridden. These are local checks. The manual publish job rejects unset or invalid hosts. Preserve the original local profile outside Git. Do not use the test database as the production database.

## Configuration map

| Value | Destination |
|---|---|
| PUBLIC_SITE_URL | GitHub Actions **variable**, exact site URL with trailing slash. Worker SITE_URL must match. |
| PUBLIC_API_ORIGIN | Actions **variable**, HTTPS Worker origin without trailing slash. Worker API_ORIGIN must match. |
| DB database_id, name, rate namespace | Local ignored wrangler.toml |
| GOOGLE_ID, VAPID_PUBLIC, VAPID_SUBJECT | Worker vars in that file. Contact is a mailto URL owned by the operator. |
| OWNER_SUB, GOOGLE_SECRET, VAPID_PRIVATE, SYNC_HASH, INITIAL_PROFILE | Worker secrets only. Never put secrets in Actions variables or frontend env. |
| TRACKER_TOKEN | Plaintext high-entropy sync credential on the laptop only. Server holds its digest. |
| TRACKER_DIR, TRACKER_API | Local process environment. Use a separate production directory and the exact HTTPS origin. |

## Provisioning and release

1. Enable Pages with GitHub Actions as the source. Confirm the exact project path, HTTPS and any pre-existing custom domain in Settings. Ensure all projects sharing that origin are trusted. Prefer an isolated origin when available. Configure the two repository variables. Set the github-pages environment deployment branch to main and configure owner review if supported. No credentials are needed in the static app.
2. In Cloudflare choose Free and a workers.dev origin. Copy wrangler.example.toml to wrangler.toml, update name, site URL, Worker origin and vars. Preserve DB binding, Cron and [rate-limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). Choose an unused namespace ID. Use a scoped Cloudflare token or interactive Wrangler authorization for this account only. Never commit the config.
3. Run these commands **only after authorization**. Record the ID from creation in wrangler.toml before applying migrations. Check the account and database before every remote command.

```powershell
npx wrangler login
npx wrangler d1 create tracker-active
npx wrangler d1 migrations apply tracker-active --remote
```

4. In Google Cloud create an OAuth web client under the intended consent configuration. Restrict test users to the owner while testing. Add the exact Worker HTTPS URL ending in /callback as an authorized redirect URI. The frontend does not exchange Google codes. Use only openid scope. Obtain the owner's stable Google sub from a verified ID token for that account in a trusted local flow, never a third-party token viewer. Keep the Google client secret in the Worker. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) and [server-side verification](https://developers.google.com/identity/sign-in/web/backend-auth). No Google password is needed.
5. The local owner profile was prepared in the home directory under .tracker-profile/initial.json. Back it up securely. It contains the requested initial anchors and an empty timetable. If provisioning elsewhere, copy that file privately. For a synthetic installation only, generate an example with `npx tsx -e "import {defaults} from './worker/defaults.ts'; console.log(JSON.stringify(defaults()))"`. INITIAL_PROFILE seeds only an empty settings table. Later edits use Settings.
6. Protect the profile directory with owner-only filesystem permissions and full-disk encryption. Run `node scripts/provision.mjs` once to create P-256 VAPID files and a random companion token plus digest. Existing files are never overwritten. Copy only VAPID_PUBLIC into the local Wrangler configuration. Set the contact subject. Store secret values via Wrangler prompts or stdin. The following operations can create a Worker version and are reserved for deployment.

```powershell
$dir = Join-Path $HOME '.tracker-profile'
npx wrangler secret put GOOGLE_SECRET
npx wrangler secret put OWNER_SUB
Get-Content -Raw (Join-Path $dir 'VAPID_PRIVATE') | npx wrangler secret put VAPID_PRIVATE
Get-Content -Raw (Join-Path $dir 'SYNC_HASH') | npx wrangler secret put SYNC_HASH
Get-Content -Raw (Join-Path $dir 'initial.json') | npx wrangler secret put INITIAL_PROFILE
npx wrangler deploy --dry-run
npx wrangler deploy
```

7. For initial deployment, Wrangler also supports a single `deploy --secrets-file` with a temporary, access-restricted JSON object of string values outside the checkout. Remove that file after use. Keep only the production callback registered after verifying the owner's signed Google identity. Verify the API rejects unauthenticated requests and foreign Origins, check Cron installation, disable logging of callback queries or request bodies, and check the D1 settings row. Google callback state is one-use and browser-bound. The frontend sends bearer requests without cookies. CORS derives from SITE_URL's origin only. No wildcard is required.

   The companion identifies itself as TrackerCompanion/1.0. The default Python HTTP client received an edge rejection before reaching the Worker in production. Check that anonymous state reads return 401, disallowed origins return 403, and the companion can read state but cannot write settings. Pace large imports below the configured per-minute request budget. Keep the original queue and retry sync if interrupted.
8. After approval, push reviewed files, inspect CI, then manually run **Publish approved Pages build** on main with input PUBLISH. The build checks test results and the static allowlist before uploading dist. A normal push only triggers CI. Check all assets, manifest ID/start/scope, icon URLs, deep hash links and service worker scope against the exact Pages pathname.
9. Sign in with the owner, verify a different account is denied, enter the actual timetable, free periods and no-college dates, and validate the morning plan and time zone. Test in a browser with third-party cookies blocked. Check logout, expired session, offline reload, queued edits, cross-device conflicts and revocation. Use synthetic tasks for acceptance before importing real work.

## Android and desktop push acceptance

Settings shows the local browser subscription state under System notifications. Enable notifications on each device. The service worker uses the operating system notification API with a generic message and [requests dismissal by the user](https://developer.mozilla.org/en-US/docs/Web/API/Notification/requireInteraction). Platform support varies. Check notification banners for the browser or installed app and the device's focus settings if the provider accepts a message but no banner appears. Do not disable quiet modes globally. Opening a reminder should return to the inbox even when sign-in is required.

When releasing a new service worker, allow active clients to finish syncing before closing them. Reopen the app after all previous tabs for this scope are closed so the updated shell can activate. Verify that the live site serves the expected script and assets. Do not clear site storage to force an update.

Keep outbound Web Push requests in manual redirect mode. The pinned compatibility date predates support for the error mode, which rejects the request before sending. The Worker treats 3xx responses as delivery failures and does not forward credentials. See [Workers redirect handling](https://developers.cloudflare.com/workers/runtime-apis/request/). Verify a mock provider receives the encrypted request with `npm run worker:check` before publishing Worker changes.

Open the actual URL in Android Chrome and install the app. From Settings enable push with a user gesture. Confirm a denied permission leaves in-app reminders available. Enable permissions via browser and OS if needed. Send a test during permitted hours, check subscription and the generic lock-screen text. Schedule a fresh block and a deadline, close all PWA tabs, switch the laptop off, leave the phone online and wait through a Cron interval. Verify just one notification per device and event, open the inbox, snooze once, complete the task, then check quiet-hour deferral and no further reminders. Do not force-stop the browser. Test unsubscribing, resubscribing, stale endpoint removal and desktop delivery. Inspect acceptance codes without recording endpoints. Repeat under battery saver. A provider acceptance response alone does not prove display.

## Companion setup, autostart and recovery

Use a private directory outside the checkout. Store the API origin in .tracker-profile/api-origin as one line. In a trusted PowerShell session use the following after provisioning.

```powershell
$dir = Join-Path $HOME '.tracker-profile'
$env:TRACKER_DIR = Join-Path $HOME 'TrackerData'
$env:TRACKER_API = (Get-Content -Raw (Join-Path $dir 'api-origin')).Trim()
$env:TRACKER_TOKEN = (Get-Content -Raw (Join-Path $dir 'TRACKER_TOKEN')).Trim()
python -m companion init
python -m companion sync
python -m companion status
python -m companion backup
python -m companion history
```

Open the displayed loopback address. Enter owner and the randomly generated console password. Keep the terminal private. Ctrl+C stops the server. For continuous sync use `python -m companion watch` separately. It retries every five minutes. Do not run two watchers.

On Windows, check for the **Tracker Companion** task before creating one. The launcher exits without syncing until both api-origin and TRACKER_TOKEN exist in the private profile. It requires a production HTTPS origin. After the first manual production sync, stop any manual watcher and run `Start-ScheduledTask -TaskName 'Tracker Companion'` or sign out and back in. Check the companion heartbeat in Settings. Use Task Scheduler to disable or remove this entry if needed.

For a new installation use an owner logon trigger, Run only when user is logged on, no elevated privileges, program powershell.exe, arguments `-NoProfile -NonInteractive -WindowStyle Hidden -File "<absolute checkout>\scripts\watch.ps1"`, and the checkout as Start in. Ensure python is on that user's PATH. Set a user TRACKER_DIR if overriding the default. Configure restart on failure, allow battery operation, remove the execution time limit and disable parallel instances. Keep credentials out of arguments and logs. History is separate and interactive.

Linux uses the same Python package, fcntl locking and standard library. Set directory permissions to 0700 and secrets to 0600. A user systemd service can use WorkingDirectory at the checkout, a protected EnvironmentFile with the three TRACKER variables, ExecStart pointing to python3 -m companion watch, Restart=on-failure and WantedBy=default.target. Confirm the python executable path and test a manual sync first.

Run backup before bulk edits, migrations and regularly thereafter. Copy ZIPs to encrypted offline storage. They contain all three CSVs and the SQLite journal, excluding credentials, profile and generated reports. Back those up separately. Stop the watcher, copy current files, test restore into a fresh initialized TRACKER_DIR with `python -m companion restore "<trusted backup.zip>"`, inspect archive, logs and queue, run report, and compare with the server before reconnecting. Restore validates CSV and journal and backs up the destination before per-file replacement. An interrupted restore must be repeated from the same intact ZIP. Never replace a newer verified archive with an older copy without reconciliation.

## Ambitious Planner rollout

Verify the owner and D1 binding, then list remote migrations. Apply the additive `0002.sql` before the Worker and manually publish Pages only after verifying the Worker. No credentials or companion changes are required. Verify anonymous and sync credential denial at `/planner`, then verify the signed-in view. The integrated workspace uses a single entry. Deploy the complete generated asset list and service worker together. For an installation already on migration 0002 with the owner API, this integration requires only a Pages release. Close older Tracker tabs and reopen to activate an updated service worker.

The validated planner document has a 1,800,000-byte limit. Planner-only history is stored in the private database and the browser's offline copy. It is outside the companion archive. Download a JSON backup from Settings before a large import, reset or rollback. When sync shows **Two versions**, download both copies before choosing the version to keep. To roll back, leave the additional table in place and preserve pending offline changes.

## Reopening completed tasks

Back up the register and restart any running watcher and History server with the updated companion before deploying the Worker and publishing Pages. The JSON task body gains an optional previousProgress field. No D1 or CSV column change is required.

Browser completions wait at least one minute after reaching the Worker before the companion can archive them. Use Undo immediately or uncheck the task under All tasks → Completed while it awaits archival. CLI completions can archive on their first sync. Leave any previous archive untouched. After archival, Local History shows a `python -m companion reopen UUID` command for each completion. It stages one fresh, non-recurring copy with the checklist and deadline, without copying sessions or progress. Run it in the checkout with the correct TRACKER_DIR and let the watcher sync. Repeating the same command returns the existing copy's ID.

## Rollback or remove

Disable the watcher and Cron first, drain pending archives, take a verified backup and preserve any offline edits. Rebuild the prior reviewed revision for Pages via a reviewed revert on main and manual dispatch. Use Cloudflare version rollback for Worker code after checking schema compatibility. Use additive migrations and provider recovery for D1 if necessary. Never blindly downgrade the database. Rotate the sync token and digest together, remove devices to revoke push and clear auth rows to invalidate sessions. VAPID rotation requires resubscription. For retirement remove the scheduled task, sign out on all devices, clear site storage and unregister the scoped worker, disable Pages, revoke Google credentials, remove Worker routes and secrets, and delete D1 only after explicit confirmation of durable local recovery. Retain encrypted archives according to the owner's policy.

## Task-linked goals

Apply migration `0003.sql` before updating the Worker. Verify the account and binding and inspect pending migrations first. Provision the desired label in the private D1 database with bound parameters using `INSERT INTO topic_goals (id,name,label) VALUES (?,?,?) ON CONFLICT(label) DO NOTHING`. Supply a UUID, display name and exact task label (both trimmed, 1–100 characters). New goals start with zero archived totals. Existing active checklists count on the first owner state refresh. Never upload the local archive to seed progress.

Deploy the Worker before publishing Pages. Confirm the owner sees the correct progress and that the companion receives no goal records. The regular task queue and companion acknowledgement contract stay unchanged. Keep migration 0003 and the updated Worker when rolling back Pages so future acknowledgements continue accumulating progress.
