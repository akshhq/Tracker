import image1 from "./assets/front.webp";
import image2 from "./assets/front-lit.webp";
import image3 from "./assets/back.webp";
import image4 from "./assets/back-lit.webp";
import image5 from "./assets/front-large.webp";
import image6 from "./assets/front-large-lit.webp";
import image7 from "./assets/back-large.webp";
import image8 from "./assets/back-large-lit.webp";
import { svg } from "./svg.js";
export default function mount() {
  /* The body: a dark figure, and the same figure lit in the look's color inside the trained muscles only.
   Drawn once, then only its light changes, so nothing jumps when a screen is redrawn. */
  (function () {
    "use strict";
    var A = window.WP.app,
      h = A.h,
      T = window.WP.train,
      BODY = window.BODY,
      uid = 0;
    var PICS = {
      front: [image1, image2],
      back: [image3, image4],
      "front-big": [image5, image6],
      "back-big": [image7, image8],
    };
    function figure(side, lit, big, label) {
      return h("div.fig", {
        key: "fig-" + (big ? side : "one"),
        "data-own": 1,
        "data-fig": side + (big ? "-big" : ""),
        "data-lit": JSON.stringify(lit),
        role: "img",
        "aria-label": label,
      });
    }
    function light(el) {
      var kind = el.getAttribute("data-fig"),
        raw = el.getAttribute("data-lit"),
        side = kind.replace("-big", ""),
        big = kind !== side,
        lit = JSON.parse(raw),
        B = BODY[side],
        ox = side === "back" ? 724 : 0,
        id,
        fresh = false;
      if (el._kind !== kind) {
        el._kind = kind;
        id = "b" + ++uid + "-";
        fresh = true;
        var attrs = { x: 36 + ox, y: 72, width: 652, height: 1298 };
        var figure = svg("svg", {
            viewBox: 36 + ox + " 72 652 1298",
            "aria-hidden": true,
          }),
          highlight = svg("g", { class: "lit" }),
          hits = svg("g", { class: "hits" });
        figure.append(
          svg("image", { ...attrs, href: PICS[kind][0] }),
          highlight,
        );
        Object.keys(B)
          .filter((m) => Object.hasOwn(T.MUSCLES, m))
          .forEach((m) => {
            const clip = svg("clipPath", { id: id + m }),
              region = svg("g", { class: "m", "data-m": m });
            clip.append(svg("path", { d: B[m] }));
            region.append(
              svg("image", {
                ...attrs,
                href: PICS[kind][1],
                "clip-path": "url(#" + id + m + ")",
              }),
              svg("path", { class: "tint", d: B[m] }),
            );
            highlight.append(clip, region);
            if (big) {
              const path = svg("path", { "data-m": m, d: B[m] }),
                title = svg("title", {});
              title.textContent = "Add an exercise for " + T.MUSCLES[m];
              path.append(title);
              hits.append(path);
            }
          });
        if (big) figure.append(hits);
        el.replaceChildren(figure);
      }
      if (el._raw === raw && !fresh) return;
      el._raw = raw;
      Array.prototype.forEach.call(el.querySelectorAll(".m"), function (g) {
        var v = lit[g.getAttribute("data-m")] || 0;
        g.style.opacity = v;
        g.style.visibility = v ? "" : "hidden";
      });
    }
    A.figure = figure;
    A.lightUp = function (box) {
      Array.prototype.forEach.call(box.querySelectorAll("[data-fig]"), light);
    };
  })();
}
