import { changeClubField } from "./atomic";
import { getKv } from "./kv";
// Storage for the per-team player stats tracker.
// Tracks, per player, a running season tally of appearances, goals, assists,
// clean sheets, player of the match, most improved and best trainer. Kept in the one shared
// KV store as a Redis hash keyed by player id, so a single player can be
// updated or removed without rewriting the whole list (same pattern as the
// camera register).
//
// Seasons and archiving live in lib/season.ts, which works across these
// players and the match log.

// The countable stats a player accrues over the season. Every player carries
// all of them; which ones are *shown* depends on their position — see
// lib/positions.ts.
export const STAT_FIELDS = [
  "appearances",
  "goals",
  "assists",
  "saves",
  "penaltiesSaved",
  "potm",
  "mostImproved",
  "bestTrainer",
] as const;
export type StatField = (typeof STAT_FIELDS)[number];

// A goalkeeper is judged on saves and clean sheets rather than goals and
// assists, so their card shows a different set of tallies.
export const POSITIONS = ["outfield", "goalkeeper"] as const;
export type Position = (typeof POSITIONS)[number];

export function isPosition(value: unknown): value is Position {
  return POSITIONS.includes(value as Position);
}

export interface Player {
  id: string;
  team: string; // team slug (see lib/teams.ts); "" for a player not in a team yet
  name: string;
  position: Position;
  appearances: number;
  goals: number;
  assists: number;
  saves: number; // goalkeepers
  penaltiesSaved: number; // goalkeepers
  potm: number; // player of the match
  mostImproved: number; // most improved
  bestTrainer: number; // best trainer, from the training log
  createdAt: string;
}


export const STATS_KEY = "player_stats";
const KEY = STATS_KEY;

export function parsePlayer(value: unknown): Player {
  const p = typeof value === "string" ? (JSON.parse(value) as Player) : (value as Player);
  // Be tolerant of older records that predate a stat field, or positions.
  const filled = { ...p };
  for (const field of STAT_FIELDS) filled[field] = p[field] ?? 0;
  filled.position = isPosition(p.position) ? p.position : "outfield";
  return filled;
}

// Coerce to a whole number that is never negative.
function clamp(n: unknown): number {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Change a player as they're stored now (lib/atomic.ts). False if they're not in the squad. */
const edit = (id: string, change: (player: Player) => void): Promise<boolean> =>
  changeClubField(KEY, id, (stored) => {
    if (stored === null) return undefined;
    const player = parsePlayer(stored);
    change(player);
    return JSON.stringify(player);
  });

export async function addPlayer(
  data: Pick<Player, "team" | "name"> & { position?: Position }
): Promise<{ saved: boolean; player: Player }> {
  const player: Player = {
    id: crypto.randomUUID(),
    team: data.team,
    name: data.name,
    position: isPosition(data.position) ? data.position : "outfield",
    appearances: 0,
    goals: 0,
    assists: 0,
    saves: 0,
    penaltiesSaved: 0,
    potm: 0,
    mostImproved: 0,
    bestTrainer: 0,
    createdAt: new Date().toISOString(),
  };
  const kv = await getKv();
  if (kv) {
    await kv.hset(KEY, { [player.id]: JSON.stringify(player) });
    return { saved: true, player };
  }
  return { saved: false, player };
}

// Update a player's name, position and/or any of their stat tallies.
export async function updatePlayer(
  id: string,
  patch: Partial<Pick<Player, "name" | "position" | StatField>>
): Promise<boolean> {
  return edit(id, (player) => {
    if (typeof patch.name === "string" && patch.name.trim()) {
      player.name = patch.name.trim();
    }
    if (isPosition(patch.position)) player.position = patch.position;
    for (const field of STAT_FIELDS) {
      if (field in patch) player[field] = clamp(patch[field]);
    }
  });
}

/** Write a batch of players in one go (used by the season archive). */
export async function writePlayers(players: Player[]): Promise<void> {
  const kv = await getKv();
  if (!kv || players.length === 0) return;
  const batch: Record<string, string> = {};
  for (const player of players) batch[player.id] = JSON.stringify(player);
  await kv.hset(KEY, batch);
}

/** One player, if they're in the squad. */
export async function getPlayer(id: string): Promise<Player | null> {
  const kv = await getKv();
  if (!kv || !id) return null;
  const current = await kv.hget<unknown>(KEY, id);
  return current == null ? null : parsePlayer(current);
}

/** Put a player in a team ("" for none yet). */
export async function setPlayerTeam(id: string, team: string): Promise<boolean> {
  return edit(id, (player) => {
    player.team = team;
  });
}

export async function listPlayers(): Promise<Player[]> {
  const kv = await getKv();
  if (!kv) return [];
  const all = await kv.hgetall<Record<string, unknown>>(KEY);
  if (!all) return [];
  return Object.values(all).map(parsePlayer);
}

export async function deletePlayer(id: string): Promise<void> {
  const kv = await getKv();
  if (!kv) return;
  await kv.hdel(KEY, id);
}
