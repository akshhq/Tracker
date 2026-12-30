import test from "node:test";
import assert from "node:assert/strict";
import { database } from "../scripts/sqlite";
import { blank } from "../core/model";
import { goalProgress } from "../core/topicGoals";
import { snapshot, mutate, acknowledge } from "../worker/repository";

const source = {
  id: crypto.randomUUID(),
  name: "Study plan",
  label: "Workshop",
  topics: 0,
  checked: 0,
  standalone: 0,
  rev: 0,
};
test("each checkbox counts once, singles count on completion and unrelated work stays out", () => {
  const task = { ...blank("Study"), labels: ["Workshop"], progress: 99 };
  const block = {
    ...task,
    subtasks: [
      { title: "Read", done: true },
      { title: "Apply", done: false },
    ],
  };
  const result = goalProgress(source, [
    block,
    { ...block, labels: ["Other"] },
    { ...block, status: "cancelled" },
    { ...task, status: "completed" },
    task,
  ]);
  assert.equal(result.complete, 2);
  assert.equal(result.total, 4);
  assert.equal(result.percent, 50);
  assert.equal(goalProgress(source, []).percent, 0);
  assert.equal(
    goalProgress(source, [{ ...block, status: "completed" }]).percent,
    50,
  );
  assert.equal(
    goalProgress(source, [{ ...task, status: "completed" }]).percent,
    100,
  );
});

test("failed archive rolls back counters, reopen keeps topics and ack retries transfer credit once", async () => {
  const { DB, sql } = database();
  sql
    .prepare("INSERT INTO topic_goals(id,name,label) VALUES(?,?,?)")
    .run(source.id, source.name, source.label);
  const id = crypto.randomUUID();
  const edit = (rev: number) => ({
    id,
    rev,
    mutation: crypto.randomUUID(),
    changes: {},
  });
  const progress = async () => {
    const { tasks, topicGoals } = await snapshot(DB, true);
    return goalProgress(topicGoals[0], tasks);
  };
  await mutate(DB, {
    ...edit(0),
    changes: {
      title: "Sample",
      labels: ["Workshop", "Workshop"],
      subtasks: [
        { title: "Read", done: true },
        { title: "Apply", done: false },
      ],
    },
  });
  await mutate(DB, { ...edit(1), changes: { status: "completed" } });
  await mutate(DB, { ...edit(2), action: "reopen" });
  await assert.rejects(acknowledge(DB, id, 2));
  assert.equal((await progress()).complete, 1);
  await mutate(DB, { ...edit(3), changes: { status: "completed" } });
  sql.exec(
    "CREATE TRIGGER fail_ack BEFORE INSERT ON tombstones BEGIN SELECT RAISE(ABORT,'partial failure'); END;",
  );
  await assert.rejects(acknowledge(DB, id, 4));
  assert.equal((await progress()).goal.rev, 0);
  assert.equal((await progress()).linked.length, 1);
  sql.exec("DROP TRIGGER fail_ack;");
  await acknowledge(DB, id, 4);
  await acknowledge(DB, id, 4);
  const result = await progress();
  assert.equal(result.goal.rev, 1);
  assert.equal(result.linked.length, 0);
  assert.equal(result.checked, 1);
  assert.equal(result.topics, 2);
  assert.equal(result.percent, 50);
  assert.ok(!JSON.stringify(result.goal).includes("Read"));
});
