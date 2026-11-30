// The platform's name and web address, and the "Made with" badge that goes on
// every image the hub makes for sharing (Player of the Month, results,
// line-ups): each one shared on WhatsApp or Facebook shows other clubs where
// it came from. Inline styles, so html-to-image draws it exactly. Safe in the
// browser and on the server.
export const BRAND_NAME = process.env.NEXT_PUBLIC_PLATFORM_NAME || "Grassroots Club Hub";
/** "grassroots-club-hub.co.uk": the address people type. */
export const BRAND_SITE = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "grassroots-club-hub.co.uk")
  .replace(/^[a-z]+:\/\//, "")
  .replace(/^www\./, "")
  .replace(/\/.*$/, "");

/** The badge: a ball, "Made with Grassroots Club Hub" and the address. `scale` 1 suits a 1080-wide image. */
export function MadeWith({ scale = 1, dark = true }: { scale?: number; dark?: boolean }) {
  const s = (n: number) => Math.round(n * scale);
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: s(12),
        padding: `${s(10)}px ${s(20)}px ${s(10)}px ${s(12)}px`,
        borderRadius: 999,
        background: dark ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.9)",
        color: dark ? "#fff" : "#111827",
        fontFamily: "-apple-system, 'SF Pro Text', 'Helvetica Neue', Arial, sans-serif",
        lineHeight: 1.1,
        whiteSpace: "nowrap",
      }}
    >
      <svg width={s(34)} height={s(34)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="m12 7 4 3-1.5 4.5h-5L8 10z" />
        <path d="M12 3v4M21 10l-5 0M3 10h5M9.5 14.5 7 19M14.5 14.5 17 19" />
      </svg>
      <span>
        <span style={{ display: "block", fontSize: s(16), opacity: 0.8 }}>Made with</span>
        <span style={{ display: "block", fontSize: s(22), fontWeight: 800 }}>
          {BRAND_NAME} <span style={{ fontWeight: 600, opacity: 0.85 }}>· {BRAND_SITE}</span>
        </span>
      </span>
    </div>
  );
}
