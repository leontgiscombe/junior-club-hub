// Fixtures from FA Full-Time (fulltime.thefa.com), the league system our
// divisions run on. Full-Time has no API and its Cloudflare protection blocks
// requests from servers, so the hub can't fetch fixtures itself. What it does
// offer clubs is an official "code snippet": a script that writes a team's
// fixtures into a page, run in the visitor's own browser. The match log loads
// each team's snippet in a hidden frame, reads the fixtures out with
// parseSnippet below, and sends them to the server to add or update
// (syncFaFixtures in lib/matchStorage.ts).
//
// Get a team's snippet from Full-Time admin: Media → Code Snippets → team
// fixtures. Its code is the number in `var lrcode = '…'`.
// Each team's code is set on Coach Admin → Settings; a team without one isn't
// synced.
export interface FaFixture {
  faId: string; // Full-Time's fixture id — how a game is recognised on the next sync
  date: string; // YYYY-MM-DD
  time: string; // HH:MM, "" if not given
  home: boolean;
  opponent: string;
  cup: boolean; // a cup tie rather than a league game
  // Listed with other games under the same date: a date Full-Time has only
  // pencilled in (or not set at all), to be confirmed later.
  tbc: boolean;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Sun 06 Sept 2026 09:00" → { date: "2026-09-06", time: "09:00" } */
export function parseFaDate(text: string): { date: string; time: string } | null {
  const m = text
    .replace(/\s+/g, " ")
    .trim()
    .match(/^\w+ (\d{1,2}) ([A-Za-z]+) (\d{4})(?: (\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
  if (month < 0) return null;
  const pad = (n: number | string) => String(n).padStart(2, "0");
  return {
    date: `${m[3]}-${pad(month + 1)}-${pad(m[1])}`,
    time: m[4] ? `${pad(m[4])}:${m[5]}` : "",
  };
}

const clean = (el: Element | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/**
 * The fixtures in a rendered team-fixtures snippet. The snippet is a table: a
 * full-width row with the date and kick-off, then a row per game — type ("D"
 * for the division, "Cup:" for a cup tie), home side, score, away side, venue —
 * each linking to displayFixture.html?id=….
 *
 * Several games under one date row are dates Full-Time has only pencilled in
 * (a team plays once a day): each comes in on that date, marked to be
 * confirmed, and moves when Full-Time gives it its own (the sync goes by
 * Full-Time's id). `undated` counts them.
 *
 * `otherTeam` is for when none of the games is the club's: the side in most of
 * them, which is how Full-Time spells the team the snippet is for ("" if there
 * were no games).
 */
export function parseSnippet(
  root: ParentNode,
  clubNames: readonly string[]
): { fixtures: FaFixture[]; undated: number; otherTeam: string } {
  const fixtures: FaFixture[] = [];
  const others = new Map<string, number>();
  const clubPatterns = clubNames
    .map((name) => name.trim())
    .filter((name) => name && name !== "Your Club")
    .map((name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "i"));
  const isOurClub = (name: string) => clubPatterns.some((pattern) => pattern.test(name));
  let current: { date: string; time: string } | null = null;
  // the games under the current date row, to mark if there's more than one
  let group: FaFixture[] = [];
  for (const row of Array.from(root.querySelectorAll("tr"))) {
    const cells = Array.from(row.children).filter((c) => c.tagName === "TD");
    if (cells.length === 1 && cells[0].getAttribute("colspan")) {
      const parsed = parseFaDate(clean(cells[0]));
      if (parsed) {
        current = parsed;
        group = [];
      }
      continue;
    }
    const link = row.querySelector('a[href*="displayFixture.html?id="]');
    const faId = link?.getAttribute("href")?.match(/id=(\d+)/)?.[1];
    if (!faId || cells.length < 6) continue;
    if (!current) continue;
    const homeSide = clean(cells[1]);
    const awaySide = clean(cells[5]);
    const home = isOurClub(homeSide);
    if (!home && !isOurClub(awaySide)) {
      for (const side of [homeSide, awaySide]) if (side) others.set(side, (others.get(side) ?? 0) + 1);
      continue;
    }
    const fixture: FaFixture = {
      faId,
      date: current.date,
      time: current.time,
      home,
      opponent: home ? awaySide : homeSide,
      cup: /cup/i.test(clean(cells[0])),
      tbc: false,
    };
    group.push(fixture);
    // a second game on the date: every game on it is pencilled in
    if (group.length > 1) for (const g of group) g.tbc = true;
    fixtures.push(fixture);
  }
  const undated = fixtures.filter((f) => f.tbc).length;
  const otherTeam = fixtures.length ? "" : ([...others].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "");
  return { fixtures, undated, otherTeam };
}

/** How a sync went, as the coach's device remembers it. */
export interface SyncResult {
  at: number;
  /** the Full-Time code it was with: a new one is synced straight away */
  code?: string;
  games?: number;
  added?: number;
  updated?: number;
  undated?: number;
  /** games from Full-Time it no longer lists */
  gone?: number;
  /** games it lists from today on */
  upcoming?: number;
  /** with no games of the club's: how Full-Time spells the team it did list */
  otherTeam?: string;
  error?: string;
}

/** When a team was last synced, on anyone's device, and whether its coaches have been asked to since. */
export type FaSynced = { at: string; asked?: boolean };

const ASK_AFTER_DAYS = 5;

/**
 * Whether to ask a team's coaches to sync: nobody's device has for five days,
 * so games a league only shows a week ahead could be missed. Once, until it's
 * synced again, and not in June or July, between seasons.
 */
export function syncOverdue(synced: FaSynced, now: Date): boolean {
  if (synced.asked || now.getUTCMonth() === 5 || now.getUTCMonth() === 6) return false;
  return now.getTime() - Date.parse(synced.at) >= ASK_AFTER_DAYS * 86_400_000;
}

const NEW_CODE = "If the team has changed league or division, it needs a new Full-Time code.";

/**
 * What a coach should know about a sync that did get an answer, if anything.
 * A code is for one division: after a move the old one still answers, just
 * never with a new game, which mustn't read as all being well. But some
 * leagues only show games a week or so ahead, so having none to come is
 * often just a quiet week: that's a note, not a `problem`.
 */
export function syncNote(r: SyncResult): { text: string; problem: boolean } | null {
  if (r.error) return null;
  if (r.games === 0) {
    return {
      problem: true,
      text: r.otherTeam
        ? `Full-Time's games are for “${r.otherTeam}”, which doesn't match your club's name. Check the Full-Time code, and the club's name in Settings.`
        : `Full-Time isn't showing any games for this team. The league may not have made them public yet. ${NEW_CODE}`,
    };
  }
  if (r.upcoming !== 0) return null;
  return { problem: false, text: `No games to come on Full-Time yet. Some leagues only show them a week or so ahead, and they'll arrive here once they do. ${NEW_CODE}` };
}
