import { z } from "zod";
export const date = z.iso.date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const text = z.string().trim().min(1).max(100);
const minute = z.int().min(0).max(1439);
const stamp = z.int().nonnegative().max(8640000000000000);
const fields = {
  title: z.string().trim().min(1).max(250),
  group: text,
  project: z.string().max(100),
  description: z.string().max(8000),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  due: z
    .union([
      date,
      z
        .string()
        .refine(
          (v) =>
            date.safeParse(v.slice(0, 10)).success &&
            v[10] === "T" &&
            clock.safeParse(v.slice(11)).success,
        ),
    ])
    .nullable(),
  estimate: z.int().positive().max(100000),
  status: z.enum([
    "pending",
    "in-progress",
    "paused",
    "completed",
    "cancelled",
  ]),
  progress: z.int().min(0).max(100),
  date: date.nullable(),
  block: clock.nullable(),
  locked: z.boolean(),
  rank: z.int().min(-1000000).max(1000000),
  recurrence: z.enum(["none", "daily", "weekly"]),
  labels: z.array(text).max(40),
  subtasks: z
    .array(z.strictObject({ title: text, done: z.boolean() }))
    .max(100),
  dependencies: z.array(z.uuid()).max(50),
  blocked: z.boolean(),
};
export const taskSchema = z.strictObject({
  ...fields,
  id: z.uuid(),
  created: stamp,
  updated: stamp,
  completed: stamp.nullable(),
  previousProgress: z.int().min(0).max(99).optional(),
  rev: z.int().nonnegative(),
  mutation: z.uuid().nullable(),
  actual: z.number().nonnegative(),
  sessions: z
    .array(
      z.strictObject({
        id: z.uuid(),
        start: stamp,
        end: stamp.nullable(),
        manual: z.boolean(),
      }),
    )
    .max(2000),
});
export const edit = z.strictObject({
  id: z.uuid(),
  rev: z.int().nonnegative(),
  mutation: z.uuid(),
  changes: z.strictObject(fields).partial(),
  action: z.enum(["start", "pause", "stop", "manual", "reopen"]).optional(),
  minutes: z.int().min(1).max(1440).optional(),
  at: stamp.optional(),
});
const interval = z
  .tuple([minute, z.int().positive().max(1440)])
  .refine(([a, b]) => a < b);
const college = z
  .strictObject({ start: minute, end: minute, free: z.array(interval).max(10) })
  .refine(
    (c) =>
      c.start < c.end && c.free.every(([a, b]) => a >= c.start && b <= c.end),
  )
  .nullable();
const unique = z
  .array(text)
  .max(100)
  .refine((a) => a.length === new Set(a).size);
export const preferences = z
  .strictObject({
    rev: z.int().nonnegative(),
    groups: unique.refine((a) => a.length > 0),
    projects: unique,
    first: z.string().max(100),
    parallel: z.string().max(100),
    wake: minute,
    start: minute,
    recovery: minute,
    sleep: minute,
    recoveryDays: z.array(z.int().min(0).max(6)).max(7),
    meals: z.array(interval).max(8),
    travel: minute,
    week: z.partialRecord(z.enum(["0", "1", "2", "3", "4", "5", "6"]), college),
    exceptions: z.record(date, college),
    chunk: z.int().min(15).max(180),
    rest: z.int().min(5).max(60),
    alerts: z.strictObject({
      morning: z.boolean(),
      focus: z.boolean(),
      checkin: z.boolean(),
      deadline: z.boolean(),
      overdue: z.boolean(),
      review: z.boolean(),
    }),
    lead: z.int().min(0).max(1440),
    checkAfter: z.int().min(5).max(240),
    focusLead: z.int().min(0).max(60),
    snooze: z.int().min(5).max(240),
    reset: z.tuple([date, minute]).nullable(),
  })
  .refine(
    (s) => s.wake <= s.start && s.start < s.recovery && s.recovery < s.sleep,
  );
