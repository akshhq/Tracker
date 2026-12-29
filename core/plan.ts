import { done, remaining, type Task, type Settings } from "./model";

export const dayMs = 86400000;
const offset = 330 * 60000;
export const dateAt = (ms: number) =>
  new Date(ms + offset).toISOString().slice(0, 10);
export const minuteAt = (ms: number) =>
  Math.floor(((ms + offset) % dayMs) / 60000);
export const midnight = (day: string) => Date.parse(day + "T00:00:00+05:30");
export const shift = (day: string, n: number) =>
  dateAt(midnight(day) + n * dayMs);
export const weekday = (day: string) => new Date(day + "T00:00Z").getUTCDay();
export const planningDay = (ms: number, s: Settings) =>
  dateAt(ms - s.wake * 60000);
export const deadline = (due: string | null) =>
  !due
    ? Infinity
    : due.length === 10
      ? midnight(due) + dayMs - 1
      : Date.parse(due + ":00+05:30");
export const overdue = (t: Task, now: number) =>
  !done(t) && deadline(t.due) < now;
export const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
export const minutes = (v: string) =>
  Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
export const collegeFor = (s: Settings, d: string) =>
  Object.hasOwn(s.exceptions, d)
    ? s.exceptions[d]
    : s.week[String(weekday(d)) as keyof Settings["week"]];
export type Range = [number, number];
export type Slot = { start: number; end: number; task: Task; why: string };
function subtract(slots: Range[], a: number, b: number): Range[] {
  return slots
    .flatMap(([x, y]): Range[] =>
      x >= b || y <= a
        ? [[x, y]]
        : [
            [x, Math.min(y, a)],
            [Math.max(x, b), y],
          ],
    )
    .filter(([x, y]) => y > x);
}
export function windows(s: Settings, d: string) {
  let free: Range[] = [[s.start, s.recovery]];
  const c = collegeFor(s, d);
  if (c) {
    let taken: Range[] = [[c.start - s.travel, c.end]];
    for (const [a, b] of c.free) taken = subtract(taken, a, b);
    for (const [a, b] of taken) free = subtract(free, a, b);
  }
  for (const [a, b] of s.meals) free = subtract(free, a, b);
  return free;
}
export function plan(tasks: Task[], s: Settings, d: string) {
  const start = midnight(d),
    warnings: string[] = [],
    slots: Slot[] = [];
  let free = windows(s, d);
  const floor = s.reset?.[0] === d ? s.reset[1] : 0;
  const finished = new Set(
    tasks.filter((t) => t.status === "completed").map((t) => t.id),
  );
  const eligible = tasks.filter(
    (t) =>
      !done(t) &&
      (!t.date || t.date <= d) &&
      !t.blocked &&
      t.dependencies.every((id) => finished.has(id)),
  );
  const left = new Map(eligible.map((t) => [t.id, remaining(t)]));
  const used = new Map<string, number>();
  function add(t: Task, a: number, n: number, why: string) {
    slots.push({ start: a, end: a + n, task: t, why });
    left.set(t.id, left.get(t.id)! - n);
    used.set(t.group, (used.get(t.group) ?? 0) + 1);
    free = subtract(free, a, a + n + s.rest);
  }
  for (const t of eligible
    .filter((t) => t.date === d && t.block && t.locked)
    .sort(
      (a, b) => a.block!.localeCompare(b.block!) || a.id.localeCompare(b.id),
    )) {
    const a = minutes(t.block!),
      n = Math.min(s.chunk, remaining(t));
    if (
      a >= Math.floor((t.created - start) / 60000) &&
      free.some(([x, y]) => x <= a && a + n <= y)
    ) {
      add(t, a, n, "Locked time");
      free = subtract(free, a - s.rest, a);
    } else {
      warnings.push(t.title + " • Locked time unavailable");
      left.delete(t.id);
    }
  }
  free = subtract(free, 0, floor);
  const scores = { low: 0, medium: 12, high: 24, urgent: 45 };
  function score(t: Task, a: number) {
    const mins = left.get(t.id)!,
      due = (deadline(t.due) - start) / 60000;
    const age = Math.max(
      0,
      Math.floor((start - midnight(t.date ?? dateAt(t.created))) / dayMs),
    );
    const critical = due <= s.recovery + mins;
    const preferred = t.date === d && t.block && minutes(t.block) <= a;
    const first = !slots.some((x) => x.start < a) && t.group === s.first;
    const parallel =
      s.parallel &&
      [t.title, t.project, ...t.labels].some((x) =>
        x.toLowerCase().includes(s.parallel.toLowerCase()),
      );
    const count = used.get(t.group) ?? 0;
    const slack = due - a - mins;
    const urgency = critical
      ? 500 + Math.min(480, Math.max(0, 240 - slack)) * 2
      : Math.max(0, 40 - (due - a) / 90);
    const value =
      urgency +
      scores[t.priority] +
      Math.min(age * 4, 40) +
      (first ? 90 : 0) +
      (parallel ? 15 : 0) +
      (preferred ? 120 : 0) +
      (t.date === d ? 12 : 0) -
      count * 38 +
      Math.min(10, mins / 10) -
      t.rank;
    const why = critical
      ? "Deadline pressure"
      : preferred
        ? "Preferred start"
        : t.rank
          ? "Manual order"
          : first
            ? "First focus group"
            : age
              ? "Carried forward " + age + "d"
              : parallel
                ? "Parallel study"
                : count === 0
                  ? "Group balance"
                  : t.priority + " priority";
    return { value, why, t };
  }
  while (free.length) {
    const [a, b] = free[0];
    const earliest = (t: Task) =>
      Math.max(
        Math.ceil((t.created - start) / 60000),
        t.date === d && t.block ? minutes(t.block) : 0,
      );
    const ready = eligible.filter((t) => earliest(t) <= a);
    const candidates = ready.filter(
      (t) =>
        (left.get(t.id) ?? 0) > 0 && Math.min(15, left.get(t.id)!) <= b - a,
    );
    const best = candidates
      .map((t) => score(t, a))
      .sort((p, q) => q.value - p.value || p.t.id.localeCompare(q.t.id))[0];
    if (!best) {
      const next = eligible
        .filter((t) => earliest(t) > a && (left.get(t.id) ?? 0) > 0)
        .map(earliest);
      free.shift();
      const first = Math.min(...next);
      if (first < b) free.unshift([first, b]);
      continue;
    }
    add(best.t, a, Math.min(s.chunk, b - a, left.get(best.t.id)!), best.why);
  }
  slots.sort((a, b) => a.start - b.start);
  for (const t of tasks.filter(
    (t) => !done(t) && deadline(t.due) < start + dayMs,
  )) {
    const possible = slots
      .filter((x) => x.task.id === t.id)
      .reduce(
        (sum, x) =>
          sum +
          Math.max(
            0,
            Math.min(x.end, (deadline(t.due) - start) / 60000) - x.start,
          ),
        0,
      );
    if (possible < remaining(t))
      warnings.push(t.title + " • Insufficient time before deadline");
  }
  const spill = Array.from(left.values()).reduce((a, b) => a + b, 0);
  if (spill) warnings.push(spill + " min remaining for the next available day");
  return { slots, warnings };
}
export function successor(t: Task, s: Settings) {
  if (t.status !== "completed" || t.recurrence === "none" || !t.completed)
    return null;
  const delta = t.recurrence === "daily" ? 1 : 7;
  const today = planningDay(t.completed, s);
  const base = t.date ?? t.due?.slice(0, 10) ?? today;
  const step =
    delta *
    Math.max(
      1,
      1 + Math.floor((midnight(today) - midnight(base)) / dayMs / delta),
    );
  return {
    ...t,
    id: crypto.randomUUID(),
    date: shift(base, step),
    due: t.due ? shift(t.due.slice(0, 10), step) + t.due.slice(10) : null,
    sessions: [],
    status: "pending" as const,
    actual: 0,
    previousProgress: undefined,
    progress: 0,
    completed: null,
    created: t.completed,
    updated: t.completed,
    rev: 1,
    mutation: crypto.randomUUID(),
    subtasks: t.subtasks.map((x) => ({ ...x, done: false })),
  };
}
