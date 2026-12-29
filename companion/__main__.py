import argparse
import datetime
import json
import os
import shutil
import tempfile
import time
import urllib.error
import zipfile

from .history import report, serve
from .register import EDITABLE, FIELDS, LOGS, decode, new_task, read, require, write
from .sync import api, directory, initial, journal, sync

FILES = ["tasks.csv", "archive.csv", "time_logs.csv", "journal.sqlite"]


def backup(folder):
    name = "backup-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f") + ".zip"
    with zipfile.ZipFile(folder / name, "x", zipfile.ZIP_DEFLATED) as z:
        for f in FILES:
            z.write(folder / f, f)
    print(name)


def reopen_copy(folder, db, task_id):
    """Stage fresh work without ever transmitting an archive row or time log."""
    task = read(folder / "archive.csv").get(task_id)
    require(task and task["status"] == "completed", "Completed task not found")
    record = db.execute("select value from meta where key='archiving'").fetchone()
    require(
        not record or task_id not in json.loads(record[0]),
        "Finish syncing the archive before reopening",
    )
    path = folder / "tasks.csv"
    before = read(path)
    require(task_id not in before, "Original task still active")
    key = "reopened/" + task_id
    prior = db.execute("select value from meta where key=?", (key,)).fetchone()
    row = new_task(task["title"], task["group"])
    if prior:
        row["id"] = prior[0]
        if row["id"] in before or row["id"] in read(folder / "archive.csv"):
            return row["id"]
    else:
        with db:
            db.execute("insert into meta values(?,?)", (key, row["id"]))
    for field in (
        "project",
        "description",
        "priority",
        "due",
        "estimate",
        "rank",
        "labels",
        "subtasks",
    ):
        row[field] = task[field]
    write(path, {**before, row["id"]: row}, expected=before)
    return row["id"]


def restore(folder, name):
    import sqlite3

    with tempfile.TemporaryDirectory(dir=folder) as d, zipfile.ZipFile(name) as z:
        from pathlib import Path

        root = Path(d)
        for f in FILES:
            with z.open(f) as src, (root / f).open("wb") as dst:
                shutil.copyfileobj(src, dst)
            if f.endswith(".csv"):
                read(root / f, LOGS if f == "time_logs.csv" else FIELDS)
        db = sqlite3.connect(root / FILES[-1])
        try:
            require(
                db.execute("pragma integrity_check").fetchone()[0] == "ok", "journal"
            )
            db.execute("select id from base")
        finally:
            db.close()
        backup(folder)
        for f in FILES:
            os.replace(root / f, folder / f)


def main():
    p = argparse.ArgumentParser(prog="python -m companion")
    commands = p.add_subparsers(dest="action", required=True)
    for v in [
        "init",
        "status",
        "sync",
        "watch",
        "history",
        "report",
        "backup",
        "sample",
    ]:
        commands.add_parser(v)
    commands.add_parser("restore").add_argument("zip")
    add = commands.add_parser("add")
    add.add_argument("title")
    add.add_argument("--group", required=True)
    add.add_argument("--estimate", type=int, default=45)
    for v in ["update", "finish", "inspect", "resolve", "reopen"]:
        cmd = commands.add_parser(v)
        cmd.add_argument("id")
        if v == "update":
            cmd.add_argument("fields", nargs="+")
        if v == "resolve":
            cmd.add_argument("choice", choices=["remote", "local"])
            cmd.add_argument("revision", type=int)
    args = p.parse_args()
    folder = directory()
    action = args.action
    if action == "history":
        return serve(folder)
    if action == "watch":
        while True:
            try:
                with journal(folder) as db:
                    sync(folder, db)
            except (ValueError, OSError, KeyError) as err:
                print("Sync paused. Run sync manually.", type(err).__name__, flush=True)
            time.sleep(300)
    with journal(folder) as db:
        path = folder / "tasks.csv"
        if action == "init":
            initial(folder)
        elif action == "restore":
            db.close()
            restore(folder, args.zip)
        elif action == "backup":
            backup(folder)
        elif action == "reopen":
            print("Reopened copy", reopen_copy(folder, db, args.id))
        elif action == "report":
            report(folder)
        elif action == "status":
            last = db.execute("select value from meta where key='last'").fetchone()
            print(
                "Last sync",
                datetime.datetime.fromtimestamp(int(last[0])) if last else "never",
                "Queued",
                db.execute("select count(*) from queue").fetchone()[0],
            )
        elif action in ["sync", "resolve"]:
            choice = (
                (args.id, args.choice, args.revision) if action == "resolve" else None
            )
            print("Active, archived", sync(folder, db, resolve=choice))
        elif action == "inspect":
            print(
                json.dumps(
                    {
                        "local": read(path).get(args.id),
                        "remote": next(
                            (t for t in api("/state")["tasks"] if t["id"] == args.id),
                            None,
                        ),
                    },
                    indent=2,
                )
            )
        else:
            before = read(path)
            rows = read(path)
            if action in ("add", "sample"):
                row = (
                    new_task(args.title, args.group)
                    if action == "add"
                    else new_task("Review sample sketch", "Personal")
                )
                if action == "add":
                    row["estimate"] = args.estimate
                rows[row["id"]] = row
                print(row["id"])
            else:
                row = rows[args.id]
                for item in ["status=completed"] if action == "finish" else args.fields:
                    k, v = item.split("=", 1)
                    require(k in EDITABLE, k)
                    row[k] = decode(k, v)
            write(path, rows, expected=before)


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as e:
        raise SystemExit(
            f"API {e.code}. Check revisions, configuration or retry later."
        )
    except (KeyError, ValueError, OSError) as e:
        raise SystemExit(str(e))
