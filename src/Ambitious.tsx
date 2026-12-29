import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, RefreshCw, CloudCheck, ListChecks } from "lucide-react";
import type { State, Task } from "../core/model";
import type { PlannerData, PlannerItem } from "../core/ambitious";
import { draft, projectTasks, taskDelta, isLinked } from "../core/plannerTasks";
import { Replica } from "./plannerSync";
import { change, plannerKey, view } from "./store";
import { Editor, Modal } from "./Editor";

interface Screen {
  refresh: () => void;
  receive: (data: PlannerData) => void;
  resume: () => void;
  suspend: () => void;
}
interface PlannerWindow extends Window {
  startPlanner: (host: object) => Screen;
}
type Props = { state: State; active: boolean; back: () => void };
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
export function Ambitious({
  active,
  state,
  back,
  children,
}: Props & { children: ReactNode }) {
  return (
    <>
      <PlannerFrame active={active} state={state} back={back} />
      <div className="shell" hidden={active}>
        {children}
      </div>
    </>
  );
}
function PlannerFrame({ active, state, back }: Props) {
  const screen = useRef<Screen | undefined>(undefined),
    replica = useRef<Replica | undefined>(undefined);
  const frame = useRef<HTMLIFrameElement>(null);
  const [opened, open] = useState(active);
  const [status, setStatus] = useState("Connecting…"),
    [conflict, setConflict] = useState(false),
    [review, show] = useState(false);
  const [include, toggle] = useState(true),
    visible = useRef(true);
  const [editor, edit] = useState<Task>();
  const [broken, fail] = useState(false);
  const tasks = () =>
    visible.current ? projectTasks(view().current!.state, Date.now()) : [];
  const connected = useRef<Task[]>([]);
  async function load() {
    const child = frame.current?.contentWindow as PlannerWindow | null;
    if (!child || screen.current) return;
    try {
      const sync = new Replica(
        (message, conflicting) => {
          setStatus(message);
          setConflict(conflicting);
        },
        (data) => screen.current?.receive(data),
        () => {
          const doc = child.document;
          return (
            !!doc.querySelector("dialog[open]") ||
            !!doc.activeElement?.matches("input,textarea,[contenteditable]")
          );
        },
      );
      replica.current = sync;
      const cached = !!sync.local.data;
      if (!cached) await sync.sync();
      if (sync.stopped || !view().current) return;
      connected.current = view().current!.state.tasks;
      screen.current = child.startPlanner({
        key: plannerKey,
        initial: sync.local.data,
        isTask: isLinked,
        tasks,
        save: sync.save,
        copy: (item: PlannerItem) =>
          edit(draft(item, view().current!.state.settings.groups[0])),
        notify: async (tag?: string) => {
          if (
            !("Notification" in window) ||
            Notification.permission !== "granted"
          )
            return;
          const reg = await navigator.serviceWorker?.getRegistration();
          const options = {
            tag: "planner-" + (tag || "timer"),
            body: "Open your planner for details.",
            requireInteraction: true,
            data: { planner: true },
          };
          if (reg) await reg.showNotification("Tracker · Planner", options);
          else new Notification("Tracker · Planner", options);
        },
        edit: (before: PlannerItem[], after: PlannerItem[]) => {
          if (before.length !== after.length)
            throw Error("Use Tracker to cancel a linked task.");
          const edits = before.map((t) => {
            const next = after.find((v) => v.id === t.id);
            if (!next) throw Error("Use Tracker to cancel a linked task.");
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
      replica.current?.close();
    };
  }, []);
  useEffect(() => {
    if (active) {
      open(true);
      screen.current?.resume();
      void replica.current?.sync();
    } else screen.current?.suspend();
  }, [active]);
  useEffect(() => {
    if (!screen.current) return;
    connected.current = state.tasks;
    screen.current.refresh();
  }, [state.tasks, state.settings, include]);
  if (!opened) return null;
  const { current, alert } = view();
  return (
    <section
      hidden={!active}
      className="ambitious"
      aria-label="Ambitious Planner"
    >
      <div className="plannerBar">
        <button onClick={back} title="Back to Tracker">
          <ArrowLeft />
          Tracker
        </button>
        <span className="plannerTitle">Ambitious Planner</span>
        <button
          aria-pressed={include}
          title="Show linked Tracker tasks in this planner"
          onClick={() => {
            visible.current = !include;
            toggle(!include);
          }}
        >
          <ListChecks />
          Tasks {include ? "on" : "off"}
        </button>
        <button
          onClick={() => (conflict ? show(true) : replica.current?.sync())}
          title="Planner sync status"
        >
          {status === "Synced" ? <CloudCheck /> : <RefreshCw />}
          {status}
        </button>
      </div>
      {active && (alert || !!current?.queue.length) && (
        <button className="plannerWarning" onClick={back}>
          {alert || "Saving task changes…"} · View Tracker
        </button>
      )}
      {broken && (
        <p role="alert">
          Could not open this planner. Check device storage and reload Tracker.
        </p>
      )}
      <iframe
        ref={frame}
        title="Ambitious Planner"
        src={import.meta.env.BASE_URL + "ambitious/index.html"}
        onLoad={load}
      />
      {active && editor && (
        <Editor task={editor} state={state} close={() => edit(undefined)} />
      )}
      {active && review && conflict && (
        <Modal title="Resolve planner changes" close={() => show(false)}>
          <p>
            This device and another device both edited your planner. Save a
            backup before choosing which version to keep across devices. Linked
            Tracker tasks stay separate.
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
    </section>
  );
}
