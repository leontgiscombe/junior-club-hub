"use client";

// Pick a player from a sheet of the squad's names, big enough to tap at the
// side of a pitch: who scored, who set it up, who won an award.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import NoTabBar from "./NoTabBar";

const choice = "press flex min-h-12 items-center justify-center rounded-2xl px-3 py-2 text-center text-[15px] font-semibold leading-tight cursor-pointer";

export default function PlayerSheet({
  title,
  hint,
  players,
  value,
  none,
  onPick,
  onBack,
  onRemove,
  onClose,
}: {
  title: string;
  hint?: string;
  players: { id: string; name: string }[];
  /** the player chosen now, if any */
  value?: string;
  /** the button for nobody ("No Assist") */
  none: string;
  /** a player's id, or "" for nobody */
  onPick: (id: string) => void;
  onBack?: () => void;
  onRemove?: { label: string; run: () => void };
  onClose: () => void;
}) {
  const [shown, setShown] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const id = requestAnimationFrame(() => {
      setShown(true);
      sheet.current?.focus();
    });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKey);
      from?.focus?.();
    };
  }, []);

  return createPortal(
    <div className={`themed fixed inset-0 z-50 flex items-end justify-center bg-black/40 transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`} onClick={onClose}>
      <NoTabBar />
      <div
        ref={sheet}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[85dvh] w-full max-w-xl flex-col rounded-t-3xl bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 text-gray-900 shadow-xl transition-transform duration-200 focus:outline-none dark:bg-[#1c1c1e] dark:text-gray-50 ${shown ? "translate-y-0" : "translate-y-full"}`}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-gray-300 dark:bg-white/20" aria-hidden />
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold">{title}</h2>
            {hint && <p className="text-sm text-gray-500 dark:text-gray-400">{hint}</p>}
          </div>
          <button type="button" onClick={onBack ?? onClose} className="-mr-2 -mt-1 min-h-11 shrink-0 cursor-pointer px-2 text-[15px] font-semibold text-green-700 dark:text-green-400">
            {onBack ? "Back" : "Cancel"}
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto">
          <button type="button" onClick={() => onPick("")} className={`${choice} mb-2 w-full border border-gray-200 text-gray-700 dark:border-white/15 dark:text-gray-200`}>
            {none}
          </button>
          <div className="grid grid-cols-2 gap-2">
            {players.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === value}
                onClick={() => onPick(p.id)}
                className={`${choice} ${p.id === value ? "bg-green-700 text-white" : "bg-gray-100 text-gray-900 dark:bg-white/10 dark:text-gray-50"}`}
              >
                <span className="line-clamp-2 break-words">{p.name}</span>
              </button>
            ))}
          </div>
          {onRemove && (
            <button type="button" onClick={onRemove.run} className={`${choice} mt-2 w-full text-red-600 dark:text-red-400`}>
              {onRemove.label}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
