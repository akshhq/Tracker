import { createStore, get, set, del } from "idb-keyval";
import {
  applyEdit,
  blank,
  overlaps,
  type Task,
  type State,
  type Edit,
  type Settings,
} from "../core/model";
declare const __API__: string;
const base = __API__,
  db = createStore("tracker:" + location.pathname, "device");
let token = "";
export const dev = import.meta.env.DEV;
type Local = { state: State; queue: Edit[] };
let current: Local | undefined;
let alert = "",
  offline = false,
  login = false;
let publish = () => {};
class Archived extends Error {}
export class PlannerConflict extends Error {}
export const plannerKey = "tracker:" + location.pathname + ":ambitious";
export const plannerRequest = async (body?: unknown) => {
  try {
    return await request("/planner", body);
  } finally {
    if (login) publish();
  }
};
const request = async (path: string, body?: unknown) => {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) {
    login = true;
    throw Error("Sign in to sync.");
  }
  if (path === "/planner" && response.status === 409)
    throw new PlannerConflict();
  if (path === "/task" && response.status === 410)
    throw new Archived("Already archived. Restore a copy from Local history.");
  if (response.status >= 500 || response.status === 429)
    throw new TypeError("Retry later");
  if (!response.ok)
    throw Error((await response.json()).error || "Request failed");
  return response.json();
};
export const signIn = async () => {
  if (location.hash === "#Ambitious%20Planner")
    sessionStorage.setItem("openPlanner", "1");
  else sessionStorage.removeItem("openPlanner");
  if (location.hash === "#Notifications")
    sessionStorage.setItem("openInbox", "1");
  else sessionStorage.removeItem("openInbox");
  const key = crypto.randomUUID() + crypto.randomUUID();
  sessionStorage.setItem("handoff", key);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  const challenge = Array.from(new Uint8Array(digest), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  location.assign(base + "/login?challenge=" + challenge);
};
let chain = Promise.resolve();
function enqueue(fn: () => Promise<void>) {
  chain = chain
    .then(fn)
    .catch((err) => {
      offline = err instanceof TypeError || err.name === "TimeoutError";
      alert = offline ? "Offline · Changes stay on this device" : err.message;
    })
    .finally(() => publish());
  return chain;
}
async function save(local: Local) {
  await set("work", local, db);
  current = local;
  publish();
}
async function refresh() {
  if (login) {
    if (navigator.onLine) offline = false;
    return;
  }
  while (current?.queue.length) {
    const edit = current.queue[0];
    try {
      await request("/task", edit);
    } catch (err) {
      // An acknowledgement on the laptop may have won the race with Undo.
      // Never discard subsequent edits, or silently recreate an archived ID.
      if (
        edit.action === "reopen" &&
        err instanceof Archived &&
        current.queue.length === 1
      ) {
        const state: State = await request("/state");
        if (!state.tasks.some((t) => t.id === edit.id))
          await save({ state, queue: [] });
      }
      throw err;
    }
    await save({ ...current, queue: current.queue.slice(1) });
  }
  const state: State = await request("/state");
  await save({ state, queue: [] });
  offline = false;
  alert = "";
}
export const sync = () => enqueue(refresh);
export const control = (path: string, body: unknown) =>
  enqueue(async () => {
    await request(path, body);
    await refresh();
  });
export const saveSettings = (settings: Settings) =>
  control("/settings", settings);
export function checkItem(task: Task, index: number, checked: boolean) {
  return change(task, (latest) => {
    // A previous checkbox write can still be queued when the next one is tapped.
    if (
      latest.subtasks.length !== task.subtasks.length ||
      latest.subtasks.some(
        (item, i) => item.title !== task.subtasks[i].title,
      ) ||
      latest.subtasks[index]?.done !== task.subtasks[index]?.done
    )
      throw Error("Checklist changed. Review it and try again.");
    return {
      subtasks: latest.subtasks.map((item, i) =>
        i === index ? { ...item, done: checked } : item,
      ),
    };
  });
}
export function change(
  t: Task,
  changes: Partial<Task> | ((latest: Task) => Partial<Task>),
  action?: Edit["action"],
  minutes?: number,
  at = Date.now(),
) {
  return enqueue(async () => {
    if (!current) throw Error("Sign in first.");
    const before = current.state.tasks.find((x) => x.id === t.id);
    let rev = t.rev;
    if (typeof changes === "function") {
      if (!before) throw Error("Task is no longer available.");
      rev = before.rev;
      changes = changes(before);
    }
    const e: Edit = {
      id: t.id,
      rev,
      mutation: crypto.randomUUID(),
      changes,
      action,
      minutes,
      at,
    };
    if ((before?.rev ?? 0) !== e.rev)
      throw Error("Task changed. Open it again.");
    const task = applyEdit(
      before ?? { ...blank(t.group), id: t.id },
      e,
      Date.now(),
    );
    const tasks = [
      ...current.state.tasks.filter((x) => x.id !== task.id),
      task,
    ];
    if (overlaps(tasks))
      throw Error(
        "Time overlaps an existing session. Stop the running task or change the entry.",
      );
    await save({
      state: { ...current.state, tasks },
      queue: [...current.queue, e],
    });
    if (navigator.onLine) await refresh();
    else {
      offline = true;
      alert = "Offline · Changes stay on this device";
    }
  });
}
export function discard() {
  return enqueue(async () => {
    if (!current) return;
    const id = current.queue[0].id;
    const state: State = await request("/state");
    const queue = current.queue.filter((e) => e.id !== id);
    const retained = new Set(queue.map((e) => e.id));
    state.tasks = [
      ...state.tasks.filter((t) => !retained.has(t.id)),
      ...current.state.tasks.filter((t) => retained.has(t.id)),
    ];
    await save({ state, queue });
    await refresh();
  });
}
export function logout() {
  return enqueue(async () => {
    if (JSON.parse(localStorage.getItem(plannerKey) || "null")?.pending)
      throw Error("Sync Ambitious Planner before signing out.");
    if (current?.queue.length)
      throw Error("Resolve pending changes before signing out.");
    try {
      const sub = await subscription();
      if (sub) {
        await sub.unsubscribe();
        await request("/unsubscribe", { endpoint: sub.endpoint });
      }
    } finally {
      try {
        await request("/logout", {});
      } finally {
        token = "";
        current = undefined;
        login = true;
        await del("work", db);
        sessionStorage.removeItem("handoff");
        localStorage.removeItem(plannerKey);
        localStorage.removeItem(plannerKey + ".reminded");
        sessionStorage.removeItem(plannerKey + ".typing");
      }
    }
  });
}
export const view = () => ({ current, login, alert, offline });
export function boot(update: () => void) {
  publish = update;
  enqueue(async () => {
    current = await get("work", db);
    const params = new URLSearchParams(location.hash.slice(1));
    const ticket = params.get("ticket");
    login = !dev;
    if (ticket) {
      const inbox = sessionStorage.getItem("openInbox") === "1";
      const planner = sessionStorage.getItem("openPlanner") === "1";
      sessionStorage.removeItem("openPlanner");
      sessionStorage.removeItem("openInbox");
      history.replaceState(
        null,
        "",
        location.pathname +
          (inbox ? "#Notifications" : planner ? "#Ambitious%20Planner" : ""),
      );
      const key = sessionStorage.getItem("handoff");
      sessionStorage.removeItem("handoff");
      const result = await request("/exchange", { ticket, key });
      token = result.token;
      login = false;
    }
    if (
      !login &&
      !dev &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      const sub = await subscription().catch(() => null);
      if (sub) await request("/subscribe", sub.toJSON()).catch(() => null);
    }
    if (!navigator.onLine && current) {
      offline = true;
      alert = "Offline · Changes stay on this device";
      return;
    }
    await refresh();
  });
  window.addEventListener("online", sync);
  window.addEventListener("offline", () => {
    offline = true;
    alert = "Offline · Changes stay on this device";
    publish();
  });
  setInterval(() => {
    if (
      !document.hidden &&
      navigator.onLine &&
      (!current?.queue.length || offline)
    )
      sync();
  }, 60000);
}
export async function subscription() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window))
    return null;
  return (
    await navigator.serviceWorker.getRegistration()
  )?.pushManager.getSubscription();
}
export function push(op: "enable" | "disable" | "test") {
  return enqueue(async () => {
    if (op === "test") {
      await request("/test", {});
      await refresh();
      alert = "Check Notifications for test delivery status.";
      return;
    }
    if (!("Notification" in window) || !("PushManager" in window))
      throw Error("Push unavailable. Use the inbox here.");
    if (op === "disable") {
      const sub = await subscription();
      if (sub) {
        await request("/unsubscribe", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      alert = "Push is off on this device.";
      return;
    }
    if ((await Notification.requestPermission()) !== "granted")
      throw Error("Permission denied. Reminders are still in your inbox.");
    const key = current?.state.vapid;
    if (!key)
      throw Error(
        "Set up Web Push keys and install the production build first.",
      );
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    await request("/subscribe", sub.toJSON());
    alert = "Push enabled on this device.";
  });
}
