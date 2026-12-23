/* Next Move, the Training Hub's positioning game, played on squares and in
   turns like chess: the situations and the rules. No page code in here (that's
   next-move.js), so lib/nextMove.test.mjs can check every situation can be won.

   A square is [column, row]; we attack up the board, towards row 0. Our turn:
   one run if we want it (a player without the ball, up to two squares), then
   the ball moves: a pass (as far as the board's `pass`, in squares), a dribble
   (one square) or a shot. Then the reds: one
   right next to the ball (not diagonally) wins it; if there isn't one, the
   nearest comes one square towards the ball and one other moves a square to
   cover. So a red who has just arrived can always be seen, and there's a turn
   to get away. Nothing is random: the same moves always end the same way.

   9v9 and 11v11 have offside, judged from where the player was when our turn
   began: a run and the pass to it happen together, so a run timed with the pass
   is onside. */
var NextMove = (function () {
  var BOARDS = { "5v5": { cols: 5, rows: 8, pass: 3 }, "7v7": { cols: 7, rows: 9, pass: 4 }, "9v9": { cols: 9, rows: 10, pass: 4, offside: true },
    "11v11": { cols: 9, rows: 10, pass: 4, offside: true } };
  var RUN = 2;

  /* ── The situations ──
     us/ball: our players' squares and who starts with it. reds: theirs, their
     keeper last. goal: score, or get the ball to a row up the board (and a
     side of it) and keep it there. turns: how many we have. bonus: the
     coaching point, for the third star. example: one way of doing it, for
     "Show me". names: what our players are called in the format's other
     formation ("" for its usual one). In the words, {D} is that player's name.
     goalKick: it starts with one, so the keeper has to pass it, and in 5v5 and
     7v7 the reds have retreated to their own half until they do.
     inShape: where everyone stands in that other formation, so each player is
     where their position plays. */
  var SITUATIONS = {
    "5v5": [
      { id: "1", title: "Keeper’s Ball", goalKick: true, brief: "It’s your goal kick, so the reds have dropped back. Get the ball over the halfway line.",
        hint: "The reds come as soon as the keeper passes. Who has space out wide?",
        why: "Going wide makes the pitch big, so the reds can’t guard everybody.",
        us: { GK: [2, 7], D: [2, 6], L: [1, 5], R: [3, 5], S: [2, 2] }, ball: "GK",
        reds: [[4, 1], [3, 1], [3, 3], [2, 1], [2, 0]], turns: 5,
        goal: { t: "row", row: 3 }, bonus: { t: "run", text: "Pass to someone who has just made a run" },
        names: { "2-1-1": { D: "M", L: "D", R: "D" } },
        example: [{ t: "pass", who: "D" }, { run: ["R", 4, 3], t: "pass", who: "R" }],
        inShape: { "2-1-1": { us: { GK: [2, 7], D: [2, 4], L: [1, 6], R: [3, 6], S: [2, 3] },
          reds: [[1, 3], [0, 2], [2, 2], [3, 1], [2, 0]],
          example: [{ t: "pass", who: "L" }, { run: ["D", 4, 3], t: "pass", who: "D" }] } } },
      { id: "2", title: "Beat the Beehive", brief: "Everyone has swarmed to the ball! Get it to the other side and into the yellow squares.",
        hint: "Look at the empty side of the pitch. {D} is behind you and can help the ball get there.",
        why: "When one side is crowded, the other side is empty. Going backwards first is often the quickest way there.",
        us: { GK: [2, 7], D: [1, 6], L: [0, 4], R: [4, 5], S: [2, 2] }, ball: "L",
        reds: [[0, 2], [1, 3], [2, 4], [2, 3], [2, 0]], turns: 5,
        goal: { t: "row", row: 3, side: "right" }, bonus: { t: "back", text: "Use a pass backwards to get there" },
        names: { "2-1-1": { D: "D", L: "M", R: "D" } },
        example: [{ t: "pass", who: "D" }, { run: ["R", 4, 3], t: "pass", who: "R" }] },
      { id: "3", title: "Pass and Move", brief: "A red is right in front of you. Get the ball into the yellow squares.",
        hint: "Pass it, then don’t stand still! Run past the red and get it back.",
        why: "After you pass, move. The reds watch the ball and you run into the space behind.",
        us: { GK: [2, 7], D: [2, 6], L: [1, 5], R: [4, 5], S: [3, 4] }, ball: "L",
        reds: [[1, 3], [3, 2], [4, 3], [2, 1], [2, 0]], turns: 6,
        goal: { t: "row", row: 2 }, bonus: { t: "return", text: "Pass, run, and get it back" },
        names: { "2-1-1": { D: "D", L: "M", R: "D" } },
        example: [{ t: "pass", who: "S" }, { run: ["L", 0, 3], t: "pass", who: "L" }, { t: "dribble", to: [0, 2] }],
        inShape: { "2-1-1": { us: { GK: [2, 7], D: [1, 6], L: [2, 5], R: [3, 6], S: [3, 4] },
          reds: [[2, 3], [2, 2], [4, 3], [2, 1], [2, 0]],
          example: [{ t: "pass", who: "S" }, { run: ["L", 0, 3], t: "pass", who: "L" }, { t: "dribble", to: [0, 2] }] } } },
      { id: "4", title: "Two Against One", brief: "There’s only one red back. Score a goal!",
        hint: "Dribble at the red. When they come to you, who is left on their own?",
        why: "Making the defender come to you first leaves your friend free.",
        us: { GK: [2, 7], D: [2, 6], L: [1, 4], R: [4, 5], S: [3, 4] }, ball: "L",
        reds: [[2, 2], [1, 6], [3, 6], [4, 6], [2, 0]], turns: 5,
        goal: { t: "score" }, bonus: { t: "draw", text: "Dribble first, then pass" },
        names: { "2-1-1": { D: "D", L: "M", R: "D" } },
        example: [{ run: ["S", 3, 3], t: "dribble", to: [1, 3] }, { run: ["S", 3, 2], t: "pass", who: "S" }, { t: "shoot" }],
        inShape: { "2-1-1": { us: { GK: [2, 7], D: [2, 6], L: [1, 4], R: [3, 5], S: [3, 4] },
          reds: [[2, 2], [1, 6], [3, 6], [4, 6], [2, 0]],
          example: [{ t: "dribble", to: [1, 3] }, { run: ["S", 3, 2], t: "pass", who: "S" }, { t: "shoot" }] } } },
      { id: "5", title: "Stuck in the Corner", brief: "You’re in the corner and can’t shoot from there. Score a goal!",
        hint: "Look for a friend who can run in front of the goal.",
        why: "It’s hard to score from the corner. Pulling the ball back to someone in the middle makes it much easier.",
        us: { GK: [2, 7], D: [2, 5], L: [1, 4], R: [4, 1], S: [1, 1] }, ball: "R",
        reds: [[4, 4], [3, 0], [0, 0], [0, 3], [2, 0]], turns: 5,
        goal: { t: "score" }, bonus: { t: "run", text: "Pass to someone who has just made a run" },
        names: { "2-1-1": { D: "D", L: "D", R: "M" } },
        example: [{ run: ["L", 1, 2], t: "pass", who: "L" }, { t: "shoot" }],
        inShape: { "2-1-1": { us: { GK: [2, 7], D: [2, 4], L: [1, 5], R: [4, 1], S: [1, 2] },
          reds: [[4, 3], [3, 0], [0, 0], [0, 2], [2, 0]],
          example: [{ run: ["D", 2, 2], t: "pass", who: "D" }, { t: "shoot" }] } } }
    ],
    "7v7": [
      { id: "1", title: "Play Out From the Back", goalKick: true, brief: "It’s your goal kick, so the reds have dropped back. Get the ball over the halfway line.",
        hint: "The reds come as soon as the keeper passes. Bring them to you, then find the player they’ve left.",
        why: "The retreat line gives you a free first pass. Use it, let the reds come, and play into the space they leave.",
        us: { GK: [3, 8], DL: [2, 7], DR: [4, 7], LM: [2, 5], CM: [3, 6], RM: [6, 4], ST: [3, 2] }, ball: "GK",
        reds: [[2, 3], [5, 1], [3, 3], [1, 2], [4, 1], [3, 1], [3, 0]], turns: 6,
        goal: { t: "row", row: 3 }, bonus: { t: "run", text: "Pass to someone who has just made a run" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ t: "pass", who: "DR" }, { run: ["RM", 6, 3], t: "pass", who: "RM" }],
        inShape: { "3-2-1": { us: { GK: [3, 8], DL: [3, 7], DR: [4, 4], LM: [1, 6], CM: [3, 6], RM: [5, 6], ST: [4, 2] },
          reds: [[1, 3], [2, 2], [4, 1], [2, 1], [5, 2], [3, 1], [3, 0]],
          example: [{ t: "pass", who: "CM" }, { run: ["DR", 6, 3], t: "pass", who: "DR" }] } } },
      { id: "2", title: "Switch It", brief: "The left side is packed. Move the ball to the right and into the yellow squares.",
        hint: "The way out is behind you. Two quick passes can beat one long one.",
        why: "The reds slide across to the ball. Move it quicker than they can run and the far side is open.",
        us: { GK: [3, 8], DL: [1, 7], DR: [4, 7], LM: [0, 5], CM: [2, 5], RM: [6, 5], ST: [3, 3] }, ball: "LM",
        reds: [[0, 3], [1, 4], [2, 4], [3, 4], [4, 3], [3, 2], [3, 0]], turns: 5,
        goal: { t: "row", row: 3, side: "right" }, bonus: { t: "back", text: "Use a pass backwards to get there" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ t: "pass", who: "DL" }, { t: "pass", who: "DR" }, { run: ["RM", 6, 3], t: "pass", who: "RM" }],
        inShape: { "3-2-1": { us: { GK: [3, 8], DL: [3, 7], DR: [4, 6], LM: [0, 5], CM: [2, 5], RM: [6, 5], ST: [3, 3] },
          reds: [[0, 3], [1, 4], [2, 4], [3, 4], [4, 3], [3, 2], [3, 0]],
          example: [{ t: "pass", who: "DL" }, { t: "pass", who: "DR" }, { run: ["RM", 6, 3], t: "pass", who: "RM" }] } } },
      { id: "3", title: "Up, Back and Through", brief: "The striker has the ball with a red on their back. Get it into the yellow squares.",
        hint: "{ST} can’t turn. Lay it back to someone facing forwards, then send a runner through.",
        why: "The player facing forwards can see the runner. Up, back and through beats a defender who’s tight.",
        us: { GK: [3, 8], DL: [2, 7], DR: [4, 7], LM: [0, 5], CM: [3, 6], RM: [6, 4], ST: [3, 4] }, ball: "ST",
        reds: [[3, 3], [1, 5], [2, 3], [1, 3], [5, 2], [3, 1], [3, 0]], turns: 6,
        goal: { t: "row", row: 2 }, bonus: { t: "backrun", text: "Lay it back, then find a runner" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ t: "pass", who: "CM" }, { run: ["RM", 5, 2], t: "pass", who: "RM" }],
        inShape: { "3-2-1": { us: { GK: [3, 8], DL: [3, 7], DR: [4, 6], LM: [0, 5], CM: [2, 6], RM: [6, 4], ST: [3, 4] },
          reds: [[3, 3], [1, 5], [2, 3], [1, 3], [4, 3], [3, 1], [3, 0]],
          example: [{ t: "pass", who: "CM" }, { run: ["RM", 5, 2], t: "pass", who: "RM" }] } } },
      { id: "4", title: "Go Round the Outside", brief: "{RM} has the ball with a red in the way. Get it into the yellow squares.",
        hint: "{DR} can run round the outside. When the reds chase, who do they leave?",
        why: "That’s an overlap. The reds go to the runner, and that leaves someone else free.",
        us: { GK: [3, 8], DL: [2, 7], DR: [6, 6], LM: [1, 6], CM: [3, 6], RM: [5, 5], ST: [3, 2] }, ball: "RM",
        reds: [[5, 3], [3, 1], [4, 2], [2, 4], [4, 4], [4, 7], [3, 0]], turns: 5,
        goal: { t: "row", row: 3 }, bonus: { t: "overlap", text: "Pass to someone who has run past the ball" },
        names: { "3-2-1": { DL: "CB", DR: "RWB", LM: "LWB", CM: "CM", RM: "CM" } },
        example: [{ run: ["DR", 6, 4], t: "pass", who: "DR" }, { run: ["RM", 3, 3], t: "pass", who: "RM" }],
        inShape: { "3-2-1": { us: { GK: [3, 8], DL: [3, 7], DR: [6, 6], LM: [1, 5], CM: [3, 6], RM: [5, 5], ST: [3, 2] },
          reds: [[5, 2], [3, 1], [4, 2], [4, 4], [1, 4], [4, 6], [3, 0]],
          example: [{ run: ["DR", 6, 4], t: "pass", who: "DR" }, { run: ["RM", 6, 3], t: "pass", who: "RM" }] } } },
      { id: "5", title: "Pull It Back", brief: "You’ve got to the corner but the angle’s too tight. Score a goal!",
        hint: "The reds have dropped deep. Who could arrive at the edge of the box?",
        why: "Defenders run back towards their goal, which leaves space behind them for someone arriving late.",
        us: { GK: [3, 8], DL: [2, 6], DR: [4, 6], LM: [0, 1], CM: [3, 4], RM: [6, 3], ST: [4, 1] }, ball: "LM",
        reds: [[1, 3], [3, 1], [4, 2], [5, 3], [4, 4], [2, 5], [3, 0]], turns: 5,
        goal: { t: "score" }, bonus: { t: "run", text: "Pass to someone who has just made a run" },
        names: { "3-2-1": { DL: "CB", DR: "CM", LM: "LWB", CM: "CM", RM: "RWB" } },
        example: [{ run: ["CM", 2, 2], t: "pass", who: "CM" }, { t: "shoot" }],
        inShape: { "3-2-1": { us: { GK: [3, 8], DL: [3, 6], DR: [4, 5], LM: [0, 1], CM: [3, 4], RM: [6, 3], ST: [4, 1] },
          reds: [[1, 3], [4, 0], [5, 1], [6, 4], [5, 3], [2, 5], [3, 0]],
          example: [{ run: ["CM", 2, 2], t: "pass", who: "CM" }, { t: "shoot" }] } } }
    ],
    "9v9": [
      { id: "1", title: "Beat the Press", brief: "Three reds are pressing your keeper. Get the ball over the halfway line.",
        hint: "The full backs can split wide. Who does that pull the reds away from?",
        why: "Big when we have it: stretch the press and there’s always a gap to play through.",
        us: { GK: [4, 9], LB: [2, 7], CB: [4, 7], RB: [6, 7], LCM: [3, 6], RCM: [5, 6], LW: [1, 4], ST: [4, 3], RW: [7, 4] }, ball: "GK",
        reds: [[3, 5], [5, 5], [4, 5], [2, 4], [6, 4], [2, 2], [4, 2], [6, 2], [4, 0]], turns: 6,
        goal: { t: "row", row: 4 }, bonus: { t: "run", text: "Pass to someone who has just made a run" },
        names: { "": { LCM: "CM", RCM: "CM" }, "3-3-2": { LW: "LM", RW: "RM", LCM: "CM", RCM: "ST" } },
        example: [{ run: ["LB", 0, 5], t: "pass", who: "LB" }, { t: "dribble", to: [0, 4] }],
        inShape: { "3-3-2": { us: { GK: [4, 9], LB: [2, 7], CB: [4, 7], RB: [6, 7], LCM: [4, 6], RCM: [5, 3], LW: [1, 5], ST: [3, 3], RW: [7, 5] },
          reds: [[3, 5], [5, 5], [4, 5], [2, 4], [6, 4], [2, 2], [4, 2], [6, 2], [4, 0]],
          example: [{ t: "pass", who: "LB" }, { run: ["LW", 0, 3], t: "pass", who: "LW" }] } } },
      { id: "2", title: "Switch the Play", brief: "The left side is packed. Get the ball to the right and into the yellow squares.",
        hint: "Go back to go across. {RW} is waiting on the far side.",
        why: "The reds slide across to the ball. Move it quicker than they can run and the far side is open.",
        us: { GK: [4, 9], LB: [1, 7], CB: [4, 8], RB: [7, 7], LCM: [2, 5], RCM: [5, 6], LW: [0, 5], ST: [4, 3], RW: [8, 5] }, ball: "LW",
        reds: [[0, 3], [1, 4], [3, 5], [3, 4], [5, 4], [3, 2], [4, 2], [6, 2], [4, 0]], turns: 6,
        goal: { t: "row", row: 3, side: "right" }, bonus: { t: "back", text: "Use a pass backwards to get there" },
        names: { "": { LCM: "CM", RCM: "CM" }, "3-3-2": { LW: "LM", RW: "RM", RCM: "CM", LCM: "ST" } },
        example: [{ t: "pass", who: "CB" }, { t: "pass", who: "RW" }, { t: "dribble", to: [8, 4] }, { t: "dribble", to: [8, 3] }],
        inShape: { "3-3-2": { us: { GK: [4, 9], LB: [1, 7], CB: [4, 8], RB: [7, 7], LCM: [3, 3], RCM: [4, 6], LW: [0, 5], ST: [5, 3], RW: [8, 5] },
          reds: [[0, 3], [1, 4], [3, 5], [3, 4], [5, 4], [3, 2], [4, 2], [6, 2], [4, 0]],
          example: [{ t: "pass", who: "CB" }, { t: "pass", who: "RB" }, { run: ["RW", 8, 3], t: "pass", who: "RW" }] } } },
      { id: "3", title: "Time Your Run", brief: "Their defence has pushed up high. Get in behind it, into the yellow squares.",
        hint: "If you’re past the orange line before the pass, you’re offside. Run and pass in the same turn.",
        why: "Start level with the last defender and go as the pass is played. Too early and you’re offside.",
        us: { GK: [4, 9], LB: [2, 7], CB: [4, 7], RB: [6, 7], LCM: [3, 6], RCM: [5, 5], LW: [0, 4], ST: [5, 4], RW: [8, 3] }, ball: "CB",
        reds: [[2, 3], [4, 3], [5, 3], [3, 4], [3, 5], [2, 5], [7, 4], [5, 8], [4, 0]], turns: 5,
        goal: { t: "row", row: 2 }, bonus: { t: "behind", text: "Pass as the runner goes in behind" },
        names: { "": { LCM: "CM", RCM: "CM" }, "3-3-2": { LW: "LM", RW: "RM", RCM: "CM", LCM: "ST" } },
        example: [{ t: "pass", who: "RCM" }, { run: ["RW", 7, 2], t: "pass", who: "RW" }],
        inShape: { "3-3-2": { us: { GK: [4, 9], LB: [2, 7], CB: [4, 7], RB: [6, 7], LCM: [4, 4], RCM: [5, 5], LW: [0, 4], ST: [5, 4], RW: [8, 4] },
          reds: [[2, 3], [4, 3], [5, 3], [3, 4], [3, 5], [1, 6], [7, 4], [5, 8], [4, 0]],
          example: [{ t: "pass", who: "RCM" }, { run: ["RW", 7, 2], t: "pass", who: "RW" }] } } },
      { id: "4", title: "The Overlap", brief: "{RW} has the ball with a red in the way. Get it into the yellow squares.",
        hint: "{RB} can run round the outside. When the reds chase, who do they leave?",
        why: "The overlap pulls a defender wide. Use the runner, or use the space they’ve made.",
        us: { GK: [4, 9], LB: [1, 7], CB: [4, 7], RB: [8, 6], LCM: [3, 6], RCM: [5, 5], LW: [1, 5], ST: [4, 4], RW: [7, 5] }, ball: "RW",
        reds: [[7, 3], [4, 3], [6, 4], [3, 3], [5, 2], [1, 3], [2, 5], [3, 2], [4, 0]], turns: 6,
        goal: { t: "row", row: 3 }, bonus: { t: "overlap", text: "Pass to someone who has run past the ball" },
        names: { "": { LCM: "CM", RCM: "CM" }, "3-3-2": { LW: "LM", RW: "RM", LCM: "CM", RCM: "ST" } },
        example: [{ run: ["RB", 8, 4], t: "pass", who: "RB" }, { run: ["RW", 6, 3], t: "pass", who: "RW" }],
        inShape: { "3-3-2": { us: { GK: [4, 9], LB: [1, 7], CB: [4, 7], RB: [8, 6], LCM: [5, 5], RCM: [4, 3], LW: [1, 5], ST: [4, 4], RW: [7, 5] },
          reds: [[7, 3], [3, 4], [6, 4], [3, 3], [6, 1], [1, 3], [2, 5], [3, 2], [4, 0]],
          example: [{ run: ["RB", 8, 4], t: "pass", who: "RB" }, { run: ["RW", 6, 3], t: "pass", who: "RW" }] } } },
      { id: "5", title: "Pull It Back", brief: "You’ve got to the corner but the angle’s too tight. Score a goal!",
        hint: "The reds have dropped deep. Who could arrive at the edge of the box?",
        why: "Defenders run back towards their goal, which leaves space behind them for someone arriving late.",
        us: { GK: [4, 9], LB: [2, 6], CB: [4, 7], RB: [6, 6], LCM: [3, 4], RCM: [6, 5], LW: [0, 1], ST: [5, 1], RW: [7, 3] }, ball: "LW",
        reds: [[1, 3], [4, 1], [5, 2], [6, 2], [5, 3], [4, 4], [7, 4], [2, 5], [4, 0]], turns: 5,
        goal: { t: "score" }, bonus: { t: "run", text: "Pass to someone who has just made a run" },
        names: { "": { LCM: "CM", RCM: "CM" }, "3-3-2": { LW: "LM", RW: "RM", RCM: "CM", LCM: "ST" } },
        example: [{ run: ["LCM", 3, 2], t: "pass", who: "LCM" }, { t: "shoot" }],
        inShape: { "3-3-2": { us: { GK: [4, 9], LB: [2, 6], CB: [4, 7], RB: [6, 6], LCM: [2, 2], RCM: [3, 4], LW: [0, 1], ST: [5, 1], RW: [7, 3] },
          reds: [[1, 3], [5, 0], [5, 2], [6, 2], [5, 3], [5, 4], [7, 4], [2, 5], [4, 0]],
          example: [{ run: ["RCM", 3, 2], t: "pass", who: "RCM" }, { t: "shoot" }] } } }
    ],
    "11v11": [
      { id: "1", title: "Drop In", brief: "Two reds are pressing your centre backs. Get the ball over the halfway line.",
        hint: "{DM} can drop in to help. Who do the reds leave when they follow?",
        why: "A midfielder dropping in gives you an extra player at the back, so two pressing reds can’t cover everyone.",
        us: { GK: [4, 9], LB: [0, 6], LCB: [2, 8], RCB: [6, 8], RB: [8, 6], DM: [4, 6], LCM: [2, 5], RCM: [6, 5], LW: [0, 3], ST: [4, 3], RW: [8, 3] }, ball: "LCB",
        reds: [[4, 5], [5, 6], [1, 4], [3, 4], [5, 4], [7, 4], [1, 2], [3, 2], [5, 2], [7, 2], [4, 0]], turns: 6,
        goal: { t: "row", row: 4 }, bonus: { t: "run", text: "Pass to someone who has just made a run" },
        names: { "": { LCB: "CB", RCB: "CB", LCM: "CM", RCM: "CM" }, "4-4-2": { LCB: "CB", RCB: "CB", LW: "LM", RW: "RM", DM: "CM", LCM: "CM", RCM: "ST" } },
        example: [{ run: ["DM", 4, 8], t: "pass", who: "DM" }, { run: ["LB", 0, 4], t: "pass", who: "LB" }],
        inShape: { "4-4-2": { us: { GK: [4, 9], LB: [0, 6], LCB: [2, 8], RCB: [6, 8], RB: [8, 6], DM: [4, 6], LCM: [3, 5], RCM: [5, 3], LW: [0, 4], ST: [3, 3], RW: [8, 4] },
          reds: [[3, 6], [4, 5], [1, 4], [3, 4], [5, 4], [7, 4], [1, 2], [3, 2], [5, 2], [7, 2], [4, 0]],
          example: [{ run: ["DM", 5, 7], t: "pass", who: "DM" }, { run: ["RB", 7, 4], t: "pass", who: "RB" }] } } },
      { id: "2", title: "Find the Third Man", brief: "{DM} has the ball and the way forward is blocked. Get it into the yellow squares.",
        hint: "Pass to one player, then look for a different one running on to the next pass.",
        why: "The reds watch the ball and the player who gets it. The third player, already running, is the one they miss.",
        us: { GK: [4, 9], LB: [1, 6], LCB: [3, 8], RCB: [5, 8], RB: [7, 6], DM: [4, 6], LCM: [2, 5], RCM: [6, 5], LW: [0, 4], ST: [4, 3], RW: [8, 4] }, ball: "DM",
        reds: [[4, 4], [5, 7], [1, 3], [3, 4], [5, 4], [8, 3], [1, 2], [3, 2], [5, 2], [7, 2], [4, 0]], turns: 6,
        goal: { t: "row", row: 3 }, bonus: { t: "third", text: "One passes, one lays it off, a third runs on to it" },
        names: { "": { LCB: "CB", RCB: "CB", LCM: "CM", RCM: "CM" }, "4-4-2": { LCB: "CB", RCB: "CB", LW: "LM", RW: "RM", DM: "CM", LCM: "CM", RCM: "ST" } },
        example: [{ t: "pass", who: "LB" }, { run: ["ST", 2, 3], t: "pass", who: "ST" }],
        inShape: { "4-4-2": { us: { GK: [4, 9], LB: [1, 6], LCB: [3, 8], RCB: [5, 8], RB: [7, 6], DM: [4, 6], LCM: [3, 5], RCM: [5, 3], LW: [0, 4], ST: [3, 3], RW: [8, 4] },
          reds: [[4, 4], [5, 7], [1, 3], [3, 4], [5, 4], [7, 4], [1, 2], [3, 2], [5, 2], [7, 2], [4, 0]],
          example: [{ t: "pass", who: "LB" }, { run: ["ST", 2, 3], t: "pass", who: "ST" }] } } },
      { id: "3", title: "Beat the High Line", brief: "Their back four has pushed right up. Get in behind it, into the yellow squares.",
        hint: "Get the ball to someone facing forward first. Then run and pass in the same turn.",
        why: "A high line leaves space behind it. Go as the pass is played, not before, and you’re onside.",
        us: { GK: [4, 9], LB: [0, 6], LCB: [2, 8], RCB: [5, 8], RB: [8, 6], DM: [4, 7], LCM: [3, 6], RCM: [5, 6], LW: [0, 4], ST: [4, 4], RW: [8, 4] }, ball: "RCB",
        reds: [[0, 3], [3, 3], [5, 3], [7, 3], [2, 5], [3, 5], [7, 6], [7, 5], [3, 7], [6, 7], [4, 0]], turns: 6,
        goal: { t: "row", row: 2 }, bonus: { t: "behind", text: "Pass as the runner goes in behind" },
        names: { "": { LCB: "CB", RCB: "CB", LCM: "CM", RCM: "CM" }, "4-4-2": { LCB: "CB", RCB: "CB", LW: "LM", RW: "RM", DM: "CM", RCM: "CM", LCM: "ST" } },
        example: [{ t: "pass", who: "RCM" }, { run: ["ST", 6, 2], t: "pass", who: "ST" }],
        inShape: { "4-4-2": { us: { GK: [4, 9], LB: [1, 6], LCB: [3, 8], RCB: [5, 8], RB: [7, 6], DM: [4, 6], LCM: [4, 4], RCM: [5, 6], LW: [0, 4], ST: [5, 4], RW: [8, 4] },
          reds: [[1, 3], [2, 3], [5, 3], [7, 3], [2, 5], [3, 5], [6, 4], [7, 5], [3, 6], [6, 7], [4, 0]],
          example: [{ t: "pass", who: "RCM" }, { run: ["ST", 6, 2], t: "pass", who: "ST" }] } } },
      { id: "4", title: "Free the Winger", brief: "Everyone’s over on the left. Get the ball to the right and into the yellow squares.",
        hint: "Go back to go across. {RW} is on the far side with room to run.",
        why: "Keep the ball on one side to pull the reds over, then switch it fast. Your winger gets a lot of grass to run into.",
        us: { GK: [4, 9], LB: [1, 6], LCB: [3, 8], RCB: [5, 8], RB: [7, 7], DM: [4, 7], LCM: [2, 5], RCM: [5, 6], LW: [0, 4], ST: [3, 3], RW: [8, 5] }, ball: "LW",
        reds: [[1, 1], [1, 3], [0, 6], [4, 6], [3, 4], [4, 4], [5, 4], [3, 2], [4, 3], [6, 2], [4, 0]], turns: 6,
        goal: { t: "row", row: 3, side: "right" }, bonus: { t: "back", text: "Use a pass backwards to get there" },
        names: { "": { LCB: "CB", RCB: "CB", LCM: "CM", RCM: "CM" }, "4-4-2": { LCB: "CB", RCB: "CB", LW: "LM", RW: "RM", DM: "CM", RCM: "CM", LCM: "ST" } },
        example: [{ t: "dribble", to: [1, 5] }, { run: ["RW", 8, 4], t: "pass", who: "RCB" }, { t: "pass", who: "RW" }, { t: "dribble", to: [8, 3] }],
        inShape: { "4-4-2": { us: { GK: [4, 9], LB: [1, 6], LCB: [3, 8], RCB: [5, 8], RB: [7, 7], DM: [3, 6], LCM: [5, 3], RCM: [5, 6], LW: [0, 4], ST: [3, 3], RW: [8, 5] },
          reds: [[1, 1], [1, 3], [0, 6], [4, 7], [3, 4], [4, 4], [5, 4], [3, 2], [4, 3], [6, 2], [4, 0]],
          example: [{ t: "pass", who: "LCB" }, { t: "pass", who: "RB" }, { run: ["RW", 8, 3], t: "pass", who: "RW" }] } } },
      { id: "5", title: "One-Two at the Box", brief: "{RCM} has the ball outside a packed box. Score a goal!",
        hint: "Pass, then run past the red in front of you and get it back.",
        why: "A red can watch the ball or watch you, not both. Pass and go before they turn round.",
        us: { GK: [4, 9], LB: [1, 5], LCB: [3, 7], RCB: [5, 7], RB: [7, 5], DM: [5, 5], LCM: [3, 4], RCM: [4, 3], LW: [1, 2], ST: [3, 2], RW: [7, 2] }, ball: "RCM",
        reds: [[1, 0], [5, 0], [5, 1], [6, 1], [2, 3], [5, 2], [6, 3], [8, 4], [3, 5], [4, 7], [4, 0]], turns: 6,
        goal: { t: "score" }, bonus: { t: "return", text: "Pass, run, and get it back" },
        names: { "": { LCB: "CB", RCB: "CB", LCM: "CM", RCM: "CM" }, "4-4-2": { LCB: "CB", RCB: "CB", LW: "LM", RW: "RM", DM: "CM", RCM: "CM", LCM: "ST" } },
        example: [{ t: "pass", who: "ST" }, { run: ["RCM", 3, 1], t: "pass", who: "RCM" }, { t: "shoot" }],
        inShape: { "4-4-2": { us: { GK: [4, 9], LB: [1, 5], LCB: [3, 7], RCB: [5, 7], RB: [7, 5], DM: [4, 5], LCM: [3, 2], RCM: [4, 3], LW: [1, 2], ST: [6, 2], RW: [7, 2] },
          reds: [[1, 0], [5, 0], [5, 1], [6, 1], [2, 3], [5, 2], [6, 3], [8, 4], [2, 4], [4, 7], [4, 0]],
          example: [{ t: "pass", who: "LCM" }, { run: ["RCM", 3, 1], t: "pass", who: "RCM" }, { t: "shoot" }] } } }
    ]
  };

  /* ── Squares ── */
  function same(a, b) { return a[0] === b[0] && a[1] === b[1]; }
  function king(a, b) { return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])); }
  function steps(a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]); }
  function fromLine(p, a, b) {   // how far p is from the line a–b, in squares
    var dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy;
    var k = n ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)) : 0;
    return Math.hypot(p[0] - a[0] - dx * k, p[1] - a[1] - dy * k);
  }
  function middle(board) { return (board.cols - 1) / 2; }
  Object.keys(SITUATIONS).forEach(function (f) { SITUATIONS[f].forEach(function (s) { s.format = f; }); });
  /** A format's situations, set out for the formation the team plays. */
  function situations(format, shape) {
    return (SITUATIONS[format] || []).map(function (s) { return Object.assign({}, s, (s.inShape || {})[shape]); });
  }

  /** The squares you can score from: in front of goal, one column either side. */
  function canScoreFrom(board, sq) { return sq[1] >= 1 && sq[1] <= 2 && Math.abs(sq[0] - middle(board)) <= 1; }
  /** The squares the ball has to reach, when the goal is a row. */
  function inTarget(sit, board, sq) { return sit.goal.t === "row" && sq[1] <= sit.goal.row && (!sit.goal.side || sq[0] > middle(board)); }

  /* ── A game ── */
  function start(sit) {
    var us = {}; Object.keys(sit.us).forEach(function (k) { us[k] = sit.us[k]; });
    return { sit: sit, board: BOARDS[sit.format], us: us, reds: sit.reds.slice(), ball: sit.ball, turn: 1, ran: null, lastRan: null, passes: [], drew: null, over: null };
  }
  function copy(g, change) { return Object.assign({}, g, change); }
  function taken(g, sq) { return g.reds.some(function (r) { return same(r, sq); }) || Object.keys(g.us).some(function (k) { return same(g.us[k], sq); }); }
  function around(g, from, far) {
    var out = [];
    for (var r = Math.max(0, from[1] - far); r <= Math.min(g.board.rows - 1, from[1] + far); r++)
      for (var c = Math.max(0, from[0] - far); c <= Math.min(g.board.cols - 1, from[0] + far); c++)
        if (!taken(g, [c, r])) out.push([c, r]);
    return out;
  }
  /** Where a player without the ball can run to. One run a turn, and the keeper stays home. */
  function runs(g, who) { return g.over || g.ran || who === g.ball || who === "GK" ? [] : around(g, g.us[who], RUN); }
  function dribbles(g) { return g.over || (g.sit.goalKick && g.turn === 1) ? [] : around(g, g.us[g.ball], 1); }
  function passes(g) { return g.over ? [] : Object.keys(g.us).filter(function (k) { return k !== g.ball && king(g.us[k], g.us[g.ball]) <= g.board.pass; }); }
  function canShoot(g) { return !g.over && g.sit.goal.t === "score" && canScoreFrom(g.board, g.us[g.ball]); }

  /** The row a player can't be past, ahead of the ball, when it's passed: the second-last red's, or the ball's, or halfway. */
  function offsideRow(g) {
    if (!g.board.offside) return -1;
    var line = g.reds.map(function (r) { return r[1]; }).sort(function (a, b) { return a - b; })[1];
    return Math.min(line, g.us[g.ball][1], g.board.rows / 2);
  }
  /** Whether a pass to this player would be offside: a run made this turn is timed with it, so counts from where it began. */
  function isOffside(g, k) { return (g.ran && g.ran.who === k ? g.ran.from : g.us[k])[1] < offsideRow(g); }

  /** The red who'd cut out a ball from a to b, or -1. */
  function inTheWay(reds, a, b) { return reds.findIndex(function (r) { return fromLine(r, a, b) < 0.45; }); }
  /** The red right next to a square, who'd win the ball there, or -1. */
  function nextTo(reds, sq) { return reds.findIndex(function (r) { return steps(r, sq) === 1; }); }

  function run(g, who, to) {
    var us = Object.assign({}, g.us); us[who] = to;
    return copy(g, { us: us, ran: { who: who, from: g.us[who] } });
  }

  /** The ball moves: { t:"pass", who } | { t:"dribble", to } | { t:"shoot" }. The reds haven't moved yet. */
  function ballMove(g, m) {
    var from = g.us[g.ball], by;
    if (m.t === "shoot") {
      var c = middle(g.board), field = g.reds.slice(0, -1);
      // either side of the keeper will do
      var clear = [[c - 0.6, -0.5], [c + 0.6, -0.5]].filter(function (p) { return inTheWay(field, from, p) < 0; })[0];
      return copy(g, clear ? { over: "goal", aim: clear } : { over: "blocked", by: inTheWay(field, from, [c - 0.6, -0.5]) });
    }
    if (m.t === "dribble") {
      var us = Object.assign({}, g.us); us[g.ball] = m.to;
      return copy(g, { us: us, drew: g.ball });
    }
    if (isOffside(g, m.who)) return copy(g, { over: "offside", to: m.who });
    by = inTheWay(g.reds, from, g.us[m.who]);
    if (by >= 0) return copy(g, { over: "cut", by: by, to: m.who });
    var ran = g.ran && g.ran.who === m.who ? g.ran : g.lastRan && g.lastRan.who === m.who ? g.lastRan : null;
    return copy(g, { ball: m.who, passes: g.passes.concat([{ from: g.ball, to: m.who, start: from, end: g.us[m.who], ran: !!ran, began: ran ? ran.from : g.us[m.who], drew: g.drew === g.ball, behind: !!g.ran && g.ran.who === m.who && g.us[m.who][1] < offsideRow(g) }]) });
  }

  /** The reds' turn, and the end of ours. `moved` says which of them moved. */
  function redTurn(g) {
    if (g.over) return g;
    var at = g.us[g.ball], by = nextTo(g.reds, at);
    if (by >= 0) return copy(g, { over: "tackled", by: by });
    if (inTarget(g.sit, g.board, at)) return copy(g, { over: "there" });
    var reds = g.reds.slice(), gk = reds.length - 1, moved = [];
    var now = copy(g, { reds: reds });
    // one presses: the nearest to the ball, the one nearer their goal if two are
    var press = 0;
    for (var i = 1; i < gk; i++) if (steps(reds[i], at) < steps(reds[press], at) || (steps(reds[i], at) === steps(reds[press], at) && reds[i][1] < reds[press][1])) press = i;
    var best = around(now, reds[press], 1).sort(function (a, b) { return steps(a, at) - steps(b, at) || a[1] - b[1] || Math.abs(a[0] - middle(g.board)) - Math.abs(b[0] - middle(g.board)); })[0];
    if (best && steps(best, at) < steps(reds[press], at)) { reds[press] = best; moved.push(press); }
    // one covers: whoever can do most, in one square, about the passes that would hurt
    var worry = danger(now), pick = null;
    for (i = 0; i < gk; i++) {
      if (i === press) continue;
      var home = reds[i];
      around(now, home, 1).forEach(function (sq) {
        reds[i] = sq; var d = danger(now);
        if (d < worry - 0.01) { worry = d; pick = [i, sq]; }
      });
      reds[i] = home;
    }
    if (pick) { reds[pick[0]] = pick[1]; moved.push(pick[0]); }
    var out = g.turn >= g.sit.turns;
    return copy(g, { reds: reds, moved: moved, turn: out ? g.turn : g.turn + 1, lastRan: g.ran, ran: null, over: out ? "turns" : null });
  }
  /** How much the reds have to worry about: our players they've left open, the nearer their goal the worse. */
  function danger(g) {
    var from = g.us[g.ball], sum = 0;
    Object.keys(g.us).forEach(function (k) {
      if (k === g.ball || k === "GK" || isOffside(g, k)) return;
      var sq = g.us[k];
      if (king(from, sq) <= g.board.pass && inTheWay(g.reds, from, sq) < 0 && nextTo(g.reds, sq) < 0) sum += Math.pow(g.board.rows - sq[1], 1.5) * (inTarget(g.sit, g.board, sq) || (g.sit.goal.t === "score" && canScoreFrom(g.board, sq)) ? 2 : 1);
    });
    return sum;
  }

  /** How it went, once it's over: { won, kept, bonus, stars }. */
  function score(g) {
    var won = g.over === "goal" || g.over === "there", kept = won || (g.over === "turns" && g.passes.length > 0);
    var bonus = won && didBonus(g.sit.bonus.t, g.passes);
    return { won: won, kept: kept, bonus: bonus, stars: won ? (bonus ? 3 : 2) : kept ? 1 : 0 };
  }
  function didBonus(t, list) {
    var back = function (p) { return p.end[1] > p.start[1]; };
    return list.some(function (p, i) {
      if (t === "run") return p.ran;
      if (t === "back") return back(p);
      if (t === "draw") return p.drew;
      if (t === "behind") return p.behind;
      if (t === "overlap") return p.ran && p.began[1] > p.start[1] && p.end[1] < p.start[1];
      if (t === "third") return p.ran && i > 0 && list[i - 1].from !== p.to;
      if (t === "return") return p.ran && list.slice(0, i).some(function (q) { return q.from === p.to; });
      if (t === "backrun") return p.ran && list.slice(0, i).some(back);
      return false;
    });
  }

  /** What our player is called in this formation. */
  function nameOf(sit, key, shape) { return ((sit.names[shape] || sit.names[""] || {})[key]) || key; }
  function words(sit, text, shape) { return text.replace(/\{(\w+)\}/g, function (_, k) { return nameOf(sit, k, shape); }); }

  return { BOARDS: BOARDS, situations: situations, start: start, runs: runs, dribbles: dribbles, passes: passes, canShoot: canShoot, run: run, ballMove: ballMove, redTurn: redTurn,
    score: score, nextTo: nextTo, inTheWay: inTheWay, inTarget: inTarget, canScoreFrom: canScoreFrom, offsideRow: offsideRow, isOffside: isOffside, middle: middle, nameOf: nameOf, words: words };
})();
