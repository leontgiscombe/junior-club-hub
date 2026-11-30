// The flyers (Coach Admin → Posters & flyers), A5 portrait, drawn at
// 1240 × 1748 (A5 at 150 dpi) so the same card prints and saves as a picture:
//   club:   "Join Pudsey Juniors on the app" — for the club's own families,
//           with a QR code to its join page
//   others: "Run your club on Grassroots Club Hub" — for other clubs, with a
//           QR code to the platform's site, recommended by this club
import { MadeWith, BRAND_NAME, BRAND_SITE } from "@/lib/brand";

export const FLYER_W = 1240;
export const FLYER_H = 1748;

export type FlyerKind = "club" | "others";

const POINTS: Record<FlyerKind, [string, string][]> = {
  club: [
    ["📅", "Fixtures, meet times and the map — say who's coming with one tap"],
    ["🏆", "Results, Player of the Month and season awards"],
    ["⚽", "Training plans and the players' own Training Hub"],
    ["👕", "Kit sizes and requests, without the forms"],
  ],
  others: [
    ["📅", "Fixtures from FA Full-Time, sent to parents to say who's coming"],
    ["🔔", "Automatic reminders, line-ups and coaches' availability"],
    ["🏆", "Results, stats, Player of the Month and season awards"],
    ["💷", "Subs, kit sizes and the club's money, all in one place"],
  ],
};

export default function Flyer({
  kind,
  clubName,
  crest,
  qr,
  code,
  trialDays,
}: {
  kind: FlyerKind;
  clubName: string;
  crest: string;
  /** the QR code, as a data: URL */
  qr: string;
  /** the club's join code ("K7Q-M3X"), if it has one */
  code: string | null;
  trialDays: number;
}) {
  const club = kind === "club";
  return (
    <div
      style={{
        width: FLYER_W,
        height: FLYER_H,
        position: "relative",
        overflow: "hidden",
        background: club ? "linear-gradient(165deg, #15803d 0%, #064e3b 60%, #022c22 100%)" : "linear-gradient(165deg, #0f172a 0%, #064e3b 100%)",
        color: "white",
        fontFamily: "-apple-system, 'SF Pro Display', 'Helvetica Neue', Arial, sans-serif",
        padding: 96,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <div key={i} style={{ position: "absolute", left: 0, right: 0, top: i * 200, height: 100, background: "rgba(255,255,255,0.03)" }} />
      ))}

      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 32 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={crest} alt="" style={{ width: 170, height: 170, objectFit: "contain" }} />
        {/* the other clubs' flyer is this club's recommendation */}
        <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1.15 }}>{club ? clubName : `${clubName} recommends`}</div>
      </div>

      <div style={{ position: "relative", marginTop: 70, fontSize: 104, fontWeight: 900, lineHeight: 1.0, letterSpacing: -2 }}>
        {club ? (
          <>
            Join <span style={{ color: "#fde047" }}>{clubName}</span> on the app
          </>
        ) : (
          <>
            Run your club on <span style={{ color: "#fde047" }}>{BRAND_NAME}</span>
          </>
        )}
      </div>
      <div style={{ position: "relative", marginTop: 28, fontSize: 38, fontWeight: 600, opacity: 0.85 }}>
        {club ? "Everything about your child's team, in one place." : "Everything a junior football club needs, for coaches, parents and players."}
      </div>

      <div style={{ position: "relative", marginTop: 48, marginBottom: 48, display: "flex", flexDirection: "column", gap: 22 }}>
        {POINTS[kind].map(([icon, text]) => (
          <div key={text} style={{ display: "flex", alignItems: "center", gap: 24, fontSize: 36, fontWeight: 600 }}>
            <span style={{ width: 76, height: 76, flexShrink: 0, borderRadius: 20, background: "rgba(255,255,255,0.12)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 42 }}>
              {icon}
            </span>
            <span>{text}</span>
          </div>
        ))}
      </div>

      {/* the QR code, and how else to get there */}
      <div style={{ position: "relative", marginTop: "auto", display: "flex", alignItems: "center", gap: 48, padding: 40, borderRadius: 40, background: "white", color: "#0f172a" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="" style={{ width: 330, height: 330, flexShrink: 0 }} />
        <div>
          <div style={{ fontSize: 50, fontWeight: 900, lineHeight: 1.05 }}>{club ? "Scan to join" : "Scan to start"}</div>
          {club ? (
            <div style={{ marginTop: 18, fontSize: 30, fontWeight: 600, lineHeight: 1.35, color: "#334155" }}>
              Or go to <b>{BRAND_SITE}</b>
              {code ? (
                <>
                  {" "}and enter the club code <b style={{ fontSize: 36, letterSpacing: 3, color: "#15803d" }}>{code}</b>
                </>
              ) : (
                <> and find {clubName}</>
              )}
              <br />
              Also on the App Store: search <b>“{BRAND_NAME}”</b>
            </div>
          ) : (
            <div style={{ marginTop: 18, fontSize: 30, fontWeight: 600, lineHeight: 1.35, color: "#334155" }}>
              Or go to <b>{BRAND_SITE}</b>
              <br />
              <b style={{ color: "#15803d" }}>{trialDays} days free, no card needed.</b> Then from £4.99 a month for the whole club.

            </div>
          )}
        </div>
      </div>

      <div style={{ position: "relative", marginTop: 40 }}>
        <MadeWith scale={1.15} />
      </div>
    </div>
  );
}
