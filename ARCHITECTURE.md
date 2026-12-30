# Architecture

```mermaid
flowchart LR
  Pages[Pages static assets] --> PWA[Phone or laptop]
  PWA -->|HTTPS bearer| Worker
  Worker <-->|OIDC code exchange| Google
  Worker <-->|bound SQL| D1
  Cron --> Worker
  Worker -->|encrypted Web Push| Browser
  Dot[Local edits or CLI] --> CSV[tasks.csv]
  CSV <--> Companion
  Companion <-->|scoped HTTPS| Worker
  Companion --> Journal[SQLite baseline and outbox]
  Companion --> Files[archive.csv and time_logs.csv]
  Files --> Local[Loopback history and reports]
```

## Security boundaries

The frontend is public and uses hash routes. Its CSP, cache list, manifest and registration scope are built for the configured path. A Pages project path is not an origin boundary. Use a dedicated trusted origin if sibling projects are untrusted. No API responses are in Cache Storage. IndexedDB holds a device-local active snapshot and queued edits, including terminal records until sync. Use a trusted browser profile and OS disk protection. Anyone with that profile may read offline data. Web Locks permit one writer tab per path. An offline reload uses that snapshot. A full online reload requires Google again because the bearer is memory-only. Signing out clears the snapshot and subscription, and revokes the server session when reachable. Resolve pending writes first. If disconnected, an expired or unreachable server session remains valid until its eight-hour TTL. No local history is served by Pages.

The app creates a random verifier in tab storage and navigates to /login with its SHA-256 challenge. The Worker issues a 10-minute single-use state bound to a nonce, challenge and first-party Secure, HttpOnly, SameSite=Lax browser cookie. Google redirects the top-level browser to /callback, where state is consumed and the code exchanged server-side. jose verifies RS256 via pinned Google JWKS URL, issuer, audience, timestamps, nonce, authorized party and the allowed immutable subject. The browser receives a 90-second single-use ticket in a URL fragment. /exchange requires the verifier and the exact allowed Origin. Only hashes of opaque tickets, states and sessions are lookup keys. API calls use explicit bearer headers and omit cookies. There is no cross-origin session cookie or dev flag in the Worker. Login and callback use top-level navigation. The binding limits requests per IP and Cloudflare location. A compromised origin or extension remains a risk.

The companion uses a distinct random credential whose SHA-256 digest is a Worker secret. Rotation revokes it. It can read active and pending records, patch tasks, acknowledge archive and set the sync heartbeat. It cannot access settings, subscriptions or timer operations. Treat it as a high-trust archive credential. Only the PC verifies its files. Remote deletion is conditional on its acknowledgement. The history server binds IPv4 loopback, checks Host and browser request metadata, rejects Origin, authenticates with a per-run random Basic password and has no CORS or write routes. The link simply opens a separate tab. No local paths or history cross that boundary.

## API

JSON requests up to 64 KB, Content-Type application/json, HTTPS and no redirects for API calls. All routes below require owner authorization except login, callback, exchange and explicitly scoped sync access. Unknown fields and out-of-range values are rejected on writes. See worker/schema.ts and core/model.ts for types.

| Method and route | Contract |
|---|---|
| GET /login, GET /callback, POST /exchange | Google flow above. Exchange body {ticket,key} returns {token}. |
| GET /state | Tasks, settings, recent events, VAPID public key and companion heartbeat. Sync variant returns tasks, groups, projects and heartbeat only. |
| POST /task | {id,rev,mutation,changes,action?,minutes?,at?} returns the task. UUID mutation identifies a retry. Create with rev 0, otherwise send the observed revision. action is start, pause, stop or manual. Sync can send patches without actions. |
| POST /settings | Full validated Settings with observed rev. In-use groups and projects must be reassigned first. |
| POST /ack, POST /synced | Companion only. Terminal {id,rev} or empty object for heartbeat. |
| POST /subscribe, /unsubscribe | PushSubscription JSON or {endpoint}. Approved HTTPS providers only. |
| POST /notice, /test | {id,action} where action is read or snooze. Empty object queues a test. |
| POST /logout | Empty object revokes current session. |

400 invalid fields, 401 sign in again, 403 wrong origin or scope, 409 stale revision, blocked operation or overlap, 413 invalid size or type, 429 throttle, 503 unavailable. No body dumps on server errors. Use an exact revision and recheck current data before reapplying conflicting changes.

**Future Dot interface** — proposed POST /v1/entries with {requestId,id,expectedRev,changes}. A separate device grant would allow task creation or explicit field patches only, with a narrow audience, expiry, revocation, per-grant rate limits, audit identifiers and persisted idempotency keys. No read-all, timer, archive or settings privileges. This endpoint is intentionally unregistered. Do not give Dot the PC credential.

## Integrated routines and events

Tracker owns the route, header, navigation, authentication, Web Lock, task mutations and replication. One Vite entry loads the calendar and routine modules after the workspace opens. Scoped styles reuse the workspace palette and type. The React adapter passes callbacks and an in-memory task projection. It disposes listeners, observers and timers with the workspace. User text is rendered as text and SVG layers use DOM nodes. The exact offline allowlist includes the dynamically loaded modules and styles.

The owner-only `GET /planner` returns the current revision, last mutation and planner data. `POST /planner` validates the entire document and accepts a UUID mutation with the expected revision. One D1 batch conditionally replaces the document and checks its receipt. Exact retry is idempotent. An outdated revision returns 409. The companion cannot access either route. Task state, timers, reminders and CSV contracts are unchanged.

The planner stores its offline copy and pending mutation under the Tracker project path. Each write is debounced. Reconciliation checks a sent mutation after a lost response, retains subsequent edits and offers downloads and an explicit choice on conflict. Opening any signed-in page resumes sync. It checks for changes when visible and on reconnect. Sign-out clears the local copy after pending changes have synced. The trusted-device and shared-origin assumptions also apply to journal and workout data.

Tasks are projected into Calendar, shortcuts and countdown selection at runtime. Simple quick additions enter the same mutation queue as Add task. Events populate the combined Today and Planner timelines and All tasks results. The projection is excluded from planner JSON. Only explicit edits to projected fields pass through the normal task queue. Planning times use IST. Planner-only repeats remain calendar occurrences rather than creating task rows for every future date.

## Linked task goals

Owner state reads tasks and linked-goal counters in one D1 batch. The UI derives progress from this snapshot and queued task edits. Each matching active or awaiting-archive block contributes its checked and total topics. A task without topics contributes one unit and earns it on completion. Cancelled tasks contribute nothing. On the companion's verified acknowledgement the same revision-guarded transaction increments counters, removes the task and inserts its tombstone. Replaying the acknowledgement cannot double-count. No archive row, task ID, name or per-topic detail is stored in goal counters. Labels are exact and unique per goal. Standalone personal goals remain in the separate private document.

## Authority, time and archive

Before acknowledgement, an owner can send a revision-checked `reopen` action with empty changes for a completed task. The task keeps its ID, dates, checklist and closed sessions. Manual progress comes from the optional server-managed previousProgress value in the task JSON, defaulting to zero for legacy completions. The reopened occurrence is one-off because its successor already owns the series. A matching acknowledgement wins against a concurrent reopen only if it commits first.

The companion journal tracks provisional archive entries by ID, revision and mutation. A higher server revision may supersede such a copy during interrupted acknowledgement. Closed logs remain keyed by session. After acknowledgement the cloud no longer holds the task. An explicit local reopen command can stage a separate task using the archived planning fields. No history write API is exposed.

The D1 task row stores the validated CSV fields plus closed and open sessions. Each session contains a UUID, start, nullable end and manual flag. The active and running columns support lifecycle checks and a partial unique index. A snapshot reads tasks, config and global version in a D1 batch. Writers guard that version inside a transactional batch with a uniqueness assertion, then increment it. A racing writer rolls back. The last mutation can replay without a second write. An older replay after a later revision is a conflict. Completion ends the timer, removes reminder rows and creates any recurrence in the same transaction. A session display uses end or current time minus start. Manual intervals are checked against cloud-retained sessions. Archived intervals cannot be checked from the phone.

```text
active -> terminal waiting for PC -> logs and archive replaced, reread and verified
       -> active mirror replaced and journal committed -> matching revision acknowledged
       -> task removed and expiring ID tombstone retained
```

While the laptop is off, terminal data stays in D1 indefinitely pending confirmation. Phone edits made offline reach the cloud on app reconnection and sign-in. Push may still arrive before the backend receives completion. The companion stages field differences against the journal before network access. It sends queued UUIDs with expected row versions, never infers deletion from a missing CSV row, and stops on conflicts. The staged next mirror recovers a crash between file replacement and journal commit. Atomicity is per file. UUID comparisons and an idempotent acknowledgement handle partial runs. Acknowledging a successful prerequisite removes its dependency edges. Cancellation leaves dependents blocked. The server stores ID, version and outcome tombstones for 90 days. The local archive remains the long-term resurrection guard.

## Scheduling

Shared pure planner inputs are task snapshots, settings and an explicit IST day. Compute civil boundaries with the fixed India UTC offset, independent of the browser zone. The wake setting changes the planning day, never a deadline. Subtract meals, classes and preparation, restoring entered free periods. A dated exception wins. Unknown timetable days have no reserved classes. Place valid locks first, then allocate bounded work chunks and rests. The score combines due-time slack, priority, estimated remaining minutes, aging, first group, parallel topic, preferred time, manual rank and a penalty for repeated groups. UUIDs break ties. The Planner explains selections and warns about impossible locks, day capacity and deadlines due by the end of that day. This is a greedy day plan. It cannot prove a multi-day workload feasible.

Unfinished tasks stay eligible on later days with the original due date. There is no midnight copy job. Daily and weekly series create one successor on completion and skip missed duplicates. A new day or changed state recalculates the plan. Regenerate starts unlocked work from the current minute. Times are suggestions unless locked. No activity monitoring.

## Notifications and retention

Cron evaluates a 15-minute lookback every five minutes. Event IDs combine kind, task and deadline or planning day/block. Quiet-hour deadlines roll to wake, coalescing a simultaneous warning and overdue alert. A delayed Cron run beyond the lookback may miss a reminder. Inbox events expire after seven days. A device/event primary key, conditional claim and Web Push topic/tag limit duplication. Four deliveries are processed per tick. Explicit 429/5xx responses retry after 5, 10 and 20 minutes, deferred during quiet hours. An ambiguous network failure or interrupted claim is not resent automatically. This favors avoiding duplicates over guaranteed delivery. HTTP 404/410 removes the device. Stored delivery metadata contains attempt count and last result, no task text. OS display and precise delivery are outside the server's control. The push payload contains only a tag. The worker opens the inbox on click.

D1 holds no historical reports. Active sessions and temporary terminal records leave with their task. Auth rows, events and tombstones expire via Cron. Subscriptions persist until unsubscribed or expired. Cloud provider recovery windows may retain prior versions separately. Local archives, reports, journal and backups are unencrypted files retained until the owner removes them. Use encrypted storage and tested offline backups.
