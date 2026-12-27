// The clubs on the platform: each one's web address (its id), name, contact
// email and coach password (scrypt-hashed, never stored as typed). Kept in one
// platform-wide record outside every club's own data. Server only.
import { sharedMap } from "./shared";
import { REFERRAL_REWARD_DAYS, REFERRED_TRIAL_DAYS, TRIAL_DAYS, billingState, newTrial, type Billing } from "./billing";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { changeField } from "./atomic";
import { rawKv } from "./kv";
import { releaseCode } from "./members";
import { DEFAULT_TENANT, RESERVED, TENANT_ID } from "./tenant";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const TENANTS_KEY = "platform:tenants";

export type TenantRecord = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  passwordSalt: string;
  passwordHash: string;
  /** signed up with accounts only: the club never had a coach password anyone knows */
  noPassword?: true;
  /** paused by the platform admin: its hub shows a "paused" page; nothing is deleted */
  paused?: { at: string; reason?: string };
  /** the free trial and plan (lib/billing.ts); none at all: a founding club, which never pays */
  billing?: Billing;
  /** the team the person who signed the club up coaches (its slug): their account takes it the first time they sign in (lib/people.ts) */
  ownerTeam?: string;
  /** signed up through another club's referral link: that club's id (lib/referrals.ts) */
  referredBy?: string;
  /** when the club that referred it was given its free month — once, when this one first subscribed */
  referralRewardedAt?: string;
};

/** A club as the public can see it (find-your-club): no email or password. */
export type PublicTenant = { id: string; name: string };

async function hash(password: string, salt: Buffer): Promise<string> {
  return (await scrypt(password, salt, 32)).toString("base64");
}

export async function getTenantRecord(id: string): Promise<TenantRecord | null> {
  if (id === DEFAULT_TENANT) return null;
  const kv = await rawKv();
  if (!kv) return null;
  const raw = await kv.hget<TenantRecord | string>(TENANTS_KEY, id);
  if (!raw) return null;
  return typeof raw === "string" ? (JSON.parse(raw) as TenantRecord) : raw;
}

export async function listTenants(): Promise<PublicTenant[]> {
  const kv = await rawKv();
  if (!kv) return [];
  const all = (await kv.hgetall<Record<string, TenantRecord | string>>(TENANTS_KEY)) ?? {};
  return Object.values(all)
    .map((r) => (typeof r === "string" ? (JSON.parse(r) as TenantRecord) : r))
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Why a web address can't be used, or null if it's free. */
export async function addressProblem(id: string): Promise<string | null> {
  if (!TENANT_ID.test(id)) return "Use 1–32 lowercase letters, numbers or dashes";
  if (RESERVED.has(id)) return "That address is reserved";
  if (await getTenantRecord(id)) return "That address is already taken";
  return null;
}

/** Add a club. Returns false if its address was taken meanwhile. */
export async function createTenant(input: { id: string; name: string; email: string; password?: string; ownerTeam?: string; referredBy?: string }): Promise<boolean> {
  const kv = await rawKv();
  if (!kv) throw new Error("Storage isn't set up");
  const salt = randomBytes(16);
  const record: TenantRecord = {
    id: input.id,
    name: input.name,
    email: input.email,
    createdAt: new Date().toISOString(),
    passwordSalt: salt.toString("base64"),
    // clubs signed up with accounts have no coach password: a random one nobody knows
    passwordHash: await hash(input.password || randomBytes(24).toString("base64url"), salt),
    ...(input.password ? {} : { noPassword: true as const }),
    // recommended by another club: a longer trial
    billing: newTrial(Date.now(), input.referredBy ? REFERRED_TRIAL_DAYS : TRIAL_DAYS),
    ...(input.ownerTeam ? { ownerTeam: input.ownerTeam } : {}),
    ...(input.referredBy ? { referredBy: input.referredBy } : {}),
  };
  const added = (await kv.hsetnx(TENANTS_KEY, input.id, JSON.stringify(record))) === 1;
  if (added) known.delete(input.id);
  return added;
}

/** Whether `password` is the club's coach password. */
export async function checkTenantPassword(record: TenantRecord, password: string): Promise<boolean> {
  if (!password) return false;
  const got = Buffer.from(await hash(password, Buffer.from(record.passwordSalt, "base64")));
  const want = Buffer.from(record.passwordHash);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Every club with data: the default one and each signed-up club. */
export async function allTenantIds(): Promise<string[]> {
  return [DEFAULT_TENANT, ...(await listTenants()).map((t) => t.id)];
}

// Whether a club exists, remembered for a minute so every request doesn't
// look it up.
const known = sharedMap<{ exists: boolean; at: number }>("tenants");

export async function tenantExists(id: string): Promise<boolean> {
  if (id === DEFAULT_TENANT) return true;
  const hit = known.get(id);
  if (hit && Date.now() - hit.at < 60_000) return hit.exists;
  const exists = !!(await getTenantRecord(id));
  known.set(id, { exists, at: Date.now() });
  return exists;
}

/** Change a club's record as it's stored now, so nobody else's change to it is lost (lib/atomic.ts). */
async function changeRecord(id: string, change: (record: TenantRecord) => TenantRecord | undefined): Promise<void> {
  let found = false;
  await changeField(TENANTS_KEY, id, (stored) => {
    found = stored !== null;
    const next = stored === null ? undefined : change(JSON.parse(stored) as TenantRecord);
    return next && JSON.stringify(next);
  });
  if (!found) throw new Error("No such club");
}

/** Give a club a new coach password. */
export async function setTenantPassword(id: string, password: string): Promise<void> {
  const salt = randomBytes(16);
  const passwordHash = await hash(password, salt);
  await changeRecord(id, (record) => ({ ...record, passwordSalt: salt.toString("base64"), passwordHash }));
}

/** Change a club's trial or plan (lib/billing.ts): `change` is merged in; null fields are removed. */
export async function setTenantBilling(id: string, change: { [K in keyof Billing]?: Billing[K] | null }): Promise<Billing> {
  const done: { billing: Billing; referrer?: string } = { billing: {} };
  await changeRecord(id, (record) => {
    // a founding club given a trial or plan starts from what it had: nothing
    const billing: Billing = { ...(record.billing ?? {}) };
    for (const [k, v] of Object.entries(change) as [keyof Billing, unknown][]) {
      if (v === null) delete billing[k];
      else (billing as Record<string, unknown>)[k] = v;
    }
    // the first time a club that was recommended subscribes, the club that recommended it earns a free month
    const reward = !!record.referredBy && !record.referralRewardedAt && billingState(billing).kind === "paid";
    done.billing = billing;
    done.referrer = reward ? record.referredBy : undefined;
    // a founding club (no billing) that ends up with nothing set stays a founding club
    if (!record.billing && !Object.keys(billing).length) return undefined;
    return { ...record, billing, ...(reward ? { referralRewardedAt: new Date().toISOString() } : {}) };
  });
  if (done.referrer && (await getTenantRecord(done.referrer))) {
    await changeRecord(done.referrer, (referrer) =>
      referrer.billing
        ? { ...referrer, billing: { ...referrer.billing, bonusDays: (referrer.billing.bonusDays ?? 0) + REFERRAL_REWARD_DAYS } }
        : undefined,
    );
  }
  return done.billing;
}

/** The clubs `id` has recommended that signed up, newest first. */
export async function referralsOf(id: string): Promise<{ name: string; joinedAt: string; subscribed: boolean }[]> {
  const kv = await rawKv();
  if (!kv) return [];
  const all = (await kv.hgetall<Record<string, unknown>>(TENANTS_KEY)) ?? {};
  return Object.values(all)
    .map((v) => (typeof v === "string" ? (JSON.parse(v) as TenantRecord) : (v as TenantRecord)))
    .filter((t) => t.referredBy === id)
    .map((t) => ({ name: t.name, joinedAt: t.createdAt, subscribed: !!t.referralRewardedAt }))
    .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
}

/** Pause a club (its hub shows a "paused" page, its data kept), or (null) bring it back. */
export async function setTenantPaused(id: string, paused: { at: string; reason?: string } | null): Promise<void> {
  await changeRecord(id, (record) => {
    const next: TenantRecord = { ...record };
    if (paused) next.paused = paused;
    else delete next.paused;
    return next;
  });
}

/** Change a club's contact email. */
export async function setTenantEmail(id: string, email: string): Promise<void> {
  await changeRecord(id, (record) => ({ ...record, email }));
}

// Password-reset links: a random token, valid for an hour and once only. Only
// its SHA-256 is stored, so the database never holds a working link.
const RESET_TTL_SECONDS = 3600;
const resetKey = (token: string) => `platform:reset:${createHash("sha256").update(token).digest("hex")}`;

export async function createResetToken(tenant: string): Promise<string> {
  const kv = await rawKv();
  if (!kv) throw new Error("Storage isn't set up");
  const token = randomBytes(32).toString("base64url");
  await kv.set(resetKey(token), tenant, { ex: RESET_TTL_SECONDS });
  return token;
}

/** The club a reset token is for, if it's still valid; it can't be used again. */
export async function redeemResetToken(token: string): Promise<string | null> {
  const kv = await rawKv();
  if (!kv || !token) return null;
  const tenant = await kv.getdel<string>(resetKey(token));
  return typeof tenant === "string" ? tenant : null;
}

/** Whether a reset token is still valid, without using it up. */
export async function resetTokenTenant(token: string): Promise<string | null> {
  const kv = await rawKv();
  if (!kv || !token) return null;
  const tenant = await kv.get<string>(resetKey(token));
  return typeof tenant === "string" ? tenant : null;
}

/** Every club as the platform's admin sees it: no password details. */
export type AdminTenant = Omit<TenantRecord, "passwordSalt" | "passwordHash">;

export async function listTenantsForAdmin(): Promise<AdminTenant[]> {
  const kv = await rawKv();
  if (!kv) return [];
  const all = (await kv.hgetall<Record<string, TenantRecord | string>>(TENANTS_KEY)) ?? {};
  return Object.values(all)
    .map((r) => (typeof r === "string" ? (JSON.parse(r) as TenantRecord) : r))
    .map(({ id, name, email, createdAt, paused, billing }) => ({ id, name, email, createdAt, ...(paused ? { paused } : {}), ...(billing ? { billing } : {}) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Remove a club and everything stored for it (every key under its prefix).
 * Returns how many keys were deleted, or null if there's no such club.
 */
export async function deleteTenant(id: string): Promise<number | null> {
  const kv = await rawKv();
  if (!kv) throw new Error("Storage isn't set up");
  if (!TENANT_ID.test(id) || !(await getTenantRecord(id))) return null;
  // its join code stops working, then it's taken off the list, so nothing new
  // is written while its data goes
  await releaseCode(id);
  await kv.hdel(TENANTS_KEY, id);
  known.delete(id);
  // its children's devices are signed in outside the club's keys: sign them
  // out, so they don't open a new club that takes the address later
  const { removeClubPlayerDevices } = await import("./playerDevices");
  await removeClubPlayerDevices(id).catch((e) => console.error("Deleting a club's player devices", e));
  let deleted = 0;
  let cursor: string | number = 0;
  do {
    const [next, keys]: [string | number, string[]] = await kv.scan(cursor, { match: `t:${id}:*`, count: 500 });
    if (keys.length) deleted += await kv.del(...keys);
    cursor = next;
  } while (String(cursor) !== "0");
  return deleted;
}
