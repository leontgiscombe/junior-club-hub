/* Next Move, the Training Hub's plan-a-move game: the situations and the rules
   that play them out. No page code in here (that's next-move.js), so
   lib/nextMove.test.mjs can check every situation can be won.

   The pitch is 200 wide and 240 long; we attack up it, towards y = 0. A player
   plans a list of moves and the whole plan is then played out:
     { t:"run",     who, to:[x,y] }  someone without the ball moves
     { t:"pass",    who }            the ball goes to them
     { t:"dribble", to:[x,y] }       whoever has the ball carries it
     { t:"shoot" }
   Runs happen together with the next move of the ball, so a pass can be played
   into the space someone is running to. Nothing is random: the same plan always
   ends the same way, so trying something different is what changes it. */
var NextMove = (function () {
  var W = 200, H = 240, GOAL = [100, 0];
  var RULES = {
    runMax: 75, dribbleMax: 45, maxBall: 5,
    run: 40, dribble: 30, ball: 125,   // speeds, a second
    red: 12, press: 15,
    control: 0.2,                      // seconds to bring a pass under control
    tackle: 9, cutOut: 7, block: 8,   // how close a red player has to be
    shotMax: 80, dt: 0.05
  };

  /* ── The situations ──
     us/ball: our players and who starts with it. reds: where they start and who
     they mark ("zone" holds its place and slides across with the ball).
     goal: score, or get the ball past a line up the pitch. bonus: the coaching
     point, for the third star. example: one way of doing it, for "Show me".
     names: what our players are called in the format's other formation. In the
     words, {D} is that player's name. */
  var SITUATIONS = {
    "5v5": [
      { id: "1", title: "Keeper’s Ball", brief: "Your keeper has the ball. Get it over the halfway line.",
        hint: "Two reds are waiting in the middle. Who has space out wide? Can someone run into even more?",
        why: "Going wide makes the pitch big, so the reds can’t guard everybody.",
        us: { GK: [100, 226], D: [100, 176], L: [58, 170], R: [142, 170], S: [100, 92] }, ball: "GK",
        reds: [{ at: [100, 158], mark: "D" }, { at: [76, 142], mark: "zone" }, { at: [132, 118], mark: "zone" }, { at: [100, 70], mark: "S" }],
        goal: { t: "line", y: 120 }, bonus: { t: "run", text: "Pass to someone running into space" },
        names: { "2-1-1": { D: "M", L: "D", R: "D" } },
        example: [{ t: "run", who: "L", to: [22, 150] }, { t: "pass", who: "L" }, { t: "dribble", to: [18, 112] }] },
      { id: "2", title: "Beat the Beehive", brief: "Everyone has swarmed to the ball! Get it to the other side and over the line.",
        hint: "Look at the empty side of the pitch. {D} is behind you and can help the ball get there.",
        why: "When one side is crowded, the other side is empty. Going backwards first is often the quickest way there.",
        us: { GK: [100, 226], D: [92, 182], L: [34, 138], R: [160, 140], S: [84, 96] }, ball: "L",
        reds: [{ at: [40, 116], mark: "L" }, { at: [62, 134], mark: "zone" }, { at: [66, 104], mark: "S" }, { at: [98, 122], mark: "zone" }],
        goal: { t: "line", y: 95, side: "right" }, bonus: { t: "back", text: "Use a pass backwards to get there" },
        names: { "2-1-1": { D: "D", L: "D", R: "M" } },
        example: [{ t: "pass", who: "D" }, { t: "run", who: "R", to: [178, 108] }, { t: "pass", who: "R" }, { t: "dribble", to: [178, 82] }] },
      { id: "3", title: "Pass and Move", brief: "A red is right in front of you. Get the ball past the line.",
        hint: "Pass it, then don’t stand still! Run past the red and get it back.",
        why: "After you pass, move. The red watches the ball and you run into the space behind.",
        us: { GK: [100, 226], D: [100, 190], L: [66, 142], R: [168, 168], S: [118, 124] }, ball: "L",
        reds: [{ at: [66, 114], mark: "L" }, { at: [124, 88], mark: "S" }, { at: [156, 138], mark: "R" }, { at: [100, 58], mark: "zone" }],
        goal: { t: "line", y: 78 }, bonus: { t: "return", text: "Pass, run, and get it back" },
        names: { "2-1-1": { D: "D", L: "M", R: "D" } },
        example: [{ t: "pass", who: "S" }, { t: "run", who: "L", to: [30, 84] }, { t: "pass", who: "L" }, { t: "dribble", to: [30, 66] }] },
      { id: "4", title: "Two Against One", brief: "There’s only one red back. Score a goal!",
        hint: "Dribble at the red. When they come to you, who is left on their own?",
        why: "Making the defender come to you first leaves your friend free.",
        us: { GK: [100, 226], D: [100, 178], L: [66, 116], R: [156, 150], S: [148, 104] }, ball: "L",
        reds: [{ at: [92, 58], mark: "zone" }, { at: [70, 158], mark: "L" }, { at: [128, 158], mark: "zone" }, { at: [160, 172], mark: "R" }],
        goal: { t: "score" }, bonus: { t: "draw", text: "Dribble first, then pass" },
        names: { "2-1-1": { D: "D", L: "M", R: "D" } },
        example: [{ t: "dribble", to: [70, 88] }, { t: "run", who: "S", to: [150, 82] }, { t: "pass", who: "S" }, { t: "dribble", to: [130, 56] }, { t: "shoot" }] },
      { id: "5", title: "Stuck in the Corner", brief: "You’re near the corner and can’t shoot from there. Score a goal!",
        hint: "Look for a friend in front of the goal, or one who can run there.",
        why: "It’s hard to score from the corner. Pulling the ball back to someone in the middle makes it much easier.",
        us: { GK: [100, 226], D: [100, 150], L: [44, 92], R: [170, 30], S: [112, 34] }, ball: "R",
        reds: [{ at: [150, 18], mark: "R" }, { at: [106, 20], mark: "S" }, { at: [58, 78], mark: "L" }, { at: [88, 110], mark: "zone" }],
        goal: { t: "score" }, bonus: { t: "run", text: "Pass to someone running into space" },
        names: { "2-1-1": { D: "D", L: "D", R: "M" } },
        example: [{ t: "run", who: "D", to: [130, 82] }, { t: "pass", who: "D" }, { t: "dribble", to: [124, 62] }, { t: "shoot" }] }
    ],
    "7v7": [
      { id: "1", title: "Play Out From the Back", brief: "Your keeper has it and two reds are pressing. Get it over the halfway line.",
        hint: "Split wide to stretch the reds, then find the player they’ve left.",
        why: "Big when we have it: with players wide, the press has too much ground to cover.",
        us: { GK: [100, 228], DL: [66, 196], DR: [134, 196], LM: [36, 140], CM: [100, 158], RM: [164, 140], ST: [100, 84] }, ball: "GK",
        reds: [{ at: [84, 176], mark: "DL" }, { at: [118, 176], mark: "DR" }, { at: [100, 140], mark: "CM" }, { at: [52, 116], mark: "LM" }, { at: [148, 112], mark: "zone" }, { at: [100, 64], mark: "ST" }],
        goal: { t: "line", y: 120 }, bonus: { t: "run", text: "Pass to someone running into space" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ t: "run", who: "DR", to: [178, 184] }, { t: "pass", who: "DR" }, { t: "run", who: "RM", to: [184, 124] }, { t: "pass", who: "RM" }, { t: "dribble", to: [184, 108] }] },
      { id: "2", title: "Switch It", brief: "The left side is packed. Move the ball to the right and over the line.",
        hint: "The way out is behind you. Two quick passes can beat one long one.",
        why: "The reds slide across to the ball. Move it quicker than they can run and the far side is open.",
        us: { GK: [100, 228], DL: [48, 180], DR: [126, 186], LM: [26, 130], CM: [70, 142], RM: [174, 130], ST: [92, 82] }, ball: "LM",
        reds: [{ at: [34, 108], mark: "LM" }, { at: [58, 122], mark: "CM" }, { at: [56, 156], mark: "DL" }, { at: [94, 126], mark: "zone" }, { at: [124, 104], mark: "zone" }, { at: [92, 62], mark: "ST" }],
        goal: { t: "line", y: 90, side: "right" }, bonus: { t: "back", text: "Use a pass backwards to get there" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ t: "pass", who: "DL" }, { t: "pass", who: "DR" }, { t: "run", who: "RM", to: [184, 104] }, { t: "pass", who: "RM" }, { t: "dribble", to: [184, 78] }] },
      { id: "3", title: "Up, Back and Through", brief: "The striker has the ball with a red on their back. Get it past the line.",
        hint: "{ST} can’t turn. Lay it back to someone facing forwards, then send a runner through.",
        why: "The player facing forwards can see the runner. Up, back and through beats a defender who’s tight.",
        us: { GK: [100, 228], DL: [64, 184], DR: [136, 184], LM: [34, 122], CM: [112, 142], RM: [168, 118], ST: [100, 100] }, ball: "ST",
        reds: [{ at: [100, 82], mark: "ST" }, { at: [84, 122], mark: "zone" }, { at: [52, 104], mark: "LM" }, { at: [140, 78], mark: "zone" }, { at: [146, 146], mark: "zone" }, { at: [64, 160], mark: "DL" }],
        goal: { t: "line", y: 62 }, bonus: { t: "backrun", text: "Lay it back, then find a runner" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ t: "pass", who: "CM" }, { t: "run", who: "RM", to: [182, 64] }, { t: "pass", who: "RM" }, { t: "dribble", to: [182, 46] }] },
      { id: "4", title: "Go Round the Outside", brief: "{RM} has the ball with a red in the way. Get it past the line.",
        hint: "Two against one down the side: {DR} can run round the outside.",
        why: "That’s an overlap. The red can’t stop the dribble and the runner at the same time.",
        us: { GK: [100, 228], DL: [70, 176], DR: [172, 156], LM: [40, 118], CM: [100, 136], RM: [150, 116], ST: [100, 70] }, ball: "RM",
        reds: [{ at: [150, 86], mark: "RM" }, { at: [100, 116], mark: "CM" }, { at: [98, 50], mark: "ST" }, { at: [52, 98], mark: "LM" }, { at: [146, 146], mark: "zone" }, { at: [84, 156], mark: "DL" }],
        goal: { t: "line", y: 60 }, bonus: { t: "overlap", text: "Pass to someone who has run past the ball" },
        names: { "3-2-1": { DL: "CB", DR: "RWB", LM: "LWB", CM: "CM", RM: "CM" } },
        example: [{ t: "run", who: "DR", to: [186, 92] }, { t: "pass", who: "DR" }, { t: "dribble", to: [184, 52] }] },
      { id: "5", title: "Pull It Back", brief: "You’ve got to the byline but the angle’s too tight. Score a goal!",
        hint: "The reds have dropped deep. Who could arrive at the edge of the box?",
        why: "Defenders run back towards their goal, which leaves space behind them for someone arriving late.",
        us: { GK: [100, 228], DL: [70, 156], DR: [140, 158], LM: [22, 26], CM: [104, 104], RM: [164, 70], ST: [106, 34] }, ball: "LM",
        reds: [{ at: [48, 32], mark: "LM" }, { at: [102, 22], mark: "ST" }, { at: [126, 34], mark: "zone" }, { at: [146, 62], mark: "RM" }, { at: [112, 84], mark: "zone" }, { at: [76, 124], mark: "DL" }],
        goal: { t: "score" }, bonus: { t: "run", text: "Pass to someone running into space" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ t: "run", who: "CM", to: [74, 66] }, { t: "pass", who: "CM" }, { t: "shoot" }] }
    ]
  };

  /* ── Sums ── */
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function lerp(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; }
  function toward(a, b, step) { var d = dist(a, b); return d <= step || !d ? b.slice() : lerp(a, b, step / d); }
  function fromLine(p, a, b) {   // how far p is from the line a–b
    var dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy;
    var k = n ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)) : 0;
    return dist(p, [a[0] + dx * k, a[1] + dy * k]);
  }
  /** As far towards `to` as a player can go in one move, and on the pitch. */
  function reach(from, to, max) {
    var p = [Math.max(10, Math.min(W - 10, to[0])), Math.max(12, Math.min(H - 10, to[1]))];
    return toward(from, p, max);
  }

  /** Where the plan leaves everyone, for drawing it: positions, who has the ball, and how many times it has moved. */
  function planned(sit, moves) {
    var at = {}, ball = sit.ball, count = 0, shot = false, waiting = {};
    Object.keys(sit.us).forEach(function (k) { at[k] = sit.us[k].slice(); });
    moves.forEach(function (m) {
      if (m.t === "run") { at[m.who] = m.to.slice(); waiting[m.who] = true; return; }
      count++; waiting = {};
      if (m.t === "pass") ball = m.who;
      if (m.t === "dribble") at[ball] = m.to.slice();
      if (m.t === "shoot") shot = true;
    });
    return { at: at, ball: ball, count: count, shot: shot, waiting: waiting };
  }

  /** The moves in beats: each move of the ball, with the runs made during it. */
  function beats(moves) {
    var out = [], runs = [];
    moves.forEach(function (m) {
      if (m.t === "run") runs.push(m);
      else { out.push({ ball: m, runs: runs }); runs = []; }
    });
    if (runs.length) out.push({ ball: null, runs: runs });
    return out;
  }

  /** Where a shot from here goes: null if there's no clear way to goal. */
  function aim(from, reds) {
    var keeper = reds[reds.length - 1].at;
    return [[84, 0], [116, 0]].sort(function (a, b) { return fromLine(keeper, from, b) - fromLine(keeper, from, a); })
      .find(function (c) { return reds.every(function (r) { return r.gk || fromLine(r.at, from, c) > RULES.block; }); }) || null;
  }

  /** Plays the plan out. Returns every frame to draw, and how it went. */
  function play(sit, moves) {
    var us = {}, reds = sit.reds.map(function (r) { return { at: r.at.slice(), home: r.at.slice(), mark: r.mark }; });
    reds.push({ at: [100, 10], gk: true });
    Object.keys(sit.us).forEach(function (k) { us[k] = sit.us[k].slice(); });
    var holder = sit.ball, ball = us[holder].slice(), frames = [], passes = [], dribbled = {};
    var end = null, scored = false, reached = false;

    function snap() {
      var u = {}; Object.keys(us).forEach(function (k) { u[k] = us[k].slice(); });
      frames.push({ us: u, reds: reds.map(function (r) { return r.at.slice(); }), ball: ball.slice() });
    }
    // the reds: the nearest one goes to the ball, the others stay between their player and the goal
    function moveReds(target) {
      var presser = null;
      reds.forEach(function (r) { if (!r.gk && (!presser || dist(r.at, target) < dist(presser.at, target))) presser = r; });
      reds.forEach(function (r) {
        if (r.gk) { r.at = toward(r.at, [100 + (ball[0] - 100) * 0.2, 10], RULES.red * RULES.dt); return; }
        if (r === presser) { r.at = toward(r.at, target, RULES.press * RULES.dt); return; }
        var spot = r.mark === "zone" ? [r.home[0] + (ball[0] - r.home[0]) * 0.25, r.home[1] + (ball[1] - r.home[1]) * 0.15]
          : toward(us[r.mark], GOAL, 16);
        r.at = toward(r.at, spot, RULES.red * RULES.dt);
      });
    }
    function near(p, by) { return reds.some(function (r) { return dist(r.at, p) < by; }); }
    function check() {
      if (sit.goal.t === "line" && holder && us[holder][1] <= sit.goal.y && (!sit.goal.side || us[holder][0] >= W / 2)) reached = true;
    }

    snap();
    beats(moves).some(function (b) {
      var m = b.ball, from = ball.slice(), passer = holder;
      if (m && m.t === "shoot") {
        var spot = aim(from, reds), d = dist(from, GOAL), tight = from[1] < Math.abs(from[0] - 100) * 0.55;
        var to = spot || [100, 0], stop = 1;
        if (!spot) { end = "blocked"; stop = 0.35; }
        else if (tight) { end = "tight"; to = [from[0] < 100 ? 76 : 124, 0]; }
        else if (d > RULES.shotMax) { end = "far"; stop = 0.9; to = reds[reds.length - 1].at.slice(); }
        else { scored = true; }
        holder = null;
        for (var s = 0; s <= 1.0001; s += RULES.dt / Math.max(0.3, d / 190)) { ball = lerp(from, to, Math.min(s, stop)); snap(); }
        ball = lerp(from, to, stop); snap();
        return true;
      }
      var legs = b.runs.map(function (r) { return { who: r.who, to: r.to }; });
      if (m && m.t === "dribble") legs.push({ who: holder, to: m.to, slow: true });
      var time = legs.reduce(function (t, l) { return Math.max(t, dist(us[l.who], l.to) / (l.slow ? RULES.dribble : RULES.run)); }, 0);
      var target = null, flight = 0, fromSpot = m && m.t === "pass" ? us[m.who].slice() : null;
      if (m && m.t === "pass") {
        var leg = b.runs.filter(function (r) { return r.who === m.who; })[0];
        target = leg ? leg.to : us[m.who];
        flight = Math.max(0.15, dist(from, target) / RULES.ball);
        time = Math.max(time, flight);
      }
      // a pass to a runner is weighted to meet them: rolled up to half speed, and held until then
      flight = Math.min(time, flight * 2);
      var leaves = time - flight;
      for (var t = RULES.dt; t < time + RULES.dt; t += RULES.dt) {
        legs.forEach(function (l) { us[l.who] = toward(us[l.who], l.to, (l.slow ? RULES.dribble : RULES.run) * RULES.dt); });
        if (target && t > leaves) {
          holder = null;
          ball = lerp(from, target, Math.min(1, (t - leaves) / flight));
          moveReds(target);
          if (dist(ball, from) > 6 && near(ball, RULES.cutOut)) { snap(); end = "cut"; return true; }
        } else {
          ball = us[holder].slice();
          moveReds(ball);
          if (near(ball, RULES.tackle)) { snap(); end = m && m.t === "dribble" ? "tackled" : "slow"; return true; }
          check();
        }
        snap();
      }
      if (target) {
        holder = m.who; ball = us[holder].slice();
        for (var c = 0; c < RULES.control; c += RULES.dt) { moveReds(ball); snap(); }
        if (near(ball, RULES.tackle)) { end = "tight-pass"; return true; }
        passes.push({ from: passer, to: m.who, start: from, end: target.slice(), ran: dist(fromSpot, target) > 12, began: fromSpot, drew: !!dribbled[passer] });
      }
      if (m && m.t === "dribble") dribbled[holder] = true;
      check();
      return false;
    });

    var lost = end === "cut" || end === "tackled" || end === "slow" || end === "tight-pass";
    var won = sit.goal.t === "score" ? scored : reached && !lost;
    // the first star is for keeping the ball, once it has gone somewhere
    var kept = !lost && end !== "blocked" && passes.length > 0;
    var bonus = won && didBonus(sit.bonus.t, passes);
    return { frames: frames, end: end, scored: scored, kept: kept || won, won: won, bonus: bonus, stars: won ? (bonus ? 3 : 2) : kept ? 1 : 0, passes: passes };
  }

  function didBonus(t, passes) {
    var back = function (p) { return p.end[1] > p.start[1] + 8; };
    return passes.some(function (p, i) {
      if (t === "run") return p.ran;
      if (t === "back") return back(p);
      if (t === "draw") return p.drew;
      if (t === "overlap") return p.ran && p.began[1] > p.start[1] && p.end[1] < p.start[1];
      if (t === "return") return p.ran && passes.slice(0, i).some(function (q) { return q.from === p.to; });
      if (t === "backrun") return p.ran && passes.slice(0, i).some(back);
      return false;
    });
  }

  /** What our player is called in this formation. */
  function nameOf(sit, key, shape) { return (sit.names && sit.names[shape] && sit.names[shape][key]) || key; }
  function words(sit, text, shape) { return text.replace(/\{(\w+)\}/g, function (_, k) { return nameOf(sit, k, shape); }); }

  return { W: W, H: H, RULES: RULES, SITUATIONS: SITUATIONS, planned: planned, play: play, reach: reach, nameOf: nameOf, words: words };
})();
