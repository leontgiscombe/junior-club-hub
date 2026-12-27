// Coach Admin → Posters & flyers: printable A5 flyers with a QR code, to put
// the hub in front of people — "Join [club] on the app" for the club's own
// families (noticeboards, the clubhouse, the touchline), and "Run your club
// on Grassroots Club Hub" for other clubs (from this club, by its name).
// Each prints on A5, or saves as a picture to share or print from a phone.
import Link from "next/link";
import QRCode from "qrcode";
import { TopBar } from "../../components/SettingsUI";
import ShareImage from "../../components/ShareImage";
import { readAccess, showCode } from "@/lib/access";
import { REFERRED_TRIAL_DAYS, TRIAL_DAYS } from "@/lib/billing";
import { BRAND_SITE } from "@/lib/brand";
import { getClub } from "@/lib/settings";
import { DEFAULT_TENANT, platformUrl, rootDomain, tenantUrl } from "@/lib/tenant";
import { coachViewer } from "../fixtures/load";
import Flyer, { FLYER_H, FLYER_W, type FlyerKind } from "./Flyer";
import PrintButton from "./PrintButton";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Posters & flyers – ${(await getClub()).name}` };
}

export default async function Promote({ searchParams }: { searchParams: Promise<{ flyer?: string }> }) {
  const v = await coachViewer("/admin/promote");
  const kind: FlyerKind = (await searchParams).flyer === "others" ? "others" : "club";
  const [club, access] = await Promise.all([getClub(), readAccess(v.tenant).catch(() => ({ code: null }))]);
  // where the QR code goes: the club's own join page (with its code), or the platform's site
  const site = platformUrl("/").startsWith("http") ? platformUrl("/") : `https://${BRAND_SITE}/`;
  // the other clubs' flyer goes through this club's referral link (app/admin/recommend), when it has one
  const referral = rootDomain() && v.tenant !== DEFAULT_TENANT ? platformUrl(`/signup?ref=${encodeURIComponent(v.tenant)}`) : "";
  const target = kind === "club" ? (access.code ? tenantUrl(v.tenant, `/join?code=${access.code}`) : tenantUrl(v.tenant, "/")) : referral || site;
  const url = target.startsWith("http") ? target : `https://${BRAND_SITE}${target}`;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 660, errorCorrectionLevel: "M" });
  const flyer = (
    <Flyer kind={kind} clubName={club.name} crest={club.crest.src} qr={qr} code={access.code ? showCode(access.code) : null} trialDays={referral ? REFERRED_TRIAL_DAYS : TRIAL_DAYS} />
  );
  const tab = (on: boolean) => `rounded-xl py-2 text-center text-sm font-bold ${on ? "bg-white shadow-sm dark:bg-[#2c2c2e]" : "text-gray-600 dark:text-gray-300"}`;
  const button = "press flex flex-1 items-center justify-center gap-2 rounded-2xl py-3.5 font-bold disabled:opacity-60";

  return (
    <main className="themed min-h-screen bg-[#f2f2f7] pb-28 text-gray-900 dark:bg-black dark:text-gray-50">
      {/* printing: only the flyer, on A5 */}
      <style>{`
        @media print {
          @page { size: A5 portrait; margin: 0; }
          body * { visibility: hidden !important; }
          .flyer-print, .flyer-print * { visibility: visible !important; }
          .flyer-print { position: fixed !important; inset: 0 !important; width: 148mm !important; height: 210mm !important; transform: none !important; }
          .flyer-print > div { transform: scale(calc(148 / 328.08)) !important; transform-origin: top left !important; }
        }
      `}</style>
      <TopBar title="Posters & Flyers" href="/admin" />
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-4">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-gray-200/70 p-1 dark:bg-white/10" role="tablist">
          <Link href="/admin/promote" replace role="tab" aria-selected={kind === "club"} className={tab(kind === "club")}>
            For our families
          </Link>
          <Link href="/admin/promote?flyer=others" replace role="tab" aria-selected={kind === "others"} className={tab(kind === "others")}>
            For other clubs
          </Link>
        </div>
        <p className="px-1 text-sm text-gray-500 dark:text-gray-400">
          {kind === "club"
            ? "For the clubhouse, noticeboards and the touchline: families scan the code to join your club's hub."
            : referral
              ? `Give it to other clubs — at games, tournaments and league meetings. Clubs that scan this code get ${REFERRED_TRIAL_DAYS} days free instead of ${TRIAL_DAYS}, and you get a free month when they subscribe.`
              : "Give it to other clubs — at games, tournaments and league meetings. The code goes to the website, where they can start a free trial."}
        </p>

        {/* the flyer, scaled to fit the screen */}
        <div className="overflow-hidden rounded-2xl shadow-lg" style={{ aspectRatio: `${FLYER_W} / ${FLYER_H}` }}>
          <div className="flyer-print relative h-full w-full [container-type:inline-size]">
            <div style={{ width: FLYER_W, height: FLYER_H, transform: "scale(var(--flyer-scale))", transformOrigin: "top left" }} className="[--flyer-scale:calc(100cqw/1240px)]">
              {flyer}
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <ShareImage
            label="Save or share"
            title={kind === "club" ? `Join ${club.name} on the app` : "Grassroots Club Hub flyer"}
            fileName={kind === "club" ? "join-our-club-flyer.png" : "club-hub-flyer.png"}
            width={FLYER_W}
            height={FLYER_H}
            className={`${button} bg-green-700 text-white`}
          >
            {flyer}
          </ShareImage>
          <PrintButton className={`${button} bg-white text-gray-900 shadow-sm dark:bg-[#1c1c1e] dark:text-gray-50`} />
        </div>
        <p className="px-1 text-xs text-gray-500 dark:text-gray-400">
          Prints on A5. From a phone, Save or share gives you the picture to print, post or send.
        </p>
      </div>
    </main>
  );
}
