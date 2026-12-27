// GET    /api/stats/matches?key=...           -> { matches: Match[], faSetups } (how each
//            team sends its results to Full-Time, by slug: lib/faResult.ts)
// POST   /api/stats/matches?key=...           -> add a match { team, opponent, date, home, friendly?, cup? }
// POST   /api/stats/matches?key=...           -> { action: "fa-sync", team, fixtures }
//          — add or update a team's fixtures from FA Full-Time (read from the
//            official code snippet in the coach's browser; see lib/faFullTime.ts)
// POST   /api/stats/matches?key=...           -> { action: "fa-setup", team, setup }
//          — save how a team sends its results to Full-Time
// PATCH  /api/stats/matches?key=...           -> { matchId, action, ... }
//          action "edit"          { opponent?, date?, time?, home?, friendly?, cup? }
//                                 — change a fixture's details, leaving
//                                   everything logged against it alone
//          action "add-goal"      { scorerId, assistId? }
//          action "name-goal"     { goalId, scorerId, assistId? } — who scored a
//                                   goal already in the score ("" for not known)
//          action "remove-goal"   { goalId }
//          action "opponent-goals"{ opponentGoals }
//          action "our-goals"     { ourGoals } — set our score directly, for a
//                                   result written up when nobody remembers
//                                   who scored; the difference is made up with
//                                   goals that have no scorer recorded
//          action "set-potm"      { playerId }  ("" clears)
//          action "set-most-improved" { playerId }  ("" clears)
//          action "set-appearances" { playerIds } — exactly who played
//          action "set-camera-holder" { holder } — who is filming (home games)
//          action "set-uploaded" { uploaded } — footage in the cloud yet
//          action "confirm-result" — mark the score final (a genuine 0-0)
//          action "fa-sent" { score } — a coach has sent Full-Time this score
//                                 ("2-1", home side first); "" for not after all
//          action "call-off" { calledOff } — "postponed", "cancelled", or ""
//                                 for back on; only with nothing logged yet
// DELETE /api/stats/matches?key=...&id=...    -> remove a match
//
// Goal changes also adjust the season tallies, so the response returns the
// refreshed players alongside the match.
import { NextResponse } from "next/server";
import {
  addGoal,
  addMatch,
  CALLED_OFF,
  confirmResult,
  deleteMatch,
  getMatch,
  listMatches,
  nameGoal,
  removeGoal,
  setAppearances,
  setAward,
  setCalledOff,
  setCameraHolder,
  setFaSent,
  setFootageUploaded,
  setOpponentGoals,
  setOurGoals,
  syncFaFixtures,
  updateMatch,
  type AwardField,
  type CalledOff,
  type MatchDetails,
} from "@/lib/matchStorage";
import { getPlayer, listPlayers } from "@/lib/statsStorage";
import { isCoach } from "@/lib/adminAuth";
import { isTeam } from "@/lib/settings";
import { isValidHolder } from "@/lib/cameraHolders";
import { cleanFaSetup } from "@/lib/faResult";
import { listFaSetups, saveFaSetup } from "@/lib/faSetup";
import { markFaSynced, oneSyncAtATime } from "@/lib/faSynced";
import type { FaFixture } from "@/lib/faFullTime";
import { tellFamilies } from "@/lib/fixtureAlerts";
import { getTenant } from "@/lib/tenant";
import { jsonBody } from "@/lib/body";
import { isDate, isTime } from "@/lib/dates";

export const runtime = "nodejs";

// The PATCH action that sets each per-game award.
const AWARD_ACTIONS: Record<string, AwardField> = {
  "set-potm": "potmId",
  "set-most-improved": "mostImprovedId",
};

const MAX_GOALS = 99;
const isScore = (v: unknown) => (typeof v === "number" || typeof v === "string") && Number(v) <= MAX_GOALS;
const badScore = () => NextResponse.json({ error: `Enter a score up to ${MAX_GOALS}` }, { status: 400 });

const inSquad = async (id: string) => !!(await getPlayer(id));
const notInSquad = () =>
  NextResponse.json({ error: "That player isn't in the squad any more — refresh and try again" }, { status: 400 });

async function isAuthorised(request: Request): Promise<boolean> {
  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key") ?? "";
  return isCoach(key);
}

export async function GET(request: Request) {
  if (!(await isAuthorised(request))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const [matches, faSetups] = await Promise.all([listMatches(), listFaSetups()]);
  return NextResponse.json({ matches, faSetups });
}

export async function POST(request: Request) {
  if (!(await isAuthorised(request))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const body = await jsonBody(request);
  const team = String(body.team ?? "");
  if (body.action === "fa-sync") return faSync(team, body.fixtures);
  if (body.action === "fa-setup") {
    const setup = cleanFaSetup(body.setup);
    if (!setup || !(await isTeam(team))) return NextResponse.json({ error: "Pick how your league takes results" }, { status: 400 });
    if (!(await saveFaSetup(team, setup))) return NextResponse.json({ error: "That didn't save" }, { status: 500 });
    return NextResponse.json({ success: true, setup });
  }
  const opponent = String(body.opponent ?? "").trim().slice(0, 120);
  const date = String(body.date ?? "");
  const home = Boolean(body.home);
  const friendly = Boolean(body.friendly);
  // cup games are the non-league games that aren't friendlies
  const cup = friendly && Boolean(body.cup);
  const time = String(body.time ?? "");

  if (!(await isTeam(team))) {
    return NextResponse.json({ error: "Unknown team" }, { status: 400 });
  }
  if (!opponent || !date) {
    return NextResponse.json(
      { error: "Opponent and date are required" },
      { status: 400 }
    );
  }

  if (!isDate(date)) {
    return NextResponse.json({ error: "Pick the date" }, { status: 400 });
  }
  if (time && !isTime(time)) {
    return NextResponse.json({ error: "Kick-off should look like 10:30" }, { status: 400 });
  }

  const { saved, match } = await addMatch({ team, opponent, date, time, home, friendly, cup });
  return NextResponse.json({ success: true, saved, match });
}

export async function PATCH(request: Request) {
  if (!(await isAuthorised(request))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const body = await jsonBody(request);
  const matchId = String(body.matchId ?? "");
  const action = String(body.action ?? "");

  if (!matchId) {
    return NextResponse.json({ error: "Missing matchId" }, { status: 400 });
  }

  let match = null;
  if (action === "edit") {
    const details: Partial<MatchDetails> = {};
    if ("opponent" in body) {
      const opponent = String(body.opponent ?? "").trim().slice(0, 120);
      if (!opponent) {
        return NextResponse.json({ error: "Opponent is required" }, { status: 400 });
      }
      details.opponent = opponent;
    }
    if ("date" in body) {
      const date = String(body.date ?? "");
      if (!isDate(date)) {
        return NextResponse.json({ error: "A date is required" }, { status: 400 });
      }
      details.date = date;
    }
    if ("time" in body) {
      const time = String(body.time ?? "");
      if (time && !isTime(time)) {
        return NextResponse.json(
          { error: "Kick-off should look like 10:30" },
          { status: 400 }
        );
      }
      details.time = time;
    }
    if ("home" in body) details.home = Boolean(body.home);
    if ("friendly" in body) details.friendly = Boolean(body.friendly);
    if ("cup" in body) details.cup = Boolean(body.cup);
    match = await updateMatch(matchId, details);
  } else if (action === "add-goal") {
    const scorerId = String(body.scorerId ?? "");
    if (!scorerId) {
      return NextResponse.json({ error: "Pick who scored" }, { status: 400 });
    }
    const assistId = String(body.assistId ?? "");
    if (assistId && assistId === scorerId) {
      return NextResponse.json(
        { error: "A player cannot assist their own goal" },
        { status: 400 }
      );
    }
    if (!(await inSquad(scorerId)) || (assistId && !(await inSquad(assistId)))) return notInSquad();
    match = await addGoal(matchId, scorerId, assistId);
  } else if (action === "name-goal") {
    const goalId = String(body.goalId ?? "");
    const scorerId = String(body.scorerId ?? "");
    const assistId = String(body.assistId ?? "");
    if (!goalId) return NextResponse.json({ error: "Missing goalId" }, { status: 400 });
    if (assistId && assistId === scorerId) {
      return NextResponse.json({ error: "A player cannot assist their own goal" }, { status: 400 });
    }
    // someone who's left since may still be named on it
    const goal = (await getMatch(matchId))?.goals.find((g) => g.id === goalId);
    for (const id of [scorerId, assistId]) {
      if (id && id !== goal?.scorerId && id !== goal?.assistId && !(await inSquad(id))) return notInSquad();
    }
    match = await nameGoal(matchId, goalId, scorerId, assistId);
  } else if (action === "remove-goal") {
    const goalId = String(body.goalId ?? "");
    if (!goalId) {
      return NextResponse.json({ error: "Missing goalId" }, { status: 400 });
    }
    match = await removeGoal(matchId, goalId);
  } else if (action === "opponent-goals") {
    if (!isScore(body.opponentGoals)) return badScore();
    match = await setOpponentGoals(matchId, body.opponentGoals);
  } else if (action === "our-goals") {
    if (!isScore(body.ourGoals)) return badScore();
    const result = await setOurGoals(matchId, body.ourGoals);
    if (result === "below-credited") {
      return NextResponse.json(
        {
          error:
            "That is fewer goals than are already credited to players — remove one of those goals first.",
        },
        { status: 400 }
      );
    }
    match = result;
  } else if (action === "set-appearances") {
    // the club's players, and anyone already down as playing who has left since
    const known = new Set([
      ...(await listPlayers()).map((p) => p.id),
      ...((await getMatch(matchId))?.appearanceIds ?? []),
    ]);
    const ids = (Array.isArray(body.playerIds) ? body.playerIds.map(String) : []).filter((id: string) => known.has(id));
    match = await setAppearances(matchId, ids);
  } else if (action === "set-camera-holder") {
    const holder = String(body.holder ?? "");
    if (holder && !isValidHolder(holder)) {
      return NextResponse.json({ error: "Unknown holder" }, { status: 400 });
    }
    match = await setCameraHolder(matchId, holder);
  } else if (action === "set-uploaded") {
    match = await setFootageUploaded(matchId, Boolean(body.uploaded));
  } else if (action === "call-off") {
    const calledOff = String(body.calledOff ?? "") as CalledOff;
    if (!CALLED_OFF.includes(calledOff)) {
      return NextResponse.json({ error: "Unknown option" }, { status: 400 });
    }
    const result = await setCalledOff(matchId, calledOff);
    if (result === "logged") {
      return NextResponse.json(
        { error: "This game already has a score, awards or appearances logged — take those off first." },
        { status: 400 }
      );
    }
    match = result;
  } else if (action === "fa-sent") {
    const score = String(body.score ?? "");
    if (score && !/^\d{1,2}-\d{1,2}$/.test(score)) return badScore();
    match = await setFaSent(matchId, score);
  } else if (action === "confirm-result") {
    match = await confirmResult(matchId);
  } else if (action in AWARD_ACTIONS) {
    const field = AWARD_ACTIONS[action];
    // "" clears the award
    const playerId = String(body.playerId ?? "");
    if (playerId && !(await inSquad(playerId))) return notInSquad();
    match = await setAward(matchId, field, playerId);
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }
  const players = await listPlayers();
  return NextResponse.json({ success: true, match, players });
}

export async function DELETE(request: Request) {
  if (!(await isAuthorised(request))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  const removed = await deleteMatch(id);
  if (!removed) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }
  const players = await listPlayers();
  return NextResponse.json({ success: true, players });
}

/** Fixtures read from a team's Full-Time snippet, checked before they're stored. */
async function faSync(team: string, raw: unknown) {
  if (!(await isTeam(team))) {
    return NextResponse.json({ error: "Unknown team" }, { status: 400 });
  }
  const fixtures: FaFixture[] = (Array.isArray(raw) ? raw : [])
    .slice(0, 100)
    .map((f) => ({
      faId: String(f?.faId ?? ""),
      date: String(f?.date ?? ""),
      time: String(f?.time ?? ""),
      home: Boolean(f?.home),
      opponent: String(f?.opponent ?? "").trim().slice(0, 120),
      cup: Boolean(f?.cup),
      tbc: Boolean(f?.tbc),
    }))
    .filter(
      (f) =>
        /^\d{1,12}$/.test(f.faId) &&
        isDate(f.date) &&
        (f.time === "" || isTime(f.time)) &&
        f.opponent
    );
  const synced = await oneSyncAtATime(team, () => syncFaFixtures(team, fixtures));
  if (!synced) return NextResponse.json({ error: "Another sync of this team is still going" }, { status: 409 });
  await markFaSynced(team);
  const { moved, ...result } = synced;
  // families who've had a game Full-Time has since moved hear about it (lib/fixtureAlerts.ts)
  const tenant = await getTenant();
  if (tenant) for (const m of moved) await tellFamilies(tenant, m, "changed");
  return NextResponse.json({ success: true, ...result, moved: moved.length });
}
