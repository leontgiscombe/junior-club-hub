// What a club pays: a 30-day free trial from signing up, then a plan by its
// number of teams. Founding clubs (here before trials) and any club the
// platform admin marks free never pay. Kept on the club's record
// (lib/tenants.ts); a club whose trial has ended without a plan is paused
// (lib/clubStatus.ts) — nothing deleted — until it subscribes. No server-only
// imports: the plans are shown on pages too.

export const TRIAL_DAYS = 30;
/** A club that signs up through another club's referral link (lib/referrals.ts) tries it for longer. */
export const REFERRED_TRIAL_DAYS = 60;
/** What the club that recommended it earns once the new club subscribes. */
export const REFERRAL_REWARD_DAYS = 30;

export const PLANS = {
  starter: { name: "Starter", teams: 3, monthly: 4.99, yearly: 49.99 },
  club: { name: "Club", teams: 10, monthly: 9.99, yearly: 99.99 },
  large: { name: "Large Club", teams: Infinity, monthly: 14.99, yearly: 149.99 },
} as const;
export type PlanId = keyof typeof PLANS;
export const PLAN_IDS = Object.keys(PLANS) as PlanId[];

export const price = (n: number) => `£${n.toFixed(2)}`;
export const teamsLabel = (p: PlanId) => (PLANS[p].teams === Infinity ? "Unlimited teams" : `Up to ${PLANS[p].teams} teams`);

/** The plan a club with `teams` teams needs. */
export function planForTeams(teams: number): PlanId {
  return PLAN_IDS.find((p) => teams <= PLANS[p].teams) ?? "large";
}

/**
 * Who a club pays through: the App Store app (In-App Purchase) or the website
 * (RevenueCat Web Billing, through Stripe) — both kept by RevenueCat
 * (lib/revenuecat.ts) — or "manual", a plan the platform admin set by hand.
 */
export type BillingSource = "apple" | "google" | "web" | "manual";

/**
 * A store product's plan. Products are named "<anything>.<plan>.<period>",
 * e.g. "uk.co.grassrootsclubhub.club.monthly" or "starter_yearly"; null for
 * anything else.
 */
export function planFromProduct(id: string): PlanId | null {
  // App Store "uk.co.….starter.monthly"; Google Play "<product>:starter-monthly" (product:base plan)
  const m = /(?:^|[._:-])(starter|club|large)[._-](monthly|yearly)$/.exec(id);
  return m ? (m[1] as PlanId) : null;
}

export type Billing = {
  /** when the free trial ends (set when the club signs up) */
  trialEndsAt?: string;
  /** never pays: a founding club, or one the platform admin chose */
  free?: { reason: string };
  /** subscribed: on this plan, paid up to this date */
  plan?: PlanId;
  paidUntil?: string;
  /** who the plan is paid through */
  source?: BillingSource;
  /** a store subscription that's been cancelled: it ends at paidUntil */
  cancelled?: boolean;
  /** a store subscription whose last payment failed (the store is retrying) */
  billingIssue?: boolean;
  /** the trial reminders already emailed (days left: 7, 1) */
  reminded?: number[];
  /**
   * Free days earned by recommending other clubs (lib/referrals.ts). They're
   * used once the trial and any paid time have run out — added on the end —
   * so a club that's paying through the App Store loses none of them.
   */
  bonusDays?: number;
};

export type BillingState =
  | { kind: "free"; reason: string }
  | { kind: "paid"; plan: PlanId; until: string }
  | { kind: "trial"; endsAt: string; daysLeft: number }
  | { kind: "ended"; endedAt: string };

const DAY = 86400_000;

/** Where a club stands. A record with no billing at all is a founding club. */
export function billingState(billing: Billing | undefined, now = Date.now()): BillingState {
  if (!billing) return { kind: "free", reason: "Founding club" };
  if (billing.free) return { kind: "free", reason: billing.free.reason };
  if (billing.plan && billing.paidUntil && Date.parse(billing.paidUntil) > now) return { kind: "paid", plan: billing.plan, until: billing.paidUntil };
  // the free time: the trial, or after the last paid day, with any days earned by recommending clubs on the end
  const trialEnd = billing.trialEndsAt ? Date.parse(billing.trialEndsAt) : 0;
  const paidEnd = billing.paidUntil ? Date.parse(billing.paidUntil) : 0;
  const from = Math.max(trialEnd, paidEnd);
  const end = from + (billing.bonusDays ?? 0) * DAY;
  if (end > now) return { kind: "trial", endsAt: new Date(end).toISOString(), daysLeft: Math.ceil((end - now) / DAY) };
  return { kind: "ended", endedAt: from ? new Date(end).toISOString() : new Date(now).toISOString() };
}

/** A new club's billing: the free trial, from now. */
export function newTrial(now = Date.now(), days = TRIAL_DAYS): Billing {
  return { trialEndsAt: new Date(now + days * DAY).toISOString() };
}

/** How many teams the club may have while subscribed (a trial or a free club has no limit). */
export function teamLimit(state: BillingState): number {
  return state.kind === "paid" ? PLANS[state.plan].teams : Infinity;
}

/** Where a club stands, in a few words: "Free trial · 23 days left", "Club plan", "Free", "Trial ended". */
/** The plan in a sentence, with no prices: for Settings → Plan inside the App Store app. */
export function planDetail(state: BillingState): string {
  const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  if (state.kind === "trial")
    return `Free trial: ${state.daysLeft} day${state.daysLeft === 1 ? "" : "s"} left, until ${date(state.endsAt)}.`;
  if (state.kind === "paid") return `On the ${PLANS[state.plan].name} plan, up to ${PLANS[state.plan].teams === Infinity ? "any number of" : PLANS[state.plan].teams} teams, until ${date(state.until)}.`;
  if (state.kind === "free") return "Your club uses the hub free.";
  return "Free trial ended. Every record is kept.";
}

export function planSummary(state: BillingState): string {
  if (state.kind === "trial") return `Free trial · ${state.daysLeft} day${state.daysLeft === 1 ? "" : "s"} left`;
  if (state.kind === "paid") return `${PLANS[state.plan].name} plan`;
  if (state.kind === "free") return "Free";
  return "Trial ended";
}
