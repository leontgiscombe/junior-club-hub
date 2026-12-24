import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function load(path, dependencies = {}) {
  const exports = {};
  runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: (name) => { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; } });
  return exports;
}

/** A database that answers a moment later, as the real one does, and takes a write only over the copy it was made from. */
function database() {
  const store = new Map();
  const at = (key, field) => `${key}|${field}`;
  const kvCall = async (cmd) => {
    await new Promise((done) => setTimeout(done, Math.random() * 5));
    if (cmd[0] === "GET") return store.get(at(cmd[1], "")) ?? null;
    if (cmd[0] === "HGET") return store.get(at(cmd[1], cmd[2])) ?? null;
    const [key, tallyKey, field, was, next, ...tallies] = cmd.slice(3);
    const now = store.get(at(key, field)) ?? "";
    if (now !== was) return [0, now];
    if (next === "") store.delete(at(key, field));
    else store.set(at(key, field), next);
    for (let i = 0; i < tallies.length; i += 3) {
      const player = JSON.parse(store.get(at(tallyKey, tallies[i])));
      player[tallies[i + 1]] += tallies[i + 2];
      store.set(at(tallyKey, tallies[i]), JSON.stringify(player));
    }
    return [1, ""];
  };
  const atomic = load("./atomic.ts", { "./access": { kvCall }, "./kv": { getKv: async () => ({}), keyPrefix: (t) => `t:${t}:` }, "./tenant": { requireTenant: async () => "lions" } });
  return { store, at, ...atomic };
}

test("twenty people changing one record at once are all kept", async () => {
  const db = database();
  await Promise.all(Array.from({ length: 20 }, (_, i) => db.changeField("people", "p", (stored) => JSON.stringify([...JSON.parse(stored ?? "[]"), i]))));
  assert.deepEqual(JSON.parse(db.store.get(db.at("people", "p"))).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i));
});

test("a club's record and its tallies move together, under the club's own keys", async () => {
  const db = database();
  db.store.set(db.at("t:lions:squad", "sam"), JSON.stringify({ goals: 0 }));
  await Promise.all(Array.from({ length: 5 }, () => db.changeClubField("matches", "m", (stored) => ({ value: String(Number(stored ?? 0) + 1), tallies: [{ playerId: "sam", stat: "goals", delta: 1 }] }), "squad")));
  assert.equal(db.store.get(db.at("t:lions:matches", "m")), "5");
  assert.equal(JSON.parse(db.store.get(db.at("t:lions:squad", "sam"))).goals, 5);
});

test("undefined leaves a record alone, null removes it", async () => {
  const db = database();
  assert.equal(await db.changeValue("access", () => undefined), false);
  assert.equal(db.store.size, 0);
  await db.changeValue("access", () => "x");
  assert.equal(db.store.get(db.at("access", "")), "x");
  assert.equal(await db.changeValue("access", () => null), true);
  assert.equal(db.store.size, 0);
});

test("only real dates and times are taken", () => {
  const { isDate, isTime, isDateTime } = load("./dates.ts");
  for (const good of ["2026-02-28", "2028-02-29", "2026-12-31"]) assert.equal(isDate(good), true, good);
  for (const bad of ["2026-02-29", "2026-02-31", "2026-99-99", "banana", "", "2026-1-1", "0026-01-01"]) assert.equal(isDate(bad), false, bad);
  for (const good of ["00:00", "09:45", "23:59"]) assert.equal(isTime(good), true, good);
  for (const bad of ["24:00", "99:99", "10:60", "9:45", ""]) assert.equal(isTime(bad), false, bad);
  assert.equal(isDateTime("2026-10-03T18:00"), true);
  for (const bad of ["2026-10-03", "2026-10-03 18:00", "2026-10-03T25:00", "2026-02-31T18:00"]) assert.equal(isDateTime(bad), false, bad);
});

test("a request body is always an object", async () => {
  const { jsonBody } = load("./body.ts");
  const body = (text) => jsonBody(new Request("http://x", { method: "POST", body: text }));
  assert.equal((await body('{"a":1}')).a, 1);
  for (const odd of ["", "{oops", "null", "[]", '"x"', "5"]) assert.equal(Object.keys(await body(odd)).length, 0, odd);
});
