"use client";

// A team's sync with FA Full-Time (faSyncRun.ts): how the last one went, and
// "Sync now". It runs by itself when a team's match log (or Coach Admin →
// Fixtures) is opened — at most once an hour per team on each device, or
// straight away with a new code. Elsewhere in the app, FaAutoSync does it.
import { useCallback, useEffect, useRef, useState } from "react";
import { syncNote, type SyncResult } from "@/lib/faFullTime";
import Link from "next/link";
import { useClub, useTeams } from "./ClubProvider";
import { lastSync, syncTeam } from "./faSyncRun";

const AUTO_EVERY_MS = 60 * 60 * 1000;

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
    const { result: next, matches } = await syncTeam<M>(team, code, [club.faClubName, club.name, club.fullName], adminKey);
    if (matches) onMatches(matches);
    if (next.added || next.updated) onSynced?.({ added: next.added ?? 0, updated: next.updated ?? 0 });
    setResult(next);
    setSyncing(false);
    running.current = false;
  }, [code, adminKey, team, onMatches, onSynced, club.faClubName, club.name, club.fullName]);

  // On opening a team's log: show the last sync, and run one if it's been a while.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!code) return;
    const last = lastSync(team, code);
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
