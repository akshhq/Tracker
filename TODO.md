# Remaining work

## Release and device checks

- [x] Link preparation goals to topic checklists, retain aggregate progress after archival and verify offline edits and retries.

- [x] Merge routines and calendar tools into the Tracker workspace and verify private owner sync, offline conflict handling, calendar files, backup restore and the linked task bridge with synthetic data.
- [ ] Check microphone permission and speech recognition on the owner's intended devices. Check timed event reminders with the tab in the background.

- [x] Obtain release authorization and exact Pages address. Configure Worker, D1, Google owner, Cron, VAPID, sync and Actions variables.
- [x] Publish the approved Pages build, verify the desktop sign-in and compare the private import with the production CSV, backup and API. Check the Windows watcher heartbeat.
- [x] Verify the desktop subscription and provider acceptance.
- [x] Test unchecking completed work, retry after offline edits, and recovery across archive acknowledgement.
- [ ] Confirm actual system banner visibility on each device separately.
- [ ] Review trust in all sibling projects on the shared Pages origin and keep an encrypted offline copy of the private profile.
- [ ] Enter the actual college timetable, free periods, exceptions, projects and deadlines. Verify plan results with the owner.
- [ ] Verify Google redirects in installed Android and desktop browsers with third-party cookies blocked. Check API denial, logout and real subscription rotation. Test quiet hours, delayed and closed-PWA pushes, cross-device conflicts and PC-off completion using synthetic data first.
- [ ] Measure live Cron CPU, provider delivery results and D1 usage on the Free plan. Check the first configured Windows logon and restore from an encrypted offline backup on the target laptop.

## Improvements after acceptance

- [ ] Add multi-day feasibility projections and more recurrence options beyond daily and weekly.
- [ ] Expand manual accessibility testing, screen-reader navigation and non-Chromium push provider compatibility.
- [ ] Add device-management UI and richer per-attempt delivery diagnostics. Investigate durable receipt handling for ambiguous provider failures without duplicate alerts.
- [ ] Add guided resolution for multiple concurrent conflicts and interrupted restores. Current recovery uses the CLI and verified backups.
- [ ] Design and authorize a separate limited Dot entry grant before any direct cloud integration.
