// This file is a Node-only loopback harness. The deployed Worker has no development login.
import { createServer } from "node:http";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { headers, failure, route, parse } from "../worker/index";
import { Problem, type Env } from "../worker/auth";
import { cron } from "../worker/push";
import { database } from "./sqlite";
import { blank, type Task } from "../core/model";
import { dateAt, shift, midnight } from "../core/plan";
import { defaults } from "../worker/defaults";
import { saveTask } from "../worker/repository";
const port = Number(process.env.TEST_PORT ?? 8787);
const host = "127.0.0.1:" + port;
const origin = process.env.TEST_PORT
  ? "http://127.0.0.1:5181"
  : "http://127.0.0.1:5173";
const secret = process.env.LOCAL_SYNC_TOKEN || randomBytes(32).toString("hex");
const { DB, sql } = database(
  process.env.TEST_PORT
    ? ":memory:"
    : join(homedir(), ".tracker-synthetic.sqlite"),
);
const env = { DB } as Env;
sql
  .prepare("INSERT OR IGNORE INTO topic_goals(id,name,label) VALUES(?,?,?)")
  .run(crypto.randomUUID(), "Workshop preparation", "Workshop");
if (!sql.prepare("SELECT * FROM settings").get()) {
  const groups = ["Study", "Design", "Coursework", "Personal", "Side projects"];
  const s = {
    ...defaults(),
    groups,
    first: groups[0],
    parallel: "Practice",
    start: 510,
    meals: [[750, 810]],
    recovery: 1110,
    wake: 360,
    sleep: 1320,
  };
  sql.prepare("INSERT INTO settings VALUES(1,0,?)").run(JSON.stringify(s));
  const now = Date.now(),
    date = dateAt(now);
  const titles = [
    "Review graph algorithms",
    "Refine onboarding screens",
    "Outline lab report",
    "Plan weekend hike",
    "Build search filters",
    "Practice probability problems",
    "Read design notes",
    "Organize reference files",
  ];
  for (const [i, title] of titles.entries()) {
    const task: Task = {
      ...blank(groups[[0, 1, 2, 3, 4, 0, 1, 3][i]]),
      title,
      estimate: [60, 75, 45, 25, 60, 45, 25, 15][i],
      created: i >= 6 ? now - (i - 5) * 3600000 : midnight(date),
      updated: now,
      rev: 1,
      mutation: crypto.randomUUID(),
      priority: i === 0 || i === 2 ? "high" : "medium",
      due:
        i === 1
          ? date + "T17:30"
          : i === 2
            ? shift(date, 1)
            : i === 4
              ? shift(date, 3)
              : null,
      ...(i >= 6
        ? {
            status: "completed",
            completed: now - (i - 5) * 3600000 + 1200000,
            progress: 100,
            actual: 20,
            sessions: [
              {
                start: now - (i - 5) * 3600000,
                end: now - (i - 5) * 3600000 + 1200000,
                id: crypto.randomUUID(),
                manual: true,
              },
            ],
          }
        : {}),
    };
    await saveTask(DB, task).run();
  }
}
await cron(env, Date.now());
setInterval(() => cron(env, Date.now()), 60000).unref();
createServer(async (req, res) => {
  const h = { ...headers, "Access-Control-Allow-Origin": origin };
  async function handle() {
    if (req.headers.host !== host) throw new Problem("Host denied", 403);
    const sync =
      !req.headers.origin &&
      req.headers.authorization === "Bearer " + secret &&
      secret.length >= 32;
    if (!sync && req.headers.origin !== origin)
      throw new Problem("Origin denied", 403);
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: h });
    const bytes = [];
    for await (const chunk of req) bytes.push(chunk);
    const r = new Request("http://" + host + req.url, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: req.method === "POST" ? Buffer.concat(bytes) : undefined,
    });
    return Response.json(
      await route(
        env,
        new URL(r.url).pathname,
        await parse(r),
        sync ? "sync" : "owner",
        r,
      ),
      { headers: h },
    );
  }
  const response = await handle().catch((e) => failure(e, h));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
}).listen(port, "127.0.0.1", () => console.log("Loopback API on " + port));
