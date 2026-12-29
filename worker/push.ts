import {
  buildPushPayload,
  type PushSubscription,
} from "@block65/webcrypto-web-push";
import { z } from "zod";
import { done, type Settings, type Task } from "../core/model";
import {
  dateAt,
  midnight,
  minuteAt,
  plan,
  deadline,
  dayMs,
} from "../core/plan";
import { hash, Problem, type Env } from "./auth";
import { snapshot } from "./repository";
const minute = 60000;
type Event = { id: string; kind: string; task: string | null; due: number };
export function allowed(at: number, s: Settings) {
  const n = minuteAt(at);
  if (n >= s.wake && n < s.sleep) return at;
  return midnight(dateAt(at)) + (n >= s.sleep ? dayMs : 0) + s.wake * minute;
}
export function reminders(tasks: Task[], s: Settings, now: number) {
  const d = dateAt(now),
    base = midnight(d),
    out: Event[] = [];
  function add(kind: keyof Settings["alerts"], at: number, t?: Task, key = d) {
    const due = allowed(at, s);
    if (s.alerts[kind] && due <= now && now - due < 15 * minute)
      out.push({
        id: [kind, key, t?.id].join("/"),
        task: t?.id ?? null,
        kind,
        due,
      });
  }
  add("morning", base + (s.wake + 5) * minute);
  add("review", base + (s.sleep - 30) * minute);
  for (const x of plan(tasks, s, d).slots) {
    add(
      "focus",
      base + (x.start - s.focusLead) * minute,
      x.task,
      d + "-" + x.start,
    );
    if (x.end - x.start > s.checkAfter)
      add(
        "checkin",
        base + (x.start + s.checkAfter) * minute,
        x.task,
        d + "-" + x.start,
      );
  }
  for (const t of tasks) {
    if (done(t) || !t.due) continue;
    const due = deadline(t.due);
    if (allowed(due - s.lead * minute, s) < allowed(due + 1, s))
      add("deadline", due - s.lead * minute, t, t.due);
    add("overdue", due + 1, t, t.due);
  }
  return out;
}
const endpoint = z.url().refine((v) => {
  const u = new URL(v);
  return (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    !u.port &&
    [
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "web.push.apple.com",
    ].includes(u.hostname)
  );
});
async function insert(e: Env, event: Event) {
  const { id, kind, task, due } = event;
  return e.DB.prepare(
    "INSERT OR IGNORE INTO events(id,kind,task,due,expires) SELECT ?,?,?,?,? WHERE ? IS NULL OR EXISTS(SELECT 1 FROM tasks WHERE id=? AND active=1)",
  )
    .bind(id, kind, task, due, due + 7 * dayMs, task, task)
    .run();
}
export async function notifications(e: Env, path: string, data: unknown) {
  const db = e.DB;
  if (path === "/subscribe") {
    const sub = z
      .strictObject({
        endpoint,
        expirationTime: z.number().nullable().optional(),
        keys: z.strictObject({
          auth: z.string().regex(/^[\w-]{22}$/),
          p256dh: z.string().regex(/^[\w-]{87}$/),
        }),
      })
      .parse(data);
    if (!e.VAPID_PRIVATE) throw new Problem("Push not configured.");
    await db
      .prepare(
        "INSERT INTO devices VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
      )
      .bind(await hash(sub.endpoint), JSON.stringify(sub))
      .run();
  } else if (path === "/unsubscribe") {
    const sub = z.strictObject({ endpoint }).parse(data);
    await db
      .prepare("DELETE FROM devices WHERE id=?")
      .bind(await hash(sub.endpoint))
      .run();
  } else if (path === "/notice") {
    const { id, action } = z
      .strictObject({
        id: z.string().max(300),
        action: z.enum(["snooze", "read"]),
      })
      .parse(data);
    const { settings } = await snapshot(db);
    const now = Date.now();
    if (action === "read")
      await db.prepare("UPDATE events SET seen=1 WHERE id=?").bind(id).run();
    else {
      const due = allowed(now + settings.snooze * minute, settings);
      await db.batch([
        db.prepare("DELETE FROM delivery WHERE event=?").bind(id),
        db
          .prepare(
            "UPDATE events SET seen=0,state='pending',due=?,expires=? WHERE id=? AND due<=?",
          )
          .bind(due, due + 7 * dayMs, id, now),
      ]);
    }
  } else if (path === "/test") {
    const { settings } = await snapshot(db);
    if (!(await db.prepare("SELECT 1 FROM devices LIMIT 1").first()))
      throw new Problem("Enable push on a device first.");
    const now = Date.now();
    await insert(e, {
      kind: "test",
      task: null,
      id: crypto.randomUUID(),
      due: allowed(now, settings),
    });
    if (allowed(now, settings) !== now)
      throw new Problem("Test queued until quiet hours end.");
    await dispatch(e, now, settings);
  } else throw new Problem("Not found", 404);
  return { ok: true };
}
type Delivery = {
  event: string;
  device: string;
  body: string;
  tries: number;
  kind: string;
  due: number;
};
export async function dispatch(
  e: Env,
  now: number,
  s: Settings,
  send: typeof fetch = fetch,
) {
  if (allowed(now, s) !== now) return;
  const db = e.DB;
  await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO delivery(event,device,available) SELECT events.id,devices.id,? FROM events CROSS JOIN devices WHERE state='pending' AND due<=?",
      )
      .bind(now, now),
    db
      .prepare(
        "UPDATE events SET state='inbox' WHERE state='pending' AND due<=?",
      )
      .bind(now),
  ]);
  const jobs = await db
    .prepare(
      "SELECT event,device,body,tries,kind,due FROM delivery JOIN devices ON devices.id=device JOIN events ON events.id=event WHERE available<=? AND seen=0 ORDER BY due LIMIT 4",
    )
    .bind(now)
    .all<Delivery>();
  for (const job of jobs.results) {
    const { device, event, tries, kind, due } = job;
    if (kind !== "test" && !s.alerts[kind as keyof Settings["alerts"]]) {
      await db.prepare("DELETE FROM events WHERE id=?").bind(event).run();
      continue;
    }
    const sub: PushSubscription = JSON.parse(job.body);
    const tag = (await hash(event + ":" + due)).slice(0, 32);
    // Claim once before network I/O. Never retry an ambiguous delivery.
    const claim = await db
      .prepare(
        "UPDATE delivery SET available=NULL,tries=tries+1,code=0 WHERE event=? AND device=? AND available<=? RETURNING tries",
      )
      .bind(event, device, now)
      .first();
    if (!claim) continue;
    let code: number;
    try {
      const payload = await buildPushPayload(
        {
          data: { tag },
          options: {
            ttl: Math.min(600, Math.max(1, (s.sleep - minuteAt(now) - 1) * 60)),
            topic: tag,
          },
        },
        sub,
        {
          publicKey: e.VAPID_PUBLIC,
          privateKey: e.VAPID_PRIVATE,
          subject: e.VAPID_SUBJECT,
        },
      );
      code = (
        await send(sub.endpoint, {
          ...payload,
          // Return 3xx as a failed delivery. Never forward the signed request.
          redirect: "manual",
          signal: AbortSignal.timeout(10000),
        })
      ).status;
    } catch {
      code = 0;
    }
    if ([404, 410].includes(code)) {
      await db.prepare("DELETE FROM devices WHERE id=?").bind(device).run();
      continue;
    }
    const retry =
      (code === 429 || code >= 500) && tries < 3
        ? allowed(now + minute * 5 * 2 ** tries, s)
        : null;
    const status = retry
      ? "retrying"
      : code >= 200 && code < 300
        ? "accepted"
        : code
          ? "failed"
          : "unconfirmed";
    await db.batch([
      db
        .prepare(
          "UPDATE delivery SET code=?,available=? WHERE event=? AND device=?",
        )
        .bind(code, retry, event, device),
      db
        .prepare("UPDATE events SET state=? WHERE id=? AND due=?")
        .bind(status, event, due),
    ]);
  }
}
export async function cron(e: Env, now: number) {
  const { settings, tasks } = await snapshot(e.DB);
  await e.DB.batch(
    ["auth", "events", "tombstones"].map((table) =>
      e.DB.prepare("DELETE FROM " + table + " WHERE expires<?").bind(now),
    ),
  );
  if (allowed(now, settings) !== now) return;
  for (const event of reminders(tasks, settings, now)) await insert(e, event);
  await dispatch(e, now, settings);
}
