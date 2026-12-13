/* ============================================================
   Parallax backdrop + scroll reveal

   Travel is driven by scroll PROGRESS (0..1), not raw pixels, so the
   full landscape reveal happens across whatever length the page is.
   Each layer declares data-travel in vh — how far it rises between the
   top of the page and the bottom.

   All reads/writes are batched into one rAF frame, listeners are
   passive, nothing queries the DOM per event, and the whole thing
   switches off for prefers-reduced-motion and while the tab is hidden.
   ============================================================ */

(function () {
  "use strict";

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  // On a phone the backdrop is a position:fixed stack of 13 promoted layers.
  // Writing a new transform to all of them on every scroll frame is more than
  // a mobile compositor keeps in step with a fast flick: part of the frame is
  // drawn with the old transforms and part with the new, which tears. Below
  // this width the scene stays put and only the night-to-dawn cross-fade
  // runs - opacity on a few layers, which cannot tear.
  var small = window.matchMedia("(max-width: 760px)");

  /* ---------------- scroll reveal ---------------- */

  // Only armed once JS is confirmed running, so the page stays fully
  // readable if this file fails to load.
  document.documentElement.classList.add("js");

  var revealables = document.querySelectorAll(".reveal");

  function showAll() {
    for (var i = 0; i < revealables.length; i++) revealables[i].classList.add("seen");
  }

  if (reduced.matches || !("IntersectionObserver" in window)) {
    showAll();
  } else {
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          var el = entries[i].target;
          el.classList.add("seen");
          io.unobserve(el);
          // Drop the compositor layer once the card has arrived. Leaving
          // will-change on keeps every card promoted for the life of the
          // page - eight extra layers a phone has to composite on every
          // frame of a fast scroll, long after they stopped moving.
          el.addEventListener("transitionend", function done(ev) {
            if (ev.propertyName !== "transform") return;
            el.style.willChange = "auto";
            el.removeEventListener("transitionend", done);
          });
        }
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    for (var j = 0; j < revealables.length; j++) io.observe(revealables[j]);
  }

  /* ---------------- parallax ---------------- */

  // Queried once. Never inside an event handler.
  var layers = [].map.call(document.querySelectorAll("[data-travel]"), function (el) {
    return {
      el: el,
      travel: parseFloat(el.dataset.travel) || 0,  // vh across the whole page
      mouse: parseFloat(el.dataset.mouse) || 0,    // px of pointer drift
      lastY: null,
      lastX: null
    };
  });

  // Layers whose OPACITY tracks scroll progress - the night/dawn cross-fade.
  var fades = [].map.call(document.querySelectorAll("[data-fade]"), function (el) {
    return {
      el: el,
      dir: el.dataset.fade,                        // "in" | "out"
      from: parseFloat(el.dataset.from) || 0,      // progress where it starts
      to: parseFloat(el.dataset.to) || 1,          // progress where it finishes
      last: null
    };
  });

  if (!layers.length && !fades.length ) return;

  var progress = 0;      // 0 at page top, 1 at page bottom
  var vh = 1;            // viewport height in px
  var mx = 0, my = 0;    // eased pointer offset, -1..1
  var tmx = 0, tmy = 0;  // pointer target
  var ticking = false;
  var running = false;

  function measure() {
    vh = window.innerHeight || document.documentElement.clientHeight;
    var doc = document.documentElement;
    var max = (doc.scrollHeight || 0) - vh;
    var y = window.pageYOffset || doc.scrollTop || 0;
    progress = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
  }

  function paint() {
    ticking = false;

    // ease the pointer so it glides rather than snaps
    mx += (tmx - mx) * 0.10;
    my += (tmy - my) * 0.10;

    for (var i = 0; i < layers.length && !small.matches; i++) {
      var l = layers[i];
      var rise = progress * l.travel * vh / 100;
      var y = Math.round((-rise + my * l.mouse) * 100) / 100;
      var x = Math.round((mx * l.mouse) * 100) / 100;

      // skip the style write entirely when a layer has not moved
      if (y !== l.lastY || x !== l.lastX) {
        l.el.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        l.lastY = y;
        l.lastX = x;
      }
    }

    for (var f = 0; f < fades.length; f++) {
      var d = fades[f];
      var t = (progress - d.from) / (d.to - d.from);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      t = t * t * (3 - 2 * t);                     // smoothstep, no hard start/stop
      var o = Math.round((d.dir === "in" ? t : 1 - t) * 1000) / 1000;
      if (o !== d.last) { d.el.style.opacity = o; d.last = o; }
    }

    // keep going only while the pointer is still settling
    if (Math.abs(tmx - mx) > 0.001 || Math.abs(tmy - my) > 0.001) request();
  }

  function request() {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(paint);
    }
  }

  function onScroll() { measure(); request(); }

  function onPointer(e) {
    tmx = (e.clientX / window.innerWidth) * 2 - 1;
    tmy = (e.clientY / window.innerHeight) * 2 - 1;
    request();
  }

  function start() {
    if (running) return;
    running = true;
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      window.addEventListener("pointermove", onPointer, { passive: true });
    }
    onScroll();
  }

  function stop() {
    if (!running) return;
    running = false;
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onScroll);
    window.removeEventListener("pointermove", onPointer);
    for (var i = 0; i < layers.length; i++) {
      layers[i].el.style.transform = "";
      layers[i].lastY = layers[i].lastX = null;
    }
    // Clearing the inline opacity drops every fading layer back to its CSS
    // default, which is the night state: dawn sky and sun at 0, stars,
    // aurora and moon fully visible. A coherent still scene, not a freeze
    // halfway through a cross-fade.
    for (var k = 0; k < fades.length; k++) {
      fades[k].el.style.opacity = "";
      fades[k].last = null;
    }
  }

  function clearLayers() {
    for (var i = 0; i < layers.length; i++) {
      layers[i].el.style.transform = "";
      layers[i].lastY = layers[i].lastX = null;
    }
  }

  function sync() {
    if (small.matches) clearLayers();
    if (reduced.matches) stop(); else start();
  }
  if (small.addEventListener) small.addEventListener("change", sync);
  else if (small.addListener) small.addListener(sync);

  if (reduced.addEventListener) reduced.addEventListener("change", sync);
  else if (reduced.addListener) reduced.addListener(sync);

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop(); else sync();
  });

  // Late-loading webfonts change page height, which changes progress.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { if (running) onScroll(); });
  }
  window.addEventListener("load", function () { if (running) onScroll(); });

  sync();
})();


/* ============================================================
   Snowball page transition

   Intercepts the PROJECTS link, throws a snowball at it, splashes on
   impact, expands the splash until it covers the viewport, and only
   then navigates. A sessionStorage flag tells the next page to start
   under the snow and wipe it away.

   The link keeps a real href, so with JavaScript off - or reduced
   motion on - it is an ordinary navigation.
   ============================================================ */

(function () {
  "use strict";

  var link = document.querySelector(".to-projects");
  if (!link) return;

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  var THROW = 460;   // ms, ball in flight
  var DIM   = 640;   // ms, screen fading down to black
  var HOLD  = 60;    // ms, held dark before the swap
  var busy  = false;

  function px(n) { return n.toFixed(1) + "px"; }

  link.addEventListener("click", function (e) {
    // let modified clicks (new tab, middle click) behave normally
    if (reduced.matches || busy || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    busy = true;

    var href = link.getAttribute("href");
    var r = link.getBoundingClientRect();
    var tx = r.left + r.width / 2;      // impact point: the link itself
    var ty = r.top + r.height / 2;
    var vw = window.innerWidth, vh = window.innerHeight;

    var stage = document.createElement("div");
    stage.className = "sb-stage";

    // --- the throw: X moves linearly, Y arcs, so the path is a lob ---
    var wrapX = document.createElement("div");
    wrapX.className = "sb-x";
    wrapX.style.setProperty("--throw", THROW + "ms");
    wrapX.style.setProperty("--x0", px(vw * 0.1));
    wrapX.style.setProperty("--x1", px(tx));
    var wrapY = document.createElement("div");
    wrapY.className = "sb-y";
    wrapY.style.setProperty("--throw", THROW + "ms");
    wrapY.style.setProperty("--y0", px(vh + 90));
    wrapY.style.setProperty("--y1", px(ty));
    var ball = document.createElement("div");
    ball.className = "sb-ball";
    ball.style.setProperty("--throw", THROW + "ms");
    ball.style.setProperty("--r", "28px");
    wrapY.appendChild(ball);
    wrapX.appendChild(wrapY);
    stage.appendChild(wrapX);
    document.body.appendChild(stage);

    setTimeout(function () {
      stage.removeChild(wrapX);

      // --- impact: a small spray at the link ---
      for (var i = 0; i < 14; i++) {
        var a = (Math.PI * 2 * i) / 14 + (i % 2 ? 0.2 : -0.2);
        var d = 60 + (i % 5) * 22;
        var f = document.createElement("div");
        f.className = "sb-fleck";
        f.style.setProperty("--sx", px(tx));
        f.style.setProperty("--sy", px(ty));
        f.style.setProperty("--fx", px(Math.cos(a) * d));
        f.style.setProperty("--fy", px(Math.sin(a) * d - 22));
        stage.appendChild(f);
      }

      // --- and the lights go down ---
      var dim = document.createElement("div");
      dim.className = "dimmer";
      dim.style.setProperty("--dim", DIM + "ms");
      document.body.appendChild(dim);

      // Navigate while the screen is fully dark, so the swap itself has
      // nothing visible to stutter through.
      try { sessionStorage.setItem("snowfall", "1"); } catch (err) {}
      setTimeout(function () { window.location.href = href; }, DIM + HOLD);
    }, THROW);
  });
})();


/* ============================================================
   Notes on the diagram boxes

   Hover and keyboard focus show them through CSS alone. This adds what
   CSS cannot: tap to open on a phone (there is no hover), tap anywhere
   else or Escape to close, and a "noted" class once one has been seen,
   which stops its coral swaying.
   ============================================================ */

(function () {
  "use strict";

  [].forEach.call(document.querySelectorAll(".flow-spot"), function (spot) {
    var hit = spot.querySelector(".flow-hit");
    var note = spot.querySelector(".flow-note");  // none on a spot that opens a dialog

    function noted() { spot.classList.add("noted"); }

    function set(open) {
      spot.classList.toggle("open", open);
      hit.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) noted();
    }

    // a fresh hover or focus lifts an earlier Escape
    function wake() { spot.classList.remove("hush"); noted(); }

    // Some devices with a mouse report that they cannot hover - touchscreen
    // laptops, for one - and the CSS :hover rule stays off there. So watch
    // the pointer itself. Touch is left out: it opens by tap.
    function enter(e) { if (e.pointerType === "mouse") { spot.classList.add("hovering"); wake(); } }
    function leave() { spot.classList.remove("hovering"); }
    [hit, note].forEach(function (el) {
      if (!el) return;
      el.addEventListener("pointerenter", enter);
      el.addEventListener("pointerleave", leave);
    });

    hit.addEventListener("focus", wake);

    // A spot can open a dialog instead of a note: the example chart.
    var dialog = document.getElementById(hit.getAttribute("data-dialog") || "");
    if (dialog) {
      var openedAt = 0, armed = false;
      hit.addEventListener("click", function () {
        if (!dialog.open) { dialog.showModal(); openedAt = performance.now(); }
        noted();
      });
      dialog.querySelector(".chart-close").addEventListener("click", function () { dialog.close(); });

      // Close only on a press that starts and ends on the backdrop. A click that
      // merely lands on the dialog element is not enough: a drag out of the
      // heading, a press on the dialog's own scrollbar (Firefox), and the second
      // tap of a double-tap that opened it all do that too.
      function outside(e) {
        var r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      }
      dialog.addEventListener("pointerdown", function (e) {
        armed = e.target === dialog && outside(e) && performance.now() - openedAt > 350;
      });
      dialog.addEventListener("click", function (e) {
        if (armed && e.target === dialog && outside(e)) dialog.close();
        armed = false;
      });
    }
    if (!note) return;

    hit.addEventListener("click", function () {
      spot.classList.remove("hush");
      set(!spot.classList.contains("open"));
    });

    // tapping another box counts as outside, so only one stays open
    document.addEventListener("click", function (e) {
      if (!spot.contains(e.target)) set(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      set(false);
      spot.classList.add("hush");
    });
  });
})();
