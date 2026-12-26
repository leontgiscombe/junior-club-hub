// The app's own clock for the reminders to send results to FA Full-Time, which
// are wanted the same day, a few hours after kick-off (lib/faResult.ts): the
// host's daily job (render.yaml) is the morning after. Every 15 minutes it
// asks this server to look, just as the daily job does; the daily job still
// picks up anything missed while the server was down. Started by
// instrumentation.ts. Server only.
import { remindingHours } from "./faResult";
import { ukNow } from "./fixtureFormat";

const EVERY = 15 * 60_000;
const FIRST = 60_000;

async function look(): Promise<void> {
  if (!remindingHours(ukNow())) return;
  try {
    // plain http, straight to this server: Next.js sets PORT to the one it's on
    const res = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/cron-fixtures?only=results`, {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10 * 60_000),
    });
    if (!res.ok) console.error("Full-Time reminders: the check answered", res.status);
  } catch (e) {
    console.error("Full-Time reminders: the check failed:", e);
  }
}

export function startResultsTimer(): void {
  if (process.env.NODE_ENV !== "production" || !process.env.CRON_SECRET) return;
  // one look at a time, however long it takes; never what keeps the server open
  const next = (wait: number) => void setTimeout(() => look().finally(() => next(EVERY)), wait).unref();
  next(FIRST);
}
