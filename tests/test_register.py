import tempfile
import unittest
from pathlib import Path

from companion.register import new_task, read, write


class Csv(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "tasks.csv"
            row = new_task("=2+3", "Example")
            row.update(description='\tHello,\n"world"', project="'literal")
            write(f, {row["id"]: row})
            self.assertIn("'=2+3", f.read_text())
            self.assertEqual(read(f)[row["id"]], row)
            with f.open("a") as fp:
                fp.write("invalid\nwrong\n")
            with self.assertRaisesRegex(ValueError, "(?s)line 4.*line 5"):
                read(f)
