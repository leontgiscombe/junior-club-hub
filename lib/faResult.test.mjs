import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./faResult.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports });
const { faScore, faText, isFaSent, faReminderDue, faDetails } = exports;

const goals = (...scorers) => scorers.map(([scorerId, assistId = ""], i) => ({ id: String(i), scorerId, assistId }));
const game = (more = {}) => ({ faId: "1", calledOff: "", kind: "", faGone: false, dateTbc: false, home: true, date: "2026-10-03", opponent: "Rovers", goals: goals(["sam", "alex"], ["sam"]), opponentGoals: 1, appearanceIds: ["sam", "alex"], resultLogged: true, faSent: "", faRemindedFor: "", ...more });

test("the home side's score goes first, home or away", () => {
  assert.equal(faScore(game()), "2-1");
  assert.equal(faScore(game({ home: false })), "1-2");
});

test("the text is written the way the league asks", () => {
  assert.equal(faText("2-1", "result-code", "CHE1"), "RESULT 2-1 CHE1");
  assert.equal(faText("2-1", "score-code", "KF17"), "2-1 KF17");
  assert.equal(faText("2-1", "code-score", "CF13"), "CF13 2-1");
  // no code given
  assert.equal(faText("2-1", "result-code", ""), "RESULT 2-1");
  assert.equal(faText("2-1", "code-score", ""), "2-1");
});

test("a score changed after it was sent needs sending again", () => {
  assert.equal(isFaSent(game({ faSent: "2-1" })), true);
  assert.equal(isFaSent(game({ faSent: "2-1", opponentGoals: 2 })), false);
  assert.equal(isFaSent(game({ faSent: "2-1", home: false })), false);
});

test("the reminder comes the day after, for three days, once for each date", () => {
  const due = (more, today = "2026-10-04") => faReminderDue(game(more), today);
  assert.equal(due({}), true);
  assert.equal(due({ resultLogged: false, goals: [], opponentGoals: 0 }), true);
  assert.equal(due({}, "2026-10-03"), false);
  assert.equal(due({}, "2026-10-06"), true);
  assert.equal(due({}, "2026-10-07"), false);
  assert.equal(due({ faSent: "2-1" }), false);
  assert.equal(due({ faRemindedFor: "2026-10-03" }), false);
  // moved to a new day after a reminder: due again
  assert.equal(due({ faRemindedFor: "2026-09-26" }), true);
  for (const off of [{ faId: "" }, { calledOff: "postponed" }, { kind: "tournament" }, { faGone: true }, { dateTbc: true }]) assert.equal(due(off), false, JSON.stringify(off));
});

test("the match details name scorers, assists and who played", () => {
  const names = { sam: "Sam", alex: "Alex" };
  assert.equal(
    faDetails(game({ home: false, goals: goals(["sam", "alex"], ["sam"], [""]) }), "Lions", (id) => names[id]),
    "Rovers 1-3 Lions (03/10/2026)\nGoals: Sam x2, 1 not recorded\nAssists: Alex\nPlayed: Sam, Alex",
  );
});
