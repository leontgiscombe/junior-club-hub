"use client";

// Sending a logged result to FA Full-Time, in the Match Log's last step: the
// answer to Full-Time's text ready to send, or the details for its website,
// and a tick once it's gone (lib/faResult.ts). Leagues differ, so a coach says
// once how theirs takes results, for all the team's coaches — or that the team
// doesn't send them, which puts this away.
import { useState } from "react";
import type { Match } from "@/lib/matchStorage";
import { faDetails, faScore, faText, isFaSent, readFaText, smsLink, TEXT_STYLES, type FaSetup, type TextStyle } from "@/lib/faResult";

const FULL_TIME = "https://fulltime-admin.thefa.com/";

type Game = Pick<Match, "team" | "opponent" | "date" | "home" | "goals" | "opponentGoals" | "appearanceIds" | "faId" | "calledOff" | "kind" | "resultLogged" | "faSent">;

const field = "mt-1 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-400 dark:bg-[#1c1c1e] dark:text-gray-50 dark:border-white/15";
const label = "text-xs font-semibold text-gray-500 dark:text-gray-400";
const small = "cursor-pointer self-start text-xs font-semibold text-gray-500 underline dark:text-gray-400";
const card = "flex flex-col gap-3 rounded-2xl border border-gray-200 p-4 dark:border-white/15";

const WAYS: { id: FaSetup["way"]; label: string; hint: string }[] = [
  { id: "text", label: "By text", hint: "You reply to a text from Full-Time." },
  { id: "website", label: "Website or Matchday app", hint: "You fill the result in there." },
  { id: "off", label: "Don't send results", hint: "Hides this for the team and stops its reminders." },
];

/** How the team's league takes results, asked once for all its coaches. */
function SetUp({ setup, teamName, onSave, onCancel }: {
  setup?: FaSetup;
  teamName: string;
  onSave: (setup: FaSetup) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [way, setWay] = useState<FaSetup["way"] | "">(setup?.way ?? "");
  const [style, setStyle] = useState<TextStyle | "">(setup?.way === "text" ? setup.style : "");
  const [code, setCode] = useState(setup?.code ?? "");
  const [number, setNumber] = useState(setup?.number ?? "");
  const [pasted, setPasted] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const read = pasted.trim() ? readFaText(pasted) : null;

  const paste = (value: string) => {
    setPasted(value);
    const found = readFaText(value);
    if (found) {
      setStyle(found.style);
      if (found.code) setCode(found.code);
    }
  };
  const save = async () => {
    if (!way) return;
    if (way === "text" && !style) return setError("Paste the text, or pick how it asks you to reply.");
    if (way === "text" && style !== "score" && !code) return setError("Add your team's code, from the text.");
    if (way === "text" && number.trim() && !smsLink(number, "")) return setError("That number doesn't look right. Copy it from the text, or leave it empty.");
    setSaving(true);
    setError("");
    const saved = await onSave({ way, style: style || "score", code, number });
    setSaving(false);
    if (!saved) setError("That didn't save. Check your connection and try again.");
    else onCancel?.();
  };

  return (
    <section aria-label="Set up sending to FA Full-Time" onChange={() => setError("")} className={card}>
      <div>
        <p className="font-bold text-gray-900 dark:text-gray-50">Send to FA Full-Time</p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          How does {teamName}&apos;s league take results? Set this once for all the team&apos;s coaches.
        </p>
      </div>
      <div role="radiogroup" aria-label="How results are sent" className="flex flex-col gap-2">
        {WAYS.map((w) => (
          <button
            key={w.id}
            role="radio"
            aria-checked={way === w.id}
            onClick={() => {
              setWay(w.id);
              setError("");
            }}
            className={`cursor-pointer rounded-xl border px-4 py-2.5 text-left ${way === w.id ? "border-green-600 bg-green-50 dark:border-green-400 dark:bg-green-400/10" : "border-gray-200 dark:border-white/15"}`}
          >
            <span className="block text-sm font-bold text-gray-900 dark:text-gray-50">{w.label}</span>
            <span className="block text-xs text-gray-500 dark:text-gray-400">{w.hint}</span>
          </button>
        ))}
      </div>
      {way === "text" && (
        <>
          <label className={label}>
            Paste one of Full-Time&apos;s texts
            <textarea value={pasted} onChange={(e) => paste(e.target.value)} rows={3} maxLength={600} placeholder="FA Full-Time Results: …" className={field} />
          </label>
          {pasted.trim() && (
            <p role="status" className={`text-xs font-semibold ${read ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-300"}`}>
              {read ? `Got it. For a 2-1 home win you'd reply: ${faText("2-1", read.style, read.code)}` : "The hub can't tell how this one wants the reply. Pick it below."}
            </p>
          )}
          <label className={label}>
            How the text asks you to reply
            <select value={style} onChange={(e) => setStyle(e.target.value as TextStyle)} className={field}>
              <option value="" disabled>
                Pick one
              </option>
              {TEXT_STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id === "score" ? `${s.label} (just the score)` : s.label}
                </option>
              ))}
            </select>
          </label>
          {style && style !== "score" && (
            <label className={label}>
              Your team&apos;s code, from the text
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                maxLength={12}
                autoCapitalize="characters"
                autoCorrect="off"
                className={field}
              />
            </label>
          )}
          <label className={label}>
            Number the text came from (optional)
            <input type="tel" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={20} autoComplete="off" className={field} />
            <span className="mt-1 block font-normal">With this, a button opens Messages with the reply filled in.</span>
          </label>
        </>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        {onCancel && (
          <button onClick={onCancel} className="min-h-10 flex-1 cursor-pointer rounded-xl border border-gray-200 text-sm font-semibold text-gray-700 dark:border-white/15 dark:text-gray-200">
            Cancel
          </button>
        )}
        <button onClick={save} disabled={!way || saving} className="min-h-10 flex-1 cursor-pointer rounded-xl bg-green-600 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-40">
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </section>
  );
}

export default function FaResult({ match, setup, onSetup, teamName, playerName, busy, onSent }: {
  match: Game;
  /** how the team sends results; none until a coach has said */
  setup?: FaSetup;
  /** save it for the team; false if it didn't */
  onSetup: (setup: FaSetup) => Promise<boolean>;
  teamName: string;
  playerName: (id: string) => string;
  busy: boolean;
  /** the score that's been sent, or "" for not sent after all */
  onSent: (score: string) => void;
}) {
  const [changing, setChanging] = useState(false);
  const [copied, setCopied] = useState("");
  const [failed, setFailed] = useState(false);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFailed(false);
      setCopied(what);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setFailed(true);
    }
  };

  const score = faScore(match);
  const plain = "min-h-10 cursor-pointer rounded-xl bg-gray-100 px-3 py-2 text-center text-sm font-semibold text-gray-800 dark:bg-white/10 dark:text-gray-100";

  if (changing) return <SetUp setup={setup} teamName={teamName} onSave={onSetup} onCancel={() => setChanging(false)} />;
  if (setup?.way === "off") {
    return (
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {teamName} doesn&apos;t send results to FA Full-Time.{" "}
        <button onClick={() => setChanging(true)} className="cursor-pointer font-semibold underline">
          Change
        </button>
      </p>
    );
  }
  if (isFaSent(match)) {
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-green-50 px-4 py-3 text-green-800 dark:bg-green-400/10 dark:text-green-300">
        <p className="min-w-0 flex-1 text-sm font-bold">✓ Sent to FA Full-Time ({score})</p>
        <button onClick={() => onSent("")} disabled={busy} className="shrink-0 cursor-pointer text-xs font-semibold underline disabled:opacity-40">
          Not sent
        </button>
      </div>
    );
  }

  if (!setup) return <SetUp teamName={teamName} onSave={onSetup} />;

  const text = faText(score, setup.style, setup.code);
  const messages = smsLink(setup.number, text);
  return (
    <section aria-label="Send to FA Full-Time" className={card}>
      <div>
        <p className="font-bold text-gray-900 dark:text-gray-50">Send to FA Full-Time</p>
        {match.faSent ? (
          <p className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            You sent {match.faSent}, but the score is now {score}. Send it again.
          </p>
        ) : (
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Full-Time can&apos;t take results from other apps, so this gets it ready for you to send.
          </p>
        )}
      </div>

      {setup.way === "text" ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Once Full-Time has texted you about this game, reply with this. The home score goes first.
          </p>
          <div className="flex items-center gap-2 rounded-xl bg-gray-50 p-2 pl-4 dark:bg-white/5">
            <span className="min-w-0 flex-1 select-all break-words text-lg font-extrabold tabular-nums text-gray-900 dark:text-gray-50">{text}</span>
            <button
              onClick={() => copy(text, "text")}
              className={`min-h-10 shrink-0 cursor-pointer rounded-xl px-4 text-sm font-bold ${messages ? "text-green-700 dark:text-green-400" : "bg-green-600 text-white hover:bg-green-700"}`}
            >
              {copied === "text" ? "Copied" : "Copy"}
            </button>
          </div>
          {messages && (
            <a href={messages} className="grid min-h-11 place-items-center rounded-xl bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700">
              Open Messages
            </a>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => copy(faDetails(match, teamName, playerName), "details")} className={plain}>
            {copied === "details" ? "Copied" : "Copy Match Details"}
          </button>
          <a href={FULL_TIME} target="_blank" rel="noopener noreferrer" className={`${plain} grid place-items-center`}>
            Open Full-Time
          </a>
        </div>
      )}

      {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-400">That didn&apos;t copy. Press and hold the text to copy it yourself.</p>}
      <button
        onClick={() => onSent(score)}
        disabled={busy}
        className="min-h-10 w-full cursor-pointer rounded-xl border border-green-600 text-sm font-bold text-green-700 hover:bg-green-50 disabled:opacity-40 dark:border-green-400 dark:text-green-400 dark:hover:bg-green-400/10"
      >
        I&apos;ve Sent It
      </button>
      <button onClick={() => setChanging(true)} className={small}>
        Change how results are sent
      </button>
    </section>
  );
}
