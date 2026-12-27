import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./faFullTime.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports });
const { syncNote, syncOverdue } = exports;

test("no games to come is a note, as some leagues only show them a week ahead", () => {
  const note = syncNote({ at: 1, games: 9, upcoming: 0 });
  assert.equal(note.problem, false);
  assert.match(note.text, /a week or so ahead.*changed league or division.*new Full-Time code/);
});

test("no games at all, or another team's, is a problem", () => {
  const none = syncNote({ at: 1, games: 0, upcoming: 0, otherTeam: "" });
  assert.equal(none.problem, true);
  assert.match(none.text, /may not have made them public.*new Full-Time code/);
  assert.match(syncNote({ at: 1, games: 0, upcoming: 0, otherTeam: "Lions JFC U10" }).text, /“Lions JFC U10”, which doesn't match/);
});

test("nothing to say", () => {
  assert.equal(syncNote({ at: 1, games: 9, upcoming: 3 }), null);
  // remembered from before the hub counted games to come
  assert.equal(syncNote({ at: 1, games: 9 }), null);
  // a failed sync says so itself
  assert.equal(syncNote({ at: 1, error: "Full-Time didn't answer" }), null);
});

test("coaches are asked to sync after five days, once, and not between seasons", () => {
  const now = new Date("2026-12-27T09:00:00Z");
  assert.equal(syncOverdue({ at: "2026-12-22T09:00:00Z" }, now), true);
  assert.equal(syncOverdue({ at: "2026-12-22T09:01:00Z" }, now), false);
  assert.equal(syncOverdue({ at: "2026-12-10T09:00:00Z", asked: true }, now), false);
  for (const [day, ok] of [["2027-05-31", true], ["2027-06-01", false], ["2027-07-31", false], ["2027-08-01", true]]) assert.equal(syncOverdue({ at: "2027-05-01T09:00:00Z" }, new Date(`${day}T09:00:00Z`)), ok, day);
});
