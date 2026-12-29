import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from companion.__main__ import backup, reopen_copy, restore
from companion.history import analytics, dashboard
from companion.register import LOGS, new_task, read, write
from companion.sync import api, initial, journal, sync


class Transport(unittest.TestCase):
    @patch.dict(
        "os.environ",
        TRACKER_API="https://api.example.invalid",
        TRACKER_TOKEN="x" * 43,
    )
    @patch("urllib.request.build_opener")
    def test_identifies_companion_to_edge(self, build):
        opener = build.return_value
        opener.open.return_value.__enter__.return_value.read.return_value = b"{}"
        self.assertEqual(api("/state"), {})
        request = opener.open.call_args.args[0]
        self.assertEqual(request.get_header("User-agent"), "TrackerCompanion/1.0")
        self.assertIsNone(request.get_header("Origin"))


class Recovery(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        initial(self.folder)
        self.path = self.folder / "tasks.csv"
        self.task = new_task("Read <book>", "Study")
        self.id = self.task["id"]
        self.cloud = {}
        self.lost = None
        self.writes = []
        self.session = {
            "id": str(uuid.uuid4()),
            "start": 1000,
            "end": 121000,
            "manual": False,
        }

    def api(self, path, item=None):
        if path == "/state":
            return {"tasks": list(self.cloud.values())}
        if path == "/task":
            self.writes.append(item)
            task = self.cloud.setdefault(
                item["id"], dict(self.task, id=item["id"], sessions=[])
            )
            self.assertEqual(task["rev"], item["rev"])
            task.update(item["changes"])
            task.update(rev=item["rev"] + 1, mutation=item["mutation"])
            if self.lost == "response":
                raise OSError()
            return task
        if path == "/ack":
            self.assertIn(item["id"], read(self.folder / "archive.csv"))
            self.assertIn(self.session["id"], read(self.folder / "time_logs.csv", LOGS))
            if self.lost == "ack":
                raise OSError()
            del self.cloud[item["id"]]
        return {}

    def run_sync(self, choice=None):
        with journal(self.folder) as db:
            sync(self.folder, db, self.api, choice)

    def test_lost_response_and_ack(self):
        write(self.path, {self.id: self.task})
        self.lost = "response"
        with self.assertRaises(OSError):
            self.run_sync()
        self.lost = None
        self.run_sync()
        self.assertEqual(len(self.writes), 1)
        self.cloud[self.id].update(
            rev=2,
            actual=2,
            completed=130000,
            status="completed",
            sessions=[self.session],
        )
        self.lost = "ack"
        with self.assertRaises(OSError):
            self.run_sync()
        self.assertIn(self.id, self.cloud)
        self.lost = None
        self.run_sync()
        self.run_sync()
        self.assertEqual(read(self.path), {})
        self.assertEqual(len(read(self.folder / "archive.csv")), 1)
        self.assertEqual(analytics(self.folder)["Actual minutes"], 2)
        self.assertIn("&lt;book&gt;", dashboard(self.folder))

    def test_revision_and_partial_updates(self):
        self.cloud[self.id] = dict(self.task, sessions=[], rev=1)
        self.run_sync()
        local = read(self.path)
        local[self.id]["description"] = "notes"
        write(self.path, local)
        self.cloud[self.id].update(rev=2, priority="high")
        with self.assertRaisesRegex(ValueError, "resolve"):
            self.run_sync()
        self.run_sync((self.id, "local", 2))
        self.assertEqual(self.writes[0]["changes"], {"description": "notes"})
        self.assertEqual(read(self.path)[self.id]["priority"], "high")

    def test_interrupted_mirror_and_restore(self):
        write(self.path, {self.id: self.task})
        with (
            patch("companion.sync.commit_mirror", side_effect=OSError()),
            self.assertRaises(OSError),
        ):
            self.run_sync()
        self.run_sync()
        self.assertEqual(len(self.writes), 1)
        backup(self.folder)
        name = next(self.folder.glob("*.zip"))
        write(self.path, {})
        restore(self.folder, name)
        self.assertIn(self.id, read(self.path))

    def test_undo_grace_and_interrupted_archive(self):
        self.cloud[self.id] = dict(
            self.task,
            rev=2,
            actual=2,
            completed=50000,
            updated=130000,
            status="completed",
            sessions=[self.session],
        )
        with patch("companion.sync.time.time", return_value=140):
            self.run_sync()
        self.assertIn(self.id, read(self.path))
        self.assertNotIn(self.id, read(self.folder / "archive.csv"))
        self.lost = "ack"
        with self.assertRaises(OSError):
            self.run_sync()
        self.cloud[self.id].update(rev=3, completed=None, status="pending")
        self.lost = None
        with (
            patch("companion.sync.write", side_effect=OSError()),
            self.assertRaises(OSError),
        ):
            self.run_sync()
        self.run_sync()
        self.run_sync()
        self.assertEqual(read(self.path)[self.id]["status"], "pending")
        self.assertNotIn(self.id, read(self.folder / "archive.csv"))
        self.assertEqual(len(read(self.folder / "time_logs.csv", LOGS)), 1)

    def test_archive_copy_is_idempotent_and_keeps_history_local(self):
        self.cloud[self.id] = dict(
            self.task,
            rev=2,
            actual=2,
            completed=130000,
            status="completed",
            sessions=[self.session],
            recurrence="weekly",
            subtasks=[{"title": "Practice", "done": True}],
        )
        self.run_sync()
        with journal(self.folder) as db:
            new_id = reopen_copy(self.folder, db, self.id)
            self.assertEqual(new_id, reopen_copy(self.folder, db, self.id))
        row = read(self.path)[new_id]
        self.assertEqual(row["status"], "pending")
        self.assertEqual(row["actual"], 0)
        self.assertEqual(row["recurrence"], "none")
        self.assertNotEqual(new_id, self.id)
        self.assertTrue(row["subtasks"][0]["done"])
        self.assertEqual(read(self.folder / "archive.csv")[self.id]["actual"], 2)
        self.assertIn("python -m companion reopen " + self.id, dashboard(self.folder))
        self.run_sync()
        self.assertEqual(self.cloud[new_id]["actual"], 0)
        self.assertEqual(self.cloud[new_id]["sessions"], [])
        self.cloud[self.id] = dict(self.task, rev=3, sessions=[])
        with self.assertRaisesRegex(ValueError, "already archived"):
            self.run_sync()

    def test_new_edit_while_offline(self):
        write(self.path, {self.id: self.task})
        with journal(self.folder) as db, self.assertRaises(OSError):
            sync(self.folder, db, lambda path: (_ for _ in ()).throw(OSError()))
        self.task["group"] = "Corrected"
        write(self.path, {self.id: self.task})
        self.run_sync()
        self.assertEqual(self.writes[0]["changes"]["group"], "Corrected")

    def test_no_ack_after_io_error(self):
        self.cloud[self.id] = dict(
            self.task,
            sessions=[self.session],
            rev=1,
            completed=130000,
            status="completed",
        )
        with (
            patch("companion.sync.write", side_effect=OSError()),
            self.assertRaises(OSError),
        ):
            self.run_sync()
        self.assertIn(self.id, self.cloud)
