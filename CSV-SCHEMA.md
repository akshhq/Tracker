# CSV register v1

Use UTF-8, comma separators, double-quoted fields, doubled embedded quotes and one header. The writer uses CRLF. Blank nullable values mean null. Read with a CSV parser and preserve multiline notes. Each CSV lives under TRACKER_DIR outside the repo. Generate samples in a fresh directory with `python -m companion init` and `python -m companion sample`.

```csv
id,title,group,project,description,priority,due,estimate,actual,status,progress,date,block,locked,rank,created,updated,completed,recurrence,rev,mutation,labels,subtasks,dependencies,blocked
b2c19a7e-63aa-45c8-975e-e7ff76b45901,Read design notes,Personal,,Check examples,medium,,35,0,pending,0,,,false,0,0,0,,none,0,,[],[],[],false
9f752c40-110a-4426-96cd-b31adfeaf681,Review sketch,Personal,,,high,2030-01-07T14:30,50,0,pending,0,2030-01-07,10:00,true,0,0,0,,weekly,0,,"[""art""]","[{""title"":""Outline"",""done"":false}]",[],false
```

| Columns in both tasks.csv and archive.csv | Meaning |
|---|---|
| id | Immutable lowercase canonical UUID v4. Generate once with uuid.uuid4(). |
| title, group | Required text, up to 250 and 100 characters. Group must already exist in Settings. |
| project, description | Registered project or blank, up to 100. Notes up to 8,000. |
| priority | low, medium, high, urgent |
| due | Blank, YYYY-MM-DD through end of civil day IST, or YYYY-MM-DDTHH:mm IST. Never infer a date. |
| estimate, actual | Planned minutes 1–100000. Actual is system-managed closed-session minutes rounded to hundredths. |
| status | pending, in-progress, paused, completed, cancelled. Leave terminal CSV rows untouched. The owner can uncheck a completion in Tracker until archival. |
| progress | Integer 0–99 while open. Completing sets 100. |
| date, block, locked | Optional earliest planning date YYYY-MM-DD, start HH:mm IST and true/false. Lock needs both fields. |
| rank | Integer −1000000 to 1000000. Lower scores move work earlier. Default 0. |
| created, updated, completed | System UTC Unix milliseconds. New rows use 0, 0 and blank. Terminal time includes cancellation. |
| recurrence | none, daily or weekly. A completion atomically adds the next eligible occurrence. |
| rev, mutation | System version and last operation UUID. Start at 0 and blank. |
| labels | JSON string array, max 40. |
| subtasks | JSON array of {title,done} objects, max 100. Titles and labels up to 100. |
| dependencies | JSON array of up to 50 existing prerequisite UUIDs. No cycles. |
| blocked | true or false, excludes a task from planning. |

time_logs.csv uses `id,task,start,end,manual`. The first two fields are session and task UUIDs. Times are UTC milliseconds, manual is true or false. Each closed interval appears once. Join logs to tasks and archive by task UUID. Archive and logs are append-by-ID, maintained via atomic replacements. Never edit these as a task input.

## Instructions for Dot

Prefer the CLI in README.md. For direct changes, pause the watcher during an edit, read the latest file, preserve unknown text exactly, change only the intended editable columns, and atomically replace the file beside the original. Use companion.register.read and write with expected=the original rows. Avoid spreadsheet type conversion. Text starting with whitespace, apostrophe or a formula prefix (= + - @ and full-width equivalents) is apostrophe-escaped by the writer and decoded on import. Preserve this convention. Never copy history into the active register.

Create a fresh ID for every new task. Do not edit id, actual, timestamps, rev or mutation. Do not delete a row to cancel it. Use status=cancelled. For completion use status=completed and let sync set progress, finish time and logs. Leave missing deadlines blank. A new project or group must exist before sync. After editing run sync and check status. A malformed file stops before transmission and reports line numbers. Repair the source in place. Server constraints such as unknown groups can also reject a row. Keep the journal and compare versions before retrying. Dot is not connected.

## Resolve conflicts

Run `python -m companion inspect UUID` locally. Copy the two versions somewhere private before choosing. Use `python -m companion resolve UUID remote REV` to take the displayed server revision, or `python -m companion resolve UUID local REV` to reapply only locally changed fields against that exact remote revision. An intervening revision stops the write. Review conflicting fields first. If the server has completed the task, keep its completion and create a fresh task for additional work. Never clear the journal to resolve a conflict. If a new row was rejected before it reached the server, correct its CSV fields and rerun sync. See TODO for recovery limits.
