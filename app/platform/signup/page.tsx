import Link from "next/link";
import { PLATFORM_NAME, rootDomain } from "@/lib/tenant";
import SignupForm from "./SignupForm";
import { inApp } from "@/lib/inAppServer";
import { getTenantRecord } from "@/lib/tenants";
import { REFERRED_TRIAL_DAYS, TRIAL_DAYS } from "@/lib/billing";

export const metadata = { title: `Start Your Club – ${PLATFORM_NAME}` };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  // through another club's referral link: who recommended it, and the longer trial
  const ref = String((await searchParams).ref ?? "").toLowerCase();
  const referrer = ref ? await getTenantRecord(ref).catch(() => null) : null;
  return (
    <main className="min-h-screen bg-gray-50 px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="mx-auto max-w-md">
        {/* back, as a round button like the app's other screens, clear of the phone's status bar */}
        <Link
          href="/"
          aria-label={`Back to ${PLATFORM_NAME}`}
          className="grid h-12 w-12 place-items-center rounded-full bg-white text-gray-900 shadow-md ring-1 ring-black/5 hover:bg-gray-50"
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className="mt-5 text-3xl font-extrabold text-gray-900">Start Your Club</h1>
        <p className="mt-1 text-gray-500">Your club&apos;s own hub, ready in a minute.</p>
        {referrer && (
          <p className="mt-4 rounded-2xl bg-green-50 px-4 py-3 text-sm font-semibold text-green-900 ring-1 ring-green-200">
            🎉 Recommended by {referrer.name}: you get {REFERRED_TRIAL_DAYS} days free instead of {TRIAL_DAYS}.
          </p>
        )}
        <div className="mt-6 rounded-3xl border border-gray-200 bg-white p-6 shadow-lg">
          <SignupForm
            rootDomain={rootDomain() || "your-domain"}
            appView={await inApp()}
            referredBy={referrer ? { id: referrer.id, name: referrer.name } : undefined}
            trialDays={referrer ? REFERRED_TRIAL_DAYS : TRIAL_DAYS}
          />
        </div>
      </div>
    </main>
  );
}
