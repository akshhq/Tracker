import { z } from "zod";
export const plannerLimit = 1800000;
const str = (n: number) => z.string().max(n);
const key = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,100}$/)
  .refine((v) => !Object.hasOwn(Object.prototype, v) && v !== "prototype");
const date = z.iso.date(),
  stamp = z.int().nonnegative().max(1e14);
const days = z.array(z.int().min(0).max(6)).max(7);
const flags = z.record(date, z.literal(1));
const list = <T extends z.ZodType>(s: T) => z.array(s).max(20000);
const triple = (max: number) =>
  z.array(z.number().positive().max(max)).length(3);
const kg = z.enum(["kg", "lb"]),
  km = z.enum(["km", "mi"]);
const repeat = z.strictObject({
  freq: z.enum(["day", "week", "month", "year"]),
  every: z.int().min(1).max(1000).optional(),
  days: days.optional(),
  dom: z.union([z.literal("last"), z.int().min(1).max(31)]).optional(),
  nth: z.union([z.literal(-1), z.int().min(1).max(4)]).optional(),
  wd: z.int().min(0).max(6).optional(),
  until: date.optional(),
});
const item = z.strictObject({
  id: key,
  title: str(500),
  date: date.nullable(),
  time: z.int().min(0).max(1439).nullable(),
  dur: z.int().positive().max(1440).nullable(),
  done: z.boolean(),
  doneAt: date.nullish(),
  part: z.enum(["morning", "afternoon", "evening"]).optional(),
  repeat: repeat.optional(),
  skip: list(date).optional(),
  doneOn: flags.optional(),
  end: date.optional(),
  cal: z.literal(1).optional(),
  note: str(4000).optional(),
  uid: str(300).optional(),
  checks: z
    .array(
      z.strictObject({
        id: key,
        text: str(300),
        on: flags.optional(),
        done: z.boolean().optional(),
      }),
    )
    .max(200)
    .optional(),
});
const exercises = z
  .array(z.strictObject({ ex: key, sets: z.int().min(1).max(20) }))
  .max(40);
const set = z.strictObject({
  id: key,
  ex: key,
  at: stamp,
  r: z.int().positive().max(1000).optional(),
  w: z.number().positive().max(10000).optional(),
  u: kg.optional(),
  sec: z.int().positive().max(1e6).optional(),
  d: z.number().positive().max(10000).optional(),
  du: km.optional(),
});
const workout = z.strictObject({
  exercises: list(
    z.strictObject({
      id: key,
      name: str(80),
      kind: z.enum(["strength", "body", "hold", "cardio"]),
      main: z.array(key).max(32),
      helpers: z.array(key).max(32),
    }),
  ),
  plans: list(z.strictObject({ id: key, name: str(80), items: exercises })),
  week: z.record(z.string().regex(/^[0-6]$/), key),
  dates: z.record(date, key.nullable()),
  rests: z.record(key, z.int().positive().max(3600)),
  timer: z
    .strictObject({
      end: stamp,
      length: z.number().positive().max(3600),
      ex: key,
    })
    .nullable(),
  sessions: list(
    z.strictObject({
      id: key,
      date,
      plan: key.nullable(),
      name: str(80),
      items: exercises,
      done: z.boolean(),
      at: stamp,
      sets: list(set),
    }),
  ),
});
export const plannerSchema = z
  .strictObject({
    v: z.literal(1),
    profile: z.strictObject({
      name: str(60),
      setup: z.boolean(),
      unit: z.enum(["ml", "oz"]),
      target: z.number().min(100).max(20000),
      weekStart: z.union([z.literal(0), z.literal(1), z.literal(6)]),
      clock: z.union([z.literal(12), z.literal(24)]),
      reminders: z.boolean(),
      sound: z.boolean(),
      glass: z.strictObject({
        oz: z.number().positive().max(500),
        ml: z.number().positive().max(10000),
      }),
      sizes: z.strictObject({ oz: triple(500), ml: triple(10000) }),
      lengths: triple(600),
      weekView: z.enum(["week", "hours", "month"]),
      weight: kg,
      dist: km,
    }),
    items: list(item),
    water: z.record(
      date,
      list(z.strictObject({ id: key, ml: z.number().positive().max(10000) })),
    ),
    habits: list(
      z.strictObject({
        id: key,
        name: str(200),
        days,
        created: date,
        log: flags,
      }),
    ),
    goals: list(
      z.strictObject({
        id: key,
        title: str(300),
        why: str(1000),
        month: z.int().min(1).max(12).nullable(),
        habitId: key.nullable(),
        done: z.boolean(),
        created: date,
        steps: list(
          z.strictObject({
            id: key,
            text: str(300),
            done: z.boolean(),
            doneAt: date.nullable(),
          }),
        ),
        target: z
          .strictObject({
            n: z.number().positive(),
            unit: str(30),
            have: z.number().nonnegative(),
          })
          .nullable(),
        marks: flags,
      }),
    ),
    focus: z.strictObject({
      sessions: list(
        z.strictObject({
          id: key,
          date,
          minutes: z.int().positive(),
          label: str(300),
          at: stamp,
        }),
      ),
      active: z
        .strictObject({
          start: stamp,
          length: z.number().positive().max(36000000),
          pausedAt: stamp.nullable(),
          paused: z.number().nonnegative(),
          itemId: z
            .string()
            .regex(/^(tracker:)?[a-zA-Z0-9_-]{1,100}$/)
            .nullable(),
          label: str(300),
        })
        .nullable(),
    }),
    journal: z.record(
      date,
      z.strictObject({
        text: str(50000),
        mood: z.int().min(1).max(5).nullable(),
      }),
    ),
    workout,
  })
  .refine((data) =>
    [
      data.items,
      data.goals,
      data.habits,
      data.workout.plans,
      data.workout.sessions,
      data.workout.exercises,
      data.focus.sessions,
    ].every((rows) => new Set(rows.map((t) => t.id)).size === rows.length),
  );
export const plannerUpdate = z.strictObject({
  rev: z.int().nonnegative(),
  mutation: z.uuid(),
  data: plannerSchema,
});
export type PlannerData = z.infer<typeof plannerSchema>;
export type PlannerUpdate = z.infer<typeof plannerUpdate>;
export type PlannerSnapshot = {
  rev: number;
  mutation: string | null;
  data: PlannerData | null;
};
export type PlannerItem = z.infer<typeof item>;
