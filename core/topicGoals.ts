import type { Task } from "./model";
import { z } from "zod";

const count = z.int().nonnegative();
export const topicGoalSchema = z
  .strictObject({
    id: z.uuid(),
    name: z.string().trim().min(1).max(100),
    label: z.string().trim().min(1).max(100),
    rev: count,
    topics: count,
    checked: count,
    standalone: count,
  })
  .refine((g) => g.checked <= g.topics);
export type TopicGoal = z.infer<typeof topicGoalSchema>;

// A block is a container. Manual task progress and scheduled time never add credit.
export function contribution(task: Task) {
  const topics = task.subtasks.length;
  return {
    topics,
    checked: task.subtasks.filter((t) => t.done).length,
    standalone: Number(!topics && task.status === "completed"),
  };
}

export function goalProgress(goal: TopicGoal, tasks: Task[]) {
  let { topics, checked, standalone } = goal;
  let singles = standalone;
  const linked = tasks.filter(
    (t) => t.status !== "cancelled" && t.labels.includes(goal.label),
  );
  for (const t of linked) {
    const unit = contribution(t);
    topics += unit.topics;
    checked += unit.checked;
    singles += Number(unit.topics === 0);
    standalone += unit.standalone;
  }
  const complete = checked + standalone,
    total = topics + singles;
  const percent = total
    ? Math.min(
        complete === total ? 100 : 99.9,
        Math.round((complete * 1000) / total) / 10,
      )
    : 0;
  return {
    goal,
    linked,
    topics,
    checked,
    standalone,
    singles,
    total,
    complete,
    percent,
  };
}
