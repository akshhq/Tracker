import { svg } from "./svg.js";
export default function mount(host) {
  /* Today: sentence box with live preview, the day's plan, water glass,
   habits, focus tile and the next 14 days. */
  (function () {
    "use strict";
    var WP = host.WP,
      A = WP.app,
      h = A.h,
      icon = A.icon,
      D = WP.dates,
      S = WP.store,
      P = WP.parse,
      T = WP.train,
      ui = A.ui;
    var root = null,
      el = {},
      glass = null,
      lastFrac = null,
      recog = null,
      focusOn = null,
      sizing = false,
      saying = false;
    /* speaking only shows where the browser can really allow it: not on a plain http address */
    var SR =
      (window.isSecureContext || location.protocol === "file:") &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    var EXAMPLES = [
      "gym at 8, call Sam tomorrow",
      "dentist Jan 14 at 2pm for 45 min",
      "read 20 pages every day",
    ];
    var rd = A.reader({
      id: "say",
      draft: "say",
      date: viewDay,
      commands: true,
      names: true,
      redraw: function () {
        preview();
      },
      focus: function () {
        el.say.focus();
      },
    });

    function viewDay() {
      return ui.day || A.today();
    }

    function mount() {
      glass = WP.water.create();

      el.say = h("input", {
        id: "say",
        type: "text",
        "aria-label": "Type your day in one sentence",
        placeholder: "Type your day in one sentence",
        autocomplete: "off",
        enterkeyhint: "done",
        dir: "auto",
        maxlength: 1500,
        value: rd.text,
        oninput: function () {
          A.closePop();
          read();
        },
      });
      el.mic = h(
        "button.mic",
        {
          type: "button",
          "aria-label": "Speak your day",
          "aria-pressed": "false",
          hidden: !SR,
          onclick: speak,
        },
        icon("mic"),
      );
      el.ask = h(
        "form.ask.glass.lens",
        { id: "ask", "data-blur": 3, onsubmit: submit },
        el.say,
        el.mic,
        h("button.add", { type: "submit", text: "Add" }),
      );
      el.note = h("div.note", { id: "note", "aria-live": "polite" });
      /* water */
      el.amount = h("span.amount");
      el.tap = h(
        "button.glass-tap",
        {
          type: "button",
          onclick: function () {
            addWater(A.glassMl());
          },
        },
        glass.el,
      );
      el.state = h("p.water-state");
      el.sizes = h("div.sizes");
      el.water = h(
        "section.panel.glass.lens.water",
        { "aria-label": "Water" },
        h("div.head", null, h("h2", { text: "Water" }), el.amount),
        el.tap,
        el.state,
        el.sizes,
      );
      el.workout = h("section.panel.glass.lens.tworkout", {
        "aria-label": "Workout",
      });
      el.habits = h("section.panel.glass.lens.thabits", {
        "aria-label": "Habits today",
      });
      el.focus = h("section.panel.glass.lens.tfocus", {
        "aria-label": "Focus",
      });
      el.days = h("section.days.glass.lens", { "aria-label": "Next 14 days" });
      host.cleanup(() => recog?.abort());
      root = h(
        "div.todayview",
        null,
        h("div.top", null, el.ask, el.note),
        h(
          "div.shelf",
          null,
          el.workout,
          el.water,
          h("div.side", null, el.habits, el.focus),
        ),
        el.days,
      );
      /* an empty part of these cards leads to the screen they belong to */
      [
        [el.workout, "workout"],
        [el.water, "habits"],
        [el.habits, "habits"],
        [el.focus, "focus"],
      ].forEach(function (x) {
        x[0].addEventListener("click", function (e) {
          if (
            !e.target.closest("button, input, a, .ed, .tick") &&
            !A.editing() &&
            !(sizing && x[1] === "habits" && x[0] === el.water) &&
            e.target.isConnected
          )
            A.go(x[1]);
        });
      });
    }
    /* ---- sentence box ---- */
    function read() {
      rd.text = el.say.value;
      rd.keep();
      preview();
    }
    function preview() {
      var list = rd.list();
      if (list) {
        saying = false;
        A.patch(el.note, list);
      } else if (!saying) A.patch(el.note);
    }
    function say(msg, undo, extra) {
      saying = true;
      A.patch(
        el.note,
        h(
          "p.said",
          { key: "said" + Date.now() },
          msg,
          undo
            ? h("button.link", {
                type: "button",
                text: "Undo",
                "data-undo": true,
                onclick: function () {
                  undo();
                  saying = false;
                  A.patch(el.note);
                  el.say.focus();
                },
              })
            : null,
          extra || null,
        ),
      );
    }
    function hint() {
      say(
        "Try something like:",
        null,
        h("button.link", {
          type: "button",
          text: EXAMPLES[0],
          onclick: function () {
            fill(EXAMPLES[0]);
          },
        }),
      );
    }
    function fill(text) {
      el.say.value = text;
      read();
      el.say.focus();
    }
    function landing(id, date) {
      const day = date && el.days.querySelector('[data-day="' + date + '"] em');
      return {
        target: day || el.days,
        small: true,
      };
    }
    function submit(e) {
      e.preventDefault();
      if (recog) recog.stop();
      rd.text = el.say.value;
      var got = rd.take(),
        first;
      if (got && got.ask) {
        first = el.note.querySelector(".ask-which .chip");
        if (first) first.focus();
        return;
      }
      if (!got) {
        if (el.say.value.trim())
          say("That needs a few more words, like: dentist tomorrow at 5");
        else hint();
        el.say.focus();
        return;
      }
      var res = got.list,
        box = el.ask.getBoundingClientRect(),
        t = A.today(),
        before = A.waterOn(t),
        adds = [];
      if (
        res.some(function (r) {
          return r.kind === "water";
        })
      )
        ui.pour = "pour";
      /* what is moved flies from where it was */
      res.forEach(function (r) {
        var c = r.kind === "change" && r.choices[r.pick || 0];
        if (c && r.verb === "move") {
          var was, day;
          if (!was && c.date) {
            day = el.days.querySelector('[data-day="' + c.date + '"]');
            was = day && day.getBoundingClientRect();
          }
          r._from =
            was && was.top > 0 && was.top < window.innerHeight ? was : box;
        }
      });
      var undo = A.act.run(res),
        line = A.told(res);
      el.say.value = "";
      rd.clear();
      res.forEach(function (r) {
        var to, hid;
        if (r.kind === "sets")
          adds.push({
            text: r.groups[0].ex.name,
            target: el.workout.querySelector(".figbtn"),
            small: true,
          });
        else if (r.kind === "water")
          adds.push({ text: "Water", target: el.tap, small: true });
        else if (r.kind === "change") {
          if (r.verb !== "move") return;
          to = landing(r._id, r.to.date);
          WP.glass.fly(r._from, [
            {
              text: r.choices[r.pick || 0].title,
              target: to.target,
              small: to.small,
            },
          ]);
        } else if (r.asHabit) {
          hid = el.habits.querySelector('[data-hid="' + r._id + '"]');
          adds.push({ text: r.title, target: hid || el.habits, small: !hid });
        } else {
          to = landing(r._id, r.date);
          adds.push({ text: r.title, target: to.target, small: to.small });
        }
      });
      say(line + ".", undo);
      WP.glass.fly(box, adds.slice(0, 12));
      celebrateIfReached(before);
    }
    function speak() {
      if (recog) {
        recog.stop();
        return;
      }
      try {
        recog = new SR();
        recog.lang = navigator.language || "en-US";
        recog.interimResults = true;
        recog.onresult = function (e) {
          var txt = "",
            i;
          for (i = 0; i < e.results.length; i++)
            txt += e.results[i][0].transcript;
          el.say.value = txt;
          read();
        };
        recog.onerror = function (e) {
          if (e.error === "not-allowed" || e.error === "service-not-allowed")
            say(
              "The microphone is off for this page. Allow it from the icon beside the web address, or type instead.",
            );
          else if (e.error !== "aborted" && e.error !== "no-speech")
            say("Could not hear that. Try typing it.");
        };
        recog.onend = function () {
          recog = null;
          el.mic.setAttribute("aria-pressed", "false");
          el.say.focus();
        };
        recog.start();
        el.mic.setAttribute("aria-pressed", "true");
      } catch {
        recog = null;
        el.mic.hidden = true;
      }
    }

    /* ---- water ---- */
    function addWater(ml) {
      var before = A.act.addWater(ml);
      celebrateIfReached(before);
    }
    function celebrateIfReached(before) {
      var p = A.profile(),
        now = A.waterOn(A.today());
      if (before < p.target - 0.5 && now >= p.target - 0.5) glass.celebrate();
    }
    function unitText(ml) {
      return A.fmtWater(ml, true);
    }
    function readWater(v, min, max, what) {
      var ml = P.amount(v, A.profile().unit);
      if (ml == null)
        return (
          "Type an amount, like " +
          (A.profile().unit === "oz" ? "40 or 1.2 L." : "900 or 1.2 L.")
        );
      if (ml < min || ml > max)
        return (
          what +
          " has to be between " +
          unitText(min) +
          " and " +
          unitText(max) +
          "."
        );
      return ml;
    }
    /* shared with Habits, where the same numbers show */
    function editWater(date, key, show) {
      var now = A.num(A.waterShown(date));
      return A.edit({
        key: key,
        text: now,
        show: show || h("b", { text: now }),
        value: now,
        label:
          "Water " +
          D.label(date, A.today()).toLowerCase() +
          " in " +
          A.profile().unit,
        kind: "num",
        max: 12,
        title: "Set the exact amount",
        save: function (v) {
          var ml = v ? readWater(v, 0, 30000, "Water") : 0,
            before = A.waterOn(date),
            today = date === A.today();
          if (typeof ml === "string") return ml;
          if (today) ui.pour = ml > before ? "pour" : "drain";
          A.toast("Water set to " + unitText(ml), A.act.setWater(date, ml));
          if (today && ui.view === "today") celebrateIfReached(before);
        },
      });
    }
    function editTarget(key, show) {
      var p = A.profile(),
        now = A.fmtWater(p.target);
      return A.edit({
        key: key,
        text: now + " " + p.unit,
        show: show,
        value: now,
        label: "Daily target",
        kind: "num",
        max: 12,
        title: "Change the daily target",
        save: function (v) {
          var ml = readWater(v, 100, 20000, "The target");
          if (typeof ml === "string") return ml;
          A.toast(
            "Target is " + unitText(ml),
            A.change(function (s) {
              s.profile.target = ml;
            }),
          );
        },
      });
    }
    A.editWater = editWater;
    A.editTarget = editTarget;
    function editSize(i) {
      var p = A.profile(),
        glassOne = i < 0,
        n = glassOne ? p.glass[p.unit] : p.sizes[p.unit][i],
        word = (glassOne ? "" : "+") + A.num(n);
      return A.edit({
        key: "size" + i,
        text: word,
        value: A.num(n),
        label: glassOne
          ? "A full glass in " + p.unit
          : "Button " + (i + 1) + " in " + p.unit,
        kind: "num",
        max: 12,
        cls: glassOne ? "" : "btn small",
        save: function (v) {
          var ml = readWater(v, 1, 5000, "It");
          if (typeof ml === "string") return ml;
          var x =
            p.unit === "oz"
              ? Math.round((ml / P.OZ) * 10) / 10
              : Math.round(ml);
          A.toast(
            "Saved",
            A.change(function (s) {
              if (glassOne) s.profile.glass[p.unit] = x;
              else s.profile.sizes[p.unit][i] = x;
            }),
          );
        },
      });
    }
    function drawWater() {
      var p = A.profile(),
        t = A.today(),
        amt = A.waterOn(t),
        frac = amt / p.target,
        hit = amt >= p.target - 0.5,
        any = (S.get().water[t] || []).length > 0,
        one = unitText(A.glassMl());
      A.patch(
        el.amount,
        h("span.now", { key: "a" }, editWater(t, "wamt")),
        h("span.of", { key: "b" }, " of ", editTarget("wtgt")),
      );
      el.tap.setAttribute("aria-label", "Add a glass of water, " + one);
      el.tap.title = "Add " + one;
      A.patch(
        el.state,
        sizing
          ? ["A full glass is ", editSize(-1), " " + p.unit]
          : hit
            ? "Target reached"
            : amt
              ? A.num(
                  Math.max(
                    0,
                    Math.round((A.inUnit(p.target) - A.waterShown(t)) * 10) /
                      10,
                  ),
                ) +
                " " +
                p.unit +
                " to go"
              : "Tap to add " + one,
      );
      el.state.classList.toggle("hit", hit && !sizing);
      A.patch(
        el.sizes,
        A.waterSizes().map(function (ml, i) {
          if (sizing) return editSize(i);
          return h("button.btn.small", {
            type: "button",
            key: "ws" + i,
            "aria-label": "Add " + unitText(ml),
            text: "+" + A.fmtWater(ml),
            "data-fk": "w" + Math.round(ml),
            onclick: function () {
              addWater(ml);
            },
          });
        }),
        sizing
          ? h(
              "button.btn.small.solid",
              {
                type: "button",
                "data-fk": "wsized",
                onclick: function () {
                  sizing = false;
                  A.redraw();
                },
              },
              "Done",
            )
          : h(
              "span.tools",
              { key: "tools" },
              h(
                "button.icon-btn.small",
                {
                  type: "button",
                  disabled: !any,
                  "data-fk": "wundo",
                  title: "Take back the last one",
                  "aria-label": "Take back the last one",
                  onclick: A.act.undoWater,
                },
                icon("undo"),
              ),
              h(
                "button.icon-btn.small.faint",
                {
                  type: "button",
                  "data-fk": "wsize",
                  title: "Change these sizes",
                  "aria-label": "Change the glass and button sizes",
                  onclick: function () {
                    sizing = true;
                    A.redraw();
                    var b = el.sizes.querySelector(".ed-b");
                    if (b) b.focus();
                  },
                },
                icon("pencil"),
              ),
            ),
      );
      var f = Math.min(1, frac);
      if (lastFrac === null) glass.set(f, "still");
      else if (Math.abs(f - lastFrac) > 1e-6)
        glass.set(f, ui.pour === "pour" && f > lastFrac ? "pour" : "drain");
      else if (ui.pour === "pour") glass.set(f, "pour");
      lastFrac = f;
      ui.pour = null;
    }

    /* ---- habits and focus tiles ---- */
    function drawHabits() {
      var t = A.today(),
        all = S.get().habits,
        list = all.filter(function (hb) {
          return D.scheduled(hb, t);
        }),
        doneN = list.filter(function (hb) {
          return hb.log[t];
        }).length;
      A.patch(
        el.habits,
        h(
          "div.head",
          null,
          h(
            "h2",
            null,
            h("button.headlink", {
              type: "button",
              text: "Habits",
              "data-fk": "hgo",
              onclick: function () {
                A.go("habits");
              },
            }),
          ),
          h("span.meta", {
            text: list.length ? doneN + " of " + list.length : "",
          }),
        ),
        list.length
          ? h(
              "ul.list.scroll",
              { "data-sk": "thabits" },
              list.map(function (hb) {
                var n = D.streak(hb, t),
                  on = !!hb.log[t];
                return h(
                  "li.item" + (on ? ".done" : ""),
                  { key: "hb-" + hb.id, "data-hid": hb.id },
                  h(
                    "button.tick",
                    {
                      type: "button",
                      role: "checkbox",
                      "aria-checked": String(on),
                      "aria-label": hb.name,
                      "data-fk": "hb-" + hb.id,
                      onclick: function () {
                        A.act.toggleHabit(hb.id, t);
                      },
                    },
                    icon("check"),
                  ),
                  A.editHabit(hb, "th"),
                  h(
                    "button.item-open",
                    {
                      type: "button",
                      "data-fk": "ho-" + hb.id,
                      title: "Open",
                      "aria-label": "Open " + hb.name,
                      onclick: function () {
                        ui.habitEdit = {
                          id: hb.id,
                          name: hb.name,
                          days: hb.days.length
                            ? hb.days.slice()
                            : [0, 1, 2, 3, 4, 5, 6],
                        };
                        A.go("habits");
                      },
                    },
                    icon("more"),
                  ),
                  h("time.item-when", {
                    title: n
                      ? n + (n === 1 ? " day" : " days") + " in a row"
                      : null,
                    text: n ? String(n) : "",
                  }),
                );
              }),
            )
          : h(
              "div.empty",
              null,
              h("button.example", {
                type: "button",
                "data-fk": "hadd",
                text: all.length ? "None today" : "Add a habit",
                onclick: function () {
                  A.go("habits");
                  var i = all.length
                    ? null
                    : A.$("view").querySelector("input");
                  if (i) i.focus();
                },
              }),
            ),
      );
    }
    /* the numbers under the ring choose a length, the ring starts it. While it runs the ring empties. */
    function ring(frac) {
      const s = svg("svg", { viewBox: "0 0 120 120", "aria-hidden": true }),
        c = { cx: 60, cy: 60, r: 54 };
      s.append(
        svg("circle", { ...c, class: "t" }),
        svg("circle", {
          ...c,
          class: "a",
          pathLength: 100,
          "stroke-dasharray":
            (Math.max(0, Math.min(1, frac)) * 100).toFixed(2) + " 101",
          transform: "rotate(-90 60 60)",
        }),
      );
      return s;
    }
    function drawFocus() {
      var st = A.focus.state(),
        tot = A.focusTotals(),
        lens = A.profile().lengths,
        n = ui.focusLen,
        at = lens.indexOf(n);
      focusOn = !!st;
      A.patch(
        el.focus,
        h(
          "div.fdial" + (st ? ".on" : "") + (st && st.paused ? ".paused" : ""),
          { key: "dial" },
          h("div.fring", { key: "ring", "data-own": 1 }),
          h(
            "div.fface",
            { key: "face" },
            st
              ? h("b.clock", { key: "c", text: A.fmtClock(st.left) })
              : h(
                  "div.fset",
                  { key: "g" },
                  h(
                    "button.fgo",
                    {
                      type: "button",
                      key: "go",
                      "data-fk": "fgo-start",
                      title: "Start " + n + " minutes",
                      "aria-label": "Start " + n + " minutes of focus",
                      onclick: function () {
                        A.focus.start(n, null);
                      },
                    },
                    icon("play"),
                  ),
                  A.editFocusLength(at, "tl"),
                ),
            h("button.headlink", {
              type: "button",
              key: "n",
              text: st && st.paused ? "Paused" : "Focus",
              title: tot.today
                ? A.fmtMinutes(tot.today) + " today"
                : "Open Focus",
              "data-fk": "fgo",
              onclick: function () {
                A.go("focus");
              },
            }),
          ),
        ),
        st
          ? h(
              "div.lens3",
              { key: "ctl" },
              h(
                "button.btn.small",
                {
                  type: "button",
                  key: "p",
                  "data-fk": "fpause",
                  title: st.paused ? "Resume" : "Pause",
                  "aria-label": st.paused ? "Resume" : "Pause",
                  onclick: st.paused ? A.focus.resume : A.focus.pause,
                },
                icon(st.paused ? "play" : "pause"),
              ),
              h("button.btn.small", {
                type: "button",
                key: "f",
                "data-fk": "ffinish",
                text: "Finish",
                onclick: A.focus.finish,
              }),
            )
          : /* a length is chosen here and changed by pressing the number in the ring */
            h(
              "div.lens3",
              { key: "pick", role: "group", "aria-label": "Minutes" },
              lens.map(function (m, i) {
                return h("button.btn.small", {
                  type: "button",
                  key: "l" + i,
                  "data-fk": "fs" + i,
                  text: String(m),
                  "aria-pressed": String(m === n),
                  title: m + " minutes",
                  "aria-label": m + " minutes",
                  onclick: function () {
                    ui.focusLen = m;
                    A.redraw();
                  },
                });
              }),
            ),
      );
      el.ring = el.focus.querySelector(".fring");
      el.ring.replaceChildren(ring(st ? 1 - st.frac : 1));
      el.arc = el.ring.querySelector(".a");
      el.clock = el.focus.querySelector(".clock");
    }

    /* ---- workout: the body with the trained muscles lit, today's plan, and the way in ---- */
    function drawWorkout() {
      var t = A.today(),
        w = S.get().workout,
        x = T.sessionOn(w, t),
        plan = T.planOn(w, t),
        live = x && (x.sets.length || !x.done),
        n,
        lit,
        name,
        sub,
        act,
        start;
      var items = live ? x.items : plan && plan !== "rest" ? plan.items : [];
      n = T.setsIn(items);
      lit = x && x.sets.length ? T.body(w, t, 1) : T.planned(w, items);
      if (live && x.sets.length) {
        name = x.name;
        sub = x.done
          ? x.sets.length + (x.sets.length === 1 ? " set done" : " sets done")
          : x.sets.length + " of " + Math.max(n, x.sets.length) + " sets";
        act = x.done ? "See it" : "Continue";
      } else if (items.length) {
        name = live ? x.name : plan.name;
        sub = n === 1 ? T.ex(w, items[0].ex).name : n + " sets";
        act = live ? "Continue" : "Start";
        start = !live;
      } else if (plan === "rest") {
        name = "Rest day";
        sub = "Nothing planned";
        act = "See the week";
      } else if (plan) {
        name = plan.name;
        sub = "No exercises yet";
        act = "Add exercises";
      } else {
        name = "Pick one";
        sub = "Nothing planned";
        act = "Plan it";
      }
      function open() {
        if (start)
          S.change(function (s) {
            T.ensure(s.workout, t, S.uid, Date.now());
          });
        A.go("workout");
      }
      A.patch(
        el.workout,
        h(
          "button.figbtn",
          {
            type: "button",
            key: "fig",
            "aria-label": "Open Workout",
            "data-fk": "wkfig",
            onclick: function () {
              A.go("workout");
            },
          },
          A.figure(T.side(lit), lit, false, "Muscles worked"),
        ),
        h(
          "div.wktext",
          { key: "x" },
          h(
            "h2",
            null,
            h("button.headlink", {
              type: "button",
              text: "Workout",
              "data-fk": "wkgo",
              onclick: function () {
                A.go("workout");
              },
            }),
          ),
          h("b.wkname" + (name.length > 9 ? ".long" : ""), {
            text: name,
            title: name,
            dir: "auto",
          }),
          h("span.wksub", { text: sub }),
          h("button.btn.lit", {
            type: "button",
            "data-fk": "wkact",
            text: act,
            onclick: open,
          }),
        ),
      );
      A.lightUp(el.workout);
    }

    /* ---- next 14 days ---- */
    function drawDays() {
      var t = A.today(),
        sel = viewDay();
      A.patch(
        el.days,
        Array.apply(null, { length: 14 }).map(function (_, i) {
          var d = D.addDays(t, i),
            p = D.parts(d),
            n = A.occurrences(d),
            left = n.filter(function (o) {
              return !o.done;
            }).length,
            name = D.dayName(d);
          return h(
            "button.day" +
              (i === 0 ? ".now" : "") +
              (d === sel && sel !== t ? ".sel" : ""),
            {
              type: "button",
              "data-day": d,
              "data-fk": "day-" + d,
              "aria-pressed": String(d === sel),
              "aria-label":
                D.label(d, t, { long: true }) +
                (name ? ", " + name : "") +
                ", " +
                (n.length
                  ? n.length + (n.length === 1 ? " thing" : " things")
                  : "nothing planned"),
              title:
                D.label(d, null, { long: true, plain: true }) +
                (name ? " \u00b7 " + name : ""),
              onclick: function () {
                A.openDay(d);
              },
            },
            h(
              "small",
              null,
              h("span.wd", { text: i === 0 ? "Today" : D.DAY_SHORT[D.dow(d)] }),
              p.d === 1 && i
                ? h("span.mo", { text: D.MONTH_SHORT[p.m - 1] })
                : null,
            ),
            h("b", { text: p.d }),
            h(
              "em",
              null,
              Array.apply(null, { length: Math.min(n.length, 4) }).map(
                function (_, k) {
                  return h("i" + (k >= left ? ".off" : ""));
                },
              ),
              n.length > 4 ? h("span", { text: "+" + (n.length - 4) }) : null,
            ),
          );
        }),
      );
    }
    function drawTop() {
      const small = host.root.classList.contains("phone");
      el.say.placeholder =
        ui.day && ui.day !== A.today()
          ? "Add to " + D.label(ui.day, A.today(), { long: !small })
          : small
            ? "Type your day"
            : "Type your day in one sentence";
    }

    A.views.today = {
      stopVoice: () => recog?.abort(),
      render: function (box) {
        if (!root) mount();
        if (ui.day && ui.day < A.today()) ui.day = null;
        if (root.parentNode !== box) {
          box.replaceChildren(root);
          lastFrac = null;

          sizing = false;
          if (!el.say.value.trim()) {
            saying = false;
            A.patch(el.note);
          }
        }
        drawTop();

        drawWorkout();
        drawWater();
        drawHabits();
        drawFocus();
        drawDays();
        if (el.say.value.trim()) read();
      },
      minute: function () {
        drawTop();
      },
      reset: function () {
        if (root) {
          el.say.value = "";
          rd.clear();
          saying = false;
          A.patch(el.note);
        }
      },
      focusBeat: function (st) {
        if (!!st !== focusOn) {
          drawFocus();
          return;
        }
        if (st && el.clock) {
          el.clock.textContent = A.fmtClock(st.left);
          el.arc.setAttribute(
            "stroke-dasharray",
            ((1 - st.frac) * 100).toFixed(2) + " 101",
          );
        }
      },
      resize: function () {
        if (glass) glass.redraw();
        if (root) drawTop();
      },
      escape: function (target) {
        if (target === el.say) {
          if (el.say.value) {
            el.say.value = "";
            rd.clear();
            saying = false;
            read();
          } else el.say.blur();
        } else if (sizing) {
          sizing = false;
          A.render();
        } else if (ui.day) {
          ui.day = null;
          A.render();
        }
      },
    };
  })();
}
