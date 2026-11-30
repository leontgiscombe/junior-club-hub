// "Share result": a full-time picture of a played game — both sides, the
// score, the day and the ground, the club's crest and the "Made with" badge —
// for a coach or a family to post (app/components/ShareImage.tsx).
import type { Match } from "@/lib/matchStorage";
import { outcome } from "@/lib/record";
import { dayWords, kindLabel } from "@/lib/fixtureFormat";
import { MadeWith } from "@/lib/brand";
import ShareImage from "../components/ShareImage";

const SIZE = 1080;

export default function ShareResult({ match, teamName, crest, clubName }: { match: Match; teamName: string; crest: string; clubName: string }) {
  if (!match.resultLogged || match.calledOff || match.kind === "tournament") return null;
  const us = match.goals.length;
  const them = match.opponentGoals;
  // as the game was: the home side on the left
  const [left, right] = match.home || match.kind === "training" ? [teamName, match.opponent] : [match.opponent, teamName];
  const [l, r] = match.home || match.kind === "training" ? [us, them] : [them, us];
  const word = { W: "WIN", D: "DRAW", L: "FULL TIME" }[outcome(match)];
  const name = (n: string) => ({ fontSize: n.length > 30 ? 46 : n.length > 20 ? 54 : 62, fontWeight: 900, lineHeight: 1.05 });
  return (
    <ShareImage
      label="Share result"
      title={`${left} ${l}–${r} ${right}`}
      fileName={`result-${match.date}.png`}
      width={SIZE}
      height={SIZE}
      className="press flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-bold text-gray-900 shadow-sm disabled:opacity-60 dark:bg-[#1c1c1e] dark:text-gray-50"
    >
      <div
        style={{
          width: SIZE,
          height: SIZE,
          position: "relative",
          background: "linear-gradient(150deg, #15803d 0%, #064e3b 70%, #022c22 100%)",
          color: "white",
          fontFamily: "-apple-system, 'SF Pro Display', 'Helvetica Neue', Arial, sans-serif",
          display: "flex",
          flexDirection: "column",
          padding: 72,
          boxSizing: "border-box",
        }}
      >
        {/* light stripes, like a cut pitch */}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: i * 180, height: 90, background: "rgba(255,255,255,0.03)" }} />
        ))}
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 24 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={crest} alt="" style={{ width: 110, height: 110, objectFit: "contain" }} />
          <div>
            <div style={{ fontSize: 34, fontWeight: 800 }}>{clubName}</div>
            <div style={{ fontSize: 26, fontWeight: 600, opacity: 0.75, textTransform: "uppercase", letterSpacing: 2 }}>{kindLabel(match)}</div>
          </div>
        </div>

        <div style={{ position: "relative", marginTop: "auto", fontSize: 40, fontWeight: 900, letterSpacing: 8, color: "#fde047" }}>{word}</div>
        <div style={{ position: "relative", marginTop: 30, display: "flex", alignItems: "center", gap: 36 }}>
          <div style={{ flex: 1, ...name(left) }}>{left}</div>
          <div style={{ fontSize: 170, fontWeight: 900, fontVariantNumeric: "tabular-nums", lineHeight: 1, whiteSpace: "nowrap" }}>
            {l}–{r}
          </div>
          <div style={{ flex: 1, textAlign: "right", ...name(right) }}>{right}</div>
        </div>
        <div style={{ position: "relative", marginTop: 40, fontSize: 30, fontWeight: 600, opacity: 0.85 }}>
          {dayWords(match.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          {match.venue ? ` · ${match.venue}` : ""}
        </div>

        <div style={{ position: "relative", marginTop: "auto" }}>
          <MadeWith />
        </div>
      </div>
    </ShareImage>
  );
}
