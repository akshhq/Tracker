"""Single-writer, recoverable CSV sync. SQLite contains only baselines and pending edits."""

import contextlib
import json
import os
import sqlite3
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from urllib.parse import urlparse

from .register import EDITABLE, FIELDS, LOGS, READONLY, read, require, write

ROOT = Path(__file__).resolve().parents[1]


def directory():
    path = (
        Path(os.getenv("TRACKER_DIR", Path.home() / "TrackerData"))
        .expanduser()
        .resolve()
    )
    require(not path.is_relative_to(ROOT), "data location inside repo")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    return path


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def api(path, data=None):
    base = os.environ["TRACKER_API"]
    parsed = urlparse(base)
    require(
        (
            parsed.scheme == "https"
            or base in ("http://127.0.0.1:8787", "http://127.0.0.1:8788")
        )
        and parsed.hostname
        and not (parsed.path or parsed.username or parsed.query or parsed.fragment),
        "API origin",
    )
    token = os.environ["TRACKER_TOKEN"]
    require(len(token) >= 32, "sync token")
    request = urllib.request.Request(
        base + path,
        None if data is None else json.dumps(data).encode(),
        {
            "User-Agent": "TrackerCompanion/1.0",
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token,
        },
    )
    with urllib.request.build_opener(NoRedirect()).open(
        request, timeout=25
    ) as response:
        return json.load(response)


@contextlib.contextmanager
def journal(folder):
    lock = (folder / ".lock").open("a+b")
    if os.name == "nt":
        import msvcrt

        lock.seek(0)
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl

        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    db = sqlite3.connect(folder / "journal.sqlite")
    try:
        db.executescript("""
        PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS base(id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS queue(id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """)
        yield db
    finally:
        db.close()
        lock.close()


def project(t):
    return {k: t[k] for k in FIELDS}


def initial(folder):
    for file, fields in [
        ("tasks.csv", FIELDS),
        ("archive.csv", FIELDS),
        ("time_logs.csv", LOGS),
    ]:
        if not (folder / file).exists():
            write(folder / file, {}, fields)


def commit_mirror(db, mirror):
    with db:
        db.execute("delete from base")
        db.executemany(
            "insert into base values(?,?)",
            [(i, json.dumps(t)) for i, t in mirror.items()],
        )
        db.execute("delete from queue")
        db.execute("delete from meta where key='staged'")


def sync(folder, db, send=api, resolve=None):
    active, archive, logs = [
        folder / name for name in ("tasks.csv", "archive.csv", "time_logs.csv")
    ]
    local = read(active)
    history = read(archive)
    times = read(logs, LOGS)
    staged = db.execute("select value from meta where key='staged'").fetchone()
    if staged and json.loads(staged[0]) == local:
        commit_mirror(db, local)
    base = {i: json.loads(x) for i, x in db.execute("select * from base")}
    queued = {i: json.loads(x) for i, x in db.execute("select * from queue")}
    # Stage the changed fields before touching the network.
    for i, row in local.items():
        old = base.get(i)
        if (
            i in history
            and i not in queued
            and row != history[i]
            and row != old
            and not (resolve and resolve[0] == i)
        ):
            raise ValueError(
                "Already archived. Preserve edits separately before removing row " + i
            )
        if i in history or i in queued or (resolve and i == resolve[0]):
            continue
        if old is None and row["rev"] > 0:
            continue
        if old and any(old[k] != row[k] for k in READONLY):
            raise ValueError(f"{i}: protected columns changed")
        changed = {k: row[k] for k in EDITABLE if not old or row[k] != old[k]}
        if changed:
            item = {
                "id": i,
                "rev": row["rev"],
                "mutation": str(uuid.uuid4()),
                "changes": changed,
            }
            queued[i] = item
            db.execute("insert into queue values(?,?)", (i, json.dumps(item)))
    db.commit()
    remote = {t["id"]: t for t in send("/state")["tasks"]}
    conflicts = []
    if resolve:
        i, choice, expected = resolve
        current = remote.get(i)
        require(
            current and current["rev"] == expected, "remote revision, compare again"
        )
        if choice == "remote":
            queued[i] = {"choice": "remote", "rev": expected, "local": local.get(i)}
            db.execute(
                "insert or replace into queue values(?,?)", (i, json.dumps(queued[i]))
            )
            db.commit()
        else:
            require(current["completed"] is None and i in local, "local resolution")
            changes = {
                k: local[i][k]
                for k in EDITABLE
                if not base.get(i) or local[i][k] != base[i][k]
            }
            queued[i] = {
                "id": i,
                "rev": expected,
                "mutation": str(uuid.uuid4()),
                "changes": changes,
            }
            db.execute(
                "insert or replace into queue values(?,?)", (i, json.dumps(queued[i]))
            )
            db.commit()
    for i, item in queued.items():
        t = remote.get(i)
        if item.get("choice") == "remote":
            if not t or t["rev"] != item["rev"] or local.get(i) != item["local"]:
                conflicts.append(i)
            continue
        if not t and item["rev"] == 0 and i in local and i not in history:
            updated = {k: local[i][k] for k in EDITABLE}
            if item["changes"] != updated:
                item.update(changes=updated, mutation=str(uuid.uuid4()))
                db.execute("update queue set data=? where id=?", (json.dumps(item), i))
                db.commit()
        if (
            i not in local
            or any(local[i][k] != v for k, v in item["changes"].items())
            or (
                i in base
                and any(
                    local[i][k] != base[i][k]
                    for k in EDITABLE
                    if k not in item["changes"]
                )
                and not (resolve and i == resolve[0])
            )
        ):
            conflicts.append(i)
            continue
        if t and t["mutation"] == item["mutation"]:
            continue
        if (t and (t["rev"] != item["rev"] or t["completed"] is not None)) or (
            not t and item["rev"]
        ):
            conflicts.append(i)
            continue
        try:
            remote[i] = send("/task", item)
        except urllib.error.HTTPError as exc:
            if 400 <= exc.code < 422:
                raise ValueError(
                    f"{i} API {exc.code}. Compare the current revision, group and project."
                ) from None
            raise
    if conflicts:
        raise ValueError(
            "Compare local and remote with inspect, then resolve: "
            + ", ".join(conflicts)
        )
    for i, t in remote.items():
        if (
            i in local
            and i not in base
            and i not in queued
            and local[i] != project(t)
            and not (resolve and resolve[0] == i)
        ):
            raise ValueError("No baseline. Compare and resolve " + i)
    for i, row in local.items():
        if i not in remote and i not in history:
            raise ValueError(
                "Remote row missing. Check backup and account before removing " + i
            )
        if (
            i in history
            and i in base
            and row != base[i]
            and not (i in queued or resolve and resolve[0] == i)
        ):
            raise ValueError("Archived row edited " + i)
    pending = []
    mirror = {}
    # A verified copy can exist before /ack succeeds. Only such provisional
    # rows can be superseded by a newer, owner-reopened server revision.
    record = db.execute("select value from meta where key='archiving'").fetchone()
    provisional = json.loads(record[0]) if record else {}
    prior_history = history.copy()
    for i, t in remote.items():
        if (
            i in history
            and [history[i]["rev"], history[i]["mutation"]] in provisional.get(i, [])
            and t["rev"] > history[i]["rev"]
            and history[i]["status"] == "completed"
        ):
            del history[i]
        for s in t["sessions"]:
            if s["end"] is not None:
                log = dict(s, task=i)
                require(
                    log["id"] not in times or times[log["id"]] == log,
                    "changed time log",
                )
                times[log["id"]] = log
        # Give browser completions a full minute for quick undo. Local
        # completions submitted by this sync still archive immediately.
        undo_window = (
            t["status"] == "completed"
            and t["completed"] is not None
            and time.time() * 1000 - max(t["completed"], t["updated"]) < 60000
            and i not in queued
            and i not in history
        )
        if t["completed"] is None or undo_window:
            require(i not in history, "active id already archived")
            mirror[i] = project(t)
        else:
            require(all(s["end"] is not None for s in t["sessions"]), "open session")
            require(i not in history or history[i] == project(t), "conflicting archive")
            history[i] = project(t)
            pending.append((i, t["rev"]))
    write(logs, times, LOGS)
    for i, rev in pending:
        marker = [rev, history[i]["mutation"]]
        if marker not in provisional.setdefault(i, []):
            provisional[i].append(marker)
    with db:
        db.execute(
            "insert or replace into meta values('archiving',?)",
            (json.dumps(provisional),),
        )
    write(archive, history, expected=prior_history)
    require(
        read(logs, LOGS) == times and read(archive) == history, "archive verification"
    )
    with db:
        db.execute(
            "insert or replace into meta values('staged',?)", (json.dumps(mirror),)
        )
    write(active, mirror, expected=local)
    commit_mirror(db, mirror)
    for i, rev in pending:
        send("/ack", {"id": i, "rev": rev})
    send("/synced", {})
    with db:
        db.execute("delete from meta where key='archiving'")
        db.execute(
            "insert or replace into meta values('last',?)", (str(int(time.time())),)
        )
    return len(mirror), len(pending)
