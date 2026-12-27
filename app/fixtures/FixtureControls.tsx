"use client";

// The parts of a fixture's page you press: answering whether a child can play
// (or a coach can host), the coaches' buttons, the result, and the line-up.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ask, askText, toast } from "@/lib/dialog";
import { haptic } from "@/lib/haptics";
import { MadeWith } from "@/lib/brand";
import ShareImage from "../components/ShareImage";

type Answer = "yes" | "no" | null;

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) toast(String(data.error ?? "That didn't save — try again"), "error");
    return { ok: res.ok, data };
  } catch {
    toast("No connection — try again", "error");
    return { ok: false, data: {} };
  }
}

/**
 * Two halves of one pill — a tick and a cross — for whether someone's in.
 * Pressing the one already chosen takes the answer back.
 */
export function ReplyToggle({
  matchId,
  playerId,
  host,
  initial,
  initialNote = "",
  labels = ["Playing", "Can't play"],
  compact = false,
  wide = false,
}: {
  matchId: string;
  playerId?: string;
  host?: boolean;
  initial: Answer;
  initialNote?: string;
  labels?: [string, string];
  compact?: boolean;
  /** across the whole row, each half the same width */
  wide?: boolean;
}) {
  const router = useRouter();
  const [answer, setAnswer] = useState<Answer>(initial);
  const [note, setNote] = useState(initialNote);
  const [busy, setBusy] = useState(false);

  async function choose(next: "yes" | "no") {
    if (busy) return;
    const value: Answer = answer === next ? null : next;
    let why = "";
    // a reason for the coaches, if they want to give one (a parent's own answer only)
    if (value === "no" && !host && !compact) {
      const typed = await askText("Can't make it? Add a reason for the coaches if you like (optional).", note);
      if (typed === null) return;
      why = typed.trim();
    }
    setBusy(true);
    const before = answer;
    setAnswer(value);
    const { ok } = await send("/api/fixtures/respond", "POST", { matchId, ...(host ? { host: true } : { playerId }), answer: value, note: why });
    setBusy(false);
    if (!ok) return setAnswer(before);
    setNote(why);
    haptic();
    router.refresh();
  }

  const size = compact ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2.5 text-sm";
  const icon = compact ? "h-3.5 w-3.5" : "h-4 w-4";
  return (
    <div className={wide ? "w-full" : "shrink-0"}>
      <div className={`${wide ? "grid w-full grid-cols-2 [&>button]:justify-center" : "inline-flex"} overflow-hidden rounded-full ring-1 ring-gray-200 dark:ring-white/15`} role="group" aria-label={host ? "Can you host?" : "Can they play?"}>
        <button
          type="button"
          onClick={() => choose("yes")}
          aria-pressed={answer === "yes"}
          disabled={busy}
          className={`press flex items-center gap-1.5 font-bold ${size} ${
            answer === "yes" ? "bg-green-600 text-white" : "bg-white text-gray-700 dark:bg-[#2c2c2e] dark:text-gray-200"
          }`}
        >
          <svg viewBox="0 0 24 24" className={icon} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
          {!compact && labels[0]}
          {compact && <span className="sr-only">{labels[0]}</span>}
        </button>
        <button
          type="button"
          onClick={() => choose("no")}
          aria-pressed={answer === "no"}
          disabled={busy}
          className={`press flex items-center gap-1.5 border-l border-gray-200 font-bold dark:border-white/15 ${size} ${
            answer === "no" ? "bg-gray-800 text-white dark:bg-gray-200 dark:text-gray-900" : "bg-white text-gray-700 dark:bg-[#2c2c2e] dark:text-gray-200"
          }`}
        >
          <svg viewBox="0 0 24 24" className={icon} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden="true">
            <path d="M7 7l10 10M17 7 7 17" />
          </svg>
          {!compact && labels[1]}
          {compact && <span className="sr-only">{labels[1]}</span>}
        </button>
      </div>
      {!compact && answer === "no" && note && <p className="mt-1.5 max-w-[16rem] text-xs text-gray-500 dark:text-gray-400">“{note}”</p>}
    </div>
  );
}

/** The coaches' main button: send the game to the families, or remind the ones still to answer. */
export function SendButton({ matchId, sent, waitingFamilies }: { matchId: string; sent: boolean; waitingFamilies: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const { ok, data } = await send("/api/fixtures", "PATCH", { matchId, action: sent ? "remind" : "send" });
    setBusy(false);
    if (!ok) return;
    haptic();
    const n = Number(data.told ?? 0);
    toast(n ? `Sent to ${n} ${n === 1 ? "family" : "families"}` : sent ? "Reminder sent" : "Sent");
    router.refresh();
  }
  if (sent && !waitingFamilies) return null;
  return (
    <button type="button" disabled={busy} onClick={go} className="press w-full rounded-2xl bg-green-700 py-3.5 font-bold text-white disabled:opacity-50">
      {busy ? "Sending…" : sent ? `Remind ${waitingFamilies} ${waitingFamilies === 1 ? "family" : "families"}` : "Send to families"}
    </button>
  );
}

/** Everything else a coach might do with a game, kept out of the way: edit, postpone, cancel, remove. */
export function MoreActions({
  matchId,
  calledOff,
  canCallOff,
  laterInSeries = 0,
}: {
  matchId: string;
  calledOff: "" | "postponed" | "cancelled";
  canCallOff: boolean;
  /** later games in this game's series, which can go with it */
  laterInSeries?: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function callOff(value: "" | "postponed" | "cancelled") {
    if (value && !(await ask(value === "postponed" ? "Postpone this game?\n\nFamilies who've had it are told." : "Cancel this game?\n\nFamilies who've had it are told.", { ok: value === "postponed" ? "Postpone" : "Cancel game" }))) return;
    setBusy(true);
    const { ok } = await send("/api/fixtures", "PATCH", { matchId, action: "call-off", calledOff: value });
    setBusy(false);
    if (!ok) return;
    haptic();
    router.refresh();
  }
  async function remove(series = false) {
    const what = series ? `this game and the ${laterInSeries} after it in the series` : "this game";
    if (!(await ask(`Remove ${what}?\n\nAnswers, line-ups and anything logged in the Match Log go too.`, { ok: "Remove", danger: true }))) return;
    setBusy(true);
    const { ok, data } = await send(`/api/fixtures?id=${encodeURIComponent(matchId)}${series ? "&series=1" : ""}`, "DELETE");
    setBusy(false);
    if (!ok) return;
    toast(Number(data.removed) > 1 ? `${data.removed} games removed` : "Removed");
    router.replace("/admin/fixtures");
  }

  const row = "press flex w-full items-center px-4 py-3.5 text-left text-[15px] font-semibold disabled:opacity-50";
  return (
    <div className="divide-y divide-gray-100 overflow-hidden rounded-3xl bg-white shadow-sm dark:divide-white/10 dark:bg-[#1c1c1e]">
      <Link href={`/admin/fixtures/${matchId}/edit`} className={row}>
        Edit game
      </Link>
      {calledOff ? (
        <button type="button" disabled={busy} onClick={() => callOff("")} className={`${row} text-green-700 dark:text-green-400`}>
          It&apos;s back on
        </button>
      ) : (
        canCallOff && (
          <>
            <button type="button" disabled={busy} onClick={() => callOff("postponed")} className={row}>
              Postpone
            </button>
            <button type="button" disabled={busy} onClick={() => callOff("cancelled")} className={row}>
              Cancel game
            </button>
          </>
        )
      )}
      <button type="button" disabled={busy} onClick={() => remove()} className={`${row} text-red-600 dark:text-red-400`}>
        Remove game
      </button>
      {laterInSeries > 0 && (
        <button type="button" disabled={busy} onClick={() => remove(true)} className={`${row} text-red-600 dark:text-red-400`}>
          Remove this and the {laterInSeries} later {laterInSeries === 1 ? "game" : "games"} in the series
        </button>
      )}
    </div>
  );
}

/** The score, put in by a coach: everyone sees it on the fixture and in Results. */
export function ScoreEditor({ matchId, us, them, logged, teamName, opponent }: { matchId: string; us: number; them: number; logged: boolean; teamName: string; opponent: string }) {
  const router = useRouter();
  const [ours, setOurs] = useState(String(us));
  const [theirs, setTheirs] = useState(String(them));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { ok } = await send("/api/fixtures", "PATCH", { matchId, action: "score", ourGoals: Number(ours), opponentGoals: Number(theirs) });
    setBusy(false);
    if (!ok) return;
    haptic();
    toast("Result saved");
    router.refresh();
  }
  const box = "w-16 rounded-2xl border border-gray-200 bg-white py-2.5 text-center text-2xl font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-green-400 dark:border-white/15 dark:bg-[#2c2c2e]";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-center gap-3">
        <label className="flex flex-col items-center gap-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
          <span className="max-w-24 truncate">{teamName}</span>
          <input inputMode="numeric" pattern="[0-9]*" value={ours} onChange={(e) => setOurs(e.target.value.replace(/\D/g, "").slice(0, 2))} className={box} aria-label={`${teamName} goals`} />
        </label>
        <span className="mt-5 text-2xl font-bold text-gray-400">–</span>
        <label className="flex flex-col items-center gap-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
          <span className="max-w-24 truncate">{opponent}</span>
          <input inputMode="numeric" pattern="[0-9]*" value={theirs} onChange={(e) => setTheirs(e.target.value.replace(/\D/g, "").slice(0, 2))} className={box} aria-label={`${opponent} goals`} />
        </label>
      </div>
      <button type="button" disabled={busy || ours === "" || theirs === ""} onClick={save} className="press rounded-2xl bg-green-700 py-3 text-sm font-bold text-white disabled:opacity-50">
        {busy ? "Saving…" : logged ? "Update result" : "Save result"}
      </button>
      <Link href={`/admin/stats/matches#match-${matchId}`} className="flex min-h-11 items-center justify-center text-center text-sm font-semibold text-green-700 dark:text-green-400">
        Add scorers, assists and awards
      </Link>
    </div>
  );
}

type Slot = { label: string; line: number; lines: number; index: number; of: number };
/** a squad player for the line-up: their answer, and their photo's address if they have one */
type SquadPlayer = { id: string; name: string; answer: Answer; photo?: string };

/** A custom line-up's position: per cent across the pitch, and down it (our goal at the bottom). */
type Spot = { x: number; y: number };
/** The formation a coach makes themselves, by dragging positions about. */
const CUSTOM = "custom";

/** A player's face on the line-up: their photo, else their initials. */
function Face({ player, className, keeper = false }: { player: SquadPlayer; className: string; keeper?: boolean }) {
  return player.photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={player.photo} alt="" className={`${className} object-cover`} />
  ) : (
    <span aria-hidden="true" className={`${className} grid place-items-center font-extrabold ${keeper ? "bg-amber-400 text-amber-950" : "bg-white text-emerald-800"}`}>
      {player.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("")}
    </span>
  );
}

/**
 * The line-up, on a pitch drawn from the back: pick the shape, then tap each
 * position to choose who plays there. Only coaches see it.
 */
export function LineupEditor({
  matchId,
  sizes,
  initialFormation,
  initialSlots,
  initialSpots = [],
  slotsFor,
  squad,
  share,
}: {
  matchId: string;
  /** the formations for each team size (lib/lineups.ts) */
  sizes: Record<number, string[]>;
  initialFormation: string;
  initialSlots: string[];
  /** a custom line-up's positions (per cent across and down the pitch), in slot order */
  initialSpots?: Spot[];
  slotsFor: Record<string, Slot[]>;
  squad: SquadPlayer[];
  /** for "Share line-up": the game, its day and the club's crest */
  share?: { title: string; when: string; crest: string };
}) {
  const router = useRouter();
  const [formation, setFormation] = useState(initialFormation);
  const custom = formation === CUSTOM;
  const [spots, setSpots] = useState<Spot[]>(initialSpots);
  // a formation's size; a custom line-up's is how many positions it has
  const [size, setSize] = useState(() =>
    initialFormation === CUSTOM ? initialSpots.length || 7 : Object.keys(sizes).map(Number).find((n) => sizes[n].includes(initialFormation)) ?? 7,
  );
  const pitch = useRef<HTMLDivElement>(null);
  // a press on a position: where it started, and whether it's become a drag (custom only)
  const press = useRef<{ i: number; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [slots, setSlots] = useState<string[]>(initialSlots);
  const [picking, setPicking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** Where a formation puts each position on the pitch (per cent across and down). */
  const layout = (f: string): Spot[] => {
    const ps = slotsFor[f] ?? [];
    // every line of the formation, an empty one ("2-4-0") included, so the others keep their places
    const lines = Math.max(1, ps[0]?.lines ?? 0, ...ps.map((p) => p.line));
    return ps.map((p) => ({
      x: ((p.index + 1) / (p.of + 1)) * 100,
      // the keeper at the bottom, each line further up the pitch
      y: p.line === 0 ? 88 : 88 - (p.line / lines) * 70,
    }));
  };
  const where = custom ? spots : layout(formation);
  // a custom position is named by where it is: the keeper, then by how far up the pitch
  const labels = custom
    ? spots.map((sp, i) => (i === 0 ? "GK" : sp.y > 62 ? "DEF" : sp.y > 38 ? "MID" : "FWD"))
    : (slotsFor[formation] ?? []).map((p) => p.label);
  const byId = new Map(squad.map((p) => [p.id, p]));
  const placed = new Set(slots.filter(Boolean));
  const bench = squad.filter((p) => p.answer === "yes" && !placed.has(p.id));

  function changeFormation(next: string) {
    if (next === CUSTOM) {
      // custom starts from the shape on the pitch now, everyone where they are
      setSpots(where.map((sp) => ({ ...sp })));
      setFormation(CUSTOM);
      setDirty(true);
      return;
    }
    setFormation(next);
    // keep who's picked, in order, as far as the new shape has room
    const kept = slots.filter(Boolean);
    const size = slotsFor[next]?.length ?? 0;
    setSlots(Array.from({ length: size }, (_, i) => (i === 0 ? slots[0] ?? "" : kept.filter((id) => id !== slots[0])[i - 1] ?? "")));
    setDirty(true);
  }
  function put(i: number, id: string) {
    setSlots((s) => {
      const next = Array.from({ length: where.length }, (_, j) => s[j] ?? "");
      // a player moved from one position to another leaves the first empty
      const was = next.indexOf(id);
      if (id && was >= 0) next[was] = "";
      next[i] = id;
      return next;
    });
    setPicking(null);
    setDirty(true);
  }
  async function save() {
    setBusy(true);
    const { ok } = await send("/api/fixtures", "PATCH", { matchId, action: "lineup", formation, slots, ...(custom ? { spots } : {}) });
    setBusy(false);
    if (!ok) return;
    setDirty(false);
    haptic();
    toast("Line-up saved");
    router.refresh();
  }

  const short = (name: string) => {
    const [first, ...rest] = name.split(/\s+/);
    return rest.length ? `${first} ${rest[rest.length - 1][0]}` : first;
  };

  return (
    <div className="flex flex-col gap-3">
      {/* the team size, then its formations */}
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-gray-500 dark:text-gray-400">Team size</span>
          <select
            value={size}
            onChange={(e) => {
              const n = Number(e.target.value);
              setSize(n);
              changeFormation(sizes[n][0]);
            }}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-[15px] font-semibold dark:border-white/15 dark:bg-[#2c2c2e]"
          >
            {Object.keys(sizes).map((n) => (
              <option key={n} value={n}>
                {n} a side
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-gray-500 dark:text-gray-400">Formation</span>
          <select
            value={formation}
            onChange={(e) => changeFormation(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-[15px] font-semibold dark:border-white/15 dark:bg-[#2c2c2e]"
          >
            {sizes[size].map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
            <option value={CUSTOM}>Custom</option>
          </select>
        </label>
      </div>

      {/* the pitch, our goal at the bottom */}
      {custom && <p className="text-xs text-gray-500 dark:text-gray-400">Drag a position to move it anywhere. Tap it to choose who plays there.</p>}
      <div ref={pitch} className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-gradient-to-b from-emerald-700 to-emerald-800">
        <svg viewBox="0 0 300 400" className="absolute inset-0 h-full w-full" preserveAspectRatio="none" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <rect key={i} x="0" y={i * 50} width="300" height="25" fill="rgba(255,255,255,0.04)" />
          ))}
          <g fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2">
            <rect x="12" y="12" width="276" height="376" rx="4" />
            <line x1="12" y1="200" x2="288" y2="200" />
            <circle cx="150" cy="200" r="34" />
            <rect x="85" y="330" width="130" height="58" />
            <rect x="85" y="12" width="130" height="58" />
          </g>
        </svg>
        {where.map((sp, i) => {
          const label = labels[i] ?? "";
          const player = byId.get(slots[i] ?? "");
          return (
            <button
              key={i}
              type="button"
              onClick={() => {
                // the end of a drag isn't a tap
                if (dragged.current) {
                  dragged.current = false;
                  return;
                }
                setPicking(i);
              }}
              onPointerDown={(e) => {
                if (!custom) return;
                press.current = { i, x: e.clientX, y: e.clientY, moved: false };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = press.current;
                if (!d || d.i !== i || !pitch.current) return;
                // a wobble of the finger is still a tap
                if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
                d.moved = true;
                const r = pitch.current.getBoundingClientRect();
                const at = (v: number) => Math.round(Math.min(Math.max(v, 5), 95) * 10) / 10;
                const spot = { x: at(((e.clientX - r.left) / r.width) * 100), y: at(((e.clientY - r.top) / r.height) * 100) };
                setSpots((all) => all.map((old, j) => (j === i ? spot : old)));
                setDirty(true);
              }}
              onPointerUp={() => {
                if (press.current?.moved) dragged.current = true;
                press.current = null;
              }}
              onPointerCancel={() => {
                press.current = null;
              }}
              style={{ top: `${sp.y}%`, left: `${sp.x}%`, touchAction: custom ? "none" : undefined }}
              className={`absolute flex w-[4.5rem] -translate-x-1/2 -translate-y-1/2 select-none flex-col items-center gap-1 ${custom ? "cursor-grab active:cursor-grabbing" : "press"}`}
              aria-label={`${label}: ${player ? player.name : "empty"} — choose`}
            >
              {player ? (
                // the keeper's ring in amber, so they stand out
                <Face player={player} keeper={i === 0} className={`h-11 w-11 rounded-full text-xs shadow-md ring-2 ${i === 0 ? "ring-amber-400" : "ring-white"}`} />
              ) : (
                <span className="grid h-11 w-11 place-items-center rounded-full border-2 border-dashed border-white/70 text-xs font-extrabold text-white/90">+</span>
              )}
              <span className="max-w-full truncate rounded-md bg-black/35 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                {player ? short(player.name) : label}
              </span>
            </button>
          );
        })}
      </div>

      {picking !== null && (
        <div className="rounded-2xl bg-gray-50 p-3 dark:bg-white/5">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold">Who plays {labels[picking]}?</p>
            <button type="button" onClick={() => setPicking(null)} className="text-sm font-semibold text-gray-500 dark:text-gray-400">
              Done
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {slots[picking] && (
              <button type="button" onClick={() => put(picking, "")} className="press rounded-full bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-700 dark:bg-red-400/10 dark:text-red-300">
                Leave empty
              </button>
            )}
            {[...squad]
              .sort((a, b) => (a.answer === "yes" ? 0 : a.answer === null ? 1 : 2) - (b.answer === "yes" ? 0 : b.answer === null ? 1 : 2))
              .map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => put(picking, pl.id)}
                  className={`press flex items-center gap-1.5 rounded-full py-1 pl-1 pr-3 text-sm font-semibold ${
                    slots[picking] === pl.id
                      ? "bg-green-700 text-white"
                      : pl.answer === "yes"
                        ? "bg-white text-gray-900 shadow-sm dark:bg-[#2c2c2e] dark:text-gray-50"
                        : "bg-transparent text-gray-400 ring-1 ring-gray-200 dark:ring-white/10"
                  }`}
                >
                  <Face player={pl} className="h-7 w-7 rounded-full text-[10px]" />
                  {short(pl.name)}
                  {pl.answer === "no" ? " ✕" : pl.answer === null ? " ?" : ""}
                  {placed.has(pl.id) && slots[picking] !== pl.id ? " •" : ""}
                </button>
              ))}
          </div>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Players who said they can play come first. ✕ can&apos;t play, ? not answered, • already in a position.</p>
        </div>
      )}

      {bench.length > 0 && (
        <p className="text-sm">
          <span className="font-bold">Subs: </span>
          <span className="text-gray-600 dark:text-gray-300">{bench.map((p) => short(p.name)).join(", ")}</span>
        </p>
      )}

      {/* the line-up as a picture, for the team's chat (with who's on the bench) */}
      {share && slots.some(Boolean) && (
        <ShareImage
          label="Share line-up"
          title={`Line-up: ${share.title}`}
          fileName="line-up.png"
          width={1080}
          height={1350}
          className="press flex items-center justify-center gap-2 rounded-2xl bg-gray-100 py-3 text-sm font-bold text-gray-900 disabled:opacity-60 dark:bg-white/10 dark:text-gray-50"
        >
          <LineupCard share={share} where={where} labels={labels} players={slots.map((id) => byId.get(id) ?? null)} bench={bench} />
        </ShareImage>
      )}

      <button type="button" disabled={busy || !dirty} onClick={save} className="press rounded-2xl bg-green-700 py-3 text-sm font-bold text-white disabled:opacity-40">
        {busy ? "Saving…" : dirty ? "Save line-up" : initialSlots.some(Boolean) ? "Line-up saved" : "Tap a position to start"}
      </button>
    </div>
  );
}

/** "Share line-up": the pitch with each player's photo (or initials) and name, the subs, the game, and the "Made with" badge. 1080 × 1350. */
function LineupCard({
  share,
  where,
  labels,
  players,
  bench,
}: {
  share: { title: string; when: string; crest: string };
  where: Spot[];
  labels: string[];
  players: (SquadPlayer | null)[];
  bench: SquadPlayer[];
}) {
  const short = (name: string) => {
    const [first, ...rest] = name.split(/\s+/);
    return rest.length ? `${first} ${rest[rest.length - 1][0]}` : first;
  };
  const PITCH = { left: 60, top: 230, width: 960, height: 920 };
  return (
    <div
      style={{
        width: 1080,
        height: 1350,
        position: "relative",
        background: "linear-gradient(160deg, #064e3b, #022c22)",
        color: "white",
        fontFamily: "-apple-system, 'SF Pro Display', 'Helvetica Neue', Arial, sans-serif",
      }}
    >
      <div style={{ position: "absolute", left: 60, right: 60, top: 56, display: "flex", alignItems: "center", gap: 24 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={share.crest} alt="" style={{ width: 110, height: 110, objectFit: "contain" }} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: 6, color: "#fde047" }}>LINE-UP</div>
          <div style={{ fontSize: share.title.length > 44 ? 34 : 42, fontWeight: 900, lineHeight: 1.1 }}>{share.title}</div>
          <div style={{ fontSize: 26, fontWeight: 600, opacity: 0.8, marginTop: 6 }}>{share.when}</div>
        </div>
      </div>

      {/* the pitch, our goal at the bottom */}
      <div style={{ position: "absolute", ...PITCH, borderRadius: 28, overflow: "hidden", background: "linear-gradient(#047857, #065f46)" }}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: i * 92, height: 46, background: "rgba(255,255,255,0.04)" }} />
        ))}
        <div style={{ position: "absolute", inset: 24, border: "3px solid rgba(255,255,255,0.5)", borderRadius: 6 }} />
        <div style={{ position: "absolute", left: 24, right: 24, top: "50%", borderTop: "3px solid rgba(255,255,255,0.5)" }} />
        <div style={{ position: "absolute", left: "50%", top: "50%", width: 180, height: 180, marginLeft: -90, marginTop: -90, border: "3px solid rgba(255,255,255,0.5)", borderRadius: "50%" }} />
        <div style={{ position: "absolute", left: "28%", right: "28%", bottom: 24, height: 130, border: "3px solid rgba(255,255,255,0.5)", borderBottom: 0 }} />
        <div style={{ position: "absolute", left: "28%", right: "28%", top: 24, height: 130, border: "3px solid rgba(255,255,255,0.5)", borderTop: 0 }} />
        {where.map((sp, i) => {
          const p = players[i];
          return (
            <div key={i} style={{ position: "absolute", left: `${sp.x}%`, top: `${sp.y}%`, transform: "translate(-50%, -50%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, width: 190 }}>
              {p?.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.photo} alt="" style={{ width: 96, height: 96, borderRadius: "50%", objectFit: "cover", border: `5px solid ${i === 0 ? "#fbbf24" : "white"}` }} />
              ) : (
                <div
                  style={{
                    width: 96,
                    height: 96,
                    borderRadius: "50%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 34,
                    fontWeight: 900,
                    background: p ? (i === 0 ? "#fbbf24" : "white") : "transparent",
                    color: i === 0 ? "#451a03" : "#065f46",
                    border: p ? "none" : "4px dashed rgba(255,255,255,0.6)",
                  }}
                >
                  {p ? p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("") : ""}
                </div>
              )}
              <div style={{ fontSize: 26, fontWeight: 800, padding: "4px 12px", borderRadius: 10, background: "rgba(0,0,0,0.45)", whiteSpace: "nowrap" }}>
                {p ? short(p.name) : labels[i]}
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ position: "absolute", left: 60, right: 60, top: 1172, fontSize: 26, fontWeight: 600, opacity: 0.9, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {bench.length ? <><b>Subs:</b> {bench.map((p) => short(p.name)).join(", ")}</> : ""}
      </div>
      <div style={{ position: "absolute", left: 60, bottom: 44 }}>
        <MadeWith scale={0.95} />
      </div>
    </div>
  );
}
