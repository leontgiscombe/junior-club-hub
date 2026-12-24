// Storage for the training log: each team trains on its own days of the week
// (Coach Admin → Settings → Teams; Mondays until they're set), and each
// session can name a best trainer. Kept in the one shared KV store as a Redis
// hash keyed by "<team>:<date>" (same pattern as the match log).
//
// The sessions themselves aren't entered by hand — they come from the schedule
// below, so the whole season's sessions are there from the start. Only what
// happens at one (its best trainer, or that it was called off) is stored.
//
// The best trainer writes through to the season tallies in lib/statsStorage.ts,
// the same way the match log's awards do, so the stats tracker, CSV and
// presentation all read one set of totals.
import { STATS_KEY } from "./statsStorage";
import { changeClubField } from "./atomic";
import { getTeams } from "./settings";
import { trainingOn, type Team, type TrainingSlot } from "./clubSettings";
import { getKv } from "./kv";

// Each team trains on its days from the start of the season to the end of
// July. Move these when the next season's dates are known.
export const TRAINING_START = "2026-08-17";
export const TRAINING_END = "2027-07-31";

export interface TrainingSession {
  team: string; // team slug (see lib/teams.ts)
  date: string; // YYYY-MM-DD
  bestTrainerId: string; // "" when not awarded
  // Called off (a bank holiday, the pitch is frozen) — no award to give.
  cancelled: boolean;
  // The session's times from the team's schedule, "HH:MM" (not stored: they
  // follow the schedule, so changing a team's times changes every session).
  start?: string;
  end?: string;
}


export const TRAINING_KEY = "training";
const KEY = TRAINING_KEY;

function keyFor(team: string, date: string) {
  return `${team}:${date}`;
}

export function parseTraining(value: unknown): TrainingSession {
  const s =
    typeof value === "string"
      ? (JSON.parse(value) as TrainingSession)
      : (value as TrainingSession);
  return {
    team: s.team,
    date: s.date,
    bestTrainerId: s.bestTrainerId ?? "",
    cancelled: s.cancelled ?? false,
  };
}

/** A team's sessions from TRAINING_START to TRAINING_END, in date order, each with its slot. */
export function trainingDates(team?: Pick<Team, "training" | "trainingHistory">): { date: string; slot: TrainingSlot }[] {
  const out: { date: string; slot: TrainingSlot }[] = [];
  const day = new Date(`${TRAINING_START}T00:00:00Z`);
  const end = new Date(`${TRAINING_END}T00:00:00Z`);
  for (; day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    // the days the team had then (a change of days applies from the day it was made)
    const slot = trainingOn(team, date).find((s) => s.day === day.getUTCDay());
    if (slot) out.push({ date, slot });
  }
  return out;
}

/** Whether `team` (a slug) trains on `date` — or has a session recorded then, from before its days changed. */
export async function isTrainingDate(team: string, date: string): Promise<boolean> {
  const found = (await getTeams()).find((t) => t.slug === team);
  if (!found) return false;
  if (trainingDates(found).some((d) => d.date === date)) return true;
  const kv = await getKv();
  return !!kv && (await kv.hget<unknown>(KEY, keyFor(team, date))) != null;
}

/** Only the sessions something has been recorded against. */
async function listStored(): Promise<TrainingSession[]> {
  const kv = await getKv();
  if (!kv) return [];
  const all = await kv.hgetall<Record<string, unknown>>(KEY);
  if (!all) return [];
  return Object.values(all).map(parseTraining);
}

/**
 * Every team's sessions across the schedule, with whatever has been recorded
 * against each — plus anything recorded on a date the schedule no longer
 * covers, so moving the dates never hides an award that was given.
 */
export async function listTraining(): Promise<TrainingSession[]> {
  const stored = new Map(
    (await listStored()).map((s) => [keyFor(s.team, s.date), s])
  );
  const sessions: TrainingSession[] = [];
  for (const team of await getTeams()) {
    for (const { date, slot } of trainingDates(team)) {
      const key = keyFor(team.slug, date);
      const session = stored.get(key) ?? { team: team.slug, date, bestTrainerId: "", cancelled: false };
      if (slot.start) session.start = slot.start;
      if (slot.end) session.end = slot.end;
      sessions.push(session);
      stored.delete(key);
    }
  }
  return [...sessions, ...stored.values()];
}

/** What's kept of a session: not its times, which come from the schedule. */
const stored = ({ team, date, bestTrainerId, cancelled }: TrainingSession) => ({ team, date, bestTrainerId, cancelled });

/**
 * Change a session as it's stored now, moving its best trainer's tally in the
 * same step (lib/atomic.ts), so two coaches at once can't undo each other.
 */
async function edit(team: string, date: string, change: (session: TrainingSession) => void): Promise<TrainingSession> {
  const none = { team, date, bestTrainerId: "", cancelled: false };
  const done: { session: TrainingSession } = { session: none };
  await changeClubField(
    KEY,
    keyFor(team, date),
    (raw) => {
      const session = raw === null ? { ...none } : parseTraining(raw);
      done.session = session;
      const before = session.bestTrainerId;
      change(session);
      const after = session.bestTrainerId;
      const value = JSON.stringify(stored(session));
      const tallies =
        before === after
          ? []
          : [
              { playerId: before, stat: "bestTrainer", delta: -1 },
              { playerId: after, stat: "bestTrainer", delta: 1 },
            ].filter((t) => t.playerId);
      return { value, tallies };
    },
    STATS_KEY,
  );
  return done.session;
}

/**
 * Award (or clear, with "") a session's best trainer. The previous holder
 * loses their tally and the new one gains it, so the season totals always
 * match who is shown against each session.
 */
export async function setBestTrainer(
  team: string,
  date: string,
  playerId: string
): Promise<TrainingSession> {
  return edit(team, date, (session) => {
    if (session.bestTrainerId === playerId) return;
    session.bestTrainerId = playerId;
    // Naming a best trainer means the session went ahead.
    if (playerId) session.cancelled = false;
  });
}

/**
 * Mark a session as called off, or back on. Calling one off takes back its
 * best trainer, since nobody trained.
 */
export async function setCancelled(
  team: string,
  date: string,
  cancelled: boolean
): Promise<TrainingSession> {
  return edit(team, date, (session) => {
    if (cancelled) session.bestTrainerId = "";
    session.cancelled = cancelled;
  });
}

/** Write a batch of sessions in one go (used when restoring a season). */
export async function writeTraining(sessions: TrainingSession[]): Promise<void> {
  const kv = await getKv();
  if (!kv || sessions.length === 0) return;
  const batch: Record<string, string> = {};
  for (const s of sessions) batch[keyFor(s.team, s.date)] = JSON.stringify(stored(s));
  await kv.hset(KEY, batch);
}
