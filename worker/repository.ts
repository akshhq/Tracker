import type { D1Database } from "@cloudflare/workers-types";
import {
  blank,
  done,
  running,
  applyEdit,
  overlaps,
  type Task,
  type Settings,
  type Edit,
} from "../core/model";
import { contribution, topicGoalSchema } from "../core/topicGoals";
import { successor } from "../core/plan";
import { defaults } from "./defaults";
import { Problem } from "./auth";
import { taskSchema } from "./schema";
export async function snapshot(db: D1Database, includeGoals = false) {
  // One consistent read prevents counting a block both before and after its acknowledgement.
  const [meta, config, list, goals] = await db.batch([
    db.prepare("SELECT * FROM system WHERE id=1"),
    db.prepare("SELECT body FROM settings"),
    db.prepare("SELECT body FROM tasks ORDER BY id"),
    ...(includeGoals
      ? [
          db.prepare(
            "SELECT id,name,label,rev,topics,checked,standalone FROM topic_goals ORDER BY name",
          ),
        ]
      : []),
  ]);
  const { version, synced } = meta.results[0] as {
    version: number;
    synced: number;
  };
  const settings: Settings = config.results.length
    ? JSON.parse(String((config.results[0] as { body: string }).body))
    : defaults();
  const tasks: Task[] = list.results.map((row) =>
    JSON.parse(String((row as { body: string }).body)),
  );
  const topicGoals = (goals?.results ?? []).map((g) =>
    topicGoalSchema.parse(g),
  );
  return { version, synced, settings, tasks, topicGoals };
}
type Statement = ReturnType<D1Database["prepare"]>;
// A stale writer trips the primary key constraint and rolls back the entire D1 batch.
async function atomic(db: D1Database, version: number, queries: Statement[]) {
  try {
    await db.batch([
      db
        .prepare(
          "INSERT INTO system(id) SELECT 1 WHERE (SELECT version FROM system WHERE id=1)<>?",
        )
        .bind(version),
      ...queries,
      db.prepare("UPDATE system SET version=version+1 WHERE id=1"),
    ]);
  } catch (err) {
    if (!/constraint|archived/i.test(String(err))) throw err;
    throw new Problem(
      "Concurrent change or archived ID. Reload and compare revisions.",
      409,
    );
  }
}
export function saveTask(db: D1Database, t: Task) {
  return db
    .prepare(
      "INSERT INTO tasks(id,rev,body,mutation,active,running) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev, body=excluded.body,mutation=excluded.mutation,active=excluded.active,running=excluded.running",
    )
    .bind(
      t.id,
      t.rev,
      JSON.stringify(t),
      t.mutation,
      Number(!done(t)),
      Number(running(t)),
    );
}
export async function mutate(db: D1Database, e: Edit, now = Date.now()) {
  const { tasks, settings, version } = await snapshot(db);
  const old = tasks.find((t) => t.id === e.id);
  if (old && old.mutation === e.mutation) return old;
  if (e.action === "reopen" && !old)
    throw new Problem(
      "Already archived. Restore a copy from Local history.",
      410,
    );
  if ((old?.rev ?? 0) !== e.rev || (old && done(old) && e.action !== "reopen"))
    throw new Problem(
      "Revision conflict. Compare your edit with the current task.",
      409,
    );
  if ((e.at ?? now) > now + 60000)
    throw new Problem("Check the device clock or manual end time.");
  if (
    old &&
    e.at &&
    e.changes.status === "completed" &&
    e.at < old.created - 60000
  )
    throw new Problem("Completion predates creation.");
  const prev = old ?? { ...blank(settings.groups[0]), id: e.id };
  let updated: Task;
  try {
    updated = applyEdit(prev, e, now);
  } catch {
    throw new Problem("Invalid timer or progress transition.", 409);
  }
  const t = taskSchema.parse(updated);
  if (e.action === "reopen") {
    // A prerequisite may have been archived while this task was complete.
    const gone = t.dependencies.filter((id) => !tasks.some((x) => x.id === id));
    if (gone.length) {
      const rows = await db
        .prepare(
          "SELECT id FROM tombstones WHERE completed=1 AND id IN (SELECT value FROM json_each(?))",
        )
        .bind(JSON.stringify(gone))
        .all<{ id: string }>();
      const resolved = new Set(rows.results.map((x) => x.id));
      if (gone.some((id) => !resolved.has(id))) t.blocked = true;
      t.dependencies = t.dependencies.filter((id) => !gone.includes(id));
    }
  }
  if (
    !settings.groups.includes(t.group) ||
    (t.project && !settings.projects.includes(t.project))
  )
    throw new Problem("Unknown project or group.");
  if (t.locked && (!t.date || !t.block))
    throw new Problem("Lock requires a date and start time.");
  const graph = new Map(tasks.map((x) => [x.id, x]));
  const visited = new Set<string>();
  function check(id: string, path: Set<string>) {
    const a = graph.get(id);
    if (id === t.id || path.has(id) || !a)
      throw new Problem("Missing or circular dependency.");
    if (done(a) || visited.has(id)) return;
    for (const key of a.dependencies) check(key, new Set([...path, id]));
    visited.add(id);
  }
  for (const id of t.dependencies) check(id, new Set());
  if (
    e.action === "start" &&
    (t.blocked ||
      t.dependencies.some((id) => graph.get(id)?.status !== "completed"))
  )
    throw new Problem("Resolve dependencies first.");
  if (overlaps([...tasks.filter((x) => x.id !== e.id), t]))
    throw new Problem(
      "Time conflict. Stop the other timer or revise the entry.",
      409,
    );
  const next = successor(t, settings);
  await atomic(db, version, [
    saveTask(db, t),
    ...(next ? [saveTask(db, taskSchema.parse(next))] : []),
  ]);
  return t;
}
export async function configure(db: D1Database, s: Settings) {
  const { tasks, settings, version } = await snapshot(db);
  if (s.rev !== settings.rev)
    throw new Problem("Settings changed. Reload and reapply.", 409);
  if (
    tasks.some(
      (t) =>
        !s.groups.includes(t.group) ||
        (t.project && !s.projects.includes(t.project)),
    )
  )
    throw new Problem("Reassign or archive tasks first.");
  const next = { ...s, rev: s.rev + 1 };
  await atomic(db, version, [
    db
      .prepare("INSERT OR REPLACE INTO settings VALUES(1,?,?)")
      .bind(next.rev, JSON.stringify(next)),
  ]);
  return next;
}
export async function acknowledge(db: D1Database, id: string, rev: number) {
  const { tasks, version } = await snapshot(db);
  const t = tasks.find((a) => a.id === id);
  if (
    !t &&
    (await db
      .prepare("SELECT 1 FROM tombstones WHERE id=? AND rev=?")
      .bind(id, rev)
      .first())
  )
    return;
  if (!t || !done(t) || t.rev !== rev)
    throw new Problem("Archive revision mismatch.", 409);
  const edits = tasks
    .filter((x) => !done(x) && x.dependencies.includes(id))
    .map((x) =>
      saveTask(db, {
        ...x,
        rev: x.rev + 1,
        mutation: crypto.randomUUID(),
        dependencies: x.dependencies.filter((key) => key !== id),
        blocked: x.blocked || t.status === "cancelled",
        updated: Date.now(),
      }),
    );
  if (t.status === "completed" && t.labels.length) {
    const { topics, checked, standalone } = contribution(t);
    // The global revision guard and tombstone make the transfer atomic and retry-safe.
    edits.push(
      db
        .prepare(
          "UPDATE topic_goals SET topics=topics+?,checked=checked+?,standalone=standalone+?,rev=rev+1 WHERE label IN (SELECT value FROM json_each(?))",
        )
        .bind(topics, checked, standalone, JSON.stringify(t.labels)),
    );
  }
  await atomic(db, version, [
    ...edits,
    db.prepare("DELETE FROM tasks WHERE id=? AND rev=?").bind(id, rev),
    db
      .prepare("INSERT INTO tombstones VALUES(?,?,?,?)")
      .bind(
        id,
        rev,
        Number(t.status === "completed"),
        Date.now() + 90 * 86400000,
      ),
  ]);
}
