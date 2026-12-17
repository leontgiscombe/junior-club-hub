// Playing time: how long each child was on the pitch in a game, for the
// coaches only (the Minutes tab on a coach's game page, and Stats → Playing
// Time). No server-only imports, so the match-day tracker in the browser
// works it out with the same code the server checks it with.
//
// Nothing ticks. The clock keeps the time it has banked and, while it runs,
// the moment it was started (`runningSince`); each player keeps the time they
// have banked and whether they're on. Every change (pause, a sub, the end of
// a half) banks the time so far first. So a phone that locks, or a page that
// is closed and opened again, still works out the right minutes from the time.

export interface PlayerClock {
  /** the squad player's id (lib/statsStorage.ts) */
  id: string;
  /** time on the pitch banked so far, in ms */
  ms: number;
  on: boolean;
  /** where they're playing, from the line-up ("GK", "DEF"…); "" for a sub */
  pos: string;
  /** the game clock (ms) when they last came on or went off */
  since: number;
}

export interface PlayTime {
  matchId: string;
  /** which half (or period) it's in: 0 before kick-off */
  half: number;
  /** game time banked in this half, and in the whole game, in ms */
  halfMs: number;
  totalMs: number;
  /** while the clock runs: when it was started (epoch ms); null when stopped */
  runningSince: number | null;
  /** full time: the minutes are final */
  ended: boolean;
  /** how long the game is meant to last, in minutes (two halves); 0 when not said */
  lengthMin: number;
  /** the players picked for the game: the ones it counts against */
  players: PlayerClock[];
  /** minutes typed in afterwards rather than timed */
  manual: boolean;
  /** when it last changed (epoch ms), so the newest copy wins across phones */
  updatedAt: number;
  /** the coach whose phone last changed it */
  by: string;
}

export const MINUTE = 60_000;
/** the most a game can run to, so a clock left running doesn't count all day */
export const MAX_GAME_MS = 3 * 60 * MINUTE;

export const mins = (ms: number) => Math.round(Math.max(0, ms) / MINUTE);

/** The clock "MM:SS" for `ms`. */
export function clockText(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** How long the clock has run since it was last banked (capped). */
function runningFor(pt: PlayTime, now: number): number {
  if (pt.runningSince == null) return 0;
  return Math.min(Math.max(0, now - pt.runningSince), Math.max(0, MAX_GAME_MS - pt.totalMs));
}

export const gameMs = (pt: PlayTime, now: number) => pt.totalMs + runningFor(pt, now);
export const halfMs = (pt: PlayTime, now: number) => pt.halfMs + runningFor(pt, now);
export const playerMs = (pt: PlayTime, p: PlayerClock, now: number) => p.ms + (p.on ? runningFor(pt, now) : 0);

/** A copy with the time so far banked: the clock, if running, restarts from `now`. */
function bank(pt: PlayTime, now: number): PlayTime {
  const d = runningFor(pt, now);
  return {
    ...pt,
    halfMs: pt.halfMs + d,
    totalMs: pt.totalMs + d,
    runningSince: pt.runningSince == null ? null : now,
    players: pt.players.map((p) => (p.on ? { ...p, ms: p.ms + d } : p)),
  };
}

const stamp = (pt: PlayTime, now: number, by: string): PlayTime => ({ ...pt, updatedAt: now, by });

/** A game ready to start: `starters` on the pitch (with their positions), the rest subs. */
export function newPlayTime(matchId: string, picked: { id: string; pos: string; on: boolean }[], lengthMin: number, now: number, by: string): PlayTime {
  return {
    matchId,
    lengthMin: Math.min(Math.max(0, Math.round(lengthMin)), MAX_GAME_MS / MINUTE),
    half: 0,
    halfMs: 0,
    totalMs: 0,
    runningSince: null,
    ended: false,
    manual: false,
    players: picked.map((p) => ({ id: p.id, ms: 0, on: p.on, pos: p.on ? p.pos : "", since: 0 })),
    updatedAt: now,
    by,
  };
}

export function startClock(pt: PlayTime, now: number, by: string): PlayTime {
  if (pt.runningSince != null || pt.ended) return pt;
  return stamp({ ...pt, half: Math.max(pt.half, 1), runningSince: now }, now, by);
}

export function pauseClock(pt: PlayTime, now: number, by: string): PlayTime {
  if (pt.runningSince == null) return pt;
  return stamp({ ...bank(pt, now), runningSince: null }, now, by);
}

/** The end of a half: the clock stops, ready for the next one. */
export function endHalf(pt: PlayTime, now: number, by: string): PlayTime {
  const b = bank(pt, now);
  return stamp({ ...b, runningSince: null, half: b.half + 1, halfMs: 0 }, now, by);
}

export function endGame(pt: PlayTime, now: number, by: string): PlayTime {
  return stamp({ ...bank(pt, now), runningSince: null, ended: true }, now, by);
}

/** Back on after full time was pressed by mistake. */
export function reopenGame(pt: PlayTime, now: number, by: string): PlayTime {
  return stamp({ ...pt, ended: false, manual: false }, now, by);
}

/**
 * A change of players: `off` comes off and `on` goes on in their place (either
 * can be "" to take someone off, or put someone on, without a swap).
 */
export function substitute(pt: PlayTime, off: string, on: string, now: number, by: string): PlayTime {
  const b = bank(pt, now);
  const outgoing = b.players.find((p) => p.id === off && p.on);
  const at = b.totalMs;
  return stamp(
    {
      ...b,
      players: b.players.map((p) => {
        if (outgoing && p.id === off) return { ...p, on: false, pos: "", since: at };
        if (p.id === on && !p.on) return { ...p, on: true, pos: outgoing?.pos ?? "", since: at };
        return p;
      }),
    },
    now,
    by,
  );
}

/** Someone who arrived late, or was missed off: picked, on the bench. */
export function addPlayer(pt: PlayTime, id: string, now: number, by: string): PlayTime {
  if (pt.players.some((p) => p.id === id)) return pt;
  const b = bank(pt, now);
  return stamp({ ...b, players: [...b.players, { id, ms: 0, on: false, pos: "", since: b.totalMs }] }, now, by);
}

/** Not part of this game after all (picked by mistake, went home): their minutes go too. */
export function removePlayer(pt: PlayTime, id: string, now: number, by: string): PlayTime {
  const b = bank(pt, now);
  return stamp({ ...b, players: b.players.filter((p) => p.id !== id) }, now, by);
}

/** Minutes typed in: the game's length and each player's minutes. Final. */
export function typedIn(
  matchId: string,
  gameMinutes: number,
  minutes: { id: string; minutes: number }[],
  now: number,
  by: string,
  before?: PlayTime | null,
): PlayTime {
  const total = Math.min(Math.max(0, Math.round(gameMinutes)), MAX_GAME_MS / MINUTE) * MINUTE;
  return {
    matchId,
    lengthMin: total / MINUTE,
    half: Math.max(before?.half ?? 0, 2),
    halfMs: 0,
    totalMs: total,
    runningSince: null,
    ended: true,
    manual: true,
    players: minutes.map((m) => ({
      id: m.id,
      ms: Math.min(Math.max(0, Math.round(m.minutes)) * MINUTE, total),
      on: false,
      pos: "",
      since: total,
    })),
    updatedAt: now,
    by,
  };
}

/** A different length for the game (minutes), before or during it. */
export function setLength(pt: PlayTime, lengthMin: number, now: number, by: string): PlayTime {
  return stamp({ ...pt, lengthMin: Math.min(Math.max(0, Math.round(lengthMin)), MAX_GAME_MS / MINUTE) }, now, by);
}

/**
 * The longest a game may last for an age group (Under 10s is 10), in minutes,
 * as The FA's youth football rules set it from 2026/27 (England Football's
 * "Future Fit" formats): U7 3v3, U8–U9 5v5 40, U10–U11 7v7 50, U12–U13 9v9 60,
 * then 11v11: U14–U15 70, U16 80, U17 and up 90. Leagues may play less; the
 * Minutes tab starts from the length the team's last timed game had.
 */
export function faGameMinutes(age: number): number {
  if (age <= 9) return 40;
  if (age <= 11) return 50;
  if (age <= 13) return 60;
  if (age <= 15) return 70;
  if (age <= 16) return 80;
  return 90;
}

/** The same from a format, for a team with no age group set. */
export function formatGameMinutes(size: number): number {
  if (size <= 5) return 40;
  if (size <= 7) return 50;
  if (size <= 9) return 60;
  return 70;
}

const num = (v: unknown, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
};

/**
 * A copy sent by a phone, checked: only `allowed` players (the squad), numbers
 * kept within sense. null if it isn't one at all.
 */
export function cleanPlayTime(raw: unknown, matchId: string, allowed: Set<string>, by: string): PlayTime | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const now = Date.now();
  const seen = new Set<string>();
  const players: PlayerClock[] = [];
  for (const x of Array.isArray(r.players) ? r.players : []) {
    const p = (x ?? {}) as Record<string, unknown>;
    const id = String(p.id ?? "");
    if (!allowed.has(id) || seen.has(id) || players.length >= 40) continue;
    seen.add(id);
    players.push({
      id,
      ms: num(p.ms, MAX_GAME_MS),
      on: p.on === true,
      pos: String(p.pos ?? "").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase(),
      since: num(p.since, MAX_GAME_MS),
    });
  }
  const running = r.runningSince == null ? null : num(r.runningSince, now + 60_000);
  return {
    matchId,
    lengthMin: num(r.lengthMin, MAX_GAME_MS / MINUTE),
    half: num(r.half, 20),
    halfMs: num(r.halfMs, MAX_GAME_MS),
    totalMs: num(r.totalMs, MAX_GAME_MS),
    runningSince: running || null,
    ended: r.ended === true,
    manual: r.manual === true,
    players,
    // never in the future, so a phone with its clock wrong can't block the others
    updatedAt: Math.min(num(r.updatedAt, now), now),
    by: String(by).slice(0, 80),
  };
}

/** Each player's share of the minutes they could have played, over some games. */
export interface SeasonRow {
  id: string;
  ms: number;
  possibleMs: number;
  games: number;
  /** 0–100 */
  pct: number;
}

export function seasonRows(games: PlayTime[], now: number): SeasonRow[] {
  const by = new Map<string, SeasonRow>();
  for (const g of games) {
    const total = gameMs(g, now);
    if (total <= 0) continue;
    for (const p of g.players) {
      const row = by.get(p.id) ?? { id: p.id, ms: 0, possibleMs: 0, games: 0, pct: 0 };
      row.ms += Math.min(playerMs(g, p, now), total);
      row.possibleMs += total;
      row.games++;
      by.set(p.id, row);
    }
  }
  return [...by.values()].map((r) => ({ ...r, pct: r.possibleMs ? Math.round((r.ms / r.possibleMs) * 100) : 0 }));
}
