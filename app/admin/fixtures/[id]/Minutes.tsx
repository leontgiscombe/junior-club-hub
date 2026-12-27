"use client";

// The Minutes tab on a coach's game page: a match clock and the subs, so each
// child's time on the pitch adds up by itself (lib/playingTime.ts). Only
// coaches see it.
//
// Every change is saved on this phone first and then sent, so a pitch with no
// signal loses nothing: it goes when the signal comes back. Other coaches'
// phones pick up the changes every few seconds; if two phones change it at
// once, the newest change wins.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ShareBar from "../../../components/ShareBar";
import { ask, askText, toast } from "@/lib/dialog";
import { haptic } from "@/lib/haptics";
import {
  addPlayer,
  clockText,
  endGame,
  endHalf,
  gameMs,
  halfMs,
  mins,
  newPlayTime,
  pauseClock,
  playerMs,
  removePlayer,
  reopenGame,
  setLength,
  startClock,
  substitute,
  typedIn,
  MINUTE,
  type PlayTime,
} from "@/lib/playingTime";

type Answer = "yes" | "no" | null;
export type MinutesSquad = { id: string; name: string; answer: Answer }[];

const card = "rounded-3xl bg-white shadow-sm dark:bg-[#1c1c1e]";
const heading = "px-1 text-[13px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400";
const sub = "text-gray-500 dark:text-gray-400";
const bigButton = "press flex min-h-12 flex-1 items-center justify-center rounded-2xl px-3 text-base font-bold disabled:opacity-40";
// the time of a tap, or of each change
const at = () => Date.now();
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

type Stored = { pt: PlayTime | null; pending: boolean };
const storeKey = (matchId: string) => `hub-playtime:${location.host}:${matchId}`;
function readStore(matchId: string): Stored | null {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(matchId)) ?? "null") as Stored | null;
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}
function writeStore(matchId: string, v: Stored) {
  try {
    localStorage.setItem(storeKey(matchId), JSON.stringify(v));
  } catch {
    /* private browsing: it still sends */
  }
}

export default function Minutes({
  matchId,
  team,
  squad,
  invited,
  starters,
  initial,
  me,
  lengthMin,
  lengthWhy,
}: {
  matchId: string;
  team: string;
  /** the team's squad, with each family's answer; those asked to play first */
  squad: MinutesSquad;
  /** the players asked to play this game */
  invited: string[];
  /** the line-up's players, with their positions */
  starters: { id: string; pos: string }[];
  initial: PlayTime | null;
  /** this coach's name */
  me: string;
  /** how long a game is for this team, in minutes, to start from */
  lengthMin: number;
  /** where that comes from ("The FA's for Under 10s") */
  lengthWhy: string;
}) {
  const [pt, setPt] = useState<PlayTime | null>(initial);
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [picked, setPicked] = useState<string>("");
  const [editing, setEditing] = useState<{ game: string; rows: { id: string; minutes: string }[] } | null>(null);
  const latest = useRef<PlayTime | null>(initial);
  const sending = useRef(false);
  const pendingRef = useRef(false);

  const names = useMemo(() => new Map(squad.map((p) => [p.id, p.name])), [squad]);
  const nameOf = (id: string) => names.get(id) ?? "A player who's left";

  const keep = useCallback(
    (next: PlayTime | null, isPending: boolean) => {
      latest.current = next;
      pendingRef.current = isPending;
      setPt(next);
      setPending(isPending);
      writeStore(matchId, { pt: next, pending: isPending });
    },
    [matchId],
  );

  // send the newest copy; once it's in, anything changed meanwhile goes too
  const push = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (pendingRef.current && latest.current) {
        const sent = latest.current;
        const res = await fetch("/api/playing-time", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ matchId, playTime: sent }),
        });
        const data = (await res.json().catch(() => ({}))) as { playTime?: PlayTime; kept?: boolean; error?: string };
        if (!res.ok) {
          // a refusal (not a lost signal) won't fix itself by trying again
          if (res.status < 500) {
            toast(data.error ?? "That didn't save", "error");
            keep(latest.current, false);
          }
          break;
        }
        if (latest.current !== sent) continue; // changed while it went: send that too
        if (data.kept === false && data.playTime) {
          toast(`${data.playTime.by || "Another coach"} changed the minutes on their phone: showing theirs`);
          keep(data.playTime, false);
        } else keep(sent, false);
      }
    } catch {
      /* no signal: it's kept on this phone, and goes when it can */
    } finally {
      sending.current = false;
    }
  }, [matchId, keep]);

  const apply = useCallback(
    (next: PlayTime | null) => {
      if (!next) return;
      haptic();
      keep(next, true);
      void push();
    },
    [keep, push],
  );

  // what this phone kept: newer than the server's, or not sent yet
  useEffect(() => {
    const local = readStore(matchId);
    if (local?.pt && (local.pending || !initial || local.pt.updatedAt > initial.updatedAt)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- what this phone kept is only known in the browser
      keep(local.pt, local.pending);
      if (local.pending) void push();
    } else writeStore(matchId, { pt: initial, pending: false });
  }, [matchId, initial, keep, push]);

  // the clock on screen, while it runs
  useEffect(() => {
    if (pt?.runningSince == null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pt?.runningSince]);

  // other coaches' changes, and anything still to send
  useEffect(() => {
    const check = async () => {
      setNow(Date.now());
      if (document.hidden) return;
      if (pendingRef.current) return void push();
      try {
        const res = await fetch(`/api/playing-time?matchId=${encodeURIComponent(matchId)}`, { cache: "no-store" });
        if (!res.ok) return;
        const { playTime } = (await res.json()) as { playTime: PlayTime | null };
        if (pendingRef.current) return;
        const mine = latest.current;
        if (playTime && (!mine || playTime.updatedAt > mine.updatedAt)) keep(playTime, false);
        // started again on another phone
        else if (!playTime && mine) keep(null, false);
      } catch {
        /* no signal */
      }
    };
    const t = setInterval(check, 10_000);
    const wake = () => void check();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [matchId, keep, push]);

  const startAgain = async () => {
    if (!(await ask("Start this game's minutes again?\n\nEveryone's minutes for this game are cleared.", { ok: "Start Again", danger: true }))) return;
    try {
      const res = await fetch(`/api/playing-time?matchId=${encodeURIComponent(matchId)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      keep(null, false);
      setEditing(null);
      setPicked("");
    } catch {
      toast("No connection — try again", "error");
    }
  };

  const openEditor = (from: PlayTime | null, players: string[]) => {
    const total = from ? mins(gameMs(from, at())) : 0;
    setEditing({
      game: String(total || from?.lengthMin || lengthMin),
      rows: players.map((id) => {
        const p = from?.players.find((x) => x.id === id);
        return { id, minutes: from && p ? String(mins(playerMs(from, p, at()))) : "" };
      }),
    });
  };

  const status = pending ? (
    <span className="text-amber-700 dark:text-amber-300">Saved on this phone · sends when there&apos;s signal</span>
  ) : (
    <span>Saved</span>
  );
  const seasonLink = (
    <Link href={`/admin/stats/playing-time?team=${encodeURIComponent(team)}`} className="press font-semibold text-green-700 dark:text-green-400">
      Season playing time
    </Link>
  );

  // ---- typing minutes in ----
  if (editing) {
    const notIn = squad.filter((p) => !editing.rows.some((r) => r.id === p.id));
    const save = () => {
      const game = Number(editing.game);
      if (!Number.isFinite(game) || game <= 0) return toast("How long was the game?", "error");
      apply(typedIn(matchId, game, editing.rows.map((r) => ({ id: r.id, minutes: Number(r.minutes) || 0 })), at(), me, pt));
      setEditing(null);
    };
    return (
      <section className="flex flex-col gap-3">
        <div className={`${card} flex flex-col gap-3 p-4`}>
          <label className="flex items-center justify-between gap-3">
            <span className="font-semibold">Length of the game</span>
            <span className="flex items-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={180}
                value={editing.game}
                onChange={(e) => setEditing({ ...editing, game: e.target.value })}
                className="w-20 rounded-xl bg-gray-100 px-3 py-2 text-right text-base font-bold dark:bg-white/10"
              />
              <span className={sub}>mins</span>
            </span>
          </label>
        </div>
        <h2 className={heading}>Minutes each played</h2>
        <div className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
          {editing.rows.map((r, i) => (
            <div key={r.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(r.id)}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={180}
                aria-label={`${nameOf(r.id)}'s minutes`}
                placeholder="0"
                value={r.minutes}
                onChange={(e) => setEditing({ ...editing, rows: editing.rows.map((x, j) => (j === i ? { ...x, minutes: e.target.value } : x)) })}
                className="w-20 rounded-xl bg-gray-100 px-3 py-2 text-right text-base font-bold dark:bg-white/10"
              />
              <button
                type="button"
                aria-label={`${nameOf(r.id)} wasn't there`}
                onClick={() => setEditing({ ...editing, rows: editing.rows.filter((_, j) => j !== i) })}
                className="press grid h-11 w-11 place-items-center rounded-full text-gray-400"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          ))}
          {editing.rows.length === 0 && <p className={`px-4 py-6 text-center text-sm ${sub}`}>Nobody yet — add who played below.</p>}
        </div>
        {notIn.length > 0 && (
          <AddSomeone options={notIn} label="Add a player" onAdd={(id) => setEditing({ ...editing, rows: [...editing.rows, { id, minutes: "" }] })} />
        )}
        <p className={`px-1 text-sm ${sub}`}>Everyone listed counts as picked for the game, so a child left at 0 shows as not getting on.</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(null)} className={`${bigButton} bg-gray-200 text-gray-900 dark:bg-white/10 dark:text-gray-50`}>
            Cancel
          </button>
          <button type="button" onClick={save} className={`${bigButton} bg-green-700 text-white`}>
            Save Minutes
          </button>
        </div>
      </section>
    );
  }

  // ---- before kick-off: who's playing, and who starts ----
  if (!pt) return <Setup matchId={matchId} squad={squad.filter((p) => invited.includes(p.id))} starters={starters} me={me} lengthMin={lengthMin} lengthWhy={lengthWhy} onStart={apply} onType={(ids) => openEditor(null, ids)} />;

  const game = gameMs(pt, now);
  // in position order, keeper first, so a sub takes the place of who they replaced
  const rank = (pos: string) => { const i = ["GK", "DEF", "DM", "MID", "AM", "FWD"].indexOf(pos); return i < 0 ? 9 : i; };
  const pitch = pt.players.filter((p) => p.on).sort((a, b) => rank(a.pos) - rank(b.pos));
  const bench = pt.players.filter((p) => !p.on).sort((a, b) => playerMs(pt, a, now) - playerMs(pt, b, now));
  const notPicked = squad.filter((p) => !pt.players.some((x) => x.id === p.id));
  const sel = pt.players.find((p) => p.id === picked) ?? null;
  const running = pt.runningSince != null;
  // of the game so far; no bar until there's been a minute of it
  const share = (p: PlayTime["players"][number]) => (game >= MINUTE ? Math.round((playerMs(pt, p, now) / game) * 100) : null);

  // ---- full time ----
  if (pt.ended) {
    const rows = [...pt.players].sort((a, b) => playerMs(pt, b, now) - playerMs(pt, a, now));
    return (
      <section className="flex flex-col gap-3">
        <div className={`${card} flex flex-col gap-1 p-4`}>
          <p className={heading.replace("px-1 ", "")}>{pt.manual ? "Minutes typed in" : "Full time"}</p>
          <p className="text-3xl font-extrabold tabular-nums">{mins(game)} mins played</p>
          <p className={`text-sm ${sub}`}>{status}</p>
        </div>
        <h2 className={heading}>Each player&apos;s minutes</h2>
        <div className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
          {rows.map((p) => {
            const m = mins(playerMs(pt, p, now));
            const pct = game ? Math.round((playerMs(pt, p, now) / game) * 100) : 0;
            return (
              <div key={p.id} className="px-4 py-3">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(p.id)}</span>
                  <span className={`text-[13px] tabular-nums ${sub}`}>{pct}%</span>
                  <span className="w-[4.75rem] shrink-0 whitespace-nowrap text-right text-lg font-extrabold tabular-nums">{m} min{m === 1 ? "" : "s"}</span>
                </div>
                <ShareBar pct={pct} className="mt-1.5" />
              </div>
            );
          })}
        </div>
        <p className={`px-1 text-sm ${sub}`}>The gap in each bar marks half the game.</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => openEditor(pt, pt.players.map((p) => p.id))} className={`${bigButton} bg-gray-200 text-gray-900 dark:bg-white/10 dark:text-gray-50`}>
            Change Minutes
          </button>
          {!pt.manual && (
            <button type="button" onClick={() => apply(reopenGame(pt, at(), me))} className={`${bigButton} bg-gray-200 text-gray-900 dark:bg-white/10 dark:text-gray-50`}>
              Keep Timing
            </button>
          )}
        </div>
        <div className={`flex flex-wrap items-center justify-between gap-2 px-1 text-sm ${sub}`}>
          {seasonLink}
          <button type="button" onClick={startAgain} className="press font-semibold text-red-600 dark:text-red-400">
            Start Again
          </button>
        </div>
      </section>
    );
  }

  // ---- during the game ----
  const label =
    pt.half === 0 ? "Ready to kick off" : running ? `${ordinal(pt.half)} half` : pt.halfMs === 0 && pt.half > 1 ? "Half time" : `${ordinal(pt.half)} half · paused`;
  const startLabel = running ? "Pause" : pt.half === 0 ? "Kick Off" : pt.halfMs === 0 ? `Start ${ordinal(pt.half)} Half` : "Restart";
  const tap = (id: string) => {
    if (!sel || sel.id === id) return setPicked(sel?.id === id ? "" : id);
    const other = pt.players.find((p) => p.id === id)!;
    if (sel.on === other.on) return setPicked(id);
    apply(substitute(pt, sel.on ? sel.id : other.id, sel.on ? other.id : sel.id, at(), me));
    setPicked("");
  };
  const otherPhone = pt.by && pt.by !== me && now - pt.updatedAt < 15 * 60_000;
  // each half is half the game; its time up is shown, never stops the clock
  const halfTarget = pt.lengthMin ? (pt.lengthMin * MINUTE) / 2 : 0;
  const timeUp = halfTarget > 0 && pt.half > 0 && halfMs(pt, now) >= halfTarget && !(pt.halfMs === 0 && !running);
  const changeLength = async () => {
    const v = await askText("How long is the game, in minutes?\n\nTwo halves of half that each.", String(pt.lengthMin || lengthMin));
    if (v == null) return;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 10 || n > 180) return toast("A game between 10 and 180 minutes", "error");
    apply(setLength(pt, n, at(), me));
  };

  return (
    <section className="flex flex-col gap-3">
      <div className={`${card} flex flex-col gap-3 p-4`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className={timeUp ? "text-[13px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400" : heading.replace("px-1 ", "")}>
            {timeUp ? (pt.half >= 2 ? "Full time is due" : "Half time is due") : label}
          </span>
          <span className={`text-sm tabular-nums ${sub}`}>Total {clockText(game)}</span>
        </div>
        <div
          className={`text-6xl font-extrabold tabular-nums tracking-tight ${timeUp ? "text-amber-700 dark:text-amber-400" : ""}`}
          role="timer"
          aria-live="off"
        >
          {clockText(halfMs(pt, now))}
        </div>
        <button type="button" onClick={changeLength} className={`press -mt-1 self-start text-left text-sm ${sub}`}>
          {pt.lengthMin ? `${pt.lengthMin} min game · halves of ${clockText(halfTarget)}` : "Set how long the game is"} ·{" "}
          <span className="font-semibold text-green-700 dark:text-green-400">Change</span>
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => apply(running ? pauseClock(pt, at(), me) : startClock(pt, at(), me))}
            className={`${bigButton} ${running ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900" : "bg-green-700 text-white"}`}
          >
            {startLabel}
          </button>
          <button
            type="button"
            disabled={pt.half === 0 || (!running && pt.halfMs === 0)}
            onClick={() => apply(endHalf(pt, at(), me))}
            className={`${bigButton} bg-gray-200 text-gray-900 dark:bg-white/10 dark:text-gray-50`}
          >
            End Half
          </button>
        </div>
        <p className={`text-sm ${sub}`}>
          {otherPhone ? `Last changed on ${pt.by}'s phone. ` : ""}Minutes count only while the clock runs, and it keeps going if the phone locks.
        </p>
      </div>


      <h2 className={heading}>On the pitch ({pitch.length})</h2>
      <div className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
        {pitch.map((p) => (
          <PlayerRow key={p.id} name={nameOf(p.id)} badge={p.pos || "ON"} on minutes={mins(playerMs(pt, p, now))} pct={share(p)} selected={picked === p.id} onTap={() => tap(p.id)} />
        ))}
        {pitch.length === 0 && <p className={`px-4 py-6 text-center text-sm ${sub}`}>Nobody on yet — tap a sub, then Put On.</p>}
      </div>

      <h2 className={heading}>Subs ({bench.length})</h2>
      <div className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
        {bench.map((p) => {
          const off = mins(game - p.since);
          const note = p.ms === 0 ? "Not on yet" : off === 0 ? "Just came off" : `Came off ${off} min${off === 1 ? "" : "s"} ago`;
          return <PlayerRow key={p.id} name={nameOf(p.id)} note={note} badge="SUB" minutes={mins(playerMs(pt, p, now))} pct={share(p)} selected={picked === p.id} onTap={() => tap(p.id)} />;
        })}
        {bench.length === 0 && <p className={`px-4 py-6 text-center text-sm ${sub}`}>No subs.</p>}
      </div>
      <p className={`px-1 text-sm ${sub}`}>Tap a sub, then the player coming off. Subs with the fewest minutes are at the top.</p>
      {sel && (
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] z-20 flex flex-col gap-2 rounded-3xl bg-green-50 px-4 py-3 text-green-900 shadow-lg ring-1 ring-green-200 dark:bg-[#12291a] dark:text-green-200 dark:ring-green-400/20" role="status">
          <p className="text-[15px]">
            {sel.on ? `Tap the sub coming on for ${nameOf(sel.id)}.` : `Tap the player coming off for ${nameOf(sel.id)}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                apply(substitute(pt, sel.on ? sel.id : "", sel.on ? "" : sel.id, at(), me));
                setPicked("");
              }}
              className="press min-h-11 rounded-xl bg-white px-3 text-sm font-bold dark:bg-white/10"
            >
              {sel.on ? "Take Off, No Sub" : "Put On, Nobody Off"}
            </button>
            {!sel.on && (
              <button
                type="button"
                onClick={async () => {
                  if (!(await ask(`Take ${nameOf(sel.id)} out of this game?\n\nTheir minutes for it go, and the game doesn't count against them.`, { ok: "Take Out", danger: true }))) return;
                  apply(removePlayer(pt, sel.id, at(), me));
                  setPicked("");
                }}
                className="press min-h-11 rounded-xl bg-white px-3 text-sm font-bold dark:bg-white/10"
              >
                Not Playing
              </button>
            )}
            <button type="button" onClick={() => setPicked("")} className="press min-h-11 rounded-xl px-3 text-sm font-bold">
              Cancel
            </button>
          </div>
        </div>
      )}

      {notPicked.length > 0 && <AddSomeone options={notPicked} label="Add someone who's arrived" onAdd={(id) => apply(addPlayer(pt, id, at(), me))} />}

      <button
        type="button"
        disabled={pt.half === 0}
        onClick={async () => {
          if (await ask("Full time?\n\nThe clock stops and everyone's minutes are kept for the season.", { ok: "Full Time" })) apply(endGame(pt, at(), me));
        }}
        className={`${bigButton} bg-gray-200 text-gray-900 dark:bg-white/10 dark:text-gray-50`}
      >
        Full Time
      </button>
      <div className={`flex flex-wrap items-center justify-between gap-2 px-1 text-sm ${sub}`}>
        {status}
        <button type="button" onClick={startAgain} className="press font-semibold text-red-600 dark:text-red-400">
          Start Again
        </button>
      </div>
    </section>
  );
}

function PlayerRow({
  name,
  note,
  badge,
  on = false,
  minutes,
  pct,
  selected,
  onTap,
}: {
  name: string;
  note?: string;
  badge: string;
  on?: boolean;
  minutes: number;
  /** their share of the game so far; null before it's begun */
  pct: number | null;
  selected: boolean;
  onTap: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onTap}
      aria-pressed={selected}
      className={`press flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left ${selected ? "bg-green-100 dark:bg-green-400/20" : ""}`}
    >
      <span
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[11px] font-extrabold ${
          on ? "bg-green-100 text-green-800 dark:bg-green-400/20 dark:text-green-200" : "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300"
        }`}
      >
        {badge}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold">{name}</span>
        {note && <span className="block text-[13px] text-gray-500 dark:text-gray-400">{note}</span>}
      </span>
      {pct !== null && <ShareBar pct={pct} className="w-16 shrink-0" />}
      <span className="w-9 text-right text-base font-bold tabular-nums">{minutes}′</span>
    </button>
  );
}

function AddSomeone({ options, label, onAdd }: { options: { id: string; name: string }[]; label: string; onAdd: (id: string) => void }) {
  return (
    <label className={`${card} flex min-h-14 items-center gap-3 px-4`}>
      <span className="flex-1 font-semibold text-green-700 dark:text-green-400">{label}</span>
      <select
        value=""
        onChange={(e) => e.target.value && onAdd(e.target.value)}
        className="max-w-[55%] rounded-xl bg-gray-100 px-3 py-2 text-base dark:bg-white/10"
      >
        <option value="">Choose…</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

type Choice = "start" | "sub" | "out";

/** Before kick-off: each child starting, on the bench or not there. */
function Setup({
  matchId,
  squad,
  starters,
  me,
  lengthMin,
  lengthWhy,
  onStart,
  onType,
}: {
  matchId: string;
  squad: MinutesSquad;
  starters: { id: string; pos: string }[];
  me: string;
  lengthMin: number;
  lengthWhy: string;
  onStart: (pt: PlayTime) => void;
  onType: (ids: string[]) => void;
}) {
  const [picks, setPicks] = useState<Record<string, Choice>>(() => {
    const anyYes = squad.some((p) => p.answer === "yes");
    const start = new Set(starters.map((s) => s.id));
    return Object.fromEntries(
      squad.map((p) => [p.id, start.has(p.id) ? "start" : p.answer === "no" ? "out" : anyYes && p.answer !== "yes" ? "out" : "sub"]),
    );
  });
  const [length, setLen] = useState(lengthMin);
  const pos = new Map(starters.map((s) => [s.id, s.pos]));
  const count = (k: Choice) => squad.filter((p) => picks[p.id] === k).length;
  const playing = squad.filter((p) => picks[p.id] !== "out").map((p) => p.id);
  const begin = (kickOff: boolean) => {
    const now = Date.now();
    const pt = newPlayTime(
      matchId,
      squad.filter((p) => picks[p.id] !== "out").map((p) => ({ id: p.id, pos: pos.get(p.id) ?? "", on: picks[p.id] === "start" })),
      length,
      now,
      me,
    );
    onStart(kickOff ? startClock(pt, now, me) : pt);
  };
  const seg = (on: boolean) =>
    `press min-h-10 rounded-lg px-2.5 text-[13px] font-bold ${on ? "bg-white shadow-sm dark:bg-[#3a3a3c]" : "text-gray-600 dark:text-gray-300"}`;

  return (
    <section className="flex flex-col gap-3">
      <p className={`px-1 text-sm ${sub}`}>
        Who&apos;s starting comes from the line-up, and the rest who said they can play are subs. Change anything, then kick off when the game starts.
      </p>
      <div className={`${card} flex items-center gap-3 px-4 py-3`}>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">
            {length} minute game
          </span>
          <span className={`block text-[13px] ${sub}`}>
            Halves of {clockText((length * MINUTE) / 2)} · {length === lengthMin ? lengthWhy : "changed for this game"}
          </span>
        </span>
        <button type="button" aria-label="Five minutes shorter" disabled={length <= 10} onClick={() => setLen(length - 5)} className="press grid h-11 w-11 place-items-center rounded-full bg-gray-100 text-xl font-bold disabled:opacity-40 dark:bg-white/10">
          −
        </button>
        <button type="button" aria-label="Five minutes longer" disabled={length >= 120} onClick={() => setLen(length + 5)} className="press grid h-11 w-11 place-items-center rounded-full bg-gray-100 text-xl font-bold disabled:opacity-40 dark:bg-white/10">
          +
        </button>
      </div>
      <h2 className={heading}>
        {count("start")} starting · {count("sub")} subs
      </h2>
      <div className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
        {squad.map((p) => (
          <div key={p.id} className="flex min-h-14 items-center gap-2 px-4 py-2">
            <span className={`min-w-0 flex-1 truncate font-semibold ${picks[p.id] === "out" ? "text-gray-400" : ""}`}>{p.name}</span>
            <span className="flex gap-0.5 rounded-xl bg-gray-100 p-0.5 dark:bg-white/10" role="group" aria-label={p.name}>
              {(["start", "sub", "out"] as Choice[]).map((k) => (
                <button key={k} type="button" aria-pressed={picks[p.id] === k} onClick={() => setPicks({ ...picks, [p.id]: k })} className={seg(picks[p.id] === k)}>
                  {k === "start" ? "Start" : k === "sub" ? "Sub" : "Out"}
                </button>
              ))}
            </span>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="button" disabled={count("start") === 0} onClick={() => begin(false)} className={`${bigButton} bg-gray-200 text-gray-900 dark:bg-white/10 dark:text-gray-50`}>
          Get Ready
        </button>
        <button type="button" disabled={count("start") === 0} onClick={() => begin(true)} className={`${bigButton} bg-green-700 text-white`}>
          Kick Off Now
        </button>
      </div>
      <button type="button" onClick={() => onType(playing)} className="press px-1 text-left text-sm font-semibold text-green-700 dark:text-green-400">
        Or type each player&apos;s minutes in, for a game that wasn&apos;t timed
      </button>
    </section>
  );
}
