import datetime as dt
import html
import json
import secrets
from collections import Counter
from http.server import BaseHTTPRequestHandler, HTTPServer

from .register import LOGS, read

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def local(ms):
    return dt.datetime.fromtimestamp(ms / 1000, IST)


def missed(t):
    if not t["due"] or not t["completed"]:
        return False
    due = t["due"] + ("T23:59:59.999" if len(t["due"]) == 10 else "")
    return local(t["completed"]) > dt.datetime.fromisoformat(due).replace(tzinfo=IST)


def analytics(folder):
    history = read(folder / "archive.csv")
    active = read(folder / "tasks.csv")
    records = {**active, **history}
    completed = [t for t in history.values() if t["status"] == "completed"]
    groups, daily, weekly = Counter(), Counter(), Counter()
    for line in read(folder / "time_logs.csv", LOGS).values():
        date = local(line["start"])
        mins = (line["end"] - line["start"]) / 60000
        groups[records.get(line["task"], {}).get("group", "Unassigned")] += mins
        daily[date.strftime("%Y-%m-%d")] += mins
        weekly[date.strftime("%G-W%V")] += mins
    return {
        "Completed": len(completed),
        "Backlog": sum(
            t["status"] not in ("completed", "cancelled") for t in active.values()
        ),
        "Missed deadlines": sum(map(missed, completed)),
        "Estimated minutes": sum(t["estimate"] for t in completed),
        "Actual minutes": round(sum(t["actual"] for t in completed), 1),
        "By group": groups,
        "Daily": daily,
        "Weekly": weekly,
    }


def dashboard(folder):
    def table(headers, rows):
        return (
            "<table><thead><tr>"
            + "".join("<th>" + html.escape(x) + "</th>" for x in headers)
            + "</tr></thead><tbody>"
            + "".join(
                "<tr>"
                + "".join("<td>" + html.escape(str(c)) + "</td>" for c in row)
                + "</tr>"
                for row in rows
            )
            + "</tbody></table>"
        )

    values = analytics(folder)
    page = '<header>Tracker</header><h1>Local history</h1><div class="stats">'
    for name, value in values.items():
        if not isinstance(value, dict):
            page += f"<div>{html.escape(name)}<strong>{value}</strong></div>"
    page += '</div><h2>Focused minutes</h2><div class="charts">'
    for name, data in values.items():
        if isinstance(data, dict):
            page += f"<section><h3>{name}</h3>"
            if not data:
                page += "<p>No closed sessions yet.</p>"
            scale = max(1, max(data.values(), default=0))
            for key, value in sorted(data.items(), reverse=True):
                page += f'<label>{html.escape(key)} <b>{value:.1f}</b><progress max="{scale}" value="{value}"></progress></label>'
            page += "</section>"
    page += "</div>"
    rows = sorted(
        read(folder / "archive.csv").values(),
        key=lambda x: x["completed"] or 0,
        reverse=True,
    )
    return (
        page
        + "<h2>Archive</h2><p>To reopen an archived task, run its command in the Tracker project folder. "
        'A fresh task will sync on the next pass. The original and its time logs stay here.</p><div class="archive">'
        + table(
            [
                "Date",
                "Task",
                "Group",
                "Status",
                "Estimate",
                "Actual",
                "Late",
                "Reopen a copy",
            ],
            [
                (
                    local(t["completed"]).date(),
                    t["title"],
                    t["group"],
                    t["status"],
                    t["estimate"],
                    t["actual"],
                    missed(t),
                    "python -m companion reopen " + t["id"]
                    if t["status"] == "completed"
                    else "",
                )
                for t in rows
            ],
        )
    )


STYLE = """
body{font:15px system-ui;color:#243d38;max-width:1080px;margin:3% auto;padding:1rem}
header{color:#116857;font-size:20px;font-weight:750}h1{letter-spacing:-1px}
.stats,.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1rem}
.stats div,section{border:1px solid #deebe6;border-radius:14px;padding:1rem;color:#405e55}
strong{display:block;font-size:26px;margin-top:6px;color:#153d31}
section{max-height:19rem;overflow:auto}h3{margin-top:0}
label,progress{display:block;width:100%;accent-color:#116857}label{margin:1em 0;overflow-wrap:anywhere}
b{float:right}progress{height:11px;margin-top:6px}
.archive{overflow:auto}table{width:100%;border-collapse:collapse}td,th{padding:.7rem;border-bottom:1px solid #dae8e1;text-align:left}
td:last-child{user-select:all;font:13px monospace;min-width:23ch;overflow-wrap:anywhere}
th{background:#e6f5ef}h2{margin-top:1.5em;font-size:20px;letter-spacing:-.4px}
"""


def history_server(folder, port=8765):
    token = secrets.token_urlsafe(32)
    host = ""

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if (
                self.headers.get("Sec-Fetch-Dest", "document") != "document"
                or self.headers.get("Host") != host
                or self.path != "/"
                or self.headers.get("Origin")
                or self.headers.get("Sec-Fetch-Site", "none")
                not in ("none", "same-origin", "cross-site")
            ):
                return self.send_error(403)
            if not self.headers.get("Authorization"):
                self.send_response(401)
                self.send_header("WWW-Authenticate", 'Basic realm="Tracker local"')
                self.end_headers()
                return
            import base64

            expected = "Basic " + base64.b64encode(("owner:" + token).encode()).decode()
            if not secrets.compare_digest(expected, self.headers["Authorization"]):
                return self.send_error(403)
            nonce = secrets.token_hex(12)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header(
                "Content-Security-Policy",
                f"default-src 'none'; style-src 'nonce-{nonce}'; frame-ancestors 'none'; base-uri 'none'",
            )
            self.end_headers()
            style = STYLE
            self.wfile.write(
                (
                    f'<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tracker history</title><style nonce="{nonce}">'
                    + style
                    + "</style>"
                    + dashboard(folder)
                    + "</div></html>"
                ).encode()
            )

    server = HTTPServer(("127.0.0.1", port), Handler)
    host = f"127.0.0.1:{server.server_port}"
    return server, host, token


def serve(folder):
    server, host, token = history_server(folder)
    print("http://" + host + "/   User owner   Session password", token, flush=True)
    server.serve_forever()


def report(folder):
    name = "report-" + dt.date.today().isoformat() + ".json"
    (folder / name).write_text(
        json.dumps(analytics(folder), indent=2), encoding="utf-8"
    )
