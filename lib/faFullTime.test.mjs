import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./faFullTime.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports });
const { syncWarning } = exports;

test("a code for a division the team has left doesn't read as all being well", () => {
  assert.match(syncWarning({ at: 1, games: 9, upcoming: 0 }), /no games to come.*changed league or division.*new Full-Time code/);
  assert.match(syncWarning({ at: 1, games: 0, upcoming: 0, otherTeam: "" }), /no games for this team.*new Full-Time code/);
  assert.match(syncWarning({ at: 1, games: 0, upcoming: 0, otherTeam: "Lions JFC U10" }), /“Lions JFC U10”, which doesn't match/);
});

test("nothing to warn about", () => {
  assert.equal(syncWarning({ at: 1, games: 9, upcoming: 3 }), "");
  // remembered from before the hub counted games to come
  assert.equal(syncWarning({ at: 1, games: 9 }), "");
  // a failed sync says so itself
  assert.equal(syncWarning({ at: 1, error: "Full-Time didn't answer" }), "");
});
