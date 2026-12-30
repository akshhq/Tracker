import "./style.css";
import dates from "./dates.js";
import spelling from "./spelling.js";
import parse from "./parse.js";
import commands from "./commands.js";
import calendar from "./calendar.js";
import training from "./training.js";
import storage from "./storage.js";
import glass from "./glass.js";
import water from "./water.js";
import shell from "./shell.js";
import muscles from "./muscles.js";
import figure from "./figure.js";
import input from "./input.js";
import today from "./today.js";
import workout from "./workout.js";
import week from "./week.js";
import more from "./more.js";
// A workspace owns one set of tools. No credentials or state are placed on window.
export function mount(options) {
  const lifetime = new AbortController();
  const timers = new Set();
  const host = {
    ...options,
    root: document.getElementById("dailyTools"),
    cleanup(fn) {
      lifetime.signal.addEventListener("abort", fn, { once: true });
    },
    listen(target, name, fn, opts) {
      target.addEventListener(name, fn, {
        ...(typeof opts === "boolean" ? { capture: opts } : opts),
        signal: lifetime.signal,
      });
    },
    interval(fn, ms) {
      const id = setInterval(fn, ms);
      timers.add(id);
      return id;
    },
    stop(id) {
      timers.delete(id);
      clearInterval(id);
    },
  };
  dates(host);
  spelling(host);
  parse(host);
  commands(host);
  calendar(host);
  training(host);
  storage(host);
  glass(host);

  water(host);
  shell(host);
  muscles(host);
  figure(host);
  input(host);
  today(host);
  workout(host);
  week(host);
  more(host);

  const { app, store } = host.WP;
  function publish() {
    const items = store.get().items.filter((it) => !host.isTask(it.id));
    const earlier = app.overdue().filter((o) => !host.isTask(o.item.id));
    host.publish({
      name: store.get().profile.name.trim(),
      earlier,
      carry: () => {
        const undo = app.change(() => {
          for (const entry of earlier) {
            const item = entry.item;
            if (item.end)
              item.end = host.WP.dates.addDays(
                item.end,
                host.WP.dates.diffDays(item.date, app.today()),
              );
            item.date = app.today();
          }
        });
        app.toast("Moved to today", undo);
      },
      items,
      day: app.occurrences(host.day).filter((o) => !host.isTask(o.item.id)),
      countdown: !!store.get().focus.active,
      open: app.editItem,
      toggle: app.act.toggle,
    });
  }
  app.views.none = { render: (box) => box.replaceChildren() };
  store.on(publish);
  store.refreshTasks();
  app.start();
  return {
    receive: store.receive,
    refresh: store.refreshTasks,
    show(view, day) {
      if (day !== host.day) {
        host.day = day;
        publish();
      }
      if (app.ui.view !== view) app.go(view, { route: true });
    },
    dispose() {
      lifetime.abort();
      timers.forEach(clearInterval);
      document.title = "Tracker";
    },
  };
}
