import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./faResult.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports });
const { faScore, faText, isFaSent, faReminderDue, faDetails, smsLink, readFaText, cleanFaSetup, remindingHours } = exports;

const goals = (...scorers) => scorers.map(([scorerId, assistId = ""], i) => ({ id: String(i), scorerId, assistId }));
const game = (more = {}) => ({ faId: "1", calledOff: "", kind: "", faGone: false, dateTbc: false, home: true, date: "2026-10-03", opponent: "Rovers", goals: goals(["sam", "alex"], ["sam"]), opponentGoals: 1, appearanceIds: ["sam", "alex"], resultLogged: true, faSent: "", faRemindedFor: "", ...more });

test("the home side's score goes first, home or away", () => {
  assert.equal(faScore(game()), "2-1");
  assert.equal(faScore(game({ home: false })), "1-2");
});

test("the text is written the way the league asks", () => {
  // just the score, even with a code left over from another style
  assert.equal(faText("5-3", "score", "CHE1"), "5-3");
  assert.equal(faText("2-1", "result-code", "CHE1"), "RESULT 2-1 CHE1");
  assert.equal(faText("2-1", "score-code", "KF17"), "2-1 KF17");
  assert.equal(faText("2-1", "code-score", "CF13"), "CF13 2-1");
  // no code given
  assert.equal(faText("2-1", "result-code", ""), "RESULT 2-1");
  assert.equal(faText("2-1", "code-score", ""), "2-1");
});

test("the reply opens in Messages, once there's a number to send it to", () => {
  assert.equal(smsLink("+44 7700 900123", "5-3"), "sms:+447700900123?&body=5-3");
  assert.equal(smsLink("60006", "RESULT 2-1 CHE1"), "sms:60006?&body=RESULT%202-1%20CHE1");
  for (const bad of ["", "07", "Full-Time", "+"]) assert.equal(smsLink(bad, "5-3"), "", bad);
});

test("Full-Time's text says how to reply, or the coach is asked", () => {
  const read = (t) => { const r = readFaText(t); return r && `${r.style} ${r.code}`.trim(); };
  // a real one
  assert.equal(read("FA Full-Time Results: 517 v 8108, Sun 22 Nov 09:00. Reply home and away scores in format: H-A e.g. 3-2"), "score");
  assert.equal(read("FA Full-Time Results: 4643 v\n8108, Sun 13 Dec 09:00. Reply\nhome and away scores in format:\nH-A e.g. 3–2"), "score");
  assert.equal(read("Reply with the score, e.g. RESULT 2-1 CHE1"), "result-code CHE1");
  assert.equal(read("Reply in format: 2-1 KF17."), "score-code KF17");
  assert.equal(read("Text back e.g. CF13 2-1"), "code-score CF13");
  // anything else is left to the coach
  for (const t of ["", "Thanks, result received", "Reply A-H e.g. 2-3", "Reply your score first e.g. 3-2", "Reply e.g. 3-2 then your team code", "Reply e.g. 3-2. Add your code.",
    "Reply RESULT 2-1", "e.g. 2-1 CHE1 or 2-1.", "Played 22-11-2026, reply e.g. 3-2, thanks", "e.g. 3-2 HT 1-0"]) assert.equal(read(t), null, t);
});

test("only a proper set-up is kept", () => {
  const keep = (v) => JSON.stringify(cleanFaSetup(v));
  for (const bad of [null, "text", {}, { way: "pigeon" }]) assert.equal(cleanFaSetup(bad), null);
  assert.equal(keep({ way: "text", style: "nope", code: "che 1<", number: "javascript:1" }), JSON.stringify({ way: "text", style: "score", code: "CHE1", number: "" }));
  assert.equal(keep({ way: "off", number: "+44 7700 900123" }), JSON.stringify({ way: "off", style: "score", code: "", number: "+44 7700 900123" }));
});

test("a score changed after it was sent needs sending again", () => {
  assert.equal(isFaSent(game({ faSent: "2-1" })), true);
  assert.equal(isFaSent(game({ faSent: "2-1", opponentGoals: 2 })), false);
  assert.equal(isFaSent(game({ faSent: "2-1", home: false })), false);
});

test("the reminder comes three hours after kick-off, for three days, once for each date", () => {
  const due = (more, now = "2026-10-03T13:30") => faReminderDue(game({ time: "10:30", ...more }), now);
  assert.equal(due({}), true);
  assert.equal(due({}, "2026-10-03T13:29"), false);
  assert.equal(due({}, "2026-10-03T09:00"), false);
  assert.equal(due({ resultLogged: false, goals: [], opponentGoals: 0 }), true);
  // the next morning, for one missed; and not days later
  assert.equal(due({}, "2026-10-04T09:00"), true);
  assert.equal(due({}, "2026-10-06T10:00"), true);
  assert.equal(due({}, "2026-10-08T10:00"), false);
  // no kick-off time: the day after
  assert.equal(due({ time: "" }, "2026-10-03T21:00"), false);
  assert.equal(due({ time: "" }, "2026-10-04T09:00"), true);
  assert.equal(due({ faSent: "2-1" }), false);
  assert.equal(due({ faRemindedFor: "2026-10-03" }), false);
  // moved to a new day after a reminder: due again
  assert.equal(due({ faRemindedFor: "2026-09-26" }), true);
  for (const off of [{ faId: "" }, { calledOff: "postponed" }, { kind: "tournament" }, { faGone: true }, { dateTbc: true }]) assert.equal(due(off), false, JSON.stringify(off));
});

test("nobody's reminded at night", () => {
  for (const [time, ok] of [["08:59", false], ["09:00", true], ["21:59", true], ["22:00", false], ["00:15", false]]) assert.equal(remindingHours(`2026-10-03T${time}`), ok, time);
});

test("the match details name scorers, assists and who played", () => {
  const names = { sam: "Sam", alex: "Alex" };
  assert.equal(
    faDetails(game({ home: false, goals: goals(["sam", "alex"], ["sam"], [""]) }), "Lions", (id) => names[id]),
    "Rovers 1-3 Lions (03/10/2026)\nGoals: Sam x2, 1 not recorded\nAssists: Alex\nPlayed: Sam, Alex",
  );
});
