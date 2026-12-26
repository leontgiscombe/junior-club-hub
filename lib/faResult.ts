// Getting a result to FA Full-Time (fulltime.thefa.com). Full-Time has no way
// for another app to send one, so a coach still does: by answering the text it
// sends them, or on its website or the FA's Matchday app. The hub gets it ready
// (app/components/FaResult.tsx), remembers what was sent, and reminds the
// team's coaches about a game not sent by the next morning
// (app/api/cron-fixtures). No server-only imports.
import type { Match } from "./matchStorage";

type Result = Pick<Match, "home" | "goals" | "opponentGoals">;
type Game = Result & Pick<Match, "faId" | "calledOff" | "kind" | "resultLogged" | "faSent">;

/** The score as Full-Time wants it: the home side's first, whichever we were. */
export const faScore = (m: Result): string =>
  m.home ? `${m.goals.length}-${m.opponentGoals}` : `${m.opponentGoals}-${m.goals.length}`;

/** Whether Full-Time is owed a result for this game: it's one of Full-Time's own, and was on. */
export const onFullTime = (m: Pick<Match, "faId" | "calledOff" | "kind">): boolean => !!m.faId && !m.calledOff && !m.kind;

/** Whether the score as it stands has been sent (one changed since hasn't). */
export const isFaSent = (m: Game): boolean => m.resultLogged && m.faSent === faScore(m);

const REMIND_DAYS = 3;
const daysBetween = (from: string, to: string) => (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000;

/**
 * Whether the coaches should be reminded today that Full-Time hasn't had this
 * game's result: from the day after it, for a few days only (so switching a
 * team on doesn't bring up old games), and once for each date it's had.
 */
export function faReminderDue(m: Game & Pick<Match, "date" | "faGone" | "dateTbc" | "faRemindedFor">, today: string): boolean {
  const days = daysBetween(m.date, today);
  return onFullTime(m) && !m.faGone && !m.dateTbc && !isFaSent(m) && m.faRemindedFor !== m.date && days >= 1 && days <= REMIND_DAYS;
}

/** How a league wants the text answered: most just the score, but Full-Time's text says which. */
export const TEXT_STYLES = [
  { id: "score", label: "2-1" },
  { id: "result-code", label: "RESULT 2-1 CODE" },
  { id: "score-code", label: "2-1 CODE" },
  { id: "code-score", label: "CODE 2-1" },
] as const;
export type TextStyle = (typeof TEXT_STYLES)[number]["id"];

/** How a team's league takes results, shared by its coaches: "off" is a team that doesn't send them. */
export const FA_WAYS = ["text", "website", "off"] as const;
export type FaSetup = {
  way: (typeof FA_WAYS)[number];
  style: TextStyle;
  /** the team's code, for the styles that want one */
  code: string;
  /** the number Full-Time texts from, or "" */
  number: string;
};

/** A set-up as it can be stored, or null if it isn't one. */
export function cleanFaSetup(input: unknown): FaSetup | null {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const way = FA_WAYS.find((w) => w === r.way);
  if (!way) return null;
  const number = String(r.number ?? "").trim().slice(0, 20);
  return {
    way,
    style: TEXT_STYLES.find((s) => s.id === r.style)?.id ?? "score",
    code: String(r.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12),
    number: smsLink(number, "") ? number : "",
  };
}

/**
 * How a text from Full-Time asks to be answered, from the example in it
 * ("Reply home and away scores in format: H-A e.g. 3-2"). Null unless it's
 * plain: a wrong guess sends a wrong answer, so the coach picks instead.
 */
export function readFaText(text: string): { style: TextStyle; code: string } | null {
  const t = text.replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();
  // our score first, or the away side's: not something the hub writes
  if (/\b(your|our|opponents?|opposition)('s)? (score|goals)|\bA ?- ?H\b|away and home/i.test(t)) return null;
  const CODE = /^[A-Z]{1,6}\d{1,5}$/;
  const found: { style: TextStyle; code: string }[] = [];
  for (const m of t.matchAll(/(?<![\w-])(?:H ?- ?A|\d{1,2} ?- ?\d{1,2})(?![\w-])/g)) {
    const before = t.slice(0, m.index).trim().split(" ").pop() ?? "";
    const rest = t.slice(m.index + m[0].length);
    const after = (/^ (\S+)/.exec(rest)?.[1] ?? "").replace(/[.,;:'")]+$/, "");
    const lead = before.replace(/^['"(]+/, "");
    if (/^RESULT$/i.test(lead)) {
      if (!CODE.test(after)) return null;
      found.push({ style: "result-code", code: after });
    } else if (CODE.test(after)) found.push({ style: "score-code", code: after });
    else if (CODE.test(lead)) found.push({ style: "code-score", code: lead });
    else if (/^(format:?|e\.?g\.?:?|example:?)$/i.test(lead) && (!rest.trim() || /^['")]*[.;]/.test(rest) || /^ ?\(?(e\.?g\.?|for example)/i.test(rest))) found.push({ style: "score", code: "" });
    else return null;
  }
  const [first] = found;
  if (!first || found.some((f) => f.style !== first.style || f.code !== first.code)) return null;
  // it wants a code as well, in a way the example didn't show
  if (first.style === "score" && /\b(code|result \d)/i.test(t)) return null;
  return first;
}

/** The answer to Full-Time's text, ready to send. `code` is the team's, for the styles that want one. */
export function faText(score: string, style: TextStyle, code: string): string {
  if (style === "score") return score;
  const parts = style === "result-code" ? ["RESULT", score, code] : style === "score-code" ? [score, code] : [code, score];
  return parts.map((p) => p.trim()).filter(Boolean).join(" ");
}

/** A link that opens Messages with `text` ready to send to `number`; "" without a usable number. */
export function smsLink(number: string, text: string): string {
  const to = number.replace(/[^\d+]/g, "");
  // "?&" is what both iPhones and Android phones understand
  return /^\+?\d{4,15}$/.test(to) ? `sms:${to}?&body=${encodeURIComponent(text)}` : "";
}

/** The game in words, for filling in Full-Time's match return. */
export function faDetails(
  m: Result & Pick<Match, "opponent" | "date" | "appearanceIds">,
  teamName: string,
  playerName: (id: string) => string,
): string {
  const tally = (ids: string[]) => {
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    return [...counts].map(([id, n]) => (n > 1 ? `${playerName(id)} x${n}` : playerName(id)));
  };
  const scorers = tally(m.goals.map((g) => g.scorerId).filter(Boolean));
  const unnamed = m.goals.filter((g) => !g.scorerId).length;
  if (unnamed) scorers.push(`${unnamed} not recorded`);
  const assists = tally(m.goals.map((g) => g.assistId).filter(Boolean));
  const [home, away] = m.home ? [teamName, m.opponent] : [m.opponent, teamName];
  return [
    `${home} ${faScore(m)} ${away} (${m.date.split("-").reverse().join("/")})`,
    `Goals: ${scorers.join(", ") || "none"}`,
    ...(assists.length ? [`Assists: ${assists.join(", ")}`] : []),
    `Played: ${m.appearanceIds.map(playerName).join(", ") || "not recorded"}`,
  ].join("\n");
}
