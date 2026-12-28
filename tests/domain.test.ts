import test from "node:test";
import assert from "node:assert/strict";
import { applyEdit, blank, elapsed, overlaps, remaining } from "../core/model";
import {
  deadline,
  midnight,
  overdue,
  plan,
  planningDay,
  successor,
  windows,
} from "../core/plan";
import { defaults } from "../worker/defaults";
import { preferences, taskSchema } from "../worker/schema";
const d = "2026-03-03",
  now = midnight(d),
  s = { ...defaults(), wake: 240, start: 270, recovery: 1080 };
const t = { ...blank(s.first), title: "A", estimate: 90, created: now };
test("IST boundary, midnight and deadlines", () => {
  assert.equal(planningDay(now + 239 * 60000, s), "2026-03-02");
  assert.equal(planningDay(now + 240 * 60000, s), d);
  assert.equal(deadline(d), now + 86400000 - 1);
  assert.equal(deadline(d + "T12:00"), now + 43200000);
  assert.ok(overdue({ ...t, due: d }, now + 86400000));
  assert.ok(!taskSchema.safeParse({ ...t, due: "2026-02-30" }).success);
  assert.ok(preferences.safeParse(s).success);
});
test("college travel, free period, exceptions, lock, meal and recovery", () => {
  const config = structuredClone(s);
  config.week[2] = { start: 540, end: 990, free: [[600, 650]] };
  assert.deepEqual(windows(config, d), [
    [270, 480],
    [600, 650],
    [990, 1080],
  ]);
  const locked = { ...t, locked: true, block: "05:00", date: d };
  const list = [locked, { ...t, id: crypto.randomUUID(), estimate: 600 }];
  const p = plan(list, config, d);
  assert.deepEqual(p, plan(list, config, d));
  assert.ok(p.slots.some((x) => x.start === 300));
  p.slots.forEach((x, i) => {
    assert.ok(windows(config, d).some(([a, b]) => x.start >= a && x.end <= b));
    if (i) assert.ok(x.start >= p.slots[i - 1].end + s.rest);
  });
  config.exceptions[d] = null;
  assert.deepEqual(windows(config, d), windows(s, d));
});
test("diverse selection, carry forward, exclusions and workload", () => {
  const next = { ...t, id: crypto.randomUUID(), group: "B", estimate: 35 };
  const list = [
    t,
    next,
    { ...next, id: crypto.randomUUID(), blocked: true },
    { ...next, id: crypto.randomUUID(), dependencies: [t.id] },
  ];
  assert.deepEqual(
    plan(list, s, d)
      .slots.slice(0, 2)
      .map((x) => x.task.id),
    [t.id, next.id],
  );
  const late = { ...next, date: "2026-02-28", due: "2026-03-01", progress: 50 };
  const result = plan([late, t], s, d);
  assert.equal(result.slots[0].task.due, late.due);
  assert.equal(remaining(late), 18);
  assert.ok(result.warnings.length);
  assert.deepEqual(plan([{ ...t, status: "cancelled" }], s, d).slots, []);
});
test("timer resumes from timestamps, overlaps and recurrence", () => {
  const edit = { id: t.id, rev: 0, changes: {}, mutation: crypto.randomUUID() };
  const a = applyEdit(t, { ...edit, action: "start" }, now);
  assert.equal(elapsed(JSON.parse(JSON.stringify(a)), now + 71000), 71000);
  assert.ok(overlaps([a, a]));
  const b = applyEdit(a, { ...edit, action: "pause" }, now + 60000);
  assert.equal(b.actual, 1);
  const c = applyEdit(
    b,
    {
      ...edit,
      changes: {
        status: "completed",
        recurrence: "weekly",
        date: d,
        due: d + "T13:00",
      },
    },
    now + 36000000,
  );
  assert.equal(successor(c, s)?.due, "2026-03-10T13:00");
  assert.throws(() => applyEdit(c, edit, now));
});
