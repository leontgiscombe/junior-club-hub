// When each team's fixtures were last brought in from FA Full-Time, whoever's
// device did it, so its coaches can be asked to if nobody has for a while
// (app/api/cron-fixtures). And a lock, so two devices syncing a team at once
// don't both add the same new game. Server only.
import { changeClubField } from "./atomic";
import type { FaSynced } from "./faFullTime";
import { getKv } from "./kv";

export const FA_SYNCED_KEY = "fa_synced";

export async function listFaSynced(): Promise<Record<string, FaSynced>> {
  const all = await (await getKv())?.hgetall<Record<string, unknown>>(FA_SYNCED_KEY);
  const out: Record<string, FaSynced> = {};
  for (const [team, v] of Object.entries(all ?? {})) {
    try {
      const r = (typeof v === "string" ? JSON.parse(v) : v) as FaSynced;
      if (typeof r?.at === "string") out[team] = r;
    } catch {}
  }
  return out;
}

/** Note a team as synced now. */
export const markFaSynced = (team: string) => changeClubField(FA_SYNCED_KEY, team, () => JSON.stringify({ at: new Date().toISOString() } satisfies FaSynced));

/** Note that its coaches have been asked, unless it's been synced since. */
export const markFaAsked = (team: string, at: string) =>
  changeClubField(FA_SYNCED_KEY, team, (stored) => (stored && (JSON.parse(stored) as FaSynced).at === at ? JSON.stringify({ at, asked: true } satisfies FaSynced) : undefined));

const WAIT_MS = 10_000;

/** Run `sync` once any other sync of the team has finished; null if one is still going after a while. */
export async function oneSyncAtATime<T>(team: string, sync: () => Promise<T>): Promise<T | null> {
  const kv = await getKv();
  if (!kv) return sync();
  const lock = `fa_syncing:${team}`;
  const until = Date.now() + WAIT_MS;
  while (!(await kv.set(lock, "1", { nx: true, ex: 60 }))) {
    if (Date.now() > until) return null;
    await new Promise((r) => setTimeout(r, 300));
  }
  try {
    return await sync();
  } finally {
    await kv.del(lock);
  }
}
