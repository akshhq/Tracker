import { createRoot } from "react-dom/client";
import { useEffect, useMemo, useState } from "react";
import {
  Sun,
  CalendarDays,
  ListChecks,
  Timer,
  Bell,
  Settings2,
  Plus,
  Play,
  Clock3,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Menu,
  Check,
  Flag,
  ArrowUp,
  ArrowDown,
  LockKeyhole,
  PanelsTopLeft,
  ChartNoAxesCombined,
  CalendarRange,
  Pause,
  Square,
  RotateCw,
  Search,
  ChevronsUpDown,
  ArrowUpRight,
  Ellipsis,
  CircleCheck,
  Target,
  Dumbbell,
  BookOpen,
  ListTodo,
  Inbox,
  CloudCheck,
  ArrowRight,
  X,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "./workspace.css";
import { goalProgress } from "../core/topicGoals";
import {
  blank,
  done,
  elapsed,
  running,
  type Task,
  type State,
} from "../core/model";
import {
  clock,
  dateAt,
  deadline,
  minuteAt,
  plan,
  planningDay,
  shift,
  weekday,
  overdue,
  collegeFor,
  type Slot,
} from "../core/plan";
import {
  boot,
  view,
  signIn,
  control,
  change,
  checkItem,
  sync,
  discard,
  saveSettings,
  dev,
} from "./store";
import { Editor, Modal } from "./Editor";
import { Preferences } from "./Preferences";
import { DailyTools } from "./DailyTools";
import type { Agenda, Occurrence } from "../ambitious/main";

const pages = {
  Today: Sun,
  "All tasks": ListChecks,
  Planner: CalendarRange,
  Calendar: CalendarDays,
  "Focus timer": Timer,
  Goals: Target,
  Habits: ListTodo,
  Workout: Dumbbell,
  Journal: BookOpen,
  Notifications: Bell,
  "Projects & groups": PanelsTopLeft,
  Settings: Settings2,
};
type Page = keyof typeof pages;
const go = (p: Page) => {
  location.hash = encodeURIComponent(p);
};
const page = () => {
  let p: string;
  try {
    p = decodeURIComponent(location.hash.slice(1));
  } catch {
    return "Today";
  }
  return Object.hasOwn(pages, p) ? (p as Page) : "Today";
};
const fmt = (d: string, full = false) =>
  new Date(d + "T00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: full ? "long" : undefined,
    day: "numeric",
    month: full ? "long" : "short",
    year: full ? "numeric" : undefined,
  });
const duration = (min: number) =>
  [
    min >= 60 ? Math.floor(min / 60) + "h" : "",
    min % 60 ? Math.round(min % 60) + "m" : "",
  ]
    .filter(Boolean)
    .join(" ") || "0m";
const timer = (ms: number) =>
  [
    Math.floor(ms / 3600000),
    Math.floor(ms / 60000) % 60,
    Math.floor(ms / 1000) % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
function Brand() {
  return (
    <div className="brand">
      <img src={import.meta.env.BASE_URL + "icon-192.png"} alt="" />
      Tracker
    </div>
  );
}
function App() {
  const [, render] = useState(0);

  const { current, login, alert, offline } = view();
  const [locked, busy] = useState(false);
  useEffect(() => {
    const start = () => boot(() => render((n) => n + 1));
    if (!navigator.locks) {
      busy(true);
      return;
    }
    navigator.locks.request(
      "tracker:" + location.pathname,
      { ifAvailable: true },
      (lock) => {
        if (!lock) {
          busy(true);
          return;
        }
        start();
        return new Promise(() => {});
      },
    );
  }, []);
  if (!navigator.locks)
    return (
      <div className="welcome">
        Use a secure browser with Web Locks support to protect offline edits.
      </div>
    );
  if (locked)
    return (
      <div className="welcome">
        Tracker is open in another tab. Close it and reload here.
      </div>
    );
  if ((login && !offline) || !current)
    return (
      <main className="welcome">
        <Brand />
        <h1>{login ? "Plan your day" : "Opening your workspace…"}</h1>
        {alert && <p>{alert}</p>}
        {login ? (
          <>
            <p>
              On a trusted device, sign in to keep your active tasks available
              offline.
            </p>
            <button className="primary" onClick={signIn}>
              Continue with Google <ArrowRight />
            </button>
          </>
        ) : (
          <button onClick={sync}>Retry</button>
        )}
      </main>
    );
  return <Workspace state={current.state} />;
}
function Checklist({
  task,
  compact = false,
}: {
  task: Task;
  compact?: boolean;
}) {
  const [expanded, expand] = useState(!compact);
  const list = task.subtasks;
  if (!list.length) return null;
  const count = list.filter((item) => item.done).length;
  const label = /^Block\s+\d+/i.test(task.title) ? "Topics" : "Checklist";
  return (
    <div className="checklist">
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={
          label +
          " for " +
          task.title +
          ", " +
          count +
          " of " +
          list.length +
          " done"
        }
        onClick={() => expand(!expanded)}
      >
        <ChevronDown aria-hidden="true" />
        {label}
        <span>
          {count} / {list.length}
        </span>
        <progress
          aria-label={label + " completed"}
          value={count}
          max={list.length}
        />
      </button>
      {expanded && (
        <ul aria-label={label + " for " + task.title}>
          {list.map((item, i) => (
            <li key={i}>
              <label>
                <input
                  type="checkbox"
                  checked={item.done}
                  disabled={done(task)}
                  onChange={(e) => checkItem(task, i, e.currentTarget.checked)}
                />
                <span>{item.title}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
function Workspace({ state }: { state: State }) {
  const [now, tick] = useState(Date.now),
    [p, route] = useState(page),
    [drawer, open] = useState(false),
    [editor, edit] = useState<Task>(),
    [finishing, confirmFinish] = useState<Task>(),
    [review, showReview] = useState(false);
  const [agenda, publishAgenda] = useState<Agenda>();
  const [countdown, setCountdown] = useState(false);
  const [group, filter] = useState(""),
    [q, query] = useState(""),
    [sort, order] = useState("Deadline"),
    [status, restrict] = useState(""),
    [offset, move] = useState(0),
    [focus, select] = useState(""),
    [manual, log] = useState(false);
  const { current, alert, offline } = view();
  const { tasks, settings: s, notices } = state;
  const today = planningDay(now, s),
    d = shift(today, offset);
  const goals = useMemo(
    () => (state.topicGoals ?? []).map((goal) => goalProgress(goal, tasks)),
    [tasks, state.topicGoals],
  );
  const active = tasks.filter((t) => !done(t)),
    completed = tasks
      .filter((t) => t.status === "completed")
      .sort((a, b) => b.completed! - a.completed!),
    recent = completed.find(
      (t) => t.completed! <= now + 1000 && t.completed! > now - 60000,
    ),
    complete = completed.filter((t) => planningDay(t.completed!, s) === d);
  const { slots, warnings } = useMemo(() => plan(tasks, s, d), [tasks, s, d]);
  const next = slots.find((x) => x.end > minuteAt(now) && dateAt(now) === d);
  const live = active.find(running),
    featured = live ?? next?.task,
    upcoming = featured?.subtasks.find((item) => !item.done),
    target =
      live ?? active.find((x) => x.id === focus) ?? next?.task ?? active[0];
  const unique = [...new Set(slots.map((x) => x.task))];
  const due = active
    .filter((t) => t.due)
    .sort((a, b) => deadline(a.due) - deadline(b.due));
  const hue = (g: string) => "c" + (Math.max(0, s.groups.indexOf(g)) % 7);
  const unread = notices.filter((x) => !x.seen).length;
  const total = complete.length + unique.length,
    pct = Math.round((100 * complete.length) / (total || 1));
  const planned = slots.reduce((n, x) => n + x.end - x.start, 0);
  const logged = tasks
    .flatMap((t) => t.sessions)
    .reduce(
      (v, l) =>
        v + (planningDay(l.start, s) === d ? (l.end ?? now) - l.start : 0),
      0,
    );
  useEffect(() => {
    const handle = () => {
      route(page());
      if (page() !== "Focus timer") setCountdown(false);
      open(false);
      move(0);
      if (page() !== "All tasks") filter("");
      window.scrollTo(0, 0);
    };
    const id = setInterval(() => tick(Date.now()), 1000);
    window.addEventListener("hashchange", handle);
    return () => {
      clearInterval(id);
      window.removeEventListener("hashchange", handle);
    };
  }, []);
  function nav(n: Page) {
    const Icon = pages[n];
    return (
      <button
        key={n}
        className={n === p && !group ? "active" : ""}
        onClick={() => {
          filter("");
          go(n);
          open(false);
          move(0);
        }}
      >
        <Icon />
        {n}
        {n === "Notifications" && unread > 0 && <small>{unread}</small>}
      </button>
    );
  }
  const timerButton = (t: Task) =>
    running(t) ? (
      <button className="primary" onClick={() => change(t, {}, "pause")}>
        <Pause />
        Pause
      </button>
    ) : (
      <button
        className="primary"
        onClick={() => {
          if (agenda?.countdown) {
            setCountdown(true);
            go("Focus timer");
            return;
          }
          select(t.id);
          change(t, {}, "start");
        }}
      >
        <Play fill="currentColor" />
        {agenda?.countdown
          ? "View countdown"
          : t.status === "paused"
            ? "Resume"
            : "Start focus"}
      </button>
    );
  const groupBadge = (t: Task) => (
    <span className={"badge " + hue(t.group)}>
      <i />
      {t.group}
    </span>
  );
  const dueLabel = (t: Task) => {
    const date = t.due!.slice(0, 10);
    return (
      <span className={overdue(t, now) ? "late" : "muted"}>
        {overdue(t, now) ? "Overdue · " : ""}
        {date === dateAt(now)
          ? "Today"
          : date === shift(dateAt(now), 1)
            ? "Tomorrow"
            : fmt(date)}
        {t.due!.length > 10 ? " · " + t.due!.slice(11) : ""}
      </span>
    );
  };
  const finish = (t: Task) =>
    t.subtasks.some((item) => !item.done)
      ? confirmFinish(t)
      : change(t, { status: "completed" });
  function reopen(t: Task) {
    select(t.id);
    if (status === "completed") restrict("");
    return change(t, {}, "reopen");
  }
  const row = (t: Task, x?: Slot, i = 0) => {
    const planner = p === "Planner" && !done(t),
      finished = done(t);
    return (
      <div
        className={"entry" + (x ? " scheduled" : "")}
        key={t.id + ":" + (x?.start ?? "task")}
      >
        <div
          className={"task " + (finished ? "finished" : "")}
          draggable={planner}
          onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
          onDragOver={(e) => {
            if (planner) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const a = active.find(
              (v) => v.id === e.dataTransfer.getData("text/plain"),
            );
            if (planner && x && a && a !== t)
              change(a, { date: d, block: clock(x.start), locked: true });
          }}
        >
          {x && (
            <div className="time">
              {clock(x.start)}
              <small>{clock(x.end)}</small>
            </div>
          )}
          <button
            className={"complete " + hue(t.group)}
            aria-label={(finished ? "Reopen " : "Complete ") + t.title}
            title={
              finished ? "Uncheck and return to active tasks" : "Mark complete"
            }
            onClick={() => (finished ? reopen(t) : finish(t))}
          >
            {finished && <Check />}
          </button>
          <button
            className="taskName"
            disabled={finished}
            onClick={() => edit(t)}
          >
            <strong>
              {t.title} {t.locked && <LockKeyhole />}
            </strong>
            <span className="meta">
              {groupBadge(t)}
              {t.priority === "high" || t.priority === "urgent" ? (
                <Flag className={"priority " + t.priority} />
              ) : null}
              {!x && t.due && dueLabel(t)}
              {(planner || !x) && (
                <span>{x ? x.why : t.blocked ? "Blocked" : t.status}</span>
              )}
              {t.progress > 0 && !finished && <span>{t.progress}%</span>}
            </span>
          </button>
          <span className="length">
            <Clock3 />
            {duration(x ? x.end - x.start : t.estimate)}
          </span>
          {finished ? (
            <button className="reopen" onClick={() => reopen(t)}>
              Reopen
            </button>
          ) : planner ? (
            <div className="orders">
              <button
                aria-label="Move earlier"
                onClick={() => change(t, { rank: t.rank - 100 })}
              >
                <ArrowUp />
              </button>
              <button
                aria-label="Move later"
                onClick={() => change(t, { rank: t.rank + 100 })}
              >
                <ArrowDown />
              </button>
            </div>
          ) : (
            <button
              className="more"
              aria-label={"Edit " + t.title}
              onClick={() => edit(t)}
            >
              <Ellipsis />
            </button>
          )}
        </div>
        {!!t.subtasks.length && (
          <Checklist
            task={t}
            key={String(!!q && p === "All tasks")}
            compact={
              finished ||
              (!!x && slots.findIndex((slot) => slot.task.id === t.id) !== i)
            }
          />
        )}
      </div>
    );
  };
  const add = () =>
    edit({ ...blank(group || s.groups[0]), date: offset ? d : null });
  const shiftDay = (
    <div className="switch">
      <button aria-label="Previous day" onClick={() => move(offset - 1)}>
        <ChevronLeft />
      </button>
      <button onClick={() => move(0)}>Today</button>
      <button aria-label="Next day" onClick={() => move(offset + 1)}>
        <ChevronRight />
      </button>
    </div>
  );
  const empty = (
    <div className="empty">
      <Inbox />
      <p>No tasks here yet</p>
      <button className="outline" onClick={add}>
        <Plus />
        Add task
      </button>
    </div>
  );
  const college = collegeFor(s, d);
  const eventRow = ({ item, date, done }: Occurrence) => (
    <div className="entry" key={item.id}>
      <div className={"task" + (done ? " finished" : "")}>
        <button
          className="complete c2"
          aria-label={(done ? "Reopen " : "Complete ") + item.title}
          onClick={() => agenda?.toggle(item.id, date)}
        >
          {done && <Check />}
        </button>
        <button
          className="taskName"
          onClick={() => agenda?.open(item.id, date)}
        >
          <strong>{item.title}</strong>
          <span className="meta">
            <span className="badge c2">
              {item.repeat ? "Repeating" : item.cal ? "Event" : "Plan"}
            </span>
            {date && fmt(date)}{" "}
            {item.time === null ? item.part : clock(item.time)}
          </span>
        </button>
        {item.dur && (
          <span className="length">
            <Clock3 />
            {duration(item.dur)}
          </span>
        )}
      </div>
    </div>
  );
  const events = agenda?.day ?? [];
  const eventById = new Map(events.map((o) => [o.item.id, o]));
  const nextEvent =
    !live &&
    events.find(
      ({ item, done }) =>
        !done &&
        (item.time === null
          ? !next
          : item.time + (item.dur ?? 1) > minuteAt(now) &&
            (!next || item.time <= next.start)),
    );
  const series = (
    p === "All tasks" &&
    !group &&
    (!status || status === "pending" || status === "completed")
      ? (agenda?.items ?? [])
      : []
  )
    .map(
      (item) =>
        eventById.get(item.id) ?? {
          item,
          date: item.date,
          done: item.repeat
            ? !!(item.date && item.doneOn?.[item.date])
            : item.done,
        },
    )
    .filter(
      ({ item, done }) =>
        done === (status === "completed") &&
        [item.title, item.note, ...(item.checks ?? []).map((c) => c.text)]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    );
  const timeline = (
    <>
      <div className="heading">
        <h2>{offset ? "Day plan" : "Today’s plan"}</h2>
        {p === "Today" ? (
          <button onClick={() => go("Planner")}>
            Open planner <ArrowUpRight />
          </button>
        ) : (
          !offset && (
            <button
              onClick={() =>
                saveSettings({
                  ...s,
                  reset:
                    s.reset?.[0] !== d
                      ? [d, dateAt(now) === d ? minuteAt(now) : s.sleep]
                      : null,
                })
              }
            >
              <RotateCw />
              {s.reset?.[0] === d ? "Full day" : "Regenerate"}
            </button>
          )
        )}
      </div>
      {p === "Planner" && (
        <>
          <p>
            {college
              ? "College " + clock(college.start) + " – " + clock(college.end)
              : college === null
                ? "No college"
                : "College hours unset"}{" "}
            · {s.recoveryDays.includes(weekday(d)) ? "Active recovery" : "Gym"}{" "}
            at {clock(s.recovery)} · Sleep at {clock(s.sleep)}
          </p>
          <p>
            Drag onto a time to lock it. Use arrows to adjust priority, or edit
            a task for a different date.
          </p>
        </>
      )}
      {p === "Today" && !!agenda?.earlier.length && (
        <details>
          <summary>From earlier · {agenda.earlier.length}</summary>
          {agenda.earlier.map(eventRow)}
          <button className="outline" onClick={agenda.carry}>
            Move to today
          </button>
        </details>
      )}
      {[
        ...slots.map((x, i) => ({ at: x.start, node: row(x.task, x, i) })),
        ...events.map((o) => ({ at: o.item.time ?? 1440, node: eventRow(o) })),
      ]
        .sort((a, b) => a.at - b.at)
        .map(({ node }) => node)}
      {!slots.length && !events.length && empty}
      {warnings.map((w, i) => (
        <p key={i} className="warning">
          {w}
        </p>
      ))}
      {complete.length > 0 && (
        <details>
          <summary>Completed · {complete.length}</summary>
          {complete.map((t) => row(t))}
        </details>
      )}
    </>
  );
  const results = (status === "completed" ? completed : active)
    .filter(
      (t) =>
        (!group || t.group === group) &&
        (!status || t.status === status) &&
        [
          t.title,
          t.project,
          t.description,
          ...t.labels,
          ...t.subtasks.map((item) => item.title),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) =>
      status === "completed"
        ? b.completed! - a.completed!
        : sort === "Deadline"
          ? deadline(a.due) - deadline(b.due) ||
            a.rank - b.rank ||
            a.created - b.created ||
            a.title.localeCompare(b.title)
          : sort === "Priority"
            ? ["urgent", "high", "medium", "low"].indexOf(a.priority) -
              ["urgent", "high", "medium", "low"].indexOf(b.priority)
            : sort === "Duration"
              ? a.estimate - b.estimate
              : b.created - a.created,
    );
  return (
    <div className="shell">
      {drawer && (
        <button
          className="shade"
          aria-label="Close menu"
          onClick={() => open(false)}
        />
      )}
      <aside className={drawer ? "visible" : ""}>
        <Brand />
        <nav>{(Object.keys(pages) as Page[]).slice(0, -2).map(nav)}</nav>
        <div className="sideTitle">
          Groups
          <button
            aria-label="Manage groups"
            onClick={() => go("Projects & groups")}
          >
            <Plus />
          </button>
        </div>
        <nav className="groups">
          {s.groups.map((g) => (
            <button
              key={g}
              className={group === g && p === "All tasks" ? "active" : ""}
              onClick={() => {
                filter(g);
                go("All tasks");
                open(false);
              }}
            >
              <i className={"dot " + hue(g)} />
              {g}
              <small>{active.filter((t) => t.group === g).length}</small>
            </button>
          ))}
        </nav>
        <nav className="foot">
          {nav("Projects & groups")}
          <a href="http://127.0.0.1:8765/" target="_blank" rel="noreferrer">
            <ChartNoAxesCombined />
            Local history <ArrowUpRight />
          </a>
          {nav("Settings")}
        </nav>
      </aside>
      <main>
        <header className="top">
          <button className="menu" aria-label="Menu" onClick={() => open(true)}>
            <Menu />
          </button>
          <div>
            <h1>{p}</h1>
            <p>
              {p === "Today" && agenda?.name && (
                <>
                  Good{" "}
                  {minuteAt(now) < 300
                    ? "evening"
                    : minuteAt(now) < 720
                      ? "morning"
                      : minuteAt(now) < 1080
                        ? "afternoon"
                        : "evening"}
                  , {agenda.name} ·{" "}
                </>
              )}
              {fmt(p === "Planner" ? d : dateAt(now), true)}
            </p>
          </div>
          <div className="row tools">
            <button
              aria-label="Notifications"
              className="bell"
              onClick={() => go("Notifications")}
            >
              <Bell />
              {!!unread && <i />}
            </button>
            <button className="primary" onClick={add}>
              <Plus />
              Add task
            </button>
          </div>
        </header>
        {recent && (p !== "All tasks" || status !== "completed") && (
          <div className="undo">
            <span>Completed · {recent.title}</span>
            <button onClick={() => reopen(recent)}>
              <RotateCw /> Undo
            </button>
          </div>
        )}
        {(alert || !!current?.queue.length) && (
          <div role="status" className="status">
            {alert || "Saving…"} {current?.queue.length || ""}
            <button onClick={sync}>Retry</button>
            {alert && !offline && !!current?.queue.length && (
              <details>
                <summary>Review unsynced edit</summary>
                <pre>{JSON.stringify(current.queue[0], null, 2)}</pre>
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "Discard all queued changes to this task and load the server version?",
                      )
                    )
                      discard();
                  }}
                >
                  Discard edits to this task
                </button>
              </details>
            )}
          </div>
        )}
        {p === "Today" && (
          <>
            <section className="hero">
              <div className="eyeline">
                <span className="pulse" />
                {live ? "In focus" : "Up next"}
                {nextEvent && nextEvent.item.time !== null && (
                  <span>{clock(nextEvent.item.time)}</span>
                )}
                {next && !live && !nextEvent && (
                  <span>
                    {clock(next.start)} – {clock(next.end)}
                  </span>
                )}
              </div>
              <h2>
                {nextEvent
                  ? nextEvent.item.title
                  : (featured?.title ??
                    (slots.length ? "Review your day" : "Your day is clear"))}
              </h2>
              {!nextEvent && upcoming && (
                <p className="upcoming">{upcoming.title}</p>
              )}
              {nextEvent ? (
                <button
                  className="primary"
                  onClick={() =>
                    agenda?.open(nextEvent.item.id, nextEvent.date)
                  }
                >
                  View event <ChevronRight />
                </button>
              ) : live || next ? (
                <div className="row">
                  {timerButton((live ?? next?.task)!)}
                  {live ? (
                    <button onClick={() => go("Focus timer")}>
                      {timer(elapsed(live, now))}
                    </button>
                  ) : (
                    <button onClick={() => edit(next!.task)}>
                      View task <ChevronRight />
                    </button>
                  )}
                </div>
              ) : slots.length ? (
                <button className="primary" onClick={() => showReview(true)}>
                  Daily review
                </button>
              ) : (
                <button className="primary" onClick={add}>
                  Plan a task
                </button>
              )}
            </section>
          </>
        )}
        {p === "Focus timer" && (
          <div className="timerModes">
            <button
              aria-pressed={!countdown}
              onClick={() => setCountdown(false)}
            >
              Task stopwatch{live ? " · Running" : ""}
            </button>
            <button aria-pressed={countdown} onClick={() => setCountdown(true)}>
              Countdown{agenda?.countdown ? " · Active" : ""}
            </button>
          </div>
        )}
        {p === "Goals" &&
          goals.map(
            ({
              goal,
              linked,
              topics,
              checked,
              standalone,
              singles,
              complete,
              total,
              percent,
            }) => {
              const projects = new Map<string, Task[]>();
              for (const task of [...linked].sort(
                (a, b) =>
                  a.rank - b.rank ||
                  a.title.localeCompare(b.title, undefined, { numeric: true }),
              )) {
                const group = task.project || task.group;
                if (!projects.has(group)) projects.set(group, []);
                projects.get(group)!.push(task);
              }
              return (
                <section
                  className="topicGoal"
                  aria-label={goal.name}
                  key={goal.id}
                >
                  <div className="heading">
                    <div>
                      <div className="eyeline">
                        <Target />
                        Linked goal
                      </div>
                      <h2>{goal.name}</h2>
                    </div>
                    <strong aria-live="polite">{percent}%</strong>
                  </div>
                  <progress
                    aria-label={goal.name + " progress"}
                    value={complete}
                    max={total || 1}
                    aria-valuetext={complete + " of " + total + " complete"}
                  />
                  <div className="goalCounts">
                    <b>
                      {complete} of {total} complete
                    </b>
                    <span>
                      {checked} of {topics} topics
                    </span>
                    {singles > 0 && (
                      <span>
                        {standalone} of {singles} standalone tasks
                      </span>
                    )}
                  </div>
                  <details>
                    <summary>Review linked tasks ({linked.length})</summary>
                    <p>
                      Each checked topic counts once. Tasks without topics count
                      when completed. Add the label <b>{goal.label}</b> to
                      include new tasks.
                    </p>
                    {Array.from(projects, ([project, entries]) => (
                      <details className="topicProject" key={project}>
                        <summary>
                          {project} · {entries.length}
                        </summary>
                        {entries.map((t) => row(t))}
                      </details>
                    ))}
                  </details>
                </section>
              );
            },
          )}
        <DailyTools
          page={p}
          day={p === "Planner" ? d : dateAt(now)}
          state={state}
          countdown={countdown}
          publish={publishAgenda}
          editTask={edit}
          navigate={(dest) => {
            if (dest === "Focus timer") setCountdown(true);
            go(dest);
          }}
        />
        {p === "Today" && (
          <>
            <div className="columns">
              <section>{timeline}</section>
              <div className="rail">
                <section>
                  <h2>Daily progress</h2>
                  <div className="progress">
                    <svg viewBox="0 0 100 100">
                      <circle cx="50" cy="50" r="43" />
                      <circle
                        className="arc"
                        cx="50"
                        cy="50"
                        r="43"
                        pathLength={100}
                        strokeDasharray={pct + " 100"}
                      />
                      <text x="50" y="56" textAnchor="middle">
                        {pct}%
                      </text>
                    </svg>
                    <div>
                      <strong>
                        {complete.length} of {total} tasks
                      </strong>
                      <p>completed</p>
                    </div>
                  </div>
                  <div className="metrics">
                    <span>
                      <Clock3 />
                      Planned <b>{duration(planned)}</b>
                    </span>
                    <span>
                      <Timer />
                      Focused <b>{duration(Math.round(logged / 60000))}</b>
                    </span>
                  </div>
                  <button
                    className="outline full"
                    onClick={() => showReview(true)}
                  >
                    <CircleCheck />
                    Daily review
                  </button>
                </section>
                {goals.map(({ goal, percent, complete, total }) => (
                  <button
                    key={goal.id}
                    className="goalLink"
                    onClick={() => go("Goals")}
                  >
                    <Target />
                    <span>
                      {goal.name}
                      <small>
                        {complete} of {total} complete
                      </small>
                    </span>
                    <b>{percent}%</b>
                  </button>
                ))}
                <section>
                  <div className="heading">
                    <h2>Deadlines</h2>
                    <button onClick={() => go("Calendar")}>View all</button>
                  </div>
                  {due.slice(0, 4).map((t) => (
                    <button
                      className="deadline"
                      key={t.id}
                      onClick={() => edit(t)}
                    >
                      <i className={"dot " + hue(t.group)} />
                      <span>
                        {t.title}
                        <small>{dueLabel(t)}</small>
                      </span>
                    </button>
                  ))}
                  {!due.length && <p>No upcoming deadlines</p>}
                </section>
              </div>
            </div>
          </>
        )}
        {p === "Planner" && (
          <>
            {shiftDay}
            {timeline}
          </>
        )}
        {p === "All tasks" && (
          <>
            <div className="filters">
              <label>
                <Search />
                <input
                  aria-label="Search tasks"
                  placeholder="Search tasks and topics"
                  value={q}
                  onChange={(e) => query(e.target.value)}
                />
              </label>
              <select
                aria-label="Filter group"
                value={group}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All groups</option>
                {s.groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <select
                aria-label="Filter status"
                value={status}
                onChange={(e) => restrict(e.target.value)}
              >
                <option value="">All active</option>
                <option>pending</option>
                <option>in-progress</option>
                <option>paused</option>
                <option value="completed">Completed</option>
              </select>
              {status !== "completed" && (
                <label>
                  <ChevronsUpDown />
                  <select
                    aria-label="Sort"
                    value={sort}
                    onChange={(e) => order(e.target.value)}
                  >
                    {["Deadline", "Duration", "Priority", "Newest"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {status === "completed" && (
              <p>
                Uncheck a task to reopen it before local archival. Older tasks
                are in Local history.
              </p>
            )}
            {results.map((t) => row(t))}
            {series.map(eventRow)}
            {!results.length &&
              !series.length &&
              (status === "completed" ? (
                <p>No matching tasks awaiting archive.</p>
              ) : (
                empty
              ))}
          </>
        )}
        {p === "Calendar" && (
          <details className="deadlineList">
            <summary>Deadlines & overdue · {due.length}</summary>
            {due
              .filter((t) => !offset || t.due!.slice(0, 10) >= d)
              .map((t) => row(t))}
            {!due.length && empty}
          </details>
        )}
        {p === "Focus timer" &&
          !countdown &&
          (target ? (
            <section className="timer">
              <select
                aria-label="Task to focus"
                value={target.id}
                disabled={!!live}
                onChange={(e) => select(e.target.value)}
              >
                {active.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <h2>{timer(elapsed(target, now))}</h2>
              <p>Tracked · {duration(target.estimate)} estimated</p>
              <div className="row wrap">
                {timerButton(target)}
                {live && (
                  <button onClick={() => change(live, {}, "stop")}>
                    <Square />
                    Stop
                  </button>
                )}
                <button onClick={() => edit(target)}>Edit progress</button>
                <button onClick={() => log(true)}>Log time</button>
                <button onClick={() => finish(target)}>
                  <Check />
                  Complete
                </button>
              </div>
              <Checklist task={target} key={target.id} />
              {manual && (
                <Modal title="Log time" close={() => log(false)}>
                  <form
                    className="form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      change(
                        target,
                        {},
                        "manual",
                        Number(data.get("minutes")),
                        deadline(String(data.get("end"))),
                      );
                      log(false);
                    }}
                  >
                    <label>
                      Minutes
                      <input
                        required
                        type="number"
                        name="minutes"
                        min="1"
                        max="1440"
                      />
                    </label>
                    <label>
                      Ending at · IST
                      <input
                        required
                        type="datetime-local"
                        name="end"
                        defaultValue={dateAt(now) + "T" + clock(minuteAt(now))}
                      />
                    </label>
                    <button className="primary">Save entry</button>
                  </form>
                </Modal>
              )}
            </section>
          ) : (
            empty
          ))}
        {p === "Notifications" && (
          <>
            <button className="outline" onClick={() => go("Settings")}>
              Reminder settings
            </button>
            {notices.map((n) => (
              <section className="notice" key={n.id}>
                <h2>
                  {n.kind} ·{" "}
                  {tasks.find((t) => t.id === n.task)?.title ?? "Tracker"}
                </h2>
                <p>
                  {new Date(n.due).toLocaleString()} · {n.state}
                </p>
                <div className="row">
                  <button
                    onClick={() =>
                      control("/notice", { id: n.id, action: "snooze" })
                    }
                  >
                    Snooze {s.snooze} min
                  </button>
                  {!n.seen && (
                    <button
                      onClick={() =>
                        control("/notice", { id: n.id, action: "read" })
                      }
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </section>
            ))}
            {!notices.length && <p>Your inbox is clear.</p>}
          </>
        )}
        {(p === "Settings" || p === "Projects & groups") && (
          <Preferences
            state={state}
            key={p + s.rev}
            groups={p !== "Settings"}
          />
        )}
        <div className="sync">
          <CloudCheck />
          <span id="syncState" hidden={!!current?.queue.length && !offline} />
          {offline
            ? agenda
              ? ""
              : "Offline"
            : current?.queue.length
              ? "Pending sync"
              : dev
                ? "Local workspace"
                : ""}
        </div>
      </main>
      {editor && (
        <Editor task={editor} state={state} close={() => edit(undefined)} />
      )}
      {finishing && (
        <Modal
          title="Finish with unchecked items?"
          close={() => confirmFinish(undefined)}
        >
          <p>
            {finishing.title} has{" "}
            {finishing.subtasks.filter((item) => !item.done).length} unchecked.
            Completing it sends the whole task to your archive.
          </p>
          <div className="row wrap">
            <button
              className="primary"
              onClick={() => confirmFinish(undefined)}
            >
              Keep working
            </button>
            <button
              onClick={() => {
                change(finishing, { status: "completed" });
                confirmFinish(undefined);
              }}
            >
              Complete anyway
            </button>
          </div>
        </Modal>
      )}
      {review && (
        <Modal title="Daily review" close={() => showReview(false)}>
          <p>
            {complete.length} completed · {duration(Math.round(logged / 60000))}{" "}
            tracked
          </p>
          <h3>Unfinished tasks</h3>
          <p>Remaining work stays eligible tomorrow. Deadlines stay fixed.</p>
          {unique.map((t) => row(t))}
          <button onClick={() => showReview(false)}>
            <X />
            Close
          </button>
        </Modal>
      )}
    </div>
  );
}
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (
      e.source === navigator.serviceWorker.controller &&
      (e.data === "open-reminders" || e.data === "open-planner")
    ) {
      go(e.data === "open-planner" ? "Today" : "Notifications");
      sync();
    }
  });
  navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js", {
    scope: import.meta.env.BASE_URL,
  });
}
createRoot(document.getElementById("root")!).render(<App />);
