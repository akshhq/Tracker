import { useEffect, useState } from "react";
import type { Settings, State } from "../core/model";
import { clock, minutes, type Range } from "../core/plan";
import { saveSettings, logout, dev, push, subscription } from "./store";

function SystemNotifications() {
  const [status, setStatus] = useState("Checking this device…");
  const [busy, setBusy] = useState(false);
  async function check() {
    if (
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      setStatus("Unavailable in this browser");
      return;
    }
    try {
      const permission = Notification.permission;
      setStatus(
        permission === "denied"
          ? "Blocked in browser settings"
          : permission === "granted" && (await subscription())
            ? "Subscribed on this device"
            : "Off on this device",
      );
    } catch {
      setStatus("Unable to check this device");
    }
  }
  useEffect(() => {
    void check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  async function run(op: Parameters<typeof push>[0]) {
    setBusy(true);
    try {
      await push(op);
      await check();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="systemAlerts">
      <h3>System notifications</h3>
      <strong aria-live="polite">{status}</strong>
      <p>
        Get reminders while using other apps. Allow notifications in your
        browser and on your device. Focus modes can hide banners. Task details
        stay inside Tracker.
      </p>
      <div className="row wrap">
        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={() => run("enable")}
        >
          Enable push
        </button>
        <button type="button" disabled={busy} onClick={() => run("disable")}>
          Unsubscribe
        </button>
        <button type="button" disabled={busy} onClick={() => run("test")}>
          Test notification
        </button>
      </div>
    </div>
  );
}

const rangeText = (a: Range[]) =>
  a.map(([x, y]) => clock(x) + "-" + clock(y)).join(", ");
const ranges = (v: string): Range[] =>
  v.trim()
    ? v.split(",").map((x) => {
        if (!/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(x.trim()))
          throw Error("Use HH:MM-HH:MM ranges separated by commas.");
        const [a, b] = x.trim().split("-").map(minutes);
        if (a >= b) throw Error("End time must be later than start.");
        return [a, b];
      })
    : [];
const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export function Preferences({
  state,
  groups,
}: {
  state: State;
  groups: boolean;
}) {
  const [s, set] = useState(state.settings),
    [error, fail] = useState(""),
    [day, choose] = useState("1"),
    [date, pick] = useState(""),
    [meals, food] = useState(rangeText(s.meals));
  const put = (p: Partial<Settings>) => set({ ...s, ...p });
  const time = (label: string, k: "wake" | "sleep" | "start" | "recovery") => (
    <label>
      {label}
      <input
        type="time"
        required
        value={clock(s[k])}
        onChange={(e) => put({ [k]: minutes(e.target.value) })}
      />
    </label>
  );
  const number = (
    label: string,
    k:
      | "travel"
      | "chunk"
      | "rest"
      | "checkAfter"
      | "lead"
      | "focusLead"
      | "snooze",
    min: number,
    max: number,
  ) => (
    <label>
      {label}
      <input
        required
        type="number"
        min={min}
        max={max}
        value={s[k]}
        onChange={(e) => put({ [k]: +e.target.value })}
      />
    </label>
  );
  const list = (k: "groups" | "projects") => (
    <section>
      <h2>{k === "groups" ? "Groups" : "Projects"}</h2>
      {s[k].map((v, i) => (
        <div key={i} className="row">
          <span className={"dot c" + (i % 7)} />
          <input
            aria-label={k + " name"}
            required
            maxLength={100}
            value={v}
            onChange={(e) =>
              put({ [k]: s[k].map((x, j) => (j === i ? e.target.value : x)) })
            }
          />
          <button
            type="button"
            disabled={state.tasks.some(
              (t) =>
                (k === "groups" ? t.group : t.project) === state.settings[k][i],
            )}
            onClick={() => put({ [k]: s[k].filter((_, j) => i !== j) })}
          >
            Remove
          </button>
        </div>
      ))}
      <button type="button" onClick={() => put({ [k]: [...s[k], ""] })}>
        + Add {k.slice(0, -1)}
      </button>
    </section>
  );
  const entry = date
    ? s.exceptions[date]
    : s.week[day as keyof Settings["week"]];
  const update = (value: Exclude<typeof entry, undefined>) =>
    date
      ? put({ exceptions: { ...s.exceptions, [date]: value } })
      : put({ week: { ...s.week, [day]: value } });
  return (
    <form
      className="preferences"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const next = { ...s, meals: ranges(meals) };
          if (!s.groups.length || new Set(s.groups).size !== s.groups.length)
            throw Error("Use unique group names.");
          if (!(
            s.wake <= s.start &&
            s.start < s.recovery &&
            s.recovery < s.sleep
          ))
            throw Error("Check the order of your daily anchors.");
          fail("");
          saveSettings(next);
        } catch (err) {
          fail((err as Error).message);
        }
      }}
    >
      {groups ? (
        <>
          {list("groups")}
          {list("projects")}
          <p>Reassign tasks before removing or renaming a group in use.</p>
        </>
      ) : (
        <>
          <section>
            <h2>Daily anchors</h2>
            <p>Asia/Kolkata · durations in minutes</p>
            <div className="form">
              {time("Wake & day boundary", "wake")}
              {time("First block", "start")}
              {time("Exercise & recovery", "recovery")}
              {time("Sleep", "sleep")}
              {number("Focus limit", "chunk", 15, 180)}
              {number("Break", "rest", 5, 60)}
              {number("Preparation & travel", "travel", 0, 240)}
              <label>
                First group
                <select
                  value={s.first}
                  onChange={(e) => put({ first: e.target.value })}
                >
                  <option value="">No preference</option>
                  {s.groups.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label className="wide">
                Parallel study label or topic
                <input
                  value={s.parallel}
                  onChange={(e) => put({ parallel: e.target.value })}
                />
              </label>
              <label className="wide">
                Meal breaks
                <input value={meals} onChange={(e) => food(e.target.value)} />
              </label>
            </div>
            <p>Active recovery days · gym on other days</p>
            <div className="row wrap">
              {days.map((x, i) => (
                <label key={i} className="check">
                  <input
                    type="checkbox"
                    checked={s.recoveryDays.includes(i)}
                    onChange={(e) =>
                      put({
                        recoveryDays: e.target.checked
                          ? [...s.recoveryDays, i]
                          : s.recoveryDays.filter((n) => n !== i),
                      })
                    }
                  />
                  {x.slice(0, 3)}
                </label>
              ))}
            </div>
          </section>
          <section>
            <h2>College timetable</h2>
            <p>
              Unset days have no reserved classes. A dated exception overrides
              the weekday.
            </p>
            <div className="form">
              <label>
                Weekday
                <select
                  value={day}
                  onChange={(e) => {
                    choose(e.target.value);
                    pick("");
                  }}
                >
                  {days.map((x, i) => (
                    <option value={i} key={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Exception date
                <input
                  type="date"
                  value={date}
                  onChange={(e) => pick(e.target.value)}
                />
              </label>
            </div>
            <p>
              {entry
                ? rangeText([[entry.start, entry.end]])
                : entry === null
                  ? "No college"
                  : "Unset"}
            </p>
            <div className="form" key={date + day + String(entry === null)}>
              <label>
                Class hours
                <input
                  id="hours"
                  defaultValue={
                    entry ? rangeText([[entry.start, entry.end]]) : ""
                  }
                  placeholder="HH:MM-HH:MM"
                />
              </label>
              <label>
                Free periods
                <input
                  id="free"
                  defaultValue={rangeText(entry?.free ?? [])}
                  placeholder="HH:MM-HH:MM"
                />
              </label>
            </div>
            <div className="row wrap">
              <button
                type="button"
                className="outline"
                onClick={() => {
                  try {
                    const read = (id: string) =>
                      ranges(
                        (document.getElementById(id) as HTMLInputElement).value,
                      );
                    const periods = read("hours"),
                      free = read("free");
                    if (periods.length !== 1)
                      throw Error("Enter a single class range.");
                    const [[start, end]] = periods;
                    if (free.some(([a, b]) => a < start || b > end))
                      throw Error("Free periods must fall within class hours.");
                    update({ start, end, free });
                    fail("");
                  } catch (e) {
                    fail((e as Error).message);
                  }
                }}
              >
                Set hours
              </button>
              <button type="button" onClick={() => update(null)}>
                No college
              </button>
              {date && (
                <button
                  type="button"
                  onClick={() => {
                    const exceptions = { ...s.exceptions };
                    delete exceptions[date];
                    put({ exceptions });
                  }}
                >
                  Remove exception
                </button>
              )}
            </div>
            {Object.keys(s.exceptions).map((d) => (
              <button type="button" key={d} onClick={() => pick(d)}>
                {d}
              </button>
            ))}
          </section>
          <section>
            <h2>Reminders</h2>
            <p>
              Quiet from {clock(s.sleep)} to {clock(s.wake)}. Delivery may
              depend on network and OS settings.
            </p>
            <div className="form">
              {(Object.keys(s.alerts) as (keyof Settings["alerts"])[]).map(
                (k) => (
                  <label className="check" key={k}>
                    <input
                      type="checkbox"
                      checked={s.alerts[k]}
                      onChange={(e) =>
                        put({ alerts: { ...s.alerts, [k]: e.target.checked } })
                      }
                    />
                    {
                      {
                        morning: "Morning plan",
                        focus: "Block start",
                        checkin: "Progress check-in",
                        deadline: "Upcoming deadline",
                        overdue: "Overdue",
                        review: "Daily review",
                      }[k]
                    }
                  </label>
                ),
              )}
              {number("Deadline lead", "lead", 0, 1440)}
              {number("Focus lead", "focusLead", 0, 60)}
              {number("Check in after", "checkAfter", 5, 240)}
              {number("Snooze", "snooze", 5, 240)}
            </div>
            <SystemNotifications />
          </section>
          <section>
            <h2>Sync</h2>
            <p>
              Last companion sync ·{" "}
              {state.synced
                ? new Date(state.synced).toLocaleString()
                : "No sync yet"}
            </p>
            <p>
              {state.tasks.filter((t) => t.completed).length} waiting for local
              archive
            </p>
            {!dev && (
              <button type="button" onClick={logout}>
                Sign out & clear this device
              </button>
            )}
          </section>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button className="primary">Save changes</button>
      </footer>
    </form>
  );
}
