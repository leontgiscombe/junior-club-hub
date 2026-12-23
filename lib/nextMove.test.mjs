import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const G = runInNewContext(readFileSync(new URL("../public/training-hub/next-move-engine.js", import.meta.url), "utf8") + ";NextMove");
const SIZE = { "5v5": 5, "7v7": 7, "9v9": 9, "11v11": 11 };
const LABELS = {
  "5v5": { "": ["GK", "D", "L", "R", "S"], "2-1-1": ["GK", "D", "D", "M", "S"] },
  "7v7": { "": ["GK", "DL", "DR", "LM", "CM", "RM", "ST"], "3-2-1": ["GK", "CB", "LWB", "RWB", "CM", "CM", "ST"] },
  "9v9": { "": ["GK", "LB", "CB", "RB", "CM", "CM", "LW", "ST", "RW"], "3-3-2": ["GK", "LB", "CB", "RB", "LM", "CM", "RM", "ST", "ST"] },
  "11v11": {
    "": ["GK", "LB", "CB", "CB", "RB", "DM", "CM", "CM", "LW", "ST", "RW"],
    "4-4-2": ["GK", "LB", "CB", "CB", "RB", "LM", "CM", "CM", "RM", "ST", "ST"],
  },
};
const all = Object.entries(LABELS).flatMap(([format, shapes]) => Object.keys(shapes).flatMap((shape) =>
  G.situations(format, shape).map((sit) => ({ format, shape, sit, name: `${format} ${shape || "usual shape"}, ${sit.title}` }))));
const has = (squares, [c, r]) => squares.some((s) => s[0] === c && s[1] === r);
/** Every way the ball can move from here. */
const balls = (g) => [
  ...G.passes(g).map((who) => ({ t: "pass", who })),
  ...G.dribbles(g).map((to) => ({ t: "dribble", to })),
  ...(G.canShoot(g) ? [{ t: "shoot" }] : []),
];
/** Every run we could make first, and none. */
const afterRun = (g) => [g, ...Object.keys(g.us).flatMap((who) => G.runs(g, who).map((to) => G.run(g, who, to)))];

for (const { format, shape, sit, name } of all) {
  test(`${name}: "Show me" earns all three stars with legal moves`, () => {
    let g = G.start(sit);
    for (const { run, ...move } of sit.example) {
      assert.equal(g.over, null, `over too soon: ${g.over}`);
      if (run) {
        assert.ok(has(G.runs(g, run[0]), [run[1], run[2]]), `can't run ${run}`);
        g = G.run(g, run[0], [run[1], run[2]]);
      }
      if (move.t === "pass") assert.ok(G.passes(g).includes(move.who), `can't pass to ${move.who}`);
      if (move.t === "dribble") assert.ok(has(G.dribbles(g), move.to), `can't dribble to ${move.to}`);
      if (move.t === "shoot") assert.ok(G.canShoot(g), "can't shoot");
      g = G.redTurn(G.ballMove(g, move));
    }
    assert.equal(G.score(g).stars, 3, `ended ${g.over}`);
  });

  test(`${name}: can't be won, or already lost, on the first turn`, () => {
    const start = G.start(sit);
    // only the striker with "a red on their back" starts with one next to them
    assert.equal(G.nextTo(start.reds, start.us[start.ball]) >= 0, /red on their back/.test(sit.brief));
    for (const g of afterRun(start)) for (const m of balls(g)) {
      assert.equal(G.score(G.redTurn(G.ballMove(g, m))).won, false, JSON.stringify([g.ran, g.us[g.ran?.who], m]));
    }
  });

  test(`${name}: full teams, one to a square, named as each formation names them`, () => {
    const { cols, rows } = G.BOARDS[format];
    const squares = [...Object.values(sit.us), ...sit.reds];
    assert.equal(Object.keys(sit.us).length, SIZE[format]);
    assert.equal(sit.reds.length, SIZE[format]);
    assert.equal(new Set(squares.map(String)).size, squares.length, "two players on a square");
    for (const [c, r] of squares) assert.ok(c >= 0 && c < cols && r >= 0 && r < rows);
    assert.deepEqual(Object.keys(sit.us).map((k) => G.nameOf(sit, k, shape)).sort(), [...LABELS[format][shape]].sort());
    for (const text of [sit.brief, sit.hint, sit.why]) assert.doesNotMatch(G.words(sit, text, shape), /[{}]/);
  });

  test(`${name}: everyone is where their position plays`, () => {
    const mid = G.middle(G.BOARDS[format]);
    const at = Object.keys(sit.us).map((k) => ({ label: G.nameOf(sit, k, shape), ball: k === sit.ball, col: sit.us[k][0], row: sit.us[k][1] }));
    const those = (...labels) => at.filter((p) => labels.includes(p.label));
    for (const p of those("L", "DL", "LB", "LWB", "LM", "LW")) assert.ok(p.col < mid, `${p.label} on the right`);
    for (const p of those("R", "DR", "RB", "RWB", "RM", "RW")) assert.ok(p.col > mid, `${p.label} on the left`);
    const cbs = those("CB"), rest = at.filter((p) => !["GK", "CB"].includes(p.label));
    if (cbs.length === 1) assert.equal(cbs[0].col, mid, "the CB isn't in the middle");
    if (cbs.length === 2) assert.ok(cbs[0].col <= mid && cbs[1].col >= mid && cbs[0].col < cbs[1].col, "the CBs aren't either side of the middle");
    for (const cb of cbs) for (const p of rest) assert.ok(p.row <= cb.row, `${p.label} is behind the CB`);
    for (const st of those("ST", "S")) for (const p of those("CM", "DM", "M", "D", "DL", "DR", "LB", "RB")) assert.ok(p.ball || st.row <= p.row, `${p.label} is ahead of the striker`);
    for (const { run } of sit.example) if (run) assert.notEqual(G.nameOf(sit, run[0], shape), "CB", "the CB leaves the middle");
  });
}

test("a red next to the ball wins it, one on the diagonal doesn't, and nobody shares a square", () => {
  const sit = G.situations("5v5", "")[0];
  const g = { ...G.start(sit), ball: "S", us: { ...sit.us, S: [2, 4] } };
  assert.equal(G.redTurn({ ...g, reds: [[2, 3], [0, 0], [0, 1], [0, 2], [2, 0]] }).over, "tackled");
  const next = G.redTurn({ ...g, reds: [[1, 3], [0, 0], [0, 1], [0, 2], [2, 0]] });
  assert.equal(next.over, null);
  assert.equal(new Set([...Object.values(next.us), ...next.reds].map(String)).size, 10);
});

test("9v9: past the last defender is offside, level isn't, and a run timed with the pass is on", () => {
  const sit = G.situations("9v9", "")[2];
  const g = { ...G.start(sit), ball: "RCM" };
  const ST = (at) => ({ ...g, us: { ...g.us, ST: at } });
  const pass = (from) => G.ballMove(from, { t: "pass", who: "ST" }).over;
  assert.equal(G.offsideRow(g), 3);
  assert.equal(pass(ST([6, 2])), "offside");
  assert.equal(pass(ST([6, 3])), null);
  assert.equal(pass(G.run(ST([6, 4]), "ST", [6, 2])), null);
  assert.equal(pass(G.run(ST([6, 2]), "ST", [7, 3])), "offside");   // coming back doesn't put them on
  assert.equal(G.isOffside({ ...G.start(G.situations("7v7", "")[0]), us: { ...G.situations("7v7", "")[0].us, ST: [4, 1] } }, "ST"), false);
});

test("the third man is someone who runs on to it, not the one who started it", () => {
  const sit = G.situations("11v11", "")[1];
  const p = (from, to, ran) => ({ from, to, ran, start: [4, 6], end: [4, 4] });
  const stars = (passes) => G.score({ ...G.start(sit), over: "there", passes }).stars;
  assert.equal(stars([p("DM", "ST"), p("ST", "LCM", true)]), 3);
  assert.equal(stars([p("DM", "ST"), p("ST", "DM", true)]), 2);
  assert.equal(stars([p("DM", "ST"), p("ST", "LCM", false)]), 2);
});

test("goal kicks: the reds have retreated to their own half, and the keeper has to pass it", () => {
  const kicks = all.filter(({ sit }) => sit.goalKick);
  assert.deepEqual(kicks.map((k) => k.format), ["5v5", "5v5", "7v7", "7v7"]);
  for (const { format, sit } of kicks) {
    const g = G.start(sit);
    assert.equal(sit.ball, "GK");
    for (const [, row] of sit.reds) assert.ok(row + 1 <= G.BOARDS[format].rows / 2);
    assert.equal(G.dribbles(g).length, 0);
    assert.ok(G.dribbles({ ...g, turn: 2 }).length > 0);
  }
  // and nobody else starts with the keeper in the formats that have the retreat line
  for (const { format, sit } of all) if (format === "5v5" || format === "7v7") assert.equal(sit.ball === "GK", !!sit.goalKick);
});

test("the reds stand like a team: a back line, a midfield and forwards, evenly spread, one at most stepping out", () => {
  const FORMATIONS = {
    "5v5": [[1, 2, 1], [2, 1, 1]], "7v7": [[2, 3, 1], [3, 2, 1]],
    "9v9": [[3, 2, 3], [3, 3, 2]], "11v11": [[4, 4, 2], [4, 3, 3]],
  };
  for (const { format, sit, name } of all) {
    if (sit.title === "Beat the Beehive") continue;   // they've all swarmed to the ball, that's the point
    const inShape = FORMATIONS[format].some((formation) => {
      let from = 0, out = 0, last = 0;
      return formation.every((n) => {
        const line = sit.reds.slice(from, from += n), rows = line.map(([, r]) => r), cols = line.map(([c]) => c);
        const row = Math.min(...rows);   // whoever steps out steps towards our goal
        out += rows.filter((r) => r !== row).length;
        const gaps = cols.slice(1).map((c, i) => c - cols[i]);
        const ok = row > last && rows.every((r) => r - row <= 1) && gaps.every((g) => g > 0) && Math.max(0, ...gaps) - Math.min(9, ...gaps) <= 1;
        last = row;
        return ok;
      }) && out <= 1;
    });
    assert.ok(inShape, `${name}: ${JSON.stringify(sit.reds)}`);
  }
});

test("two centre mids stand side by side with one space between them, and so do two centre strikers", () => {
  for (const { shape, sit, name } of all) {
    for (const label of ["CM", "ST"]) {
      const pair = Object.keys(sit.us).filter((k) => G.nameOf(sit, k, shape) === label).map((k) => sit.us[k]);
      if (pair.length !== 2) continue;
      const apart = Math.abs(pair[0][0] - pair[1][0]);
      assert.equal(pair[0][1], pair[1][1], `${name}: ${label}s level ${JSON.stringify(pair)}`);
      // three in midfield: these two are either side of the DM. At the box, the strikers are close enough to lay it off
      const gaps = label === "ST" && sit.title === "One-Two at the Box" ? [1, 2] : Object.keys(sit.us).some((k) => G.nameOf(sit, k, shape) === "DM") ? [2, 4] : [2];
      assert.ok(gaps.includes(apart), `${name}: ${label}s ${apart} apart`);
    }
  }
});
