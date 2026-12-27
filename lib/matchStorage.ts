// Storage for the match log: each game a team played, and every goal in it
// with who scored and who assisted. Kept in the one shared KV store as a Redis
// hash keyed by match id (same pattern as the camera register).
//
// Goals here write through to the season tallies in lib/statsStorage.ts —
// logging a goal credits the scorer's goals and the assister's assists, and
// removing it takes that credit back. That keeps one set of totals behind the
// stats tracker, the awards, the CSV exports and the presentation, while the
// match log adds the per-game detail on top.
import { STATS_KEY } from "./statsStorage";
import { changeClubField, type TallyChange } from "./atomic";
import type { FaFixture } from "./faFullTime";
import { getKv } from "./kv";

export interface GoalEvent {
  id: string;
  // "" when the scorer wasn't recorded — a goal that counts towards the score
  // without being credited to anybody, for a result logged after the event.
  scorerId: string;
  assistId: string; // "" when nobody assisted
}

export interface Match {
  id: string;
  team: string; // team slug (see lib/teams.ts)
  opponent: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM (24h); "" when not set
  home: boolean;
  // The camera register is a view of home games: who is filming, and whether
  // the footage reached the cloud.
  cameraHolder: string; // see lib/cameraHolders.ts; "" when unset
  footageUploaded: boolean;
  // Friendlies and cup games are logged the same way but kept out of the
  // league record, so the P/W/D/L table stays a league table.
  friendly: boolean;
  // Of those, a cup game rather than a friendly. Only meaningful when friendly
  // is true; games logged before the two were split read as friendlies.
  cup: boolean;
  goals: GoalEvent[]; // our goals, in the order they were logged
  opponentGoals: number;
  // Who played — each name here counts one appearance in the season tallies.
  appearanceIds: string[];
  potmId: string; // player of the match; "" when not awarded
  mostImprovedId: string; // most improved; "" when not awarded
  // True once the score is known, so the season record only counts games that
  // were actually played and logged — a past fixture nobody has filled in is
  // not silently counted as a 0–0 draw.
  resultLogged: boolean;
  // The game's id on FA Full-Time when it came from (or was matched to) the
  // FA fixtures sync — "" for a game only ever entered by hand.
  faId: string;
  // A game that didn't go ahead: "postponed" (to be played another day, once
  // it has a new date) or "cancelled" (not played at all). Either way it isn't
  // a result, so it stays out of the record; "" for a game that's on.
  calledOff: CalledOff;
  // What families need to get there (Fixtures, app/fixtures): when to meet,
  // where (a name and the address the map finds), and anything else the
  // coaches want to say. "" when not set.
  meetTime: string; // HH:MM
  venue: string;
  address: string;
  notes: string;
  // The coaches' line-up: only coaches ever see it (lib/fixtures.ts).
  lineup: Lineup | null;
  // What sort of game, as the coaches set it up: a match against one side
  // (home or away, by `home`), a tournament (`opponent` is its name), or a
  // training match. Tournaments and training matches stay out of the league
  // record (they're saved as friendlies).
  kind: MatchKind;
  // The squad players asked whether they can play: null for the whole squad.
  invited: string[] | null;
  // The coaches asked to host it (account ids): null for the team's own coaches.
  hosts: string[] | null;
  // Families answer by then ("YYYY-MM-DDTHH:MM", UK time); "" for no deadline.
  deadline: string;
  // An automatic reminder to those still to answer, this many days before the
  // reply-by time (or the game, without one), sent by the daily job
  // (app/api/cron-fixtures); 0 for none. And when it went ("" not yet).
  autoRemind: number;
  autoRemindedAt: string;
  // The shirt colours each side plays in (lib/kitColours.ts); "" when not said.
  ourKit: string;
  theirKit: string;
  // Games set up together to repeat (every week, every two weeks) share an
  // id, so they can be changed or removed together; "" for a one-off.
  seriesId: string;
  // A date FA Full-Time has only pencilled in (lib/faFullTime.ts), shown as
  // "date to be confirmed" until it gives the game its own.
  dateTbc: boolean;
  // A game from FA Full-Time that Full-Time no longer lists (taken off,
  // rearranged as a new fixture): flagged for the coaches to sort out, never
  // removed by the sync, as families may have answered it.
  faGone: boolean;
  // The score a coach has told us they've sent to Full-Time ("2-1", the home
  // side's first; "" not yet), and the game's date when its coaches were
  // reminded to (lib/faResult.ts), so a game moved to a new day can be again.
  faSent: string;
  faRemindedFor: string;
  // When the coaches last sent it to the team's families ("" never): from
  // then on, parents are asked whether each child can play.
  sentAt: string;
  createdAt: string;
}

export type MatchKind = "" | "tournament" | "training";
export const MATCH_KINDS: MatchKind[] = ["", "tournament", "training"];

/** A line-up: the shape, and who's in each position (slot 0 the keeper; "" empty). */
export interface Lineup {
  /** one of lib/lineups.ts's, or "custom" */
  formation: string;
  slots: string[];
  /** a custom line-up's positions, per cent across and down the pitch, in slot order */
  spots?: { x: number; y: number }[];
}

export type CalledOff = "" | "postponed" | "cancelled";
export const CALLED_OFF: CalledOff[] = ["", "postponed", "cancelled"];

/** Whether anything has been logged against a game: a score, an award or who played. */
export function anythingLogged(m: Pick<Match, "goals" | "opponentGoals" | "resultLogged" | "appearanceIds" | AwardField>): boolean {
  return (
    m.resultLogged ||
    m.goals.length > 0 ||
    m.opponentGoals > 0 ||
    m.appearanceIds.length > 0 ||
    (Object.keys(AWARD_STAT) as AwardField[]).some((f) => !!m[f])
  );
}

// The per-game awards, and the season tally each one feeds.
export const AWARD_STAT = {
  potmId: "potm",
  mostImprovedId: "mostImproved",
} as const;

export type AwardField = keyof typeof AWARD_STAT;


export const MATCHES_KEY = "matches";
const KEY = MATCHES_KEY;

export function parseMatch(value: unknown): Match {
  const m = typeof value === "string" ? (JSON.parse(value) as Match) : (value as Match);
  // Tolerate games logged before the awards existed.
  const goals = m.goals ?? [];
  const opponentGoals = m.opponentGoals ?? 0;
  return {
    ...m,
    goals,
    opponentGoals,
    appearanceIds: m.appearanceIds ?? [],
    time: m.time ?? "",
    cameraHolder: m.cameraHolder ?? "",
    footageUploaded: m.footageUploaded ?? false,
    potmId: m.potmId ?? "",
    mostImprovedId: m.mostImprovedId ?? "",
    friendly: m.friendly ?? false,
    cup: (m.friendly ?? false) && (m.cup ?? false),
    faId: m.faId ?? "",
    calledOff: m.calledOff ?? "",
    meetTime: m.meetTime ?? "",
    venue: m.venue ?? "",
    address: m.address ?? "",
    notes: m.notes ?? "",
    lineup: m.lineup ?? null,
    sentAt: m.sentAt ?? "",
    kind: m.kind ?? "",
    invited: Array.isArray(m.invited) ? m.invited : null,
    hosts: Array.isArray(m.hosts) ? m.hosts : null,
    deadline: m.deadline ?? "",
    // games set up before automatic reminders: none, so nobody's surprised
    autoRemind: m.autoRemind ?? 0,
    autoRemindedAt: m.autoRemindedAt ?? "",
    ourKit: m.ourKit ?? "",
    theirKit: m.theirKit ?? "",
    seriesId: m.seriesId ?? "",
    dateTbc: m.dateTbc ?? false,
    faGone: m.faGone ?? false,
    faSent: m.faSent ?? "",
    faRemindedFor: m.faRemindedFor ?? "",
    // Games logged before this existed count as recorded if they have a score.
    resultLogged: m.resultLogged ?? (goals.length > 0 || opponentGoals > 0),
  };
}

function clamp(n: unknown): number {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

async function read(id: string): Promise<Match | null> {
  const kv = await getKv();
  if (!kv) return null;
  const value = await kv.hget<unknown>(KEY, id);
  return value == null ? null : parseMatch(value);
}

async function write(match: Match): Promise<void> {
  const kv = await getKv();
  if (!kv) return;
  await kv.hset(KEY, { [match.id]: JSON.stringify(match) });
}

/** What a game gives its players' season tallies: goals, assists, awards and appearances. */
function creditsOf(match: Match | null): TallyChange[] {
  if (!match) return [];
  return [
    ...match.goals.flatMap((g) => [
      // a goal with no scorer recorded counts towards the score but credits nobody
      { playerId: g.scorerId, stat: "goals", delta: 1 },
      { playerId: g.assistId, stat: "assists", delta: 1 },
    ]),
    ...(Object.keys(AWARD_STAT) as AwardField[]).map((f) => ({ playerId: match[f], stat: AWARD_STAT[f], delta: 1 })),
    ...match.appearanceIds.map((playerId) => ({ playerId, stat: "appearances", delta: 1 })),
  ].filter((c) => c.playerId);
}

/** The tallies to move when a game goes from `before` to `after` (null: deleted). */
function tallyChanges(before: Match, after: Match | null): TallyChange[] {
  const sums = new Map<string, TallyChange>();
  for (const [match, sign] of [[before, -1], [after, 1]] as const) {
    for (const c of creditsOf(match)) {
      const k = `${c.playerId}|${c.stat}`;
      const sum = sums.get(k) ?? { ...c, delta: 0 };
      sum.delta += sign * c.delta;
      sums.set(k, sum);
    }
  }
  return [...sums.values()].filter((c) => c.delta !== 0);
}

/**
 * Change a game as it's stored now, with its players' tallies in the same
 * step, so the two always agree and nobody else's change to it is lost
 * (lib/atomic.ts). `change` returns false to leave the game as it is. The game
 * as it ended up, or null if there's no such game.
 */
async function edit(id: string, change: (match: Match) => void | false): Promise<Match | null> {
  const done: { match: Match | null } = { match: null };
  await changeClubField(
    KEY,
    id,
    (stored) => {
      done.match = stored === null ? null : parseMatch(stored);
      if (!done.match) return undefined;
      if (change(done.match) === false) return undefined;
      return { value: JSON.stringify(done.match), tallies: tallyChanges(parseMatch(stored), done.match) };
    },
    STATS_KEY,
  );
  return done.match;
}

export async function listMatches(): Promise<Match[]> {
  const kv = await getKv();
  if (!kv) return [];
  const all = await kv.hgetall<Record<string, unknown>>(KEY);
  if (!all) return [];
  return Object.values(all).map(parseMatch);
}

/** Write a batch of games in one go (used when restoring a season). */
export async function writeMatches(matches: Match[]): Promise<void> {
  const kv = await getKv();
  if (!kv || matches.length === 0) return;
  const batch: Record<string, string> = {};
  for (const match of matches) batch[match.id] = JSON.stringify(match);
  await kv.hset(KEY, batch);
}

export async function addMatch(
  data: Pick<Match, "team" | "opponent" | "date" | "home" | "friendly"> &
    Partial<Pick<Match, "time" | "cameraHolder" | "footageUploaded" | "cup" | "faId" | "meetTime" | "venue" | "address" | "notes" | "kind" | "invited" | "hosts" | "deadline" | "autoRemind" | "ourKit" | "theirKit" | "seriesId" | "dateTbc">>
): Promise<{ saved: boolean; match: Match }> {
  const match: Match = {
    ...data,
    id: crypto.randomUUID(),
    time: data.time ?? "",
    cameraHolder: data.cameraHolder ?? "",
    footageUploaded: data.footageUploaded ?? false,
    cup: data.friendly && (data.cup ?? false),
    faId: data.faId ?? "",
    meetTime: data.meetTime ?? "",
    venue: data.venue ?? "",
    address: data.address ?? "",
    notes: data.notes ?? "",
    lineup: null,
    sentAt: "",
    kind: data.kind ?? "",
    invited: data.invited ?? null,
    hosts: data.hosts ?? null,
    deadline: data.deadline ?? "",
    autoRemind: data.autoRemind ?? 0,
    autoRemindedAt: "",
    ourKit: data.ourKit ?? "",
    theirKit: data.theirKit ?? "",
    seriesId: data.seriesId ?? "",
    dateTbc: data.dateTbc ?? false,
    faGone: false,
    faSent: "",
    faRemindedFor: "",
    goals: [],
    opponentGoals: 0,
    appearanceIds: [],
    potmId: "",
    mostImprovedId: "",
    resultLogged: false,
    calledOff: "",
    createdAt: new Date().toISOString(),
  };
  const kv = await getKv();
  if (kv) {
    await write(match);
    return { saved: true, match };
  }
  return { saved: false, match };
}

/** The details of a fixture, as opposed to what happened in it. */
export type MatchDetails = Pick<
  Match,
  "opponent" | "date" | "time" | "home" | "friendly" | "cup" | "meetTime" | "venue" | "address" | "notes" | "kind" | "invited" | "hosts" | "deadline" | "autoRemind" | "ourKit" | "theirKit"
>;

/**
 * Change a fixture's details — opponent, date, kick-off, home or away, and
 * whether it counts towards the league. Fixtures move about through the season
 * (a cup tie displaces a league game, a kick-off shifts, a pitch is swapped),
 * and re-entering a game would take its goals off the players' totals and put
 * them back on. Nothing here touches the goals, awards or appearances already
 * logged, so the season tallies are left exactly as they are.
 *
 * Only the fields passed are changed; leave one out and it stays as it was.
 */
export async function updateMatch(
  matchId: string,
  details: Partial<MatchDetails>
): Promise<Match | null> {
  return edit(matchId, (match) => {
    const dateBefore = match.date;
    if (typeof details.opponent === "string" && details.opponent.trim()) {
      match.opponent = details.opponent.trim();
    }
    if (typeof details.date === "string" && details.date) {
      // a postponed game given its new date is back on
      if (details.date !== match.date && match.calledOff === "postponed") match.calledOff = "";
      match.date = details.date;
    }
    if (typeof details.time === "string") match.time = details.time;
    if (typeof details.home === "boolean") match.home = details.home;
    if (typeof details.friendly === "boolean") match.friendly = details.friendly;
    if (typeof details.cup === "boolean") match.cup = details.cup;
    if (typeof details.kind === "string") match.kind = details.kind;
    if (details.invited !== undefined) match.invited = details.invited;
    if (details.hosts !== undefined) match.hosts = details.hosts;
    // a new day, reply-by time or reminder setting: the automatic reminder is due again
    const rearm =
      match.date !== dateBefore ||
      (typeof details.deadline === "string" && details.deadline !== match.deadline) ||
      (typeof details.autoRemind === "number" && details.autoRemind !== match.autoRemind);
    if (rearm) match.autoRemindedAt = "";
    if (typeof details.deadline === "string") match.deadline = details.deadline;
    if (typeof details.autoRemind === "number") match.autoRemind = details.autoRemind;
    for (const k of ["meetTime", "venue", "address", "notes", "ourKit", "theirKit"] as const) {
      if (typeof details[k] === "string") match[k] = details[k].trim();
    }
    // a league game is neither a friendly nor a cup game
    if (!match.friendly) match.cup = false;
  });
}

export async function addGoal(
  matchId: string,
  scorerId: string,
  assistId: string
): Promise<Match | null> {
  const goal: GoalEvent = { id: crypto.randomUUID(), scorerId, assistId };
  return edit(matchId, (match) => {
    match.goals.push(goal);
    // Logging the first goal of a 1–0 makes the score final.
    match.resultLogged = true;
  });
}

/**
 * Set how many goals we scored, for a result being written up afterwards when
 * nobody remembers who scored what. Goals already credited to a player are
 * left alone: the difference is made up with goals that have no scorer
 * recorded, and taking the score back down removes those first, so a scorer is
 * never quietly stripped of a goal.
 *
 * Returns "below-credited" if the score would drop below the goals already
 * credited to players — those have to be removed one by one, deliberately —
 * and null if there is no such match.
 */
export async function setOurGoals(
  matchId: string,
  ourGoals: number
): Promise<Match | "below-credited" | null> {
  const target = clamp(ourGoals);
  let below = false;
  const match = await edit(matchId, (m) => {
    const credited = m.goals.filter((g) => g.scorerId);
    below = target < credited.length;
    if (below) return false;

    const unknown = m.goals.filter((g) => !g.scorerId);
    const wanted = target - credited.length;

    for (let i = unknown.length; i < wanted; i++) {
      m.goals.push({ id: crypto.randomUUID(), scorerId: "", assistId: "" });
    }
    if (unknown.length > wanted) {
      const dropping = new Set(unknown.slice(wanted).map((g) => g.id));
      m.goals = m.goals.filter((g) => !dropping.has(g.id));
    }
    m.resultLogged = true;
  });
  return match && below ? "below-credited" : match;
}

/** Say who scored a goal already in the score, and who set it up ("" for nobody named). */
export async function nameGoal(matchId: string, goalId: string, scorerId: string, assistId: string): Promise<Match | null> {
  return edit(matchId, (match) => {
    const goal = match.goals.find((g) => g.id === goalId);
    if (!goal) return false;
    goal.scorerId = scorerId;
    goal.assistId = scorerId ? assistId : "";
  });
}

export async function removeGoal(matchId: string, goalId: string): Promise<Match | null> {
  return edit(matchId, (match) => {
    if (!match.goals.some((g) => g.id === goalId)) return false;
    match.goals = match.goals.filter((g) => g.id !== goalId);
  });
}

/**
 * Award (or clear, with "") a game's player of the match or most improved.
 * The previous holder loses their tally and the new one gains it, so the
 * season totals always match who is shown against each game.
 */
export async function setAward(
  matchId: string,
  field: AwardField,
  playerId: string
): Promise<Match | null> {
  return edit(matchId, (match) => {
    if (match[field] === playerId) return false;
    match[field] = playerId;
  });
}

export async function setOpponentGoals(
  matchId: string,
  opponentGoals: number
): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.opponentGoals = clamp(opponentGoals);
    match.resultLogged = true;
  });
}

/**
 * Set exactly who played in a game. Players added since last time gain an
 * appearance and players dropped lose one, so the season tallies always match
 * the names ticked against each game.
 */
export async function setAppearances(
  matchId: string,
  playerIds: string[]
): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.appearanceIds = [...new Set(playerIds)];
  });
}

/** Who is filming a home game (see lib/cameraHolders.ts); "" clears it. */
export async function setCameraHolder(
  matchId: string,
  holder: string
): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.cameraHolder = holder;
  });
}

/** Whether a home game's footage has reached the cloud. */
export async function setFootageUploaded(
  matchId: string,
  uploaded: boolean
): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.footageUploaded = uploaded;
  });
}

/** Mark a game's score as final — used to confirm a genuine 0–0. */
export async function confirmResult(matchId: string): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.resultLogged = true;
  });
}

/**
 * Mark a game as postponed or cancelled, or ("") back on. Only a game with
 * nothing logged against it can be called off: one that went ahead has a
 * result. Null if there's no such game; "logged" if it has one.
 */
export async function setCalledOff(matchId: string, calledOff: CalledOff): Promise<Match | null | "logged"> {
  let logged = false;
  const match = await edit(matchId, (m) => {
    logged = !!calledOff && anythingLogged(m);
    if (logged) return false;
    m.calledOff = calledOff;
  });
  return match && logged ? "logged" : match;
}

// Deleting a match takes back everything it credited — goals, assists, the
// per-game awards and appearances.
export async function deleteMatch(id: string): Promise<boolean> {
  const kv = await getKv();
  if (!kv) return false;
  const removed = await changeClubField(
    KEY,
    id,
    (stored) => (stored === null ? undefined : { value: null, tallies: tallyChanges(parseMatch(stored), null) }),
    STATS_KEY,
  );
  if (!removed) return false;
  // and the families' answers to it (lib/fixtures.ts)
  await kv.del(`fixture_responses:${id}`);
  return true;
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** "HH:MM" moved by `by` minutes (within the day). */
function shiftTime(t: string, by: number): string {
  const m = (((minutes(t) + by) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * Bring a team's fixtures in line with FA Full-Time (see lib/faFullTime.ts).
 * A game already linked to a Full-Time fixture has its date, kick-off, venue
 * (home/away), opponent and league/cup updated; a game entered by hand on the
 * same day against the same side is linked to it; anything else is added.
 * Goals, awards, appearances and filming are never touched, and nothing is
 * deleted — a game Full-Time no longer lists is left for a coach to sort out.
 */
export async function syncFaFixtures(
  team: string,
  fixtures: FaFixture[]
): Promise<{ added: number; updated: number; matches: Match[]; moved: Match[]; gone: number }> {
  const all = await listMatches();
  const ours = all.filter((m) => m.team === team);
  let added = 0;
  let updated = 0;
  // games already sent to families whose day or kick-off Full-Time has changed
  const moved: Match[] = [];
  // where this team (else the club) last played at home, for new home games
  const lastHome = [...ours, ...all.filter((m) => m.team !== team)]
    .filter((m) => m.home && m.venue && !m.kind)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  for (const f of fixtures) {
    const details = {
      dateTbc: f.tbc,
      date: f.date,
      time: f.time,
      home: f.home,
      opponent: f.opponent,
      friendly: f.cup,
      cup: f.cup,
    };
    const existing =
      ours.find((m) => m.faId === f.faId) ??
      ours.find((m) => !m.faId && m.date === f.date && m.opponent === f.opponent) ??
      (() => {
        // a date only pencilled in isn't enough to say it's a game entered by hand
        if (f.tbc) return undefined;
        // one unlinked game that day — the same fixture, entered by hand
        const sameDay = ours.filter((m) => !m.faId && m.date === f.date);
        return sameDay.length === 1 ? sameDay[0] : undefined;
      })();
    if (existing) {
      // a game a coach set up as a tournament or training match stays one
      const { friendly, cup, ...rest } = details;
      const want: Partial<typeof details> = existing.kind ? rest : { ...rest, friendly, cup };
      const changed =
        existing.faId !== f.faId ||
        (Object.keys(want) as (keyof typeof details)[]).some((k) => existing[k] !== want[k]);
      if (!changed) continue;
      let shifted = false;
      // changed on the game as it is now, so a score going in meanwhile is kept
      const now = await edit(existing.id, (game) => {
        // a postponed game Full-Time has given a new date is back on
        if (game.calledOff === "postponed" && game.date !== f.date) game.calledOff = "";
        shifted = game.date !== f.date || (!!f.time && game.time !== f.time);
        // switched to the other side's ground: the old ground no longer applies
        if (game.home !== f.home && !game.sentAt) Object.assign(game, { venue: "", address: "" });
        // a kick-off moved takes the meet time with it (meet 30 minutes before stays 30 minutes before)
        const meetTime = game.meetTime && game.time && f.time && game.time !== f.time ? shiftTime(game.meetTime, minutes(f.time) - minutes(game.time)) : game.meetTime;
        Object.assign(game, want, { faId: f.faId, meetTime });
      });
      // deleted while this ran
      if (!now) continue;
      Object.assign(existing, now);
      if (shifted && existing.sentAt && !existing.resultLogged && existing.calledOff !== "cancelled") moved.push(existing);
      updated++;
    } else {
      const ground = f.home && lastHome ? { venue: lastHome.venue, address: lastHome.address } : {};
      const { match } = await addMatch({ team, ...details, ...ground, faId: f.faId });
      ours.push(match);
      all.push(match);
      added++;
    }
  }
  // Full-Time's games not in its list any more: flagged, and unflagged if they come back. Only
  // games still to be played, and only when Full-Time gave a list at all (a failed read isn't news).
  let gone = 0;
  if (fixtures.length) {
    const listed = new Set(fixtures.map((f) => f.faId));
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
    for (const m of ours) {
      if (!m.faId) continue;
      const missing = !listed.has(m.faId) && m.date >= today && !m.resultLogged;
      if (missing) gone++;
      if (m.faGone !== missing) {
        m.faGone = missing;
        await edit(m.id, (game) => {
          game.faGone = missing;
        });
      }
    }
  }
  return { added, updated, matches: all, moved, gone };
}

/** Save a game's line-up (null clears it). Coaches only — the route checks. */
export async function setLineup(matchId: string, lineup: Lineup | null): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.lineup = lineup;
  });
}

/** Note that the coaches have sent a game to the team's families. */
export async function markSent(matchId: string): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.sentAt = new Date().toISOString();
  });
}

/** Note the score a coach has sent to FA Full-Time ("" for not sent after all). */
export async function setFaSent(matchId: string, score: string): Promise<Match | null> {
  return edit(matchId, (match) => {
    match.faSent = score;
  });
}

/** Note that a game's coaches have been reminded to send Full-Time its result. */
export async function markFaReminded(matchId: string, date: string): Promise<void> {
  await edit(matchId, (match) => {
    match.faRemindedFor = date;
  });
}

/** One game, by id. */
export const getMatch = read;

/** Note that a game's automatic reminder has gone. */
export async function markAutoReminded(matchId: string): Promise<void> {
  await edit(matchId, (match) => {
    match.autoRemindedAt = new Date().toISOString();
  });
}
