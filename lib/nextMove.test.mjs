import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const G = runInNewContext(readFileSync(new URL("../public/training-hub/next-move-engine.js", import.meta.url), "utf8") + ";NextMove");
const all = Object.entries(G.SITUATIONS).flatMap(([format, list]) => list.map((sit) => ({ format, sit, name: `${format} ${sit.title}` })));
const SIZE = { "5v5": 5, "7v7": 7 };
const LABELS = {
  "5v5": { "": ["GK", "D", "L", "R", "S"], "2-1-1": ["GK", "D", "D", "M", "S"] },
  "7v7": { "": ["GK", "DL", "DR", "LM", "CM", "RM", "ST"], "3-2-1": ["GK", "CB", "LWB", "RWB", "CM", "CM", "ST"] },
};

for (const { format, sit, name } of all) {
  test(`${name}: "Show me" earns all three stars, within the rules`, () => {
    const done = [];
    for (const move of sit.example) {
      const { at, ball } = G.planned(sit, done);
      if (move.to) {
        const got = G.reach(at[move.t === "run" ? move.who : ball], move.to, move.t === "run" ? G.RULES.runMax : G.RULES.dribbleMax);
        assert.deepEqual([...got], [...move.to], `${JSON.stringify(move)} is too far`);
      }
      done.push(move);
    }
    assert.ok(G.planned(sit, done).count <= G.RULES.maxBall);
    const r = G.play(sit, sit.example);
    assert.equal(r.stars, 3, `ended ${r.end}, won ${r.won}`);
  });

  test(`${name}: full teams, named as each formation names them`, () => {
    assert.equal(Object.keys(sit.us).length, SIZE[format]);
    assert.equal(sit.reds.length, SIZE[format] - 1);
    for (const [shape, labels] of Object.entries(LABELS[format])) {
      assert.deepEqual(Object.keys(sit.us).map((k) => G.nameOf(sit, k, shape)).sort(), [...labels].sort());
      for (const text of [sit.brief, sit.hint, sit.why]) assert.doesNotMatch(G.words(sit, text, shape), /[{}]/);
    }
  });

  test(`${name}: can't be won in one move, and doing nothing earns nothing`, () => {
    assert.equal(G.play(sit, []).stars, 0);
    for (const m of [{ t: "shoot" }, ...Object.keys(sit.us).filter((k) => k !== sit.ball).map((who) => ({ t: "pass", who }))]) {
      assert.ok(G.play(sit, [m]).stars < 2, JSON.stringify(m));
    }
  });
}
