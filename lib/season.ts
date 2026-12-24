// Seasons: which one is running, and archiving a finished one.
//
// An archive holds everything that made up a season — the squads with their
// tallies, the match log AND the training log — so a past season can be presented, exported or
// restored in full, and a new season starts genuinely empty.
//
// This lives apart from statsStorage/matchStorage because it works across both
// (matchStorage already depends on statsStorage, so the orchestration cannot
// sit in either without a cycle).
import { kvCall } from "./access";
import { parsePlayer, writePlayers, STATS_KEY, STAT_FIELDS, type Player } from "./statsStorage";
import { MATCHES_KEY, parseMatch, writeMatches, type Match } from "./matchStorage";
import { TRAINING_KEY, parseTraining, writeTraining, type TrainingSession } from "./trainingStorage";
import { getKv, keyPrefix } from "./kv";
import { requireTenant } from "./tenant";

export interface ArchivedSeason {
  id: string;
  name: string;
  archivedAt: string;
  players: Player[];
  matches: Match[];
  training: TrainingSession[];
}

// The same without the rows, for listing archives cheaply.
export type SeasonSummary = Omit<ArchivedSeason, "players" | "matches" | "training"> & {
  playerCount: number;
  matchCount: number;
};


const SEASONS_KEY = "stats_seasons";
const CURRENT_SEASON_KEY = "stats_season_current";

function parseArchive(value: unknown): ArchivedSeason {
  const a =
    typeof value === "string"
      ? (JSON.parse(value) as ArchivedSeason)
      : (value as ArchivedSeason);
  // Archives taken before the match log or training log were included hold
  // players only.
  return {
    ...a,
    players: (a.players ?? []).map(parsePlayer),
    matches: (a.matches ?? []).map(parseMatch),
    training: (a.training ?? []).map(parseTraining),
  };
}

export { defaultSeasonName } from "./seasonName";
import { defaultSeasonName } from "./seasonName";

export async function getCurrentSeason(): Promise<string> {
  const kv = await getKv();
  if (!kv) return defaultSeasonName();
  const stored = await kv.get<string>(CURRENT_SEASON_KEY);
  return typeof stored === "string" && stored.trim() ? stored : defaultSeasonName();
}

export async function listArchives(): Promise<SeasonSummary[]> {
  const kv = await getKv();
  if (!kv) return [];
  const all = await kv.hgetall<Record<string, unknown>>(SEASONS_KEY);
  if (!all) return [];
  return Object.values(all)
    .map(parseArchive)
    .map(({ id, name, archivedAt, players, matches }) => ({
      id,
      name,
      archivedAt,
      playerCount: players.length,
      matchCount: matches.length,
    }))
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

export async function getArchive(id: string): Promise<ArchivedSeason | null> {
  const kv = await getKv();
  if (!kv) return null;
  const value = await kv.hget<unknown>(SEASONS_KEY, id);
  return value == null ? null : parseArchive(value);
}

// Closes the running season in one step, so nothing logged at the same moment
// can fall between the copy and the reset: keeps it as an archive (if anything
// was recorded), zeroes the tallies, empties the logs and changes the label.
// Each record is already JSON, so the archive is put together from them as they are.
//   KEYS  players, matches, training, archives, the current season's label
//   ARGV  the label it's closing ("" when never set) and its name, the new
//         label, the archive's id and time, "1" to zero the tallies, then the stat fields
// Returns 1 archived, 0 nothing was recorded, -1 the season has moved on already.
const CLOSE_SEASON = `
if (redis.call('GET', KEYS[5]) or '') ~= ARGV[1] then return -1 end
local players = redis.call('HVALS', KEYS[1])
local matches = redis.call('HVALS', KEYS[2])
local training = redis.call('HVALS', KEYS[3])
local worked = #matches > 0 or #training > 0
local reset = {}
for _, stored in ipairs(players) do
  local player = cjson.decode(stored)
  for i = 7, #ARGV do
    if (tonumber(player[ARGV[i]]) or 0) > 0 then worked = true end
    player[ARGV[i]] = 0
  end
  reset[#reset + 1] = player
end
if worked then
  redis.call('HSET', KEYS[4], ARGV[4], '{"id":' .. cjson.encode(ARGV[4]) .. ',"name":' .. cjson.encode(ARGV[2]) ..
    ',"archivedAt":' .. cjson.encode(ARGV[5]) .. ',"players":[' .. table.concat(players, ',') ..
    '],"matches":[' .. table.concat(matches, ',') .. '],"training":[' .. table.concat(training, ',') .. ']}')
  if ARGV[6] == '1' then
    for _, player in ipairs(reset) do redis.call('HSET', KEYS[1], player.id, cjson.encode(player)) end
  end
  redis.call('DEL', KEYS[2], KEYS[3])
end
redis.call('SET', KEYS[5], ARGV[3])
return worked and 1 or 0
`;

async function closeSeason(prefix: string, next: string, resetTallies: boolean): Promise<"archived" | "nothing" | "moved-on"> {
  const label = (await kvCall<string | null>(["GET", prefix + CURRENT_SEASON_KEY])) ?? "";
  const result = await kvCall<number>([
    "EVAL",
    CLOSE_SEASON,
    5,
    ...[STATS_KEY, MATCHES_KEY, TRAINING_KEY, SEASONS_KEY, CURRENT_SEASON_KEY].map((k) => prefix + k),
    label,
    label.trim() ? label : defaultSeasonName(),
    next,
    crypto.randomUUID(),
    new Date().toISOString(),
    resetTallies ? "1" : "0",
    ...STAT_FIELDS,
  ]);
  return result === 1 ? "archived" : result === 0 ? "nothing" : "moved-on";
}

/** The start of this club's keys, or null when storage isn't set up. */
async function clubPrefix(): Promise<string | null> {
  return (await getKv()) ? keyPrefix(await requireTenant()) : null;
}

/**
 * Snapshot the season just finished — squads, tallies and every game — then
 * zero the tallies, empty the match and training logs and switch to `newSeasonName`. The
 * squads themselves are kept, so nobody has to be re-entered. With nothing
 * recorded there's nothing to keep, so only the label changes; that's also why
 * a second tap on Archive doesn't make a second, empty archive.
 * Returns null if storage isn't set up.
 */
export async function archiveSeason(newSeasonName: string): Promise<{ season: string } | null> {
  const prefix = await clubPrefix();
  if (prefix === null) return null;
  // "moved-on": another tap (or coach) has just done this
  await closeSeason(prefix, newSeasonName, true);
  return { season: await getCurrentSeason() };
}

// one restore at a time: a second would archive the half-restored season
const RESTORE_LOCK = "stats_season_restoring";
const LOCK_SECONDS = 60;

/**
 * Put an archived season back as the live one — the undo for an accidental
 * archive. Tallies and the match and training logs are restored, the season label goes back,
 * and that archive is removed because it is live again.
 *
 * Anything recorded since is snapshotted first, so a restore can never throw
 * work away. Players added since are left in place.
 */
export async function restoreSeason(
  id: string
): Promise<{ season: string; restored: number } | "busy" | null> {
  const kv = await getKv();
  const prefix = await clubPrefix();
  if (!kv || prefix === null) return null;
  if (!(await kv.set(RESTORE_LOCK, 1, { nx: true, ex: LOCK_SECONDS }))) return "busy";
  try {
    const archive = await getArchive(id);
    if (!archive) return null;

    // the restored tallies go over the live ones; without any players in the
    // archive, the live ones are left as they are
    if ((await closeSeason(prefix, archive.name, false)) === "moved-on") return "busy";
    await writePlayers(archive.players);
    await writeMatches(archive.matches);
    await writeTraining(archive.training);
    await kv.hdel(SEASONS_KEY, id);
    return { season: archive.name, restored: archive.players.length };
  } finally {
    await kv.del(RESTORE_LOCK).catch(() => {});
  }
}
