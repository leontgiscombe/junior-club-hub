// The club's settings in the database: the identity changes saved on Coach
// Admin → Settings, the teams and the uploaded pictures (crest and kit). Server only. Reads take
// the club from the request unless one is named (the reminders job goes
// through every club); on the platform's own site they give the defaults.
import { cache } from "react";
import { sharedMap } from "./shared";
import { redirect } from "next/navigation";
import { CLUB } from "@/club.config";
import {
  DEFAULT_CLUB,
  DEFAULT_KIT_IMAGE,
  DEFAULT_TEAMS,
  cleanChanges,
  cleanTeams,
  type Club,
  type ClubChanges,
  type Feature,
  type Team,
} from "./clubSettings";
import { changeValue } from "./atomic";
import { getKv, keyPrefix } from "./kv";
import { getTenant, requireTenant } from "./tenant";
import { tenantExists } from "./tenants";

const CHANGES_KEY = `${CLUB.storagePrefix}:settings:club`;
const TEAMS_KEY = `${CLUB.storagePrefix}:settings:teams`;

/** The pictures a club can upload: its crest and its kit. */
export type ImageSlot = "crest" | "kit";
// each picture, and its size and date without the image, for building each page
const IMAGE_KEYS: Record<ImageSlot, { data: string; info: string }> = {
  crest: { data: `${CLUB.storagePrefix}:settings:crest`, info: `${CLUB.storagePrefix}:settings:crest-info` },
  kit: { data: `${CLUB.storagePrefix}:settings:kit-image`, info: `${CLUB.storagePrefix}:settings:kit-image-info` },
};

/** An uploaded picture: the image itself (base64) and its size. */
export type StoredImage = { type: string; data: string; width: number; height: number; updatedAt: string };
export type StoredCrest = StoredImage;

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
// the crest is small; the kit picture is a wide photo (both are shrunk in the browser first)
const MAX_BYTES: Record<ImageSlot, number> = { crest: 400 * 1024, kit: 600 * 1024 };
const MAX_SIDE: Record<ImageSlot, number> = { crest: 2000, kit: 2400 };

/**
 * A crest or kit picture as sent (a data: URL and its size), checked: a PNG,
 * JPEG or WebP, a believable size and not too big. In Settings and sign-up.
 */
export function checkImage(slot: ImageSlot, input: { image?: unknown; width?: unknown; height?: unknown } | null | undefined): StoredImage | { error: string } {
  const match = typeof input?.image === "string" ? /^data:([\w/+.-]+);base64,(.+)$/.exec(input.image) : null;
  const width = Number(input?.width), height = Number(input?.height);
  if (!match || !IMAGE_TYPES.includes(match[1])) return { error: "Use a PNG, JPEG or WebP image" };
  if (!(width > 0 && height > 0 && width <= MAX_SIDE[slot] && height <= MAX_SIDE[slot])) {
    return { error: "That image's size doesn't look right" };
  }
  if (Buffer.byteLength(match[2], "base64") > MAX_BYTES[slot]) return { error: "That image is too big — try a smaller one" };
  return { type: match[1], data: match[2], width: Math.round(width), height: Math.round(height), updatedAt: new Date().toISOString() };
}

/** The database for `tenant`, or the request's club; null when there's no club. */
async function kvFor(tenant?: string) {
  const t = tenant ?? (await getTenant());
  return t && (await tenantExists(t)) ? getKv(t) : null;
}

// Every page reads the club's settings, teams and picture details, and they
// rarely change, so this server keeps each one for a short while rather than
// asking the database on every tap. A save here forgets the club's at once;
// another server (a preview's) sees the change within KEEP_MS.
const KEEP_MS = 30_000;
const kept = sharedMap<{ at: number; value: Promise<unknown> }>("settings");

/** `key` from the club's database, kept for KEEP_MS; a failed read isn't kept. */
async function keptGet<T>(tenant: string | undefined, key: string): Promise<T | null> {
  const t = tenant ?? (await getTenant());
  const kv = await kvFor(t ?? undefined);
  if (!kv) return null;
  const id = `${t}|${key}`;
  const hit = kept.get(id);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value as Promise<T | null>;
  const value = kv.get<T>(key).then((v) => v ?? null);
  kept.set(id, { at: Date.now(), value });
  value.catch(() => kept.delete(id));
  return value;
}

/** Forget what this server keeps of a club's settings: after it saves them, restores them or deletes the club. */
export async function forgetClubSettings(tenant?: string): Promise<void> {
  const t = tenant ?? (await getTenant());
  for (const id of kept.keys()) if (id.startsWith(`${t}|`)) kept.delete(id);
}


export async function getClubChanges(tenant?: string): Promise<ClubChanges> {
  try {
    return cleanChanges(await keptGet(tenant, CHANGES_KEY));
  } catch {
    return {};
  }
}

export async function saveClubChanges(changes: ClubChanges, tenant?: string): Promise<void> {
  const kv = await getKv(tenant);
  if (!kv) throw new Error("Storage isn't set up");
  await kv.set(CHANGES_KEY, cleanChanges(changes));
  await forgetClubSettings(tenant);
}

export async function getImageInfo(slot: ImageSlot, tenant?: string): Promise<Omit<StoredImage, "data"> | null> {
  try {
    return await keptGet<Omit<StoredImage, "data">>(tenant, IMAGE_KEYS[slot].info);
  } catch {
    return null;
  }
}

export async function getImage(slot: ImageSlot): Promise<StoredImage | null> {
  const kv = await kvFor();
  if (!kv) return null;
  try {
    return (await kv.get<StoredImage>(IMAGE_KEYS[slot].data)) ?? null;
  } catch {
    return null;
  }
}

/** Save an uploaded picture, or remove it (null) to go back to the default. */
export async function saveImage(slot: ImageSlot, image: StoredImage | null, tenant?: string): Promise<void> {
  const kv = await getKv(tenant);
  if (!kv) throw new Error("Storage isn't set up");
  const keys = IMAGE_KEYS[slot];
  if (image) {
    const { type, width, height, updatedAt } = image;
    await kv.set(keys.data, image);
    await kv.set(keys.info, { type, width, height, updatedAt });
  } else {
    await kv.del(keys.data, keys.info);
  }
  await forgetClubSettings(tenant);
}

export const getCrest = () => getImage("crest");

/**
 * The club as every page shows it: club.config.ts with the saved changes and
 * crest laid over it. Read once per request.
 */
export const getClub = cache(async (): Promise<Club> => {
  const { club } = await getClubWithIcons();
  return club;
});

/** The home-screen icons: made from the uploaded crest, or the defaults in public/. */
export type ClubIcons = { icon: string; apple: string; large: string };

export const getClubWithIcons = cache(() => clubWithIcons());

/** A named club's settings (outside a request for it, like the reminders job). */
export async function getClubFor(tenant: string): Promise<Club> {
  return (await clubWithIcons(tenant)).club;
}

async function clubWithIcons(tenant?: string): Promise<{ club: Club; icons: ClubIcons }> {
  const [changes, crest, kit] = await Promise.all([
    getClubChanges(tenant),
    getImageInfo("crest", tenant),
    getImageInfo("kit", tenant),
  ]);
  const club: Club = {
    ...DEFAULT_CLUB,
    ...changes,
    crest: { ...DEFAULT_CLUB.crest },
    kitImage: kit
      ? { src: `/api/club/kit?v=${encodeURIComponent(kit.updatedAt)}`, width: kit.width, height: kit.height }
      : { ...DEFAULT_KIT_IMAGE },
    features: { ...DEFAULT_CLUB.features, ...changes.features },
  };
  if (crest) {
    club.crest = {
      src: `/api/club/crest?v=${encodeURIComponent(crest.updatedAt)}`,
      alt: `${club.name} crest`,
      width: crest.width,
      height: crest.height,
    };
  }
  const v = crest ? encodeURIComponent(crest.updatedAt) : "";
  const icons: ClubIcons = crest
    ? { icon: club.crest.src, apple: `/api/club/icon?size=180&v=${v}`, large: `/api/club/icon?size=512&v=${v}` }
    : { icon: DEFAULT_CLUB.crest.src, apple: "/hub-icon-180.png", large: "/hub-icon-512.png" };
  return { club, icons };
}

/** Every team, archived ones included: the saved list, or club.config.ts's. */
export const getAllTeams = cache(() => getAllTeamsFor());

/** Every team of `tenant` (by default, the request's club), archived ones included. */
export async function getAllTeamsFor(tenant?: string): Promise<Team[]> {
  try {
    return cleanTeams(await keptGet(tenant, TEAMS_KEY)) ?? DEFAULT_TEAMS;
  } catch {
    return DEFAULT_TEAMS;
  }
}

/** The teams in use: everything except archived ones. */
export const getTeams = cache(async (): Promise<Team[]> =>
  (await getAllTeams()).filter((t) => !t.archived),
);

/** Whether `slug` is a team in use — for checking a team named in a request. */
export async function isTeam(slug: string): Promise<boolean> {
  return (await getTeams()).some((t) => t.slug === slug);
}

export async function saveTeams(teams: Team[], tenant?: string): Promise<void> {
  const clean = cleanTeams(teams);
  if (!clean) throw new Error("Keep at least one team");
  const kv = await getKv(tenant);
  if (!kv) throw new Error("Storage isn't set up");
  await kv.set(TEAMS_KEY, clean);
  await forgetClubSettings(tenant);
}

/**
 * Change the club's teams as they're stored now, so a team another admin has
 * just added isn't lost (lib/atomic.ts). `change` gives the new list, or null
 * to leave it.
 */
export async function changeTeams(change: (teams: Team[]) => Team[] | null, tenant?: string): Promise<void> {
  const t = tenant ?? (await requireTenant());
  if (!(await getKv(t))) throw new Error("Storage isn't set up");
  await changeValue(keyPrefix(t) + TEAMS_KEY, (stored) => {
    const next = change(cleanTeams(stored === null ? null : JSON.parse(stored)) ?? DEFAULT_TEAMS);
    if (!next) return undefined;
    const clean = cleanTeams(next);
    if (!clean) throw new Error("Keep at least one team");
    return JSON.stringify(clean);
  });
  await forgetClubSettings(t);
}

/** Send a visitor away from a part of the hub the club has switched off. */
export async function requireFeature(feature: Feature, elsewhere = "/"): Promise<void> {
  if (!(await getClub()).features[feature]) redirect(elsewhere);
}
