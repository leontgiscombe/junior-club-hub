// GET   /api/stats/training?key=...  -> { sessions: TrainingSession[] }
// PATCH /api/stats/training?key=...  -> { team, date, action, ... }
//         action "set-best-trainer" { playerId }  ("" clears)
//         action "set-cancelled"    { cancelled } — training called off
//
// The best trainer adjusts the season tallies, so the response returns the
// refreshed players alongside the session.
import { NextResponse } from "next/server";
import {
  isTrainingDate,
  listTraining,
  setBestTrainer,
  setCancelled,
  type TrainingSession,
} from "@/lib/trainingStorage";
import { getPlayer, listPlayers } from "@/lib/statsStorage";
import { isCoach } from "@/lib/adminAuth";
import { isTeam } from "@/lib/settings";
import { jsonBody } from "@/lib/body";

export const runtime = "nodejs";

async function isAuthorised(request: Request): Promise<boolean> {
  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key") ?? "";
  return isCoach(key);
}

export async function GET(request: Request) {
  if (!(await isAuthorised(request))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const sessions = await listTraining();
  return NextResponse.json({ sessions });
}

export async function PATCH(request: Request) {
  if (!(await isAuthorised(request))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const body = await jsonBody(request);
  const team = String(body.team ?? "");
  const date = String(body.date ?? "");
  if (!(await isTeam(team))) {
    return NextResponse.json({ error: "Unknown team" }, { status: 400 });
  }
  if (!(await isTrainingDate(team, date))) {
    return NextResponse.json({ error: "No training that day" }, { status: 400 });
  }

  let session: TrainingSession;
  if (body.action === "set-best-trainer") {
    // "" clears the award
    const playerId = String(body.playerId ?? "");
    if (playerId && !(await getPlayer(playerId))) {
      return NextResponse.json({ error: "That player isn't in the squad any more — refresh and try again" }, { status: 400 });
    }
    session = await setBestTrainer(team, date, playerId);
  } else if (body.action === "set-cancelled") {
    session = await setCancelled(team, date, Boolean(body.cancelled));
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const players = await listPlayers();
  return NextResponse.json({ success: true, session, players });
}
