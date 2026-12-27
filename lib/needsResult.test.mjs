import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./fixtureFormat.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: () => ({}) });
const { needsResult } = exports;
const game = { date: "2026-12-27", time: "10:30", resultLogged: false, calledOff: "", kind: "", dateTbc: false };

test("a game needs a result from its kick-off until its score is in", () => {
  assert.equal(needsResult(game, "2026-12-27T10:29"), false);
  assert.equal(needsResult(game, "2026-12-27T10:30"), true);
  assert.equal(needsResult(game, "2027-01-05T09:00"), true);
  assert.equal(needsResult({ ...game, resultLogged: true }, "2026-12-27T12:00"), false);
});

test("with no kick-off time, from the start of its day", () => {
  assert.equal(needsResult({ ...game, time: "" }, "2026-12-26T23:59"), false);
  assert.equal(needsResult({ ...game, time: "" }, "2026-12-27T00:00"), true);
});

test("not one called off, a tournament, or a date only pencilled in", () => {
  const later = "2026-12-28T12:00";
  for (const change of [{ calledOff: "postponed" }, { calledOff: "cancelled" }, { kind: "tournament" }, { dateTbc: true }]) assert.equal(needsResult({ ...game, ...change }, later), false);
  assert.equal(needsResult({ ...game, kind: "training" }, later), true);
});
