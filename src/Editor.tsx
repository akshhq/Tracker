import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, Plus, Trash2 } from "lucide-react";
import { done, type Task, type State } from "../core/model";
import { change } from "./store";
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    ref.current
      ?.querySelector<HTMLInputElement>("input:not(:disabled)")
      ?.focus();
  }, []);
  return (
    <dialog aria-label={title} ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Editor({
  task,
  state,
  close,
}: {
  task: Task;
  state: State;
  close: () => void;
}) {
  const [t, set] = useState(task),
    [label, setLabel] = useState(t.labels.join(", "));
  const put = (diff: Partial<Task>) => set({ ...t, ...diff });
  const options = (list: string[]) =>
    [...new Set(list)].map((v) => (
      <option key={v} value={v}>
        {v || "None"}
      </option>
    ));
  const save = (finish = false) => {
    if (
      (finish || t.status === "completed") &&
      t.subtasks.some((item) => !item.done) &&
      !confirm("Complete and archive this task with unchecked items?")
    )
      return;
    const {
      title,
      description,
      project,
      group,
      due,
      estimate,
      priority,
      progress,
      recurrence,
      date,
      block,
      locked,
      subtasks,
      blocked,
      dependencies,
      status,
    } = t;
    change(task, {
      title: title.trim(),
      description,
      project,
      group,
      due,
      estimate,
      priority,
      progress,
      recurrence,
      date,
      block,
      locked,
      subtasks,
      blocked,
      dependencies,
      status: finish ? "completed" : status,
      labels: label
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    });
    close();
  };
  return (
    <Modal close={close} title={task.rev ? "Edit task" : "New task"}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (t.title.trim()) save();
        }}
      >
        <label className="wide">
          Title
          <input
            autoFocus
            required
            pattern=".*\S.*"
            maxLength={250}
            placeholder="What needs doing?"
            value={t.title}
            onChange={(e) => put({ title: e.target.value })}
          />
        </label>
        <label>
          Group
          <select
            value={t.group}
            onChange={(e) => put({ group: e.target.value })}
          >
            {options([...state.settings.groups, t.group])}
          </select>
        </label>
        <label>
          Project
          <select
            value={t.project}
            onChange={(e) => put({ project: e.target.value })}
          >
            {options(["", ...state.settings.projects, t.project])}
          </select>
        </label>
        <label>
          Priority
          <select
            value={t.priority}
            onChange={(e) =>
              put({ priority: e.target.value as Task["priority"] })
            }
          >
            {options(["low", "medium", "high", "urgent"])}
          </select>
        </label>
        <label>
          Estimate in minutes
          <input
            type="number"
            min={1}
            max={100000}
            required
            value={t.estimate || ""}
            onChange={(e) => put({ estimate: +e.target.value })}
          />
        </label>
        <label>
          Deadline
          <input
            type="date"
            value={t.due?.slice(0, 10) ?? ""}
            onChange={(e) =>
              put({
                due: e.target.value
                  ? e.target.value + (t.due?.slice(10) ?? "")
                  : null,
              })
            }
          />
        </label>
        <label>
          Due time · IST
          <input
            type="time"
            disabled={!t.due}
            value={t.due?.slice(11) ?? ""}
            onChange={(e) =>
              put({
                due:
                  t.due!.slice(0, 10) +
                  (e.target.value ? "T" + e.target.value : ""),
              })
            }
          />
        </label>
        <label>
          Status
          <select
            value={t.status}
            onChange={(e) => put({ status: e.target.value as Task["status"] })}
          >
            {options([
              "pending",
              "in-progress",
              "paused",
              "completed",
              "cancelled",
            ])}
          </select>
        </label>
        <label>
          Progress % · {t.actual}m logged
          <input
            type="number"
            min={0}
            max={t.status === "completed" ? 100 : 99}
            value={t.progress}
            onChange={(e) => put({ progress: +e.target.value })}
          />
        </label>
        <label>
          Schedule date
          <input
            type="date"
            required={t.locked}
            value={t.date ?? ""}
            onChange={(e) => put({ date: e.target.value || null })}
          />
        </label>
        <label>
          Block start
          <input
            type="time"
            required={t.locked}
            value={t.block ?? ""}
            onChange={(e) => put({ block: e.target.value || null })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={t.locked}
            onChange={(e) => put({ locked: e.target.checked })}
          />{" "}
          Lock block
        </label>
        <label>
          Repeat
          <select
            value={t.recurrence}
            onChange={(e) =>
              put({ recurrence: e.target.value as Task["recurrence"] })
            }
          >
            {options(["none", "daily", "weekly"])}
          </select>
        </label>
        <details
          className="wide"
          open={
            !!(
              t.description ||
              t.subtasks.length ||
              t.dependencies.length ||
              t.blocked
            )
          }
        >
          <summary>Notes, labels, subtasks & dependencies</summary>
          <label>
            Notes
            <textarea
              maxLength={8000}
              value={t.description}
              onChange={(e) => put({ description: e.target.value })}
            />
          </label>
          <label>
            Labels separated by commas
            <input value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          {t.subtasks.map((x, i) => (
            <div className="row" key={i}>
              <input
                aria-label={"Finished " + x.title}
                type="checkbox"
                checked={x.done}
                onChange={() =>
                  put({
                    subtasks: t.subtasks.map((a) =>
                      a === x ? { ...x, done: !x.done } : a,
                    ),
                  })
                }
              />
              <input
                required
                maxLength={100}
                aria-label="Subtask title"
                value={x.title}
                onChange={(e) =>
                  put({
                    subtasks: t.subtasks.map((a) =>
                      a === x ? { ...x, title: e.target.value } : a,
                    ),
                  })
                }
              />
              <button
                type="button"
                aria-label="Remove subtask"
                onClick={() =>
                  put({ subtasks: t.subtasks.filter((a) => a !== x) })
                }
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              put({ subtasks: [...t.subtasks, { done: false, title: "" }] })
            }
          >
            <Plus /> Add subtask
          </button>
          <label className="check">
            <input
              type="checkbox"
              checked={t.blocked}
              onChange={(e) => put({ blocked: e.target.checked })}
            />{" "}
            Blocked
          </label>
          <p>Wait for</p>
          {state.tasks
            .filter((a) => a.id !== t.id && !done(a))
            .map((a) => (
              <label className="check" key={a.id}>
                <input
                  type="checkbox"
                  checked={t.dependencies.includes(a.id)}
                  onChange={(e) =>
                    put({
                      dependencies: e.target.checked
                        ? [...t.dependencies, a.id]
                        : t.dependencies.filter((x) => x !== a.id),
                    })
                  }
                />
                {a.title}
              </label>
            ))}
        </details>
        <footer className="wide row">
          {task.rev > 0 && (
            <button
              type="button"
              onClick={() => put({ estimate: Math.ceil(t.estimate + 15) })}
            >
              +15 min
            </button>
          )}
          <button className="primary">
            {task.rev ? "Save changes" : "Add task"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
