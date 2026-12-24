// Where each game's playing time is kept: a Redis hash keyed by the game's id,
// apart from the game itself (lib/matchStorage.ts), so a coach saving minutes
// on the touchline and another entering the score at the same moment can't
// write over each other. Coaches only ever read it (lib/playingTime.ts).
//
// A game taken off with the season's archive (lib/season.ts) leaves its
// minutes here; they show again if the season is put back, and Playing Time
// only ever counts the games in the match log.
import { changeClubField } from "./atomic";
import { getKv } from "./kv";
import type { PlayTime } from "./playingTime";

const KEY = "playtime";

const parse = (v: unknown): PlayTime | null => {
  try {
    const p = (typeof v === "string" ? JSON.parse(v) : v) as PlayTime;
    // games timed before they had a length
    return p && Array.isArray(p.players) ? { ...p, lengthMin: p.lengthMin ?? 0 } : null;
  } catch {
    return null;
  }
};

export async function getPlayTime(matchId: string): Promise<PlayTime | null> {
  const kv = await getKv();
  if (!kv) return null;
  return parse(await kv.hget<unknown>(KEY, matchId));
}

export async function listPlayTimes(): Promise<Record<string, PlayTime>> {
  const kv = await getKv();
  if (!kv) return {};
  const all = (await kv.hgetall<Record<string, unknown>>(KEY)) ?? {};
  const out: Record<string, PlayTime> = {};
  for (const [id, v] of Object.entries(all)) {
    const p = parse(v);
    if (p) out[id] = p;
  }
  return out;
}

/**
 * Keep `next` unless a newer copy is already saved (another phone changed it
 * since): then that one stays, and is what comes back.
 */
export async function savePlayTime(next: PlayTime): Promise<{ playTime: PlayTime; kept: boolean }> {
  const kv = await getKv();
  if (!kv) throw new Error("Storage isn't set up");
  const newer: { playTime: PlayTime | null } = { playTime: null };
  const kept = await changeClubField(KEY, next.matchId, (stored) => {
    const before = parse(stored);
    newer.playTime = before && before.updatedAt > next.updatedAt ? before : null;
    return newer.playTime ? undefined : JSON.stringify(next);
  });
  return { playTime: newer.playTime ?? next, kept };
}

export async function deletePlayTime(matchId: string): Promise<void> {
  const kv = await getKv();
  if (!kv) return;
  await kv.hdel(KEY, matchId);
}
