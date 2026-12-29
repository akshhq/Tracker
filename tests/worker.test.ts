import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { database } from "../scripts/sqlite";
import worker, { route } from "../worker/index";
import { hash, type Env } from "../worker/auth";
import { acknowledge, mutate, snapshot } from "../worker/repository";
import {
  allowed,
  cron,
  dispatch,
  notifications,
  reminders,
} from "../worker/push";
import { defaults } from "../worker/defaults";
import { blank, type Edit } from "../core/model";
import { midnight, plan } from "../core/plan";
const date = "2026-06-01",
  now = midnight(date) + 10 * 3600000;
const edit = (): Edit => ({
  id: crypto.randomUUID(),
  mutation: crypto.randomUUID(),
  rev: 0,
  changes: { title: "Sample" },
});
const rotate = (e: Edit, changes: Edit["changes"]): Edit => ({
  id: e.id,
  rev: e.rev + 1,
  mutation: crypto.randomUUID(),
  changes,
});
test("D1 revision race, atomic recurrence replay, archive ack and tombstone", async () => {
  const { DB } = database(),
    a = edit();
  await mutate(DB, a, now);
  const b = rotate(a, { status: "completed", recurrence: "daily", date });
  b.at = now + 10000;
  const result = await Promise.allSettled([
    mutate(DB, b, now + 172800000),
    mutate(DB, rotate(a, { title: "Other" }), now + 172800000),
  ]);
  assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
  const t = await mutate(DB, b, now + 172800000);
  assert.equal(t.completed, b.at);
  const { tasks } = await snapshot(DB);
  assert.equal(tasks.length, 2);
  assert.equal(tasks.find((x) => x.id !== a.id)?.date, "2026-06-02");
  await assert.rejects(acknowledge(DB, a.id, 1));
  await acknowledge(DB, a.id, 2);
  await acknowledge(DB, a.id, 2);
  await assert.rejects(mutate(DB, a, now));
  assert.equal((await snapshot(DB)).tasks.length, 1);
});
test("undo restores work, rejects stale archive and keeps one recurrence", async () => {
  const { DB } = database();
  const a = edit();
  a.changes = {
    ...a.changes,
    progress: 40,
    recurrence: "daily",
    date,
    subtasks: [{ title: "Read", done: true }],
  };
  await mutate(DB, a, now);
  const log: Edit = { ...rotate(a, {}), action: "manual", minutes: 10 };
  await mutate(DB, log, now);
  const finish = rotate(log, { status: "completed" });
  await mutate(DB, finish, now);
  const undo: Edit = { ...rotate(finish, {}), action: "reopen" };
  await assert.rejects(
    mutate(DB, { ...undo, changes: { title: "Overwrite" } }, now),
  );
  await assert.rejects(
    route(
      { DB } as Env,
      "/task",
      undo,
      "sync",
      new Request("https://api.invalid/task", { method: "POST" }),
    ),
  );
  const reopened = await mutate(DB, undo, now);
  assert.equal(reopened.status, "pending");
  assert.equal(reopened.completed, null);
  assert.equal(reopened.progress, 40);
  assert.equal(reopened.actual, 10);
  assert.equal(reopened.subtasks[0].done, true);
  assert.equal(reopened.recurrence, "none");
  assert.deepEqual(await mutate(DB, undo, now), reopened);
  await assert.rejects(acknowledge(DB, a.id, 3));
  await assert.rejects(
    mutate(DB, { ...rotate(undo, {}), action: "reopen" }, now),
  );
  await mutate(DB, rotate(undo, { status: "completed" }), now);
  assert.equal((await snapshot(DB)).tasks.length, 2);
  await acknowledge(DB, a.id, 5);
  await assert.rejects(mutate(DB, undo, now), /Already archived/);
});
test("parallel sessions and cyclic dependencies refused", async () => {
  const { DB } = database(),
    a = edit(),
    b = edit();
  await mutate(DB, { ...a, action: "start" }, now);
  await assert.rejects(mutate(DB, { ...b, action: "start" }, now));
  await mutate(
    DB,
    { ...b, changes: { ...b.changes, dependencies: [a.id] } },
    now,
  );
  await assert.rejects(mutate(DB, rotate(a, { dependencies: [b.id] }), now));
});
test("new work cannot be backdated, tighter deadline wins", () => {
  const a = {
    ...blank("A"),
    created: now,
    priority: "low" as const,
    due: date + "T10:55",
  };
  const b = {
    ...blank("B"),
    created: now,
    priority: "high" as const,
    due: date + "T12:00",
  };
  const { slots } = plan([a, b], defaults(), date);
  assert.equal(slots[0].start, 600);
  assert.equal(slots[0].task.id, a.id);
});
test("production denies missing config, bad origin, anonymous and unauthorized scopes", async () => {
  const { DB } = database();
  const API_ORIGIN = "https://api.invalid",
    origin = "https://site.invalid";
  const e = {
    DB,
    API_ORIGIN,
    SITE_URL: origin + "/app/",
    OWNER_SUB: "123",
    GOOGLE_ID: "client",
    GOOGLE_SECRET: "fixture",
    LIMIT: { limit: async () => ({ success: true }) },
    INITIAL_PROFILE: JSON.stringify(defaults()),
    VAPID_PUBLIC: "",
    VAPID_PRIVATE: "",
    VAPID_SUBJECT: "",
    SYNC_HASH: await hash("fixture"),
  } as Env;
  const r = (o?: string, key?: string) =>
    new Request(API_ORIGIN + "/state", {
      headers: {
        ...(o ? { origin: o } : {}),
        ...(key ? { Authorization: "Bearer " + key } : {}),
      },
    });
  assert.equal((await worker.fetch(r(), {} as Env)).status, 503);
  assert.equal((await worker.fetch(r("https://other.invalid"), e)).status, 403);
  assert.equal((await worker.fetch(r(origin), e)).status, 401);
  assert.equal((await worker.fetch(r(origin, "fixture"), e)).status, 401);
  assert.equal((await worker.fetch(r(undefined, "fixture"), e)).status, 200);
  await assert.rejects(route(e, "/settings", {}, "sync", r()));
  await assert.rejects(route(e, "/ack", {}, "owner", r()));
  const login = await worker.fetch(
    new Request(API_ORIGIN + "/login?challenge=" + (await hash("test"))),
    e,
  );
  assert.equal(login.status, 303);
  assert.match(
    login.headers.get("location")!,
    /^https:\/\/accounts.google.com\//,
  );
  assert.match(login.headers.get("set-cookie")!, /HttpOnly/);
});
test("quiet hours defer without changing deadlines, repeated cron inserts once", async () => {
  const s = defaults(),
    night = now + 13 * 3600000,
    morning = now + 20 * 3600000;
  assert.equal(allowed(night, s), morning);
  const e = { DB: database().DB } as Env,
    a = edit();
  const t = await mutate(
    e.DB,
    { ...a, changes: { ...a.changes, due: date + "T23:00" } },
    now,
  );
  assert.equal(
    reminders([t], s, morning).filter((x) => x.kind === "overdue").length,
    1,
  );
  await cron(e, night);
  await cron(e, morning);
  await cron(e, morning);
  assert.equal(
    await e.DB.prepare(
      "SELECT count(*) n FROM events WHERE kind='overdue'",
    ).first("n"),
    1,
  );
  await mutate(e.DB, rotate(a, { status: "completed" }), morning);
  assert.equal(
    await e.DB.prepare("SELECT count(*) n FROM events WHERE task=?")
      .bind(a.id)
      .first("n"),
    0,
  );
});
test("real Web Crypto payload, retry and expired device removal with fake transport", async () => {
  const key = createECDH("prime256v1");
  const e = {
    DB: database().DB,
    VAPID_PUBLIC: key.generateKeys().toString("base64url"),
    VAPID_PRIVATE: key.getPrivateKey().toString("base64url"),
    VAPID_SUBJECT: "mailto:example@example.invalid",
  } as Env;
  const sub = {
    endpoint: "https://fcm.googleapis.com/fake",
    expirationTime: null,
    keys: {
      p256dh: key.generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  };
  await assert.rejects(
    notifications(e, "/subscribe", {
      ...sub,
      endpoint: "https://example.invalid/",
    }),
  );
  await notifications(e, "/subscribe", sub);
  await e.DB.prepare(
    "INSERT INTO events(id,kind,due,expires) VALUES('a','test',?,?)",
  )
    .bind(now, now + 86400000)
    .run();
  let calls = 0;
  const send = async (_: unknown, init?: RequestInit) => {
    calls++;
    assert.equal(init?.redirect, "manual");
    assert.ok(
      new Headers(init?.headers).get("authorization")?.startsWith("vapid "),
    );
    return new Response("", { status: calls === 1 ? 503 : 410 });
  };
  await dispatch(e, now, defaults(), send);
  await dispatch(e, now, defaults(), send);
  assert.equal(calls, 1);
  await dispatch(e, now + 300000, defaults(), send);
  assert.equal(calls, 2);
  assert.equal(
    await e.DB.prepare("SELECT count(*) n FROM devices").first("n"),
    0,
  );
});
