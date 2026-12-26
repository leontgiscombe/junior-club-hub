"use client";

// Sending a logged result to FA Full-Time, in the Match Log's last step: the
// answer to Full-Time's text ready to send, or the details for its website,
// and a tick once it's gone (lib/faResult.ts). The number Full-Time texts from
// and how the league wants the answer are kept on the coach's own phone.
import { useEffect, useState } from "react";
import { CLUB } from "@/club.config";
import type { Match } from "@/lib/matchStorage";
import { faDetails, faScore, faText, isFaSent, smsLink, TEXT_STYLES, type TextStyle } from "@/lib/faResult";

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
  const [style, setStyle] = useState<TextStyle>("score");
  const [code, setCode] = useState("");
  const [number, setNumber] = useState("");
  // the text's set-up: open until there's a number to send to
  const [settingUp, setSettingUp] = useState(false);
  const [copied, setCopied] = useState("");
  const [failed, setFailed] = useState(false);

  // read after mount, so the server's page and the first render here agree
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    let hasNumber = false;
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}");
      if (TEXT_STYLES.some((s) => s.id === saved.style)) setStyle(saved.style);
      if (typeof saved.code === "string") setCode(saved.code);
      if (typeof saved.number === "string") {
        setNumber(saved.number);
        hasNumber = !!smsLink(saved.number, "");
      }
    } catch {}
    setSettingUp(!hasNumber);
  }, [storageKey]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const remember = (change: { style?: TextStyle; code?: string; number?: string }) => {
    const next = { style, code, number, ...change };
    setStyle(next.style);
    setCode(next.code);
    setNumber(next.number);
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
  const messages = smsLink(number, text);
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
        {!settingUp ? (
          <button onClick={() => setSettingUp(true)} className="cursor-pointer self-start text-xs font-semibold text-gray-500 underline dark:text-gray-400">
            Change the number or reply style
          </button>
        ) : (
          <>
            <label className="text-xs font-semibold text-gray-500 dark:text-gray-400">
              Number Full-Time texts you from
              <input
                type="tel"
                value={number}
                onChange={(e) => remember({ number: e.target.value })}
                maxLength={20}
                autoComplete="off"
                placeholder="Copy it from the text"
                className={`${field} mt-1 w-full font-normal`}
              />
              <span className="mt-1 block font-normal">Add it once and this device opens Messages with the reply filled in.</span>
            </label>
            <label className="text-xs font-semibold text-gray-500 dark:text-gray-400">
              How the text asks you to reply
              <select value={style} onChange={(e) => remember({ style: e.target.value as TextStyle })} className={`${field} mt-1 w-full font-normal`}>
                {TEXT_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {style !== "score" && (
              <label className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                Your team&apos;s code, from the text
                <input
                  value={code}
                  onChange={(e) => remember({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                  maxLength={12}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  className={`${field} mt-1 w-full font-normal`}
                />
              </label>
            )}
          </>
        )}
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
