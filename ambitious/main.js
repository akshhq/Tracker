import "./style.css";
import dates from "./dates.js";
import spelling from "./spelling.js";
import parse from "./parse.js";
import commands from "./commands.js";
import calendar from "./calendar.js";
import training from "./training.js";
import storage from "./storage.js";
import glass from "./glass.js";
import sky from "./sky.js";
import water from "./water.js";
import shell from "./shell.js";
import muscles from "./muscles.js";
import figure from "./figure.js";
import input from "./input.js";
import today from "./today.js";
import workout from "./workout.js";
import week from "./week.js";
import more from "./more.js";
window.startPlanner = (host) => {
  if (parent === window || window.WP) return;
  dates(host);
  spelling(host);
  parse(host);
  commands(host);
  calendar(host);
  training(host);
  storage(host);
  glass(host);
  sky(host);
  water(host);
  shell(host);
  muscles(host);
  figure(host);
  input(host);
  today(host);
  workout(host);
  week(host);
  more(host);

  window.WP.app.start();
  window.WP.store.refreshTasks();
  return {
    receive: window.WP.store.receive,
    refresh: window.WP.store.refreshTasks,
    resume: () => {
      window.dispatchEvent(new Event("resize"));
      window.WP.app.redraw();
    },
    suspend: () => {
      window.dispatchEvent(new Event("pagehide"));
      document.activeElement?.blur();
    },
  };
};
