import test from "node:test";
import assert from "node:assert/strict";
import { database } from "../scripts/sqlite";
import { route } from "../worker/index";
import type { Env } from "../worker/auth";
import type { PlannerData } from "../core/ambitious";
import { taskDelta, projectTasks } from "../core/plannerTasks";
import { blank } from "../core/model";
import { defaults } from "../worker/defaults";
const data: PlannerData = {
  v: 1,
  profile: {
    name: "Sample",
    setup: true,
    unit: "ml",
    target: 2000,
    weekStart: 1,
    clock: 24,
    reminders: false,
    sound: false,
    glass: { oz: 8, ml: 250 },
    sizes: { oz: [4, 16, 24], ml: [125, 500, 750] },
    lengths: [25, 50, 90],
    weekView: "week",
    weight: "kg",
    dist: "km",
  },
  water: {},
  goals: [],
  habits: [],
  items: [],
  focus: { sessions: [], active: null },
  journal: { "2027-01-01": { text: "Private sample", mood: 4 } },
  workout: {
    exercises: [],
    plans: [],
    week: {},
    dates: {},
    sessions: [],
    rests: {},
    timer: null,
  },
};
test("private planner rejects companion, invalid imports, stale updates and changed retries", async () => {
  const { DB } = database(),
    env = { DB } as Env;
  const call = (body?: unknown, scope: "sync" | "owner" = "owner") =>
    route(
      env,
      "/planner",
      body,
      scope,
      new Request("https://api.invalid/planner", {
        method: body ? "POST" : "GET",
      }),
    );
  const edit = { rev: 0, mutation: crypto.randomUUID(), data };
  await assert.rejects(call(undefined, "sync"), /Forbidden/);
  await assert.rejects(call(edit, "sync"), /Forbidden/);
  await assert.rejects(
    call({ ...edit, data: { ...data, unknown: true } }),
    /Invalid planner/,
  );
  await assert.rejects(
    call({
      ...edit,
      data: { ...data, journal: { yesterday: { text: "Test", mood: 6 } } },
    }),
    /Invalid planner/,
  );
  assert.deepEqual(await call(), { rev: 0, mutation: null, data: null });
  const [first, second] = await Promise.allSettled([
    call(edit),
    call({ ...edit, mutation: crypto.randomUUID() }),
  ]);
  assert.equal(first.status, "fulfilled");
  assert.equal(second.status, "rejected");
  assert.deepEqual(await call(edit), { rev: 1, mutation: edit.mutation });
  await assert.rejects(
    call({ ...edit, data: { ...data, journal: {} } }),
    /changed/,
  );
  assert.deepEqual(await call(), { ...edit, rev: 1 });
  const sync = await route(
    env,
    "/state",
    undefined,
    "sync",
    new Request("https://api.invalid/state"),
  );
  assert.ok(!JSON.stringify(sync).includes("Private sample"));
});
test("planner task updates keep deadlines, checklist state and explicit undo", () => {
  const t = {
    ...blank("Study"),
    title: "Study",
    date: "2027-02-01",
    due: "2027-01-04",
    subtasks: [{ title: "Step", done: false }],
  };
  const [item] = projectTasks(
    { settings: defaults(), tasks: [t], synced: 0, vapid: "", notices: [] },
    Date.parse("2027-01-26T00:00:00Z"),
  );
  assert.deepEqual(
    taskDelta(t, item, { ...item, date: "2027-02-03", time: 510 }).changes,
    { date: "2027-02-03", block: "08:30", locked: true },
  );
  assert.deepEqual(
    taskDelta(t, item, {
      ...item,
      checks: [{ ...item.checks![0], done: true }],
    }).changes,
    { subtasks: [{ title: "Step", done: true }] },
  );
  assert.equal(
    taskDelta({ ...t, status: "completed" }, { ...item, done: true }, item)
      .action,
    "reopen",
  );
});
