import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Agenda, Screen } from "../ambitious/main";
import { running } from "../core/model";
import type { State, Task } from "../core/model";
import type { PlannerData, PlannerItem } from "../core/ambitious";
import { draft, projectTasks, taskDelta, isLinked } from "../core/plannerTasks";
import { Replica } from "./plannerSync";
import { change, plannerKey, view } from "./store";
import { Modal } from "./Editor";

const routes = {
  today: "Today",
  week: "Calendar",
  goals: "Goals",
  habits: "Habits",
  workout: "Workout",
  focus: "Focus timer",
  journal: "Journal",
  settings: "Settings",
} as const;
type Props = {
  state: State;
  page: string;
  day: string;
  countdown: boolean;
  navigate: (page: (typeof routes)[keyof typeof routes]) => void;
  publish: (agenda: Agenda) => void;
  editTask: (t: Task) => void;
};
function feature(props: Props) {
  if (props.page === "Focus timer" && !props.countdown) return "none";
  return (
    Object.entries(routes).find(([, page]) => page === props.page)?.[0] ??
    "none"
  );
}
function exportVersion(data: PlannerData | null) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ app: "ambitious-planner", v: 1, data })], {
      type: "application/json",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "planner-conflict-" + Date.now() + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function DailyTools(props: Props) {
  const { state, day } = props;
  const latest = useRef(props);
  latest.current = props;
  const mode = feature(props);
  const screen = useRef<Screen | undefined>(undefined),
    replica = useRef<Replica | undefined>(undefined);
  const [status, setStatus] = useState("Connecting…"),
    [conflict, setConflict] = useState(false),
    [review, show] = useState(false);
  const [broken, fail] = useState(false);
  const tasks = () => projectTasks(view().current!.state, Date.now());
  const connected = useRef<Task[]>([]);
  async function load() {
    try {
      const sync = new Replica(
        (message, conflicting) => {
          setStatus(message);
          setConflict(conflicting);
        },
        (data) => screen.current?.receive(data),
        () => {
          const doc = document;
          return (
            !!doc.querySelector("dialog[open]") ||
            !!doc.activeElement?.matches("input,textarea,[contenteditable]")
          );
        },
      );
      replica.current = sync;
      const cached = !!sync.local.data;
      const [{ mount }] = await Promise.all([
        import("../ambitious/main.js"),
        cached ? null : sync.sync(),
      ]);
      if (sync.stopped || !view().current) return;
      connected.current = view().current!.state.tasks;
      // Only quick-add IDs issued by this workspace can be created or undone.
      const issued = new Set<string>();
      screen.current = mount({
        day: latest.current.day,
        initialView: feature(latest.current),
        navigate: (name) => {
          const page = routes[name as keyof typeof routes];
          if (page) latest.current.navigate(page);
        },
        running: () => !!view().current?.state.tasks.some(running),
        publish: latest.current.publish,
        allocate() {
          const id = "tracker:" + crypto.randomUUID();
          issued.add(id);
          return id;
        },
        editTask(id) {
          const task = view().current?.state.tasks.find(
            (t) => "tracker:" + t.id === id,
          );
          if (task) latest.current.editTask(task);
        },
        key: plannerKey,
        initial: sync.local.data,
        isTask: isLinked,
        tasks,
        save: sync.save,
        notify: async (tag?: string) => {
          if (
            !("Notification" in window) ||
            Notification.permission !== "granted"
          )
            return;
          const reg = await navigator.serviceWorker?.getRegistration();
          const options = {
            tag: "planner-" + (tag || "timer"),
            body: "Open Tracker for details.",
            requireInteraction: true,
            data: { planner: true },
          };
          if (reg) await reg.showNotification("Tracker", options);
          else new Notification("Tracker", options);
        },
        edit: (before: PlannerItem[], after: PlannerItem[]) => {
          const added = after
            .filter((item) => !before.some((t) => t.id === item.id))
            .map((item) => {
              if (!issued.has(item.id))
                throw Error("Task changed. Please try again.");
              const task = draft(
                item,
                view().current!.state.settings.groups[0],
              );
              const {
                title,
                description,
                group,
                estimate,
                date,
                block,
                locked,
                subtasks,
              } = task;
              return {
                original: { ...task, id: item.id.slice(8) },
                changes: {
                  title,
                  description,
                  group,
                  estimate,
                  date,
                  block,
                  locked,
                  subtasks,
                },
              };
            });
          const edits = before.map((t) => {
            const next = after.find((v) => v.id === t.id);

            if (JSON.stringify(t) === JSON.stringify(next)) return;
            const original = connected.current.find(
              (x) => "tracker:" + x.id === t.id,
            );
            if (
              !original ||
              original.rev !==
                view().current?.state.tasks.find((x) => x.id === original.id)
                  ?.rev
            )
              throw Error("Task changed. Please try again.");
            if (!next) {
              if (!issued.has(t.id) || original.rev !== 1 || running(original))
                throw Error("Open the task to cancel it.");
              return {
                original,
                changes: { status: "cancelled" as const },
                action: undefined,
              };
            }
            const delta = taskDelta(original, t, next);
            if (
              delta.changes.status === "completed" &&
              (delta.changes.subtasks ?? original.subtasks).some(
                (c) => !c.done,
              ) &&
              !confirm("Complete and archive this task with unchecked items?")
            )
              throw Error("Task kept open.");
            return { original, ...delta };
          });
          for (const e of added)
            void change(e.original, e.changes).then(() =>
              screen.current?.refresh(),
            );
          for (const e of edits)
            if (e && (e.action || Object.keys(e.changes).length))
              void change(e.original, e.changes, e.action).then(() =>
                screen.current?.refresh(),
              );
        },
      });
      if (cached) void sync.sync();
    } catch {
      fail(true);
    }
  }
  useEffect(() => {
    void load();
    const check = () => {
      if (!document.hidden) void replica.current?.sync();
    };
    const id = setInterval(check, 60000);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
      document.removeEventListener("visibilitychange", check);
      screen.current?.dispose();
      replica.current?.close();
    };
  }, []);
  useEffect(() => {
    screen.current?.show(mode, day);
  }, [mode, day]);
  useEffect(() => {
    if (!screen.current) return;
    connected.current = state.tasks;
    screen.current.refresh();
  }, [state.tasks, state.settings]);
  const syncTarget = document.getElementById("syncState");
  return (
    <>
      {syncTarget &&
        createPortal(
          <button
            className={conflict ? "syncAction conflict" : "syncAction"}
            onClick={() => (conflict ? show(true) : replica.current?.sync())}
            title="Sync routines and events"
          >
            {status}
          </button>,
          syncTarget,
        )}
      {broken && (
        <p role="alert">
          Could not load routines and events. Check device storage and reload
          Tracker.
        </p>
      )}
      <div id="dailyTools" className="dailyTools">
        <div id="main">
          <div className="notice" id="notice" hidden />
          <div id="view" />
        </div>
        <div id="toast" className="toast" aria-live="polite" />
        <dialog id="sheet" className="sheet" aria-label="Details" />
      </div>
      {review && conflict && (
        <Modal title="Resolve sync conflict" close={() => show(false)}>
          <p>
            This device and another device both edited personal records. Save a
            backup before choosing which version to keep across devices. This
            choice leaves task history unchanged.
          </p>
          <div className="row wrap">
            {[true, false].map((device) => (
              <div key={String(device)}>
                <button
                  onClick={() =>
                    exportVersion(
                      device
                        ? replica.current!.local.data
                        : replica.current!.remote!.data,
                    )
                  }
                >
                  Download {device ? "device" : "cloud"} copy
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    if (confirm("Replace the other version across devices?")) {
                      replica.current?.choose(device);
                      show(false);
                    }
                  }}
                >
                  Keep {device ? "device" : "cloud"} version
                </button>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
