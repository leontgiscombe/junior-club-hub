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
// It also reminds a team's coaches, once, the day after a game from FA
// Full-Time whose result hasn't been marked as sent there (lib/faResult.ts).
import { NextRequest, NextResponse } from "next/server";
import { listMatches, markAutoReminded, markFaReminded } from "@/lib/matchStorage";
import { deadlinePassed } from "@/lib/fixtures";
import { tellFamilies } from "@/lib/fixtureAlerts";
import { ukToday } from "@/lib/fixtureFormat";
import { faReminderDue } from "@/lib/faResult";
import { listFaSetups } from "@/lib/faSetup";
import { notifyFaResults } from "@/lib/notify";
import { getTeams } from "@/lib/settings";
import { DEFAULT_TENANT, requireTenant, rootDomain, tenantUrl } from "@/lib/tenant";
import { allTenantIds } from "@/lib/tenants";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || auth !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // ---- one club, at its own address ----
  if (req.nextUrl.searchParams.get("club") === "1") {
    const tenant = await requireTenant();
    const today = ukToday();
    let games = 0;
    let told = 0;
    const matches = await listMatches();
    for (const m of matches) {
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
    let results = 0;
    const setups = await listFaSetups();
    for (const t of await getTeams()) {
      if (!t.faSnippet || t.faRemindersOff || setups[t.slug]?.way === "off") continue;
      const due = matches.filter((m) => m.team === t.slug && faReminderDue(m, today)).sort((a, b) => b.date.localeCompare(a.date));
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
    return NextResponse.json({ tenant, games, told, results });
  }

  // ---- every club, each at its own address ----
  // This server, asked directly. Behind the host's https, req.url reads
  // https://localhost:<port>, but the server itself only speaks http there.
  const self = `http://127.0.0.1:${req.nextUrl.port || process.env.PORT || 3000}`;
  const results: Record<string, unknown> = {};
  for (const tenant of await allTenantIds()) {
    const url = tenant === DEFAULT_TENANT || !rootDomain() ? `${self}/api/cron-fixtures?club=1` : tenantUrl(tenant, "/api/cron-fixtures?club=1");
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
