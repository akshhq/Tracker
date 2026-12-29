import type { PlannerItem } from "./ambitious";
import { blank, type State, type Task, done } from "./model";
import { clock, dateAt, minutes, plan, planningDay } from "./plan";

export const isLinked = (id: string) => id.startsWith("tracker:");
export function projectTasks(state: State, now: number) {
  const day = planningDay(now, state.settings);
  const slots = plan(state.tasks, state.settings, day).slots;
  return state.tasks
    .filter((t) => t.status !== "cancelled")
    .map((t): PlannerItem => {
      const slot = slots.find((x) => x.task.id === t.id);
      const completed = t.completed ? dateAt(t.completed) : null;
      return {
        id: "tracker:" + t.id,
        title: t.title,
        date: slot ? day : (t.date ?? completed ?? t.due?.slice(0, 10) ?? null),
        time: slot?.start ?? (t.block ? minutes(t.block) : null),
        dur: t.estimate,
        done: done(t),
        doneAt: completed,
        note: t.description,
        checks: t.subtasks.map((s, i) => ({
          id: "step-" + i,
          text: s.title,
          done: s.done,
        })),
      };
    });
}
function fields(item: PlannerItem) {
  const subtasks = (item.checks ?? []).map((c) => ({
    title: c.text.trim(),
    done: !!c.done,
  }));
  if (
    !item.title.trim() ||
    item.title.trim().length > 250 ||
    subtasks.length > 100 ||
    subtasks.some((s) => !s.title || s.title.length > 100)
  )
    throw Error(
      "Tracker allows a 250-character title and up to 100 steps of 100 characters.",
    );
  if (item.time !== null && !item.date)
    throw Error("Select a day for this time.");
  return {
    title: item.title.trim(),
    description: item.note ?? "",
    date: item.date,
    block: item.time === null ? null : clock(item.time),
    locked: item.time !== null && !!item.date,
    estimate: item.dur ?? 45,
    subtasks,
  };
}
export function draft(item: PlannerItem, group: string) {
  return {
    ...blank(group),
    ...fields(item),
    recurrence:
      item.repeat?.freq === "day"
        ? ("daily" as const)
        : item.repeat?.freq === "week"
          ? ("weekly" as const)
          : ("none" as const),
  };
}
// Only fields actually changed in the planner go to the task API. Generated
// slots are suggestions, and moving a slot must never change the deadline.
export function taskDelta(t: Task, before: PlannerItem, after: PlannerItem) {
  if (after.repeat || after.end)
    throw Error("Set repetition in the Tracker task editor.");
  if (done(t)) {
    if (before.done && !after.done)
      return { changes: {} as Partial<Task>, action: "reopen" as const };
    throw Error("Uncheck this task before editing it.");
  }
  const f = fields(after);
  const changes: Partial<Task> = {};
  if (before.title !== after.title) changes.title = f.title;
  if ((before.note ?? "") !== f.description)
    changes.description = f.description;
  if (before.date !== after.date || before.time !== after.time)
    Object.assign(changes, { date: f.date, block: f.block, locked: f.locked });
  if (after.dur && before.dur !== after.dur) changes.estimate = f.estimate;
  if (JSON.stringify(t.subtasks) !== JSON.stringify(f.subtasks))
    changes.subtasks = f.subtasks;
  if (after.done && !before.done) changes.status = "completed";
  return { changes, action: undefined };
}
