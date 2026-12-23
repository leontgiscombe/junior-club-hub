/* Next Move: a positioning game played on squares and in turns, like chess. This
   is the screen; the situations and rules are in next-move-engine.js. Pick Run,
   Pass, Dribble or Shoot and the squares that can be tapped light up; then the
   reds have their turn. Stars are kept with the quiz's personal bests
   (getPB/setPB), so they follow a player to a new device. Every format has its own situations. */
(function () {
  var G = NextMove, SQ = 40, COLOURS = { gk: ["#f9a825", "#e65100"], us: ["#1b5e20", "#fff"], hi_mid: ["#1565c0", "#fff"], hi_wide: ["#6a1b9a", "#fff"], hi_st: ["#e65100", "#fff"] };
  var LOST = {
    cut: ["Cut out!", "A red was in the way of that pass. Look for a clear line, or run someone into one first."],
    tackled: ["Tackled!", "A red right next to the ball wins it. Keep a square away, or stay on the diagonal."],
    offside: ["Offside!", "They were past the orange line before the pass. Run and pass in the same turn to get in behind."],
    blocked: ["Blocked!", "There was a red in front of the shot. Find a square with a clear way to goal."],
    turns: ["Out of turns!", "You kept the ball. Can you get there quicker?"]
  };
  var sit = null, game = null, past = [], film = [], mode = "pass", who = null, tries = 0, busy = false, turnId = 0, svg = null;
  var $ = function (id) { return document.getElementById(id); };
  var quick = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function list() { var all = G.situations(HUB_FMT, HUB_SHAPE); return all.length ? all : null; }
  function shape() { return typeof HUB_SHAPE === "string" ? HUB_SHAPE : ""; }
  function name(k) { return G.nameOf(sit, k, shape()); }
  function bestOf(s) { var b = getPB("move" + s.id); return b ? Math.min(3, b.score) : 0; }
  function starRow(n) { return '<span class="nm-stars" role="img" aria-label="' + n + ' of 3 stars">' + [1, 2, 3].map(function (i) { return '<i class="' + (i <= n ? "on" : "") + '">★</i>'; }).join("") + "</span>"; }
  function goalText(s) { return s.goal.t === "score" ? "Score a goal" : "Get the ball to a yellow square, safely"; }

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
    document.documentElement.classList.remove("nm-playing");
    $("nm-title").textContent = "Next Move";
    $("nm-offside").hidden = !G.BOARDS[HUB_FMT].offside;
    $("nm-retreat").hidden = !list().some(function (s) { return s.goalKick; });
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
    sit = s; tries = 0;
    $("nm-list").hidden = true; $("nm-game").hidden = false;
    document.documentElement.classList.add("nm-playing");
    $("nm-title").textContent = s.title;
    $("nm-brief").textContent = G.words(s, s.brief, shape());
    $("nm-hint").hidden = true; $("nm-hint").textContent = G.words(s, s.hint, shape());
    $("nm-shoot").hidden = s.goal.t !== "score";
    again();
  }
  /** The situation from the start. */
  function again() {
    stop(); game = G.start(sit); past = []; film = [{ view: viewOf(game), text: "" }];
    $("nm-moves").innerHTML = "";
    svg.setAttribute("viewBox", "-3 -11 " + (game.board.cols * SQ + 6) + " " + (game.board.rows * SQ + 22));
    svg.style.maxWidth = "calc(54vh * " + (game.board.cols / game.board.rows).toFixed(3) + ")";
    ready(); window.scrollTo(0, 0);
  }
  function stop() { turnId++; busy = false; }

  /* ── The board ── */
  function mid(sq) { return [sq[0] * SQ + SQ / 2, sq[1] * SQ + SQ / 2]; }
  /** What a moment looks like: everyone's place on the board, and the ball's. */
  function viewOf(g) {
    var us = {}; Object.keys(g.us).forEach(function (k) { us[k] = mid(g.us[k]); });
    return { us: us, reds: g.reds.map(mid), ball: feet(us[g.ball]) };
  }
  function feet(p) { return [p[0] + 12, p[1] - 12]; }
  function drawBoard() {
    var b = sit ? game.board : null, W = b.cols * SQ, H = b.rows * SQ, c = W / 2;
    svg.innerHTML = "";
    for (var r = 0; r < b.rows; r++) for (var x = 0; x < b.cols; x++) {
      el("rect", { x: x * SQ, y: r * SQ, width: SQ, height: SQ, fill: (r + x) % 2 ? "#2e7d32" : "#43a047" }, svg);
      if (G.inTarget(sit, b, [x, r])) el("rect", { x: x * SQ, y: r * SQ, width: SQ, height: SQ, fill: "#fdd835", opacity: (r + x) % 2 ? 0.62 : 0.74 }, svg);
      if (sit.goal.t === "score" && G.canScoreFrom(b, [x, r])) el("rect", { x: x * SQ, y: r * SQ, width: SQ, height: SQ, fill: "#fdd835", opacity: (r + x) % 2 ? 0.62 : 0.74 }, svg);
    }
    var g = el("g", { fill: "none", stroke: "rgba(255,255,255,.8)", "stroke-width": 1.6 }, svg);
    el("rect", { x: 0, y: 0, width: W, height: H }, g);
    el("path", { d: "M0 " + H / 2 + "H" + W }, g);
    el("circle", { cx: c, cy: H / 2, r: SQ * 0.8 }, g);
    [-9, H].forEach(function (y) { el("rect", { x: c - 26, y: y, width: 52, height: 9, fill: "rgba(255,255,255,.4)" }, g); });
  }
  function disc(p, label, fill, stroke) {
    var g = el("g", { transform: "translate(" + p[0] + " " + p[1] + ")" }, svg);
    el("circle", { r: 15, fill: fill, stroke: stroke, "stroke-width": 2.4 }, g);
    if (label) tx(label, { y: label.length > 2 ? 3.6 : 4.6, "text-anchor": "middle", fill: "#fff", "font-size": label.length > 2 ? 10 : 13, "font-family": "system-ui,sans-serif", "font-weight": 800 }, g);
  }
  function draw(v) {
    drawBoard();
    v.reds.forEach(function (p, i) { disc(p, i === v.reds.length - 1 ? "GK" : "", "#e53935", "#7f0000"); });
    Object.keys(v.us).forEach(function (k) { var n = name(k), c = COLOURS[roleType(n)] || COLOURS.us; disc(v.us[k], n, c[0], c[1]); });
    el("circle", { "class": "nm-ball", cx: v.ball[0], cy: v.ball[1], r: 6, fill: "#fff", stroke: "#111", "stroke-width": 1.8 }, svg);
  }
  /** Slides from one moment to the next, then calls `then` (unless something else has started). */
  function slide(a, b, ms, then) {
    var id = turnId, began = null;
    if (quick) ms = 1;
    function step(now) {
      if (id !== turnId) return;
      if (began === null) began = now;
      var k = Math.min(1, (now - began) / ms), e = k * (2 - k), mix = function (p, q) { return [p[0] + (q[0] - p[0]) * e, p[1] + (q[1] - p[1]) * e]; };
      var us = {}; Object.keys(b.us).forEach(function (n) { us[n] = mix(a.us[n], b.us[n]); });
      draw({ us: us, reds: b.reds.map(function (p, i) { return mix(a.reds[i], p); }), ball: mix(a.ball, b.ball) });
      if (k < 1) requestAnimationFrame(step); else then();
    }
    requestAnimationFrame(step);
  }
  function wait(ms, then) { var id = turnId; setTimeout(function () { if (id === turnId) then(); }, quick ? 1 : ms); }

  function orangeLine(y) {   // on the grass, under the players
    var line = el("line", { "class": "nm-line", x1: 0, y1: y, x2: game.board.cols * SQ, y2: y, stroke: "#ff9100", "stroke-width": 3.5, "stroke-dasharray": "10 6" }, svg);
    svg.insertBefore(line, svg.querySelector("g[transform]"));
  }

  /* ── Our turn ── */
  /** The board, waiting for a tap. */
  function ready(byKey) {
    busy = false;
    $("nm-result").hidden = true; $("nm-controls").hidden = false;
    draw(viewOf(game));
    var kick = sit.goalKick && game.turn === 1;   // the reds are held behind the retreat line until it's passed
    if (game.board.offside) orangeLine(G.offsideRow(game) * SQ);   // as it was when the turn began
    if (kick) {
      orangeLine(game.board.rows / 2 * SQ);
      var wide = Object.keys(game.us).some(function (k) { return game.us[k][0] === 0 && game.us[k][1] === Math.floor(game.board.rows / 2); });
      tx("RETREAT LINE", { x: wide ? SQ + 5 : 5, y: game.board.rows / 2 * SQ + 13, fill: "#fff", "font-size": 10, "font-family": "system-ui,sans-serif", "font-weight": 800 }, svg);
    }
    var at = game.us[game.ball], pressed = G.nextTo(game.reds, at) >= 0, p = mid(at);
    // who has the ball, in red if it's about to be won off them
    el("circle", { "class": pressed ? "nm-danger" : "", cx: p[0], cy: p[1], r: 18.5, fill: "none", stroke: pressed ? "#ff1744" : "#fff", "stroke-width": pressed ? 4 : 2.4 }, svg);
    var runners = Object.keys(game.us).filter(function (k) { return G.runs(game, k).length; });
    if (mode === "run" && !runners.length) mode = "pass";
    if (mode === "pass") G.passes(game).forEach(function (k) { ring(game.us[k], "Pass to " + name(k) + (G.isOffside(game, k) ? " (offside)" : ""), function (key) { ball({ t: "pass", who: k }, key); }); });
    if (mode === "dribble") G.dribbles(game).forEach(function (sq) { dot(sq, "Dribble to " + place(sq), function (key) { ball({ t: "dribble", to: sq }, key); }); });
    if (mode === "run") {
      if (who) G.runs(game, who).forEach(function (sq) { dot(sq, name(who) + " runs to " + place(sq), function (key) { runTo(sq, key); }); });
      runners.forEach(function (k) { ring(game.us[k], "Pick " + name(k) + " to run", function (key) { who = k; ready(key); }, k === who); });
    }
    [["run", !runners.length], ["pass", false], ["dribble", !G.dribbles(game).length]].forEach(function (b) {
      $("nm-" + b[0]).disabled = b[1]; $("nm-" + b[0]).setAttribute("aria-pressed", String(mode === b[0]));
    });
    $("nm-shoot").disabled = !G.canShoot(game);
    $("nm-back-one").disabled = $("nm-restart").disabled = !past.length;
    $("nm-turn").textContent = "Turn " + game.turn + " of " + sit.turns;
    $("nm-tip").textContent = mode === "run" ? (who ? "Tap a square for " + name(who) + " to run to." : "Tap a player to run. You still get to move the ball after.")
      : mode === "dribble" ? "Tap a square next to " + name(game.ball) + "."
      : pressed ? "Watch out! A red is next to the ball. Move it now."
      : G.canShoot(game) ? "You’re in a shooting square!"
      : game.ran ? "Now move the ball: tap a teammate to pass."
      : kick ? "The reds must stay behind the orange line until you pass. Tap a teammate."
      : "Tap a teammate to pass, or pick another move.";
    if (byKey) { var first = svg.querySelector(".nm-tap"); if (first) first.focus(); }
  }
  function place(sq) { return "column " + (sq[0] + 1) + ", row " + (game.board.rows - sq[1]); }
  function tap(sq, label, go) {
    var t = el("rect", { "class": "nm-tap", x: sq[0] * SQ + 1, y: sq[1] * SQ + 1, width: SQ - 2, height: SQ - 2, rx: 6, fill: "transparent", tabindex: 0, role: "button", "aria-label": label }, svg);
    t.addEventListener("click", function () { if (!busy) go(false); });
    t.addEventListener("keydown", function (e) { if (!busy && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(true); } });
  }
  function dot(sq, label, go) {
    var p = mid(sq);
    el("rect", { x: sq[0] * SQ + 2, y: sq[1] * SQ + 2, width: SQ - 4, height: SQ - 4, rx: 5, fill: "rgba(255,255,255,.28)", stroke: "#fff", "stroke-width": 1.6 }, svg);
    el("circle", { cx: p[0], cy: p[1], r: 5, fill: "#fff" }, svg);
    tap(sq, label, go);
  }
  function ring(sq, label, go, on) {
    el("rect", { x: sq[0] * SQ + 2, y: sq[1] * SQ + 2, width: SQ - 4, height: SQ - 4, rx: 5, fill: "none", stroke: on ? "#ffeb3b" : "#fff", "stroke-width": on ? 3.4 : 2.2 }, svg);
    tap(sq, label, go);
  }
  function pick(m) { if (busy || !game || game.over) return; mode = m; who = null; ready(); }
  /** Remembers a moment for the replay, and says it in words. */
  function keep(view, text, ours) {
    film.push({ view: view, text: text });
    if (!text) return;
    var li = document.createElement("li"); li.className = ours ? "" : "red"; li.textContent = text;
    $("nm-moves").appendChild(li);
  }
  function runTo(sq, byKey, then) {
    past.push({ game: game, film: film.length, moves: $("nm-moves").children.length });
    var before = viewOf(game), k = who;
    busy = true; game = G.run(game, k, sq); who = null; mode = "pass";
    if (!byKey && window.hubHaptic) window.hubHaptic();   // touches only: on an iPhone it takes the keyboard's focus
    keep(viewOf(game), name(k) + " runs into space", true);
    slide(before, viewOf(game), 380, then || function () { ready(byKey); });
  }

  /* ── The ball moves, then the reds ── */
  function ball(m, byKey, then) {
    past.push({ game: game, film: film.length, moves: $("nm-moves").children.length });
    var before = viewOf(game), from = name(game.ball), after = G.ballMove(game, m), v, text, demo = !!then;
    busy = true; who = null; mode = "pass";
    if (!byKey && !demo && window.hubHaptic) window.hubHaptic();
    $("nm-tip").textContent = "";
    if (m.t === "shoot") {
      v = viewOf(game); text = from + " shoots";
      if (after.over === "goal") v.ball = [after.aim[0] * SQ + SQ / 2, -5];
      else v.ball = mid(game.reds[after.by]);
    } else if (m.t === "pass") {
      text = from + " passes to " + name(m.who);
      v = viewOf(after);
      if (after.over === "cut") v.ball = mid(game.reds[after.by]);
      if (after.over === "offside") v.ball = feet(v.us[m.who]);
    } else { text = from + " dribbles"; v = viewOf(after); }
    keep(v, text, true);
    slide(before, v, m.t === "dribble" ? 320 : 420, function () {
      game = G.redTurn(after);
      if (after.over || game.over === "there") { wait(350, function () { finish(demo); }); return; }
      wait(220, function () {
        var next = viewOf(game), words = "Reds press and cover";
        if (game.over === "tackled") { next = viewOf(after); next.reds[game.by] = next.us[after.ball]; next.ball = feet(next.us[after.ball]); words = "A red wins the ball"; }
        else if (!game.moved.length) words = "Reds hold their places";
        else if (game.moved.length === 1) words = "One red moves";
        keep(next, words, false);
        slide(v, next, 380, function () {
          if (game.over) wait(300, function () { finish(demo); });
          else if (then) then(); else ready(byKey);
        });
      });
    });
  }
  /** Back to before the last thing we did. */
  function takeBack() {
    if (!past.length) return;
    var last = past.pop(); stop();
    game = last.game; film.length = last.film;
    while ($("nm-moves").children.length > last.moves) $("nm-moves").lastChild.remove();
    mode = "pass"; who = null; ready(); window.scrollTo(0, 0);
  }

  /* ── How it went ── */
  function finish(demo) {
    busy = true;
    var r = G.score(game);
    if (!demo) {
      if (!r.won) tries++;
      if (r.stars > bestOf(sit)) setPB("move" + sit.id, r.stars, 3);
      if (r.won && window.hubHaptic) window.hubHaptic();
    }
    var why = LOST[game.over], next = list()[+sit.id];   // ids count from 1
    var title = demo ? "That’s one way" : game.over === "goal" ? "Goal!" : r.won ? "You did it!" : why[0];
    var tick = function (ok, t) { return '<li class="' + (ok ? "ok" : "") + '"><i aria-hidden="true">' + (ok ? "★" : "☆") + "</i>" + t + '<span class="nm-sr">' + (ok ? ": done" : ": not yet") + "</span></li>"; };
    $("nm-result").innerHTML = "<h2>" + title + "</h2><p>" + G.words(sit, r.won ? sit.why : why[1], shape()) + "</p>" +
      (demo ? "" : "<ul>" + tick(r.kept, "Keep the ball") + tick(r.won, goalText(sit)) + tick(r.bonus, sit.bonus.text) + "</ul>") + '<div class="nm-row" id="nm-after"></div>';
    var button = function (label, main, go) { var b = document.createElement("button"); b.type = "button"; b.className = "nm-btn" + (main ? " main" : ""); b.textContent = label; b.onclick = go; $("nm-after").appendChild(b); };
    if (demo) button("My turn", true, again);
    else if (r.won) {
      button("Watch it again", false, replay);
      button("Play again", false, again);
      if (next) button("Next one", true, function () { open(next); }); else button("All situations", true, showList);
    } else {
      button("Take that back", true, takeBack);
      button("Start again", false, again);
      if (tries >= 2) button("Show me one way", false, showMe);
    }
    $("nm-controls").hidden = true; $("nm-result").hidden = false;
    $("nm-result").scrollIntoView({ behavior: quick ? "auto" : "smooth", block: "nearest" });
  }
  /** The whole move, start to finish, without stopping. */
  function replay() {
    stop(); busy = true; window.scrollTo(0, 0);
    var i = 0;
    (function on() {
      if (i >= film.length - 1) { wait(400, function () { $("nm-result").scrollIntoView({ behavior: quick ? "auto" : "smooth", block: "nearest" }); }); return; }
      slide(film[i].view, film[i + 1].view, 420, function () { i++; on(); });
    })();
  }
  function showMe() {
    again(); busy = true;
    $("nm-controls").hidden = true;
    var i = 0;
    (function on() {
      var m = sit.example[i++], go = function () { ball(m, false, on); };
      if (!m) return;
      wait(500, function () { if (m.run) { who = m.run[0]; runTo([m.run[1], m.run[2]], true, function () { wait(250, go); }); } else go(); });
    })();
  }

  /* ── The page around it ── */
  svg = $("nm-pitch");
  $("nm-back").onclick = function () { if (sit) showList(); else showAppHome(); };
  ["run", "pass", "dribble"].forEach(function (m) { $("nm-" + m).onclick = function () { pick(m); }; });
  $("nm-shoot").onclick = function () { if (!busy && G.canShoot(game)) ball({ t: "shoot" }); };
  $("nm-back-one").onclick = function () { if (!busy) takeBack(); };
  $("nm-restart").onclick = function () { if (!busy) again(); };
  $("nm-hint-btn").onclick = function () { $("nm-hint").hidden = !$("nm-hint").hidden; $("nm-hint").scrollIntoView({ behavior: "smooth", block: "nearest" }); };

  // the hub's other screens close this one
  var home0 = showAppHome, guide0 = showGuide, quiz0 = showQuiz, skills0 = showSkills, positions0 = showPositions, format0 = applyHubFormat, progress0 = refreshHomeProgress;
  var close = function () { stop(); sit = null; $("app-move").style.display = "none"; document.documentElement.classList.remove("nm-playing"); };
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
