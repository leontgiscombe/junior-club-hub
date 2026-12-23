/* Next Move: the player plans what the team does next, then watches the other
   team react. This is the screen; the situations and rules are in
   next-move-engine.js. Tap a teammate to pass to them; drag a player to move
   them. Stars are kept with the quiz's personal bests (getPB/setPB), so they
   follow a player to a new device. 5v5 and 7v7 only, for now. */
(function () {
  var G = NextMove, COLOURS = { gk: ["#f9a825", "#e65100"], us: ["#43a047", "#fff"], hi_mid: ["#1565c0", "#fff"], hi_wide: ["#6a1b9a", "#fff"], hi_st: ["#e65100", "#fff"] };
  var LOST = {
    cut: ["Cut out!", "A red player was in the way of that pass. Move someone first, or go round."],
    tackled: ["Tackled!", "The dribble went too close to a red player. Go into space, or pass sooner."],
    slow: ["Too slow!", "A red player got to the ball while you were waiting. Pass it sooner."],
    "tight-pass": ["Red got there first!", "That player was marked. Pass to someone with more space."],
    blocked: ["Blocked!", "There were red players in front of the shot. Find a clearer way to goal."],
    far: ["Saved!", "That was a long way out. Get closer before you shoot."],
    tight: ["Just wide!", "It’s hard to score from the side. Get it to someone in front of the goal."]
  };
  var sit = null, moves = [], tries = 0, playing = 0, drag = null, svg = null, shown = null;
  var $ = function (id) { return document.getElementById(id); };

  function list() { return G.SITUATIONS[HUB_FMT] || null; }
  function shape() { return typeof HUB_SHAPE === "string" ? HUB_SHAPE : ""; }
  function bestOf(s) { var b = getPB("move" + s.id); return b ? Math.min(3, b.score) : 0; }
  function starRow(n) { return '<span class="nm-stars" role="img" aria-label="' + n + ' of 3 stars">' + [1, 2, 3].map(function (i) { return '<i class="' + (i <= n ? "on" : "") + '">★</i>'; }).join("") + "</span>"; }
  function goalText(s) { return s.goal.t === "score" ? "Score a goal" : "Get the ball past the yellow line"; }

  /* ── The list ── */
  function showNextMove() {
    if (!list()) return;
    ["app-home", "app-guide", "app-quiz", "app-skills", "app-positions"].forEach(function (id) { $(id).style.display = "none"; });
    $("app-move").style.display = "block";
    showList();
  }
  function showList() {
    stop(); sit = null;
    $("nm-list").hidden = false; $("nm-game").hidden = true;
    $("nm-title").textContent = "Next Move";
    var box = $("nm-items"); box.innerHTML = "";
    list().forEach(function (s, i) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "nm-item";
      b.innerHTML = '<span class="nm-num">' + (i + 1) + '</span><span class="nm-item-text"><b>' + s.title + "</b><small>" + G.words(s, s.brief, shape()) + "</small></span>" + starRow(bestOf(s));
      b.onclick = function () { open(s); };
      box.appendChild(b);
    });
    window.scrollTo(0, 0);
  }
  function open(s) {
    stop(); sit = s; moves = []; tries = 0;
    $("nm-list").hidden = true; $("nm-game").hidden = false;
    $("nm-title").textContent = s.title;
    $("nm-brief").textContent = G.words(s, s.brief, shape());
    $("nm-hint").hidden = true; $("nm-hint").textContent = G.words(s, s.hint, shape());
    $("nm-shoot").hidden = s.goal.t !== "score";
    tell(""); plan();
    window.scrollTo(0, 0);
  }

  /* ── The pitch ── */
  function drawPitch() {
    svg.innerHTML = "";
    var defs = el("defs", {}, svg);
    [["nm-a", "#ffd54f"], ["nm-g", "#ccff90"], ["nm-w", "#fff"]].forEach(function (m) {
      var k = el("marker", { id: m[0], viewBox: "0 0 7 6", markerWidth: 4.2, markerHeight: 3.6, refX: 5, refY: 3, orient: "auto" }, defs);
      el("path", { d: "M0,0 L0,6 L7,3 z", fill: m[1] }, k);
    });
    for (var i = 0; i < 6; i++) el("rect", { x: 0, y: i * 40, width: 200, height: 40, fill: i % 2 ? "#2e7d32" : "#388e3c" }, svg);
    var g = el("g", { fill: "none", stroke: "rgba(255,255,255,.75)", "stroke-width": 1.2 }, svg);
    el("rect", { x: 3, y: 3, width: 194, height: 234 }, g);
    el("path", { d: "M3 120H197M55 3V38H145V3M55 237V202H145V237" }, g);
    el("circle", { cx: 100, cy: 120, r: 20 }, g);
    el("rect", { x: 80, y: -4, width: 40, height: 7, fill: "rgba(255,255,255,.35)" }, g);
    el("rect", { x: 80, y: 237, width: 40, height: 7, fill: "rgba(255,255,255,.35)" }, g);
    if (sit.goal.t === "line") {
      var x = sit.goal.side ? 100 : 3;
      el("rect", { x: x, y: 3, width: 197 - x, height: sit.goal.y - 3, fill: "rgba(255,213,79,.2)" }, svg);
      el("line", { x1: x, y1: sit.goal.y, x2: 197, y2: sit.goal.y, stroke: "#ffd54f", "stroke-width": 2.5, "stroke-dasharray": "7 4" }, svg);
      if (sit.goal.side) el("line", { x1: x, y1: 3, x2: x, y2: sit.goal.y, stroke: "#ffd54f", "stroke-width": 1.5, "stroke-dasharray": "3 4" }, svg);
    }
  }
  function arrow(a, b, kind) {
    var d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < 4) return;
    var cut = Math.min(kind === "pass" ? 11 : 2, d / 3), k = (d - cut) / d;
    var c = { pass: ["#ffd54f", "nm-a", ""], run: ["#ccff90", "nm-g", "4 3"], dribble: ["#fff", "nm-w", "2 2.5"] }[kind];
    el("line", { x1: a[0], y1: a[1], x2: a[0] + (b[0] - a[0]) * k, y2: a[1] + (b[1] - a[1]) * k, stroke: c[0], "stroke-width": 2.4, "stroke-dasharray": c[2], "marker-end": "url(#" + c[1] + ")" }, svg);
  }
  function disc(p, label, fill, stroke, parent) {
    var g = el("g", { transform: "translate(" + p[0] + " " + p[1] + ")" }, parent || svg);
    el("circle", { r: 9, fill: fill, stroke: stroke, "stroke-width": 1.8 }, g);
    if (label) tx(label, { y: label.length > 2 ? 2.3 : 3, "text-anchor": "middle", fill: "#fff", "font-size": label.length > 2 ? 6.2 : 8, "font-family": "system-ui,sans-serif", "font-weight": 800 }, g);
    return g;
  }
  function drawTeams(us, reds, ball) {
    reds.forEach(function (r, i) { disc(r, i === reds.length - 1 ? "GK" : "", "#e53935", "#7f0000").setAttribute("class", "nm-red"); });
    var out = {};
    Object.keys(us).forEach(function (k) {
      var name = G.nameOf(sit, k, shape()), c = COLOURS[roleType(name)] || COLOURS.us;
      out[k] = disc(us[k], name, c[0], c[1]);
    });
    // at a player's feet, the ball sits beside their letters
    var held = Object.keys(us).some(function (k) { return Math.hypot(us[k][0] - ball[0], us[k][1] - ball[1]) < 1; });
    var b = held ? [ball[0] + 7, ball[1] - 7] : ball;
    el("circle", { "class": "nm-ball", cx: b[0], cy: b[1], r: 3.8, fill: "#fff", stroke: "#222", "stroke-width": 1.2 }, svg);
    return out;
  }

  /* ── Planning ── */
  function plan() {
    playing = 0; shown = null;
    $("nm-result").hidden = true; $("nm-controls").hidden = false;
    var focus = document.activeElement && document.activeElement.getAttribute("data-who");
    drawPitch();
    var p = G.planned(sit, moves), at = {}, ball = sit.ball;
    Object.keys(sit.us).forEach(function (k) {
      at[k] = sit.us[k];
      // where a player who's moving started from
      if (p.at[k][0] !== at[k][0] || p.at[k][1] !== at[k][1]) el("circle", { cx: at[k][0], cy: at[k][1], r: 7, fill: "rgba(255,255,255,.18)", stroke: "rgba(255,255,255,.6)", "stroke-width": 1, "stroke-dasharray": "2 2" }, svg);
    });
    moves.forEach(function (m) {
      if (m.t === "run") { arrow(at[m.who], m.to, "run"); at[m.who] = m.to; }
      if (m.t === "dribble") { arrow(at[ball], m.to, "dribble"); at[ball] = m.to; }
      if (m.t === "pass") { arrow(at[ball], at[m.who], "pass"); ball = m.who; }
      if (m.t === "shoot") arrow(at[ball], [100, 2], "pass");
    });
    if (drag && drag.to) {
      el("circle", { cx: drag.from[0], cy: drag.from[1], r: drag.max, fill: "rgba(255,255,255,.12)", stroke: "rgba(255,255,255,.7)", "stroke-width": 1, "stroke-dasharray": "3 3" }, svg);
      arrow(drag.from, drag.to, drag.who === p.ball ? "dribble" : "run");
      p.at[drag.who] = drag.to;
    }
    if (!p.shot) el("circle", { "class": "nm-has", cx: p.at[p.ball][0], cy: p.at[p.ball][1], r: 12.5, fill: "none", stroke: "#fff", "stroke-width": 1.6 }, svg);
    var discs = drawTeams(p.at, sit.reds.map(function (r) { return r.at; }).concat([[100, 10]]), p.at[p.ball]);
    Object.keys(discs).forEach(function (k) {
      var g = discs[k], name = G.nameOf(sit, k, shape());
      g.setAttribute("data-who", k); g.setAttribute("tabindex", "0"); g.setAttribute("role", "button");
      g.setAttribute("aria-label", k === p.ball ? name + " has the ball. Arrow keys to dribble." : "Pass to " + name + ". Arrow keys to make them run.");
      if (k === focus && !drag) g.focus();
    });
    var full = p.count >= G.RULES.maxBall;
    $("nm-shoot").disabled = p.shot;
    $("nm-undo").disabled = $("nm-clear").disabled = !moves.length;
    $("nm-play").disabled = !moves.length;
    $("nm-tip").textContent = p.shot ? "Ready! Press Play to watch it."
      : full ? "That’s all your moves. Press Play to watch it."
      : !moves.length ? "Tap a teammate to pass. Drag a player to move them."
      : Object.keys(p.waiting).length ? "Now move the ball: they run at the same time."
      : "Add another move, or press Play.";
  }
  function tell(text) { $("nm-say").textContent = text; }
  function add(m) {
    var p = G.planned(sit, moves);
    if (p.shot) { tell("You’ve taken your shot. Undo it to add more."); return; }
    if (m.t !== "run" && m.t !== "shoot" && p.count >= G.RULES.maxBall) { tell("You can move the ball " + G.RULES.maxBall + " times."); return; }
    // moving the same player again before the ball moves changes their run
    if (m.t === "run") moves = moves.filter(function (x, i) { return !(x.t === "run" && x.who === m.who && i >= lastBall()); });
    moves.push(m); tell("");
  }
  function lastBall() { for (var i = moves.length; i > 0; i--) if (moves[i - 1].t !== "run") return i; return 0; }
  /** Where a player's next move starts: before their run, if it's still to happen. */
  function startOf(who) { return G.planned(sit, moves.filter(function (x, i) { return !(x.t === "run" && x.who === who && i >= lastBall()); })).at[who]; }

  function point(e) {
    var q = svg.createSVGPoint(); q.x = e.clientX; q.y = e.clientY;
    q = q.matrixTransform(svg.getScreenCTM().inverse());
    return [q.x, q.y];
  }
  function down(e) {
    if (playing || shown || drag || !sit) return;
    var at = point(e), p = G.planned(sit, moves), who = null, best = 17;
    Object.keys(p.at).forEach(function (k) { var d = Math.hypot(p.at[k][0] - at[0], p.at[k][1] - at[1]); if (d < best) { best = d; who = k; } });
    if (!who) return;
    e.preventDefault();
    var has = who === p.ball;
    drag = { who: who, id: e.pointerId, at: at, from: has ? p.at[who] : startOf(who), max: has ? G.RULES.dribbleMax : G.RULES.runMax, to: null };
    svg.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var at = point(e);
    if (!drag.to && Math.hypot(at[0] - drag.at[0], at[1] - drag.at[1]) < 7) return;
    drag.to = G.reach(drag.from, at, drag.max);
    plan();
  }
  function up(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    if (e.type === "pointercancel") { plan(); return; }
    var has = d.who === G.planned(sit, moves).ball;
    if (d.to) add(has ? { t: "dribble", to: d.to } : { t: "run", who: d.who, to: d.to });
    else if (has) tell("They already have the ball. Drag them to dribble.");
    else add({ t: "pass", who: d.who });
    if (window.hubHaptic) window.hubHaptic();   // touches only: on an iPhone it takes the keyboard's focus
    plan();
  }
  function key(e) {
    var who = e.target.getAttribute && e.target.getAttribute("data-who");
    var by = { ArrowUp: [0, -10], ArrowDown: [0, 10], ArrowLeft: [-10, 0], ArrowRight: [10, 0] }[e.key];
    if (!who || playing || shown || (!by && e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    var p = G.planned(sit, moves), has = who === p.ball, last = moves[moves.length - 1];
    if (!by) { if (!has) add({ t: "pass", who: who }); plan(); return; }
    var to = [p.at[who][0] + by[0], p.at[who][1] + by[1]];
    if (has) {
      if (last && last.t === "dribble") moves.pop();
      add({ t: "dribble", to: G.reach(G.planned(sit, moves).at[who], to, G.RULES.dribbleMax) });
    } else add({ t: "run", who: who, to: G.reach(startOf(who), to, G.RULES.runMax) });
    plan();
  }

  /* ── Playing it out ── */
  function stop() { if (playing) cancelAnimationFrame(playing); playing = 0; shown = null; drag = null; }
  function run(demo) {
    if (playing || !moves.length) return;
    window.scrollTo(0, 0);
    var r = G.play(sit, moves), began = null, step = G.RULES.dt * 1000;
    $("nm-controls").hidden = true; $("nm-result").hidden = true; tell("");
    function frame(now) {
      if (began === null) began = now;
      var i = Math.min(r.frames.length - 1, Math.floor((now - began) / step)), f = r.frames[i];
      drawPitch(); drawTeams(f.us, f.reds, f.ball);
      if (i < r.frames.length - 1) { playing = requestAnimationFrame(frame); return; }
      playing = 0;
      if (r.end) el("circle", { cx: f.ball[0], cy: f.ball[1], r: 15, fill: "none", stroke: r.end === "far" || r.end === "tight" ? "#fff" : "#ff5252", "stroke-width": 2.5 }, svg);
      finish(r, demo);
    }
    playing = requestAnimationFrame(frame);
  }
  function finish(r, demo) {
    shown = r;
    if (!demo) {
      tries++;
      if (r.stars > bestOf(sit)) setPB("move" + sit.id, r.stars, 3);
      if (r.won && window.hubHaptic) window.hubHaptic();
    }
    var why = LOST[r.end], next = list()[list().indexOf(sit) + 1];
    var title = demo ? "That’s one way" : r.scored ? "Goal!" : r.won ? "You did it!" : why ? why[0] : "Nearly!";
    var text = r.won ? sit.why : why ? why[1] : sit.goal.t === "score" ? "You kept the ball, but nobody took a shot." : "You kept the ball, but it didn’t get past the yellow line" + (sit.goal.side ? " on the right." : ".");
    var tick = function (ok, t) { return '<li class="' + (ok ? "ok" : "") + '"><i aria-hidden="true">' + (ok ? "★" : "☆") + "</i>" + t + '<span class="nm-sr">' + (ok ? ": done" : ": not yet") + "</span></li>"; };
    $("nm-result").innerHTML = "<h2>" + title + "</h2><p>" + G.words(sit, text, shape()) + "</p>" +
      (demo ? "" : "<ul>" + tick(r.kept, "Pass and keep the ball") + tick(r.won, goalText(sit)) + tick(r.bonus, sit.bonus.text) + "</ul>") + '<div class="nm-row" id="nm-after"></div>';
    var row = $("nm-after"), button = function (label, main, go) { var b = document.createElement("button"); b.type = "button"; b.className = "nm-btn" + (main ? " main" : ""); b.textContent = label; b.onclick = go; row.appendChild(b); };
    if (demo) button("My turn", true, function () { moves = []; plan(); window.scrollTo(0, 0); });
    else {
      button("Change my plan", !r.won, function () { plan(); window.scrollTo(0, 0); });
      if (r.won && next) button("Next one", true, function () { open(next); });
      else if (r.won) button("All situations", true, showList);
      if (!r.won && tries >= 2) button("Show me one way", false, function () { moves = sit.example.slice(); run(true); });
    }
    $("nm-result").hidden = false;
    $("nm-result").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ── The page around it ── */
  svg = $("nm-pitch");
  svg.addEventListener("pointerdown", down);
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerup", up);
  svg.addEventListener("pointercancel", up);
  svg.addEventListener("keydown", key);
  $("nm-back").onclick = function () { if (sit) showList(); else showAppHome(); };
  $("nm-shoot").onclick = function () { add({ t: "shoot" }); plan(); };
  $("nm-undo").onclick = function () { moves.pop(); tell(""); plan(); };
  $("nm-clear").onclick = function () { moves = []; tell(""); plan(); };
  $("nm-play").onclick = function () { run(false); };
  $("nm-hint-btn").onclick = function () { $("nm-hint").hidden = !$("nm-hint").hidden; $("nm-hint").scrollIntoView({ behavior: "smooth", block: "nearest" }); };

  // the hub's other screens close this one
  var home0 = showAppHome, guide0 = showGuide, quiz0 = showQuiz, skills0 = showSkills, positions0 = showPositions, format0 = applyHubFormat, progress0 = refreshHomeProgress;
  var close = function () { stop(); sit = null; $("app-move").style.display = "none"; };
  showAppHome = function () { close(); home0(); };
  showGuide = function () { close(); guide0(); };
  showQuiz = function () { close(); quiz0(); };
  showSkills = function () { close(); skills0(); };
  showPositions = function () { close(); positions0(); };
  // only where there are situations for the team's format
  applyHubFormat = function (f) {
    format0(f);
    $("nm-open").hidden = $("home-moves").hidden = !list();
    if ($("app-move").style.display === "block") { if (list()) showList(); else showAppHome(); }
  };
  refreshHomeProgress = function () {
    progress0();
    if (list()) $("home-moves-count").textContent = list().reduce(function (n, s) { return n + bestOf(s); }, 0) + "/" + list().length * 3;
  };
  window.showNextMove = showNextMove;
})();
