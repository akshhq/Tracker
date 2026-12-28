import base64
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path

from companion.history import history_server
from companion.sync import initial


class LocalHistory(unittest.TestCase):
    def test_loopback_access(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            initial(folder)
            server, host, password = history_server(folder, 0)
            self.assertEqual(server.server_address[0], "127.0.0.1")
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                connection = HTTPConnection(host, timeout=3)

                def load(headers):
                    connection.request("GET", "/", headers=headers)
                    response = connection.getresponse()
                    self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
                    return response.status, response.read()

                auth = {
                    "Authorization": "Basic "
                    + base64.b64encode(("owner:" + password).encode()).decode()
                }
                self.assertEqual(load({})[0], 401)
                self.assertEqual(
                    load({**auth, "Origin": "https://app.invalid"})[0], 403
                )
                self.assertEqual(load({**auth, "Host": "other.invalid"})[0], 403)
                code, body = load(auth)
                self.assertEqual(code, 200)
                self.assertIn(b"Local history", body)
                connection.close()
            finally:
                server.shutdown()
                server.server_close()
                thread.join()
