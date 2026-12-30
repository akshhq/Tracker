export default function mount(host) {
  /* Quick-entry feedback. */
  (function () {
    "use strict";
    var WP = (host.WP = host.WP || {});
    var calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    /* ---- pieces of glass fly from the sentence box to where each thing landed ---- */
    function fly(from, pieces, done) {
      pieces = pieces.filter(function (p) {
        return p.target && p.target.isConnected;
      });
      if (calm.matches || !pieces.length || !from.width) {
        if (done) done();
        return;
      }
      var x0 = from.left + 18,
        hh = Math.min(from.height * 0.82, 52),
        left = pieces.length;
      pieces.forEach(function (p, i) {
        var g = document.createElement("div");
        g.className = "drop";
        g.textContent =
          p.text.length > 34 ? p.text.slice(0, 32) + "\u2026" : p.text;
        g.style.height = hh + "px";
        host.root.appendChild(g);
        var w = g.offsetWidth,
          r = p.target.getBoundingClientRect(),
          y0 = from.top + (from.height - hh) / 2;
        if (x0 + w > from.right) x0 = from.left + 18;
        g.style.left = x0 + "px";
        g.style.top = y0 + "px";
        var small = p.small || r.width < w * 0.8,
          end = small ? 0.3 : Math.min(1, Math.max(0.5, r.width / w));
        var dx =
            r.left +
            (small
              ? r.width / 2 - w / 2
              : Math.min(12, r.width * 0.04) - (w - w * end) / 2) -
            x0,
          dy = r.top + r.height / 2 - hh / 2 - y0;
        x0 += w + 10;
        /* the landing spot is dimmed by an animation of its own, never by a style left on it, so whatever
         happens (leaving the screen, a redraw, a cancelled flight) it always ends fully visible */
        var total = 900 + Math.min(i, 6) * 90 + 220;
        if (p.target.getAnimations)
          p.target.getAnimations().forEach(function (old) {
            if (old.id === "landing") old.cancel();
          });
        var dim = p.target.animate(
          [
            { opacity: 0.15, offset: 0 },
            { opacity: 0.15, offset: (total - 220) / total },
            { opacity: 1, offset: 1 },
          ],
          { duration: total, easing: "linear" },
        );
        dim.id = "landing";
        var a = g.animate(
          [
            { transform: "scale(.9)", opacity: 0, offset: 0 },
            {
              transform: "scale(1)",
              opacity: 1,
              offset: 0.14,
              easing: "cubic-bezier(.77,0,.175,1)",
            },
            {
              transform:
                "translate(" + dx + "px," + dy + "px) scale(" + end + ")",
              opacity: 1,
              offset: 0.88,
            },
            {
              transform:
                "translate(" +
                dx +
                "px," +
                dy +
                "px) scale(" +
                end * (small ? 0.5 : 1) +
                ")",
              opacity: 0,
              offset: 1,
            },
          ],
          { duration: 900, delay: Math.min(i, 6) * 90, fill: "both" },
        );
        a.onfinish = a.oncancel = function () {
          g.remove();
          if (--left === 0 && done) done();
        };
      });
    }

    WP.glass = { fly: fly, calm: calm };
  })();
}
