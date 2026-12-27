// Bringing a team's fixtures in from FA Full-Time. The team's official
// Full-Time snippet is loaded in a hidden frame in the coach's own browser
// (Full-Time blocks servers), the games are read out of it and sent to the
// match log to add or update. Used by FaSync (a team's own page) and
// FaAutoSync (in the background, on any page). Browser only.
import { CLUB } from "@/club.config";
import { parseSnippet, type SyncResult } from "@/lib/faFullTime";
import { ukToday } from "@/lib/fixtureFormat";

const storageKey = (team: string) => `${CLUB.storagePrefix}:fa-sync:${team}`;

function readResult(team: string): SyncResult | null {
  try {
    return JSON.parse(window.localStorage.getItem(storageKey(team)) ?? "null");
  } catch {
    return null;
  }
}

function saveResult(team: string, result: SyncResult) {
  try {
    window.localStorage.setItem(storageKey(team), JSON.stringify(result));
  } catch {
    // storage blocked — it just syncs again next time
  }
}

/** Load a snippet in a throwaway frame and read the fixtures it writes. */
function loadSnippet(
  code: string,
  clubNames: readonly string[]
): Promise<ReturnType<typeof parseSnippet>> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:absolute;left:-9999px;width:400px;height:400px;border:0";
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<div id="lrep${code}">Data loading....</div>
<script>var lrcode = '${code}';</script>
<script src="https://fulltime.thefa.com/client/api/cs1.js"></script>
</body></html>`;
    const started = Date.now();
    const done = (fn: () => void) => {
      window.clearInterval(timer);
      frame.remove();
      fn();
    };
    const timer = window.setInterval(() => {
      const box = frame.contentDocument?.getElementById(`lrep${code}`);
      if (box && !box.textContent?.includes("Data loading")) {
        const parsed = parseSnippet(box, clubNames);
        done(() => resolve(parsed));
      } else if (Date.now() - started > 20000) {
        done(() => reject(new Error("Full-Time didn't answer")));
      }
    }, 500);
    document.body.appendChild(frame);
  });
}

/** How this device's last sync of the team went, if it was with this code (another's says nothing about this one). */
export function lastSync(team: string, code: string): SyncResult | null {
  const saved = readResult(team);
  return saved?.code && saved.code !== code ? null : saved;
}

type Synced = { result: SyncResult; matches?: unknown[] };
const running = new Map<string, Promise<Synced>>();

async function run(team: string, code: string, clubNames: readonly string[], key: string): Promise<Synced> {
  try {
    const { fixtures, undated, otherTeam } = await loadSnippet(code, clubNames);
    const res = await fetch(`/api/stats/matches?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "fa-sync", team, fixtures }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "The match log didn't save them");
    return {
      matches: data.matches ?? [],
      result: {
        at: Date.now(),
        code,
        games: fixtures.length,
        added: data.added,
        updated: data.updated,
        undated,
        gone: data.gone ?? 0,
        upcoming: fixtures.filter((f) => f.date >= ukToday()).length,
        otherTeam,
      },
    };
  } catch (err) {
    return { result: { at: Date.now(), error: err instanceof Error ? err.message : "Sync failed" } };
  }
}

/** Sync a team; asked again while it's going, it's the same sync. `matches` is every game, if it worked. */
export function syncTeam<M>(team: string, code: string, clubNames: readonly string[], key: string): Promise<{ result: SyncResult; matches?: M[] }> {
  const id = `${team}:${code}`;
  let now = running.get(id);
  if (!now) {
    now = run(team, code, clubNames, key).then((done) => {
      saveResult(team, done.result);
      running.delete(id);
      return done;
    });
    running.set(id, now);
  }
  return now as Promise<{ result: SyncResult; matches?: M[] }>;
}
