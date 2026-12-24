// Playing time (lib/playingTime.ts), for coaches only: how long each child
// was on the pitch in a game.
//   GET    ?matchId=…                 -> { playTime }  (null before it's started)
//   PUT    { matchId, playTime }      -> { playTime, kept }  the newest copy wins:
//          kept false means another phone changed it since, and its copy comes back
//   DELETE ?matchId=…                 -> start the game's minutes again
import { NextResponse } from "next/server";
import { getMatch } from "@/lib/matchStorage";
import { canCoach, currentPerson } from "@/lib/people";
import { getTenant } from "@/lib/tenant";
import { squadOf } from "@/lib/fixtures";
import { cleanPlayTime } from "@/lib/playingTime";
import { deletePlayTime, getPlayTime, savePlayTime } from "@/lib/playingTimeStorage";
import { jsonBody } from "@/lib/body";

export const runtime = "nodejs";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });
const ok = (data: unknown) => NextResponse.json(data, { headers: { "cache-control": "no-store" } });

async function coach() {
  const tenant = await getTenant();
  const me = tenant ? await currentPerson(tenant).catch(() => null) : null;
  return tenant && me?.person && canCoach(me.person) ? me.person : null;
}

export async function GET(request: Request) {
  if (!(await coach())) return bad("Only coaches can see playing time", 403);
  const matchId = new URL(request.url).searchParams.get("matchId") ?? "";
  if (!(await getMatch(matchId))) return bad("That game isn't in the fixtures any more", 404);
  return ok({ playTime: await getPlayTime(matchId) });
}

export async function PUT(request: Request) {
  const me = await coach();
  if (!me) return bad("Only coaches can change playing time", 403);
  const body = (await jsonBody(request)) as Record<string, unknown>;
  const match = await getMatch(String(body.matchId ?? ""));
  if (!match) return bad("That game isn't in the fixtures any more", 404);
  const squad = new Set((await squadOf(match.team)).map((p) => p.id));
  const playTime = cleanPlayTime(body.playTime, match.id, squad, me.name);
  if (!playTime) return bad("That didn't make sense — try again");
  return ok(await savePlayTime(playTime));
}

export async function DELETE(request: Request) {
  if (!(await coach())) return bad("Only coaches can change playing time", 403);
  const matchId = new URL(request.url).searchParams.get("matchId") ?? "";
  if (!(await getMatch(matchId))) return bad("That game isn't in the fixtures any more", 404);
  await deletePlayTime(matchId);
  return ok({ success: true });
}
