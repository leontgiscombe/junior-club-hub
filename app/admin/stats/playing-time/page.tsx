// Stats → Playing Time, for coaches only: each child's share of the minutes
// they could have played this season, from the games timed on the Minutes tab
// of a coach's game page (lib/playingTime.ts). Only the games a child was
// picked for count against them, so a child who was away isn't marked down.
import Link from "next/link";
import { redirect } from "next/navigation";
import { TopBar } from "../../../components/SettingsUI";
import { fixturesViewer } from "../../../fixtures/viewer";
import { listMatches } from "@/lib/matchStorage";
import { listPlayers } from "@/lib/statsStorage";
import { listPlayTimes } from "@/lib/playingTimeStorage";
import { gameMs, mins, seasonRows, type PlayTime } from "@/lib/playingTime";
import { dayWords, gameTitle } from "@/lib/fixtureFormat";
import { getClub } from "@/lib/settings";

export async function generateMetadata() {
  const CLUB = await getClub();
  return { title: `Playing Time – ${CLUB.name}`, description: `How much each child has played, for ${CLUB.fullName}'s coaches.` };
}

// the moment the page is drawn: a game still being timed counts up to now
const drawnAt = () => Date.now();

const card = "rounded-3xl bg-white shadow-sm dark:bg-[#1c1c1e]";
const heading = "px-1 text-[13px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400";
const sub = "text-gray-500 dark:text-gray-400";

type Range = "season" | "last4" | "league";
const RANGES: { id: Range; label: string }[] = [
  { id: "season", label: "Season" },
  { id: "last4", label: "Last 4 games" },
  { id: "league", label: "League only" },
];

export default async function PlayingTimePage({ searchParams }: { searchParams: Promise<{ team?: string; range?: string }> }) {
  const q = await searchParams;
  const v = await fixturesViewer("/admin/stats/playing-time");
  if (!v.coach) redirect("/");
  const teams = v.teams.filter((t) => v.visible.includes(t.slug));
  if (!teams.length) redirect("/admin");
  const team = teams.find((t) => t.slug === q.team) ?? teams.find((t) => v.mine.includes(t.slug)) ?? teams[0];
  const range: Range = q.range === "last4" || q.range === "league" ? q.range : "season";

  const [matches, times, players] = await Promise.all([listMatches().catch(() => []), listPlayTimes().catch(() => ({}) as Record<string, PlayTime>), listPlayers().catch(() => [])]);
  const now = drawnAt();
  let timed = matches
    .filter((m) => m.team === team.slug && !m.calledOff && times[m.id] && times[m.id].players.length && gameMs(times[m.id], now) > 0)
    .filter((m) => range !== "league" || (!m.friendly && !m.kind))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  if (range === "last4") timed = timed.slice(0, 4);

  const names = new Map(players.map((p) => [p.id, p.name]));
  const inSquad = new Set(players.filter((p) => p.team === team.slug).map((p) => p.id));
  const rows = seasonRows(timed.map((m) => times[m.id]), now).sort((a, b) => b.pct - a.pct || b.ms - a.ms);
  const under = rows.filter((r) => r.pct < 50).length;
  // the two still in the squad furthest behind, to start next time
  const behind = rows.filter((r) => inSquad.has(r.id) && r.pct < 100).sort((a, b) => a.pct - b.pct).slice(0, 2);
  const href = (t: string, r: Range) => `/admin/stats/playing-time?team=${encodeURIComponent(t)}${r === "season" ? "" : `&range=${r}`}`;
  const pill = (on: boolean) =>
    `press shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold ${on ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900" : "bg-white text-gray-700 shadow-sm dark:bg-[#1c1c1e] dark:text-gray-200"}`;

  return (
    <main className="themed min-h-screen bg-[#f2f2f7] pb-28 text-gray-900 dark:bg-black dark:text-gray-50">
      <TopBar title="Playing Time" href="/admin" />
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-4">
        <p className={`flex items-center gap-1.5 px-1 text-sm ${sub}`}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          Only coaches can see playing time.
        </p>

        {teams.length > 1 && (
          <nav aria-label="Team" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {teams.map((t) => (
              <Link key={t.slug} href={href(t.slug, range)} replace aria-current={t.slug === team.slug ? "page" : undefined} className={pill(t.slug === team.slug)}>
                {t.name}
              </Link>
            ))}
          </nav>
        )}
        <nav aria-label="Games counted" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {RANGES.map((r) => (
            <Link key={r.id} href={href(team.slug, r.id)} replace aria-current={r.id === range ? "page" : undefined} className={pill(r.id === range)}>
              {r.label}
            </Link>
          ))}
        </nav>

        {timed.length === 0 ? (
          <div className={`${card} px-6 py-10 text-center`}>
            <p className="font-bold">No timed games yet</p>
            <p className={`mt-1 text-sm ${sub}`}>
              Open a game in Fixtures and use its Minutes tab: the clock and the subs work out everyone&apos;s minutes, and they add up here.
            </p>
            <Link href="/admin/fixtures" className="press mt-4 inline-flex min-h-11 items-center rounded-xl bg-green-700 px-4 font-semibold text-white">
              Go to Fixtures
            </Link>
          </div>
        ) : (
          <>
            <section className={`${card} grid grid-cols-3 gap-2 px-4 py-4`}>
              <div className="flex flex-col">
                <b className="text-2xl">{timed.length}</b>
                <span className={`text-xs ${sub}`}>game{timed.length === 1 ? "" : "s"} timed</span>
              </div>
              <div className="flex flex-col">
                <b className="text-2xl">{rows.length}</b>
                <span className={`text-xs ${sub}`}>players</span>
              </div>
              <div className="flex flex-col">
                <b className={`text-2xl ${under ? "text-amber-700 dark:text-amber-400" : ""}`}>{under}</b>
                <span className={`text-xs ${sub}`}>under half</span>
              </div>
            </section>

            <h2 className={heading}>Share of the minutes they could have played</h2>
            <section className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
              {rows.map((r) => {
                const low = r.pct < 50;
                return (
                  <div key={r.id} className="flex flex-col gap-1.5 px-4 py-3">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate font-semibold">{names.get(r.id) ?? "A player who's left"}</span>
                      <span className={`text-[13px] ${sub}`}>
                        {mins(r.ms)}′ of {mins(r.possibleMs)}′ · {r.games} game{r.games === 1 ? "" : "s"}
                      </span>
                      <span className={`w-11 text-right font-bold tabular-nums ${low ? "text-amber-700 dark:text-amber-400" : ""}`}>{r.pct}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded bg-gray-100 dark:bg-white/10">
                      <div className={`h-full rounded ${low ? "bg-amber-500" : "bg-green-600"}`} style={{ width: `${Math.min(r.pct, 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </section>
            <p className={`px-1 text-sm ${sub}`}>
              Only the games each child was picked for count, so a child who was away isn&apos;t marked down. Under half is shown in amber.
            </p>

            {behind.length > 0 && (
              <>
                <h2 className={heading}>Next game</h2>
                <section className={`${card} px-4 py-3.5 text-[15px]`}>
                  Think about starting {behind.map((r, i) => (
                    <span key={r.id}>
                      {i > 0 ? " and " : ""}
                      <b>{names.get(r.id) ?? "a player who's left"}</b>
                    </span>
                  ))}
                  : they&apos;ve had the least of the game
                  {range === "season" ? " this season." : "."}
                </section>
              </>
            )}

            <h2 className={heading}>Games timed</h2>
            <section className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
              {timed.map((m) => {
                const pt = times[m.id];
                return (
                  <Link key={m.id} href={`/admin/fixtures/${m.id}?tab=minutes`} className="press flex min-h-14 items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{gameTitle(m)}</span>
                      <span className={`block text-[13px] ${sub}`}>
                        {dayWords(m.date, { weekday: "short", day: "numeric", month: "short" })} · {mins(gameMs(pt, now))} mins
                        {pt.manual ? " · typed in" : !pt.ended ? " · still going" : ""}
                      </span>
                    </span>
                    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
                      <path d="M9 5l7 7-7 7" />
                    </svg>
                  </Link>
                );
              })}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
