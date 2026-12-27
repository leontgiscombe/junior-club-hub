"use client";

// Logging a game in the Match Log, a step at a time: the score and who scored,
// the awards, who played, and a last look over it. Each change saves as it's
// made. The score and the ticks show straight away and save behind (`quick`),
// so a coach can tap as fast as they like.
import { useState } from "react";
import type { GoalEvent } from "@/lib/matchStorage";
import { isCleanSheet } from "@/lib/cleanSheets";
import { StepBar, StepButtons } from "./Steps";
import PlayerSheet from "./PlayerSheet";

const STEPS = [
  { id: "score", label: "Score" },
  { id: "awards", label: "Awards" },
  { id: "played", label: "Who Played" },
  { id: "check", label: "Check" },
];

// Per-game awards, each feeding the matching season tally.
const AWARDS = [
  { field: "potmId", action: "set-potm", label: "Player of the Match" },
  { field: "mostImprovedId", action: "set-most-improved", label: "Most Improved" },
] as const;

const sub = "text-gray-500 dark:text-gray-400";
const row = "press flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl bg-gray-50 px-3.5 py-2 text-left disabled:cursor-default dark:bg-white/5";
const chevron = (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-gray-300 dark:text-gray-600" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 6 6 6-6 6" />
  </svg>
);

export interface LoggedGame {
  id: string;
  opponent: string;
  goals: GoalEvent[];
  opponentGoals: number;
  appearanceIds: string[];
  potmId: string;
  mostImprovedId: string;
  resultLogged: boolean;
}

/** a goal shown before the server has given it its id */
const NEW = "new-";

function Side({ name, goals, onChange, canTakeOff, busy }: { name: string; goals: number; onChange: (goals: number) => void; canTakeOff: boolean; busy: boolean }) {
  const button = "press grid h-12 w-12 cursor-pointer place-items-center rounded-full text-2xl font-bold leading-none disabled:cursor-default";
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
      <p className="line-clamp-2 flex min-h-10 items-center break-words text-center text-sm font-semibold leading-tight">{name}</p>
      <p className="text-6xl font-extrabold leading-none" aria-live="polite" aria-label={`${name} ${goals}`}>{goals}</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => onChange(goals - 1)} disabled={busy || !canTakeOff} aria-label={`Fewer goals for ${name}`} className={`${button} bg-white text-gray-700 ring-1 ring-gray-200 disabled:opacity-40 dark:bg-white/10 dark:text-gray-100 dark:ring-white/10`}>
          −
        </button>
        <button type="button" onClick={() => onChange(goals + 1)} disabled={busy || goals >= 99} aria-label={`More goals for ${name}`} className={`${button} bg-green-700 text-white`}>
          +
        </button>
      </div>
    </div>
  );
}

export default function LogGame({
  match: m,
  teamName,
  squad,
  playerName,
  busy,
  step,
  onStep,
  onDone,
  patch,
  quick,
  callOff,
  sendResult,
}: {
  match: LoggedGame;
  teamName: string;
  squad: { id: string; name: string }[];
  playerName: (id: string) => string;
  busy: boolean;
  step: number;
  onStep: (step: number) => void;
  onDone: () => void;
  /** save a change, then show it */
  patch: (body: Record<string, unknown>) => Promise<boolean>;
  /** show a change (`now`), and save it behind; the last of each action wins */
  quick: (body: { action: string } & Record<string, unknown>, now: Partial<LoggedGame>) => void;
  /** Postponed and Cancelled, while nothing's logged */
  callOff: React.ReactNode;
  /** sending it to FA Full-Time, on the last step */
  sendResult: React.ReactNode;
}) {
  // the goal being named: its scorer once picked, for "Who set it up?"
  const [naming, setNaming] = useState<{ goalId: string; scorerId: string | null } | null>(null);
  const [awarding, setAwarding] = useState<(typeof AWARDS)[number] | null>(null);
  const goal = m.goals.find((g) => g.id === naming?.goalId);
  const unnamed = m.goals.filter((g) => !g.scorerId);
  const played = m.appearanceIds;

  const setOurs = (n: number) => {
    let goals = m.goals;
    if (n > goals.length) goals = [...goals, { id: `${NEW}${goals.length}`, scorerId: "", assistId: "" }];
    else {
      // the last one nobody's named goes first
      const last = unnamed[unnamed.length - 1];
      goals = goals.filter((g) => g !== last);
    }
    quick({ action: "our-goals", ourGoals: n }, { goals, resultLogged: true });
  };
  const setPlayed = (ids: string[]) => quick({ action: "set-appearances", playerIds: ids }, { appearanceIds: ids });
  const name = (goalId: string, scorerId: string, assistId: string) => {
    setNaming(null);
    void patch({ action: "name-goal", goalId, scorerId, assistId });
  };

  // "Alfie Smith ×2, 3 not named"
  const goalLine = () => {
    const counts = new Map<string, number>();
    for (const g of m.goals) if (g.scorerId) counts.set(g.scorerId, (counts.get(g.scorerId) ?? 0) + 1);
    const named = [...counts].map(([id, n]) => (n > 1 ? `${playerName(id)} ×${n}` : playerName(id)));
    return [...named, ...(unnamed.length ? [`${unnamed.length} not named`] : [])].join(", ") || "None";
  };

  return (
    <>
      <StepBar steps={STEPS} step={step} onChange={onStep} className="mt-4 mb-4" />

      {/* Step 1: the score, then who scored */}
      {step === 0 && (
        <div className="flex flex-col gap-4">
          <div className="rounded-3xl bg-gray-50 px-3 py-4 dark:bg-white/5">
            <div className="flex items-start gap-2">
              <Side name={teamName} goals={m.goals.length} onChange={setOurs} canTakeOff={unnamed.length > 0} busy={busy} />
              <Side name={m.opponent || "Opposition"} goals={m.opponentGoals} onChange={(n) => quick({ action: "opponent-goals", opponentGoals: n }, { opponentGoals: n, resultLogged: true })} canTakeOff={m.opponentGoals > 0} busy={busy} />
            </div>
            {/* a clean sheet is the team's, so it's shown on the game rather than anybody's card */}
            {isCleanSheet(m) && <p className="mt-3 text-center text-sm font-semibold text-green-700 dark:text-green-400">Clean sheet</p>}
          </div>

          {/* nothing recorded yet needs confirming before it counts: it may just be a 0–0 */}
          {!m.resultLogged && (
            <button type="button" onClick={() => patch({ action: "confirm-result" })} disabled={busy} className="press min-h-12 w-full cursor-pointer rounded-2xl bg-gray-100 text-[15px] font-bold text-gray-900 disabled:opacity-40 dark:bg-white/10 dark:text-gray-50">
              It Finished 0–0
            </button>
          )}

          {m.goals.length > 0 && (
            <div>
              <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                <h2 className="text-[17px] font-bold">Our goals</h2>
                <p className={`text-xs ${sub}`}>{unnamed.length ? "Tap to say who scored" : "Tap one to change it"}</p>
              </div>
              <div className="flex flex-col gap-2">
                {m.goals.map((g, i) => (
                  <button key={g.id} type="button" onClick={() => setNaming({ goalId: g.id, scorerId: null })} disabled={busy || g.id.startsWith(NEW)} className={row}>
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-extrabold ${g.scorerId ? "bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-300" : "bg-gray-200 text-gray-600 dark:bg-white/10 dark:text-gray-300"}`}>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      {g.scorerId ? (
                        <>
                          <span className="block truncate font-bold">{playerName(g.scorerId)}</span>
                          <span className={`block truncate text-sm ${sub}`}>{g.assistId ? `Assist: ${playerName(g.assistId)}` : "No assist"}</span>
                        </>
                      ) : (
                        <span className="block font-semibold text-green-700 dark:text-green-400">Who scored?</span>
                      )}
                    </span>
                    {chevron}
                  </button>
                ))}
              </div>
              {unnamed.length > 0 && <p className={`mt-2 px-1 text-xs ${sub}`}>Don&apos;t know who? Leave it: the goal still counts.</p>}
            </div>
          )}
          {callOff}
        </div>
      )}

      {/* Step 2: the game's awards */}
      {step === 1 && (
        <div className="flex flex-col gap-2">
          {AWARDS.map((a) => (
            <button key={a.field} type="button" onClick={() => setAwarding(a)} disabled={busy} className={`${row} py-3`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${m[a.field] ? "bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300" : "bg-gray-200 text-gray-500 dark:bg-white/10 dark:text-gray-400"}`}>
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {a.field === "potmId" ? <path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z" /> : <path d="M4 17l6-6 4 4 6-8M15 7h5v5" />}
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm ${sub}`}>{a.label}</span>
                <span className={`block truncate ${m[a.field] ? "text-[17px] font-bold" : "font-semibold text-green-700 dark:text-green-400"}`}>{m[a.field] ? playerName(m[a.field]) : "Choose a Player"}</span>
              </span>
              {chevron}
            </button>
          ))}
          <p className={`px-1 text-xs ${sub}`}>No award this week? Go straight on.</p>
        </div>
      )}

      {/* Step 3: who played */}
      {step === 2 && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-3 px-1">
            <p className="text-[17px] font-bold" aria-live="polite">{played.length} played</p>
            <span className="flex">
              <button type="button" onClick={() => setPlayed([...new Set([...played, ...squad.map((p) => p.id)])])} disabled={busy || squad.every((p) => played.includes(p.id))} className="min-h-11 cursor-pointer px-3 text-sm font-semibold text-green-700 disabled:opacity-40 dark:text-green-400">
                Tick Everyone
              </button>
              <button type="button" onClick={() => setPlayed([])} disabled={busy || !played.length} className="-mr-2 min-h-11 cursor-pointer px-2 text-sm font-semibold text-gray-500 disabled:opacity-40 dark:text-gray-400">
                Clear
              </button>
            </span>
          </div>
          {squad.length === 0 ? (
            <p className={`px-1 text-sm ${sub}`}>No players in this team yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {squad.map((p) => {
                const on = played.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => setPlayed(on ? played.filter((id) => id !== p.id) : [...played, p.id])}
                    className={`press flex min-h-12 cursor-pointer items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm font-semibold leading-tight ${on ? "bg-green-100 text-green-900 dark:bg-green-400/20 dark:text-green-100" : "bg-gray-50 text-gray-700 dark:bg-white/5 dark:text-gray-200"}`}
                  >
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${on ? "bg-green-700 text-white" : "ring-2 ring-inset ring-gray-300 dark:ring-white/25"}`}>
                      {on && (
                        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      )}
                    </span>
                    <span className="line-clamp-2 min-w-0 break-words">{p.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Step 4: look over it all */}
      {step === 3 && (
        <div className="flex flex-col gap-2">
          <div className="rounded-3xl bg-gray-50 px-4 py-4 text-center dark:bg-white/5">
            <p className="text-5xl font-extrabold">{m.resultLogged ? `${m.goals.length}–${m.opponentGoals}` : "–"}</p>
            <p className={`mt-1 text-sm ${sub}`}>
              {teamName} v {m.opponent}
              {isCleanSheet(m) && " · Clean sheet"}
            </p>
            {!m.resultLogged && <p className="mt-1 text-sm font-semibold text-amber-700 dark:text-amber-300">No score yet: go back to Score to add one, or say it finished 0–0.</p>}
          </div>
          <div className="divide-y divide-gray-100 dark:divide-white/10">
            {[
              { label: "Goals", value: goalLine(), step: 0 },
              ...AWARDS.map((a) => ({ label: a.label, value: m[a.field] ? playerName(m[a.field]) : "Not awarded", step: 1 })),
              { label: "Who Played", value: played.length ? `${played.length} player${played.length === 1 ? "" : "s"}` : "Nobody ticked", step: 2 },
            ].map((r) => (
              <button key={r.label} type="button" onClick={() => onStep(r.step)} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-1 py-2 text-left">
                <span className="min-w-0 flex-1">
                  <span className={`block text-xs font-semibold ${sub}`}>{r.label}</span>
                  <span className="block break-words font-semibold">{r.value}</span>
                </span>
                <span className="shrink-0 text-sm font-semibold text-green-700 dark:text-green-400">Change</span>
              </button>
            ))}
          </div>
          {sendResult}
        </div>
      )}

      <StepButtons step={step} count={STEPS.length} nextLabel={`Next: ${STEPS[step + 1]?.label}`} onChange={onStep} finish={{ label: "Done", onClick: onDone }} />

      {naming && goal && (naming.scorerId === null ? (
        <PlayerSheet
          key="scorer"
          title="Who scored?"
          players={squad}
          value={goal.scorerId}
          none="Not Sure"
          onPick={(id) => (id ? setNaming({ goalId: goal.id, scorerId: id }) : name(goal.id, "", ""))}
          onRemove={{ label: "Remove This Goal", run: () => { setNaming(null); void patch({ action: "remove-goal", goalId: goal.id }); } }}
          onClose={() => setNaming(null)}
        />
      ) : (
        <PlayerSheet
          key="assist"
          title="Who set it up?"
          hint={`${playerName(naming.scorerId)}'s goal`}
          players={squad.filter((p) => p.id !== naming.scorerId)}
          value={goal.assistId}
          none="No Assist"
          onPick={(id) => name(goal.id, naming.scorerId!, id)}
          onBack={() => setNaming({ goalId: goal.id, scorerId: null })}
          onClose={() => setNaming(null)}
        />
      ))}
      {awarding && (
        <PlayerSheet
          title={awarding.label}
          players={squad}
          value={m[awarding.field]}
          none="Not Awarded"
          onPick={(id) => { setAwarding(null); if (id !== m[awarding.field]) void patch({ action: awarding.action, playerId: id }); }}
          onClose={() => setAwarding(null)}
        />
      )}
    </>
  );
}
