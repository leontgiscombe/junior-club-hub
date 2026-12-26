"use client";

// Sending a logged result to FA Full-Time, in the Match Log's last step: the
// answer to Full-Time's text ready to copy, or the details for its website,
// and a tick once it's gone (lib/faResult.ts). How the league wants the text,
// and the team's code in it, are kept on the coach's own phone.
import { useEffect, useState } from "react";
import { CLUB } from "@/club.config";
import type { Match } from "@/lib/matchStorage";
import { faDetails, faScore, faText, isFaSent, TEXT_STYLES, type TextStyle } from "@/lib/faResult";

const FULL_TIME = "https://fulltime-admin.thefa.com/";

type Game = Pick<Match, "team" | "opponent" | "date" | "home" | "goals" | "opponentGoals" | "appearanceIds" | "faId" | "calledOff" | "kind" | "resultLogged" | "faSent">;

export default function FaResult({ match, teamName, playerName, busy, onSent }: {
  match: Game;
  teamName: string;
  playerName: (id: string) => string;
  busy: boolean;
  /** the score that's been sent, or "" for not sent after all */
  onSent: (score: string) => void;
}) {
  const storageKey = `${CLUB.storagePrefix}:fa-text:${match.team}`;
  const [style, setStyle] = useState<TextStyle>("result-code");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState("");
  const [failed, setFailed] = useState(false);

  // read after mount, so the server's page and the first render here agree
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}");
      if (TEXT_STYLES.some((s) => s.id === saved.style)) setStyle(saved.style);
      if (typeof saved.code === "string") setCode(saved.code);
    } catch {}
  }, [storageKey]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const remember = (next: { style: TextStyle; code: string }) => {
    setStyle(next.style);
    setCode(next.code);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
  };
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
  const text = faText(score, style, code);
  const field = "min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-400 dark:bg-[#1c1c1e] dark:text-gray-50 dark:border-white/15";
  const plain = "min-h-10 cursor-pointer rounded-xl bg-gray-100 px-3 py-2 text-center text-sm font-semibold text-gray-800 dark:bg-white/10 dark:text-gray-100";
  const heading = "text-xs font-bold text-gray-700 dark:text-gray-200";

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

  return (
    <section aria-label="Send to FA Full-Time" className="flex flex-col gap-3 rounded-2xl border border-gray-200 p-4 dark:border-white/15">
      <div>
        <p className="font-bold text-gray-900 dark:text-gray-50">Send to FA Full-Time</p>
        {match.faSent ? (
          <p className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            You sent {match.faSent}, but the score is now {score}. Send it again.
          </p>
        ) : (
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Full-Time can&apos;t take results from other apps, so this gets it ready for you to send. Use whichever way your league does.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p className={heading}>By text</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Wait for Full-Time&apos;s text, check how it asks you to answer, then paste this as your reply. The home score goes first.
        </p>
        <div className="flex flex-col gap-2">
          <select value={style} onChange={(e) => remember({ style: e.target.value as TextStyle, code })} aria-label="How your league wants the text" className={`${field} w-full`}>
            {TEXT_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <input
            value={code}
            onChange={(e) => remember({ style, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
            maxLength={12}
            autoCapitalize="characters"
            autoCorrect="off"
            placeholder="Your team's code, if the text gives one"
            aria-label="Your team's code, from Full-Time's text"
            className={`${field} w-full`}
          />
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-gray-50 p-2 pl-4 dark:bg-white/5">
          <span className="min-w-0 flex-1 select-all break-words font-mono font-bold text-gray-900 dark:text-gray-50">{text}</span>
          <button onClick={() => copy(text, "text")} className="min-h-10 shrink-0 cursor-pointer rounded-xl bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700">
            {copied === "text" ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className={heading}>On the website or Matchday app</p>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => copy(faDetails(match, teamName, playerName), "details")} className={plain}>
            {copied === "details" ? "Copied" : "Copy Match Details"}
          </button>
          <a href={FULL_TIME} target="_blank" rel="noopener noreferrer" className={`${plain} grid place-items-center`}>
            Open Full-Time
          </a>
        </div>
      </div>

      {failed && <p role="alert" className="text-xs text-red-600 dark:text-red-400">That didn&apos;t copy. Press and hold the text to copy it yourself.</p>}
      <button
        onClick={() => onSent(score)}
        disabled={busy}
        className="min-h-10 w-full cursor-pointer rounded-xl border border-green-600 text-sm font-bold text-green-700 hover:bg-green-50 disabled:opacity-40 dark:border-green-400 dark:text-green-400 dark:hover:bg-green-400/10"
      >
        I&apos;ve Sent It
      </button>
    </section>
  );
}
