import type { TopicGoal } from "./topicGoals";
import type { z } from "zod";
import type { taskSchema, preferences } from "../worker/schema";

export type Task = z.infer<typeof taskSchema>;
export type Settings = z.infer<typeof preferences>;
export type Session = Task["sessions"][number];
export type Notice = {
  id: string;
  kind: string;
  task: string | null;
  due: number;
  seen: number;
  state: string;
};
export type State = {
  topicGoals?: TopicGoal[]; // Absent in offline snapshots created before migration 0003.
  tasks: Task[];
  settings: Settings;
  notices: Notice[];
  vapid: string;
  synced: number;
};
export type Edit = {
  id: string;
  rev: number;
  mutation: string;
  changes: Partial<Task>;
  action?: "start" | "stop" | "pause" | "manual" | "reopen";
  minutes?: number;
  at?: number;
};
export const done = (t: Task) =>
  t.status === "completed" || t.status === "cancelled";
export const elapsed = (t: Task, now: number) =>
  t.sessions.reduce((s, l) => s + Math.max(0, (l.end ?? now) - l.start), 0);
export const running = (t: Task) => t.sessions.some((l) => l.end === null);
export const remaining = (t: Task) =>
  done(t)
    ? 0
    : Math.max(
        5,
        Math.ceil(
          Math.min(t.estimate * (1 - t.progress / 100), t.estimate - t.actual),
        ),
      );
export function blank(group: string): Task {
  return {
    id: crypto.randomUUID(),
    title: "",
    group,
    project: "",
    description: "",
    priority: "medium",
    due: null,
    estimate: 45,
    actual: 0,
    status: "pending",
    progress: 0,
    date: null,
    block: null,
    locked: false,
    rank: 0,
    created: 0,
    updated: 0,
    completed: null,
    recurrence: "none",
    rev: 0,
    mutation: null,
    labels: [],
    subtasks: [],
    dependencies: [],
    blocked: false,
    sessions: [],
  };
}
export function applyEdit(old: Task, e: Edit, now: number): Task {
  const t = {
    ...old,
    ...e.changes,
    created: old.created || e.at || now,
    updated: now,
    mutation: e.mutation,
    rev: old.rev + 1,
  };
  if (e.action === "reopen") {
    if (
      old.status !== "completed" ||
      Object.keys(e.changes).length ||
      e.minutes !== undefined
    )
      throw Error("Only completed tasks can be reopened.");
    t.status = "pending";
    t.completed = null;
    t.progress = old.previousProgress ?? 0;
    delete t.previousProgress;
    // The next occurrence already owns the recurring series.
    t.recurrence = "none";
    return t;
  }
  if (done(old)) throw Error("This task is awaiting archive.");
  if (e.action === "start") {
    if (running(t) || done(t)) throw Error("Check your active timer.");
    t.status = "in-progress";
    t.sessions = [
      ...t.sessions,
      { id: e.mutation, start: e.at ?? now, end: null, manual: false },
    ];
  }
  if (e.action === "manual") {
    if (!e.minutes) throw Error("Enter minutes.");
    const end = e.at ?? now;
    t.sessions = [
      ...t.sessions,
      { id: e.mutation, start: end - e.minutes * 60000, end, manual: true },
    ];
  }
  if (e.action === "pause" || e.action === "stop") {
    if (!running(t)) throw Error("Timer already stopped.");
    t.status = e.action === "pause" ? "paused" : "pending";
  }
  if (t.status !== "in-progress")
    t.sessions = t.sessions.map((s) =>
      s.end === null ? { ...s, end: e.at ?? now } : s,
    );
  t.actual =
    Math.round(
      t.sessions.reduce(
        (v, s) => (s.end === null ? v : v + s.end - s.start),
        0,
      ) / 600,
    ) / 100;
  if (done(t)) {
    t.completed = e.at ?? now;
    if (t.status === "completed") {
      t.previousProgress = old.progress;
      t.progress = 100;
    }
  } else if (t.progress === 100)
    throw Error("Choose Completed to finish this task.");
  return t;
}
export function overlaps(tasks: Task[]) {
  const intervals = tasks
    .flatMap((t) => t.sessions)
    .sort((a, b) => a.start - b.start);
  return intervals.some(
    (s, i) =>
      s.start < 0 ||
      s.start > (s.end ?? Infinity) ||
      (i > 0 && (intervals[i - 1].end ?? Infinity) > s.start),
  );
}
