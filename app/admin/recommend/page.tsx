// Coach Admin → Recommend a club: this club's referral link, what it gets
// the other club (a longer trial) and this one (a free month when they
// subscribe), and the clubs it has recommended so far (lib/tenants.ts).
import Link from "next/link";
import { TopBar } from "../../components/SettingsUI";
import { REFERRAL_REWARD_DAYS, REFERRED_TRIAL_DAYS, TRIAL_DAYS } from "@/lib/billing";
import { getClub } from "@/lib/settings";
import { DEFAULT_TENANT, platformUrl, rootDomain } from "@/lib/tenant";
import { getTenantRecord, referralsOf } from "@/lib/tenants";
import { coachViewer } from "../fixtures/load";
import ShareLink from "./ShareLink";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: `Recommend a club – ${(await getClub()).name}` };
}

const card = "rounded-3xl bg-white shadow-sm dark:bg-[#1c1c1e]";
const sub = "text-gray-500 dark:text-gray-400";

export default async function Recommend() {
  const v = await coachViewer("/admin/recommend");
  const club = await getClub();
  // only a club on the platform has a link (a single-club hub has no sign-up)
  const onPlatform = !!rootDomain() && v.tenant !== DEFAULT_TENANT;
  const [record, referred] = onPlatform ? await Promise.all([getTenantRecord(v.tenant), referralsOf(v.tenant)]) : [null, []];
  const url = platformUrl(`/signup?ref=${encodeURIComponent(v.tenant)}`);
  const earned = record?.billing?.bonusDays ?? 0;
  const founding = !!record && !record.billing;

  return (
    <main className="themed min-h-screen bg-[#f2f2f7] pb-28 text-gray-900 dark:bg-black dark:text-gray-50">
      <TopBar title="Recommend a club" href="/admin" />
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-4">
        <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-green-700 to-emerald-900 p-5 text-white shadow-sm">
          <p className="text-2xl font-extrabold leading-tight">Know another club that would use it?</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-white/12 p-3">
              <p className="text-3xl font-black">{REFERRED_TRIAL_DAYS} days</p>
              <p className="text-sm font-semibold opacity-85">free for them, instead of {TRIAL_DAYS}</p>
            </div>
            <div className="rounded-2xl bg-white/12 p-3">
              <p className="text-3xl font-black">1 month</p>
              <p className="text-sm font-semibold opacity-85">free for you, when they subscribe</p>
            </div>
          </div>
        </section>

        {!onPlatform ? (
          <div className={`${card} px-5 py-6 text-center text-sm ${sub}`}>Recommending clubs is for clubs on the Grassroots Club Hub website.</div>
        ) : (
          <>
            <section className="flex flex-col gap-2">
              <h2 className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Your link</h2>
              <div className={`${card} p-4`}>
                <ShareLink url={url} clubName={club.name} />
                <p className={`mt-3 text-xs ${sub}`}>
                  Send it to another club&apos;s coach or secretary. The QR code on your{" "}
                  <Link href="/admin/promote?flyer=others" className="font-semibold text-green-700 dark:text-green-400">
                    flyer for other clubs
                  </Link>{" "}
                  uses it too.
                </p>
              </div>
            </section>

            <section className="flex flex-col gap-2">
              <h2 className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Clubs you&apos;ve recommended</h2>
              {referred.length ? (
                <ul className={`${card} divide-y divide-gray-100 overflow-hidden dark:divide-white/10`}>
                  {referred.map((r) => (
                    <li key={r.name + r.joinedAt} className="flex items-center gap-3 px-4 py-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{r.name}</span>
                        <span className={`block text-xs ${sub}`}>
                          Joined {new Date(r.joinedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                          r.subscribed ? "bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-300" : "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300"
                        }`}
                      >
                        {r.subscribed ? "Subscribed · +1 month" : "On their free trial"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={`${card} px-5 py-6 text-center text-sm ${sub}`}>None yet. When a club signs up through your link, it shows here.</div>
              )}
            </section>

            <section className={`${card} px-4 py-3.5`}>
              <p className="font-bold">
                {earned ? `${Math.round(earned / REFERRAL_REWARD_DAYS)} free month${earned === REFERRAL_REWARD_DAYS ? "" : "s"} earned` : "No free months earned yet"}
              </p>
              <p className={`mt-0.5 text-sm ${sub}`}>
                {founding
                  ? "Your club never pays, but the clubs you recommend still get their longer trial."
                  : "Free months are added on to the end of your free trial or your paid plan, so none are lost while you're paying."}
              </p>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
