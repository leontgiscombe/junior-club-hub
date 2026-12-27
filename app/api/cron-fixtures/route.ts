// GET /api/cron-fixtures — the daily job's automatic fixture reminders
// (scripts/run-reminders.mjs, every morning, with CRON_SECRET).
//
// Fixtures work out their club from the address they're asked at, so this
// goes round the clubs by asking each one at its own address (?club=1); the
// default club at this one. A club's run sends each sent game's automatic
// reminder once it's due — the set number of days before its reply-by time,
// or before the game without one — to the families still to answer for an
// invited child and the coaches still to say if they can be there, once.
//
// It also reminds a team's coaches, once, about a game from FA Full-Time whose
// result hasn't been marked as sent there three hours after kick-off
// (lib/faResult.ts). For that to be the same day, the app asks for just this
// part (?only=results) every 15 minutes (lib/resultsTimer.ts).
//
// And it asks a team's coaches, once, to check Full-Time for new games when
// nobody's device has for five days (lib/faSynced.ts).
import { NextRequest, NextResponse } from "next/server";
import { listMatches, markAutoReminded, markFaReminded } from "@/lib/matchStorage";
import { deadlinePassed } from "@/lib/fixtures";
import { tellFamilies } from "@/lib/fixtureAlerts";
import { ukNow, ukToday } from "@/lib/fixtureFormat";
import { syncOverdue } from "@/lib/faFullTime";
import { listFaSynced, markFaAsked, markFaSynced } from "@/lib/faSynced";
import { faReminderDue, remindingHours } from "@/lib/faResult";
import { listFaSetups } from "@/lib/faSetup";
import { getKv } from "@/lib/kv";
import { notifyFaResults, notifyFaSync } from "@/lib/notify";
import { getTeams } from "@/lib/settings";
import { DEFAULT_TENANT, requireTenant, rootDomain, tenantUrl } from "@/lib/tenant";
import { allTenantIds } from "@/lib/tenants";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const LOCK = "fa_reminding";
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Remind each team's coaches about results Full-Time hasn't had. How many
 * games. One run at a time, so two at once (the daily job, or an old and a new
 * server during an update) don't both send.
 */
async function remindResults(tenant: string): Promise<number> {
  const now = ukNow();
  if (!remindingHours(now)) return 0;
  const [teams, setups, kv] = await Promise.all([getTeams(), listFaSetups(), getKv()]);
  const asked = teams.filter((t) => t.faSnippet && !t.faRemindersOff && setups[t.slug]?.way !== "off");
  if (!asked.length || !kv) return 0;
  if (!(await kv.set(LOCK, "1", { nx: true, ex: 120 }))) return 0;
  try {
    // read inside the lock, so the last run's reminders are already marked
    const matches = await listMatches();
    let results = 0;
    for (const t of asked) {
      const due = matches.filter((m) => m.team === t.slug && faReminderDue(m, now)).sort((a, b) => b.date.localeCompare(a.date));
      if (!due.length) continue;
      const coaches = await notifyFaResults(tenant, {
        team: t.slug,
        teamName: t.name,
        games: due.map((m) => ({ id: m.id, opponent: m.opponent, logged: m.resultLogged })),
      });
      if (!coaches) continue;
      for (const m of due) await markFaReminded(m.id, m.date);
      results += due.length;
    }
    return results;
  } finally {
    await kv.del(LOCK);
  }
}

/** Ask the coaches of each team not synced with Full-Time lately to do it. How many teams. */
async function askToSync(tenant: string): Promise<number> {
  const [teams, synced] = await Promise.all([getTeams(), listFaSynced()]);
  let asked = 0;
  for (const t of teams) {
    if (!t.faSnippet) continue;
    const last = synced[t.slug];
    // not known (a team just given its code, or from before this was kept): counted from today
    if (!last) await markFaSynced(t.slug);
    else if (syncOverdue(last, new Date()) && (await notifyFaSync(tenant, { team: t.slug, teamName: t.name }))) {
      await markFaAsked(t.slug, last.at);
      asked++;
    }
  }
  return asked;
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || auth !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const resultsOnly = req.nextUrl.searchParams.get("only") === "results";
  // ---- one club, at its own address ----
  if (req.nextUrl.searchParams.get("club") === "1") {
    const tenant = await requireTenant();
    if (resultsOnly) return NextResponse.json({ tenant, results: await remindResults(tenant) });
    const today = ukToday();
    let games = 0;
    let told = 0;
    for (const m of await listMatches()) {
      if (!m.sentAt || !m.autoRemind || m.autoRemindedAt || m.calledOff || m.resultLogged || m.date < today) continue;
      // not the morning after it was sent before anyone's had a chance: sent today waits
      if (m.sentAt.slice(0, 10) >= today) continue;
      if (deadlinePassed(m)) continue;
      const due = addDays(m.deadline ? m.deadline.slice(0, 10) : m.date, -m.autoRemind);
      if (today < due) continue;
      told += await tellFamilies(tenant, m, "reminder");
      await markAutoReminded(m.id);
      games++;
    }
    return NextResponse.json({ tenant, games, told, results: await remindResults(tenant), syncs: await askToSync(tenant) });
  }

  // ---- every club, each at its own address ----
  // This server, asked directly. Behind the host's https, req.url reads
  // https://localhost:<port>, but the server itself only speaks http there.
  const self = `http://127.0.0.1:${req.nextUrl.port || process.env.PORT || 3000}`;
  const results: Record<string, unknown> = {};
  for (const tenant of await allTenantIds()) {
    const path = `/api/cron-fixtures?club=1${resultsOnly ? "&only=results" : ""}`;
    const url = tenant === DEFAULT_TENANT || !rootDomain() ? `${self}${path}` : tenantUrl(tenant, path);
    try {
      const res = await fetch(url, { headers: { authorization: auth }, cache: "no-store", signal: AbortSignal.timeout(60_000) });
      // a paused club (423) or one without the hub's data is fine to skip
      results[tenant] = res.ok ? await res.json() : res.status;
    } catch (e) {
      results[tenant] = `failed: ${e instanceof Error ? e.message : "unknown"}`;
    }
  }
  return NextResponse.json({ results });
}
