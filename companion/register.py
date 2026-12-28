"""Lossless UTF-8 register. All writes occur beside the destination."""

import csv
import datetime as dt
import json
import math
import os
import re
import tempfile
import uuid
from pathlib import Path

FIELDS = [
    "id",
    "title",
    "group",
    "project",
    "description",
    "priority",
    "due",
    "estimate",
    "actual",
    "status",
    "progress",
    "date",
    "block",
    "locked",
    "rank",
    "created",
    "updated",
    "completed",
    "recurrence",
    "rev",
    "mutation",
    "labels",
    "subtasks",
    "dependencies",
    "blocked",
]
LOGS = ["id", "task", "start", "end", "manual"]
READONLY = {"id", "actual", "created", "updated", "completed", "rev", "mutation"}
EDITABLE = [k for k in FIELDS if k not in READONLY]
ARRAYS = {"labels", "subtasks", "dependencies"}
INTS = {
    "estimate",
    "progress",
    "rank",
    "created",
    "updated",
    "completed",
    "rev",
    "start",
    "end",
}
BOOLS = {"locked", "blocked", "manual"}
NULLABLE = {"due", "date", "block", "completed", "mutation", "end"}
LIMITS = {"title": 250, "group": 100, "project": 100, "description": 8000}


def new_task(title, group):
    return {
        "id": str(uuid.uuid4()),
        "title": title,
        "group": group,
        "project": "",
        "description": "",
        "priority": "medium",
        "due": None,
        "estimate": 45,
        "actual": 0,
        "status": "pending",
        "progress": 0,
        "date": None,
        "block": None,
        "locked": False,
        "rank": 0,
        "created": 0,
        "updated": 0,
        "completed": None,
        "recurrence": "none",
        "rev": 0,
        "mutation": None,
        "labels": [],
        "subtasks": [],
        "dependencies": [],
        "blocked": False,
    }


def encode(value):
    if value is None:
        return ""
    if isinstance(value, str):
        return "'" + value if re.match(r"^[\s'=+@\-＝＋－＠]", value) else value
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def decode(k, v):
    if v == "" and k in NULLABLE:
        return None
    if k in INTS:
        return int(v)
    if k == "actual":
        return float(v)
    if k in BOOLS:
        return {"true": True, "false": False}[v.lower()]
    if k in ARRAYS:
        return json.loads(v)
    return v[1:] if re.match(r"^'[\s'=+@\-＝＋－＠]", v) else v


def require(ok, key):
    if not ok:
        raise ValueError("invalid " + key)


def validate(row):
    for k in ("id", "mutation", "task"):
        if k in row and row[k] is not None:
            require(str(uuid.UUID(row[k])) == row[k], k)
    if "task" in row:
        require(row["end"] is not None and 0 <= row["start"] <= row["end"], "interval")
        return
    for k, n in LIMITS.items():
        require(
            isinstance(row[k], str)
            and len(row[k]) <= n
            and (k not in ("title", "group") or row[k].strip()),
            k,
        )
    for k, opts in [
        ("priority", "low medium high urgent"),
        ("status", "pending in-progress paused completed cancelled"),
        ("recurrence", "none daily weekly"),
    ]:
        require(row[k] in opts.split(), k)
    for k, lo, hi in [
        ("estimate", 1, 100000),
        ("progress", 0, 100),
        ("rank", -1000000, 1000000),
        ("rev", 0, 2**53),
    ]:
        require(lo <= row[k] <= hi, k)
    require(math.isfinite(row["actual"]) and row["actual"] >= 0, "actual")
    for k in ("date", "due"):
        if row[k]:
            require(
                re.fullmatch(
                    r"\d{4}-\d\d-\d\d" + (r"(T\d\d:\d\d)?" if k == "due" else ""),
                    row[k],
                ),
                k,
            )
            dt.datetime.fromisoformat(row[k])
    if row["block"]:
        require(re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", row["block"]), "block")
    require(not row["locked"] or (row["date"] and row["block"]), "lock")
    for k, n in [("labels", 40), ("subtasks", 100), ("dependencies", 50)]:
        require(isinstance(row[k], list) and len(row[k]) <= n, k)
    for v in row["labels"]:
        require(isinstance(v, str) and v.strip() and len(v) <= 100, "labels")
    for v in row["dependencies"]:
        require(str(uuid.UUID(v)) == v and v != row["id"], "dependency")
    for v in row["subtasks"]:
        require(
            isinstance(v, dict)
            and set(v) == {"title", "done"}
            and type(v["done"]) is bool
            and isinstance(v["title"], str)
            and 0 < len(v["title"].strip()) <= 100,
            "subtask",
        )


def read(path, fields=FIELDS):
    if not path.is_file():
        return {}
    rows, errors = {}, []
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f, strict=True)
        if next(reader, None) != fields:
            raise ValueError(path.name + " header mismatch")
        try:
            for line in reader:
                try:
                    row = {k: decode(k, v) for k, v in zip(fields, line, strict=True)}
                    validate(row)
                    require(row["id"] not in rows, "duplicate id")
                    rows[row["id"]] = row
                except (
                    ValueError,
                    TypeError,
                    KeyError,
                    AttributeError,
                    OverflowError,
                ) as exc:
                    errors.append(f"{path.name} line {reader.line_num}: {exc}")
        except csv.Error as exc:
            errors.append(f"{path.name} line {reader.line_num}: {exc}")
    if errors:
        raise ValueError("\n".join(errors))
    return rows


def write(path, rows, fields=FIELDS, expected=None):
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", newline="", delete=False, dir=path.parent
    ) as f:
        temp = Path(f.name)
        try:
            writer = csv.writer(f, quoting=csv.QUOTE_ALL)
            writer.writerow(fields)
            for row in rows.values():
                writer.writerow([encode(row[k]) for k in fields])
            f.flush()
            os.fsync(f.fileno())
        except Exception:
            f.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        if read(temp, fields) != rows:
            raise ValueError("Round trip failed")
        if expected is not None and read(path, fields) != expected:
            raise ValueError("File changed during sync. Retry.")
        os.replace(temp, path)
        if os.name != "nt":
            fd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
    finally:
        temp.unlink(missing_ok=True)
