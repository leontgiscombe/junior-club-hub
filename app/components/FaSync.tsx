"use client";

// Keeps a team's fixtures in step with FA Full-Time. The team's official
// Full-Time snippet is loaded in a hidden frame in the coach's own browser
// (Full-Time blocks servers), the games are read out of it and sent to the
// match log to add or update. It runs by itself when a team's match log (or
// Coach Admin → Fixtures) is opened — at most once an hour per team on each
// device, or straight away with a new code — and on "Sync now".
import { useCallback, useEffect, useRef, useState } from "react";
import { parseSnippet, syncNote, type SyncResult } from "@/lib/faFullTime";
import Link from "next/link";
import { ukToday } from "@/lib/fixtureFormat";
import { useClub, useTeams } from "./ClubProvider";
import { CLUB } from "@/club.config";

const AUTO_EVERY_MS = 60 * 60 * 1000;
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

function ago(at: number) {
  const mins = Math.round((Date.now() - at) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export default function FaSync<M>({
  team,
  adminKey,
  onMatches,
  onSynced,
  label,
}: {
  team: string;
  adminKey: string;
  onMatches: (matches: M[]) => void;
  /** after a sync that changed something: how many games were added or updated */
  onSynced?: (changes: { added: number; updated: number }) => void;
  /** the card's heading, e.g. the team's name where several teams sync at once */
  label?: string;
}) {
  const club = useClub();
  const code = useTeams().findTeam(team)?.faSnippet;
  const [result, setResult] = useState<SyncResult | null>(null);
  const [syncing, setSyncing] = useState(false);
  const running = useRef(false);

  const sync = useCallback(async () => {
    if (!code || running.current) return;
    running.current = true;
    setSyncing(true);
    let next: SyncResult;
    try {
      const { fixtures, undated, otherTeam } = await loadSnippet(code, [
        club.faClubName,
        club.name,
        club.fullName,
      ]);
      const res = await fetch(`/api/stats/matches?key=${encodeURIComponent(adminKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "fa-sync", team, fixtures }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "The match log didn't save them");
      onMatches(data.matches ?? []);
      if (data.added || data.updated) onSynced?.({ added: data.added ?? 0, updated: data.updated ?? 0 });
      next = {
        at: Date.now(),
        code,
        games: fixtures.length,
        added: data.added,
        updated: data.updated,
        undated,
        gone: data.gone ?? 0,
        upcoming: fixtures.filter((f) => f.date >= ukToday()).length,
        otherTeam,
      };
    } catch (err) {
      next = { at: Date.now(), error: err instanceof Error ? err.message : "Sync failed" };
    }
    saveResult(team, next);
    setResult(next);
    setSyncing(false);
    running.current = false;
  }, [code, adminKey, team, onMatches, onSynced, club.faClubName, club.name, club.fullName]);

  // On opening a team's log: show the last sync, and run one if it's been a while.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!code) return;
    const saved = readResult(team);
    // a result from another code says nothing about this one
    const last = saved?.code && saved.code !== code ? null : saved;
    setResult(last);
    if (!last || last.error || last.games === 0 || Date.now() - last.at > AUTO_EVERY_MS) sync();
  }, [team, code, sync]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!code) return null;
  const note = result && !syncing ? syncNote(result) : null;

  return (
    <div className="mb-4 rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-sm dark:bg-[#1c1c1e] dark:border-white/10">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs text-gray-600 dark:text-gray-300">
          <span className="font-semibold text-gray-800 dark:text-gray-100">🔄 {label ?? "Fixtures from FA Full-Time"}</span>
          <br />
          {syncing
            ? "Checking Full-Time…"
            : !result
              ? "Not synced yet."
              : result.error
                ? <span className="font-semibold text-red-600 dark:text-red-400">{`Couldn't sync ${ago(result.at)} — ${result.error}.`}</span>
                : result.games === 0
                  ? `Checked ${ago(result.at)} · no games`
                : `Synced ${ago(result.at)} · ${result.games} game${result.games === 1 ? "" : "s"}` +
                  (result.added || result.updated
                    ? ` (${result.added} added, ${result.updated} updated)`
                    : note ? "" : ", all up to date") +
                  (result.undated ? ` · ${result.undated} with dates to be confirmed` : "") +
                  (result.gone ? ` · ${result.gone} no longer on Full-Time` : "")}
        </p>
        <button
          onClick={sync}
          disabled={syncing}
          className="shrink-0 cursor-pointer rounded-xl border border-gray-200 px-3 py-2 text-xs font-bold text-gray-700 hover:border-green-400 hover:text-green-700 disabled:opacity-40 dark:text-gray-200 dark:border-white/15"
        >
          Sync Now
        </button>
      </div>
      {note && (
        <p role={note.problem ? "alert" : undefined} className={`mt-2 text-xs ${note.problem ? "font-semibold text-amber-700 dark:text-amber-300" : "text-gray-500 dark:text-gray-400"}`}>
          {note.text}{" "}
          <Link href="/admin/settings#teams" className="underline">
            Open Settings → Teams
          </Link>
        </p>
      )}
    </div>
  );
}
