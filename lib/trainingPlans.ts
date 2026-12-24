// Storage for training plans: a club-wide drill library, and one plan per team
// made of weeks, each with a theme and an ordered list of drills from the
// library. Kept in the one shared KV store as two Redis hashes — "drills" keyed
// by drill id, and "training_plans" keyed by team slug.
//
// Drills are shared so a good one only has to be written once; a plan refers to
// drills by id, so editing a drill updates every week that uses it.
//
// Unlike the match and training logs, plans and drills are not cleared at the
// end of a season — they are meant to be reused.
import { getTeams } from "./settings";
import { BUILT_IN_DRILLS } from "./builtInDrills";
import {
  DRILL_KINDS,
  DRILL_TOPICS,
  type Drill,
  type DrillKind,
  type DrillTopic,
  type DrillUpload,
  type TrainingPlan,
  MAX_DRILL_UPLOADS,
  bandOf,
} from "./trainingPlanTypes";
import { changeClubField } from "./atomic";
import { getKv } from "./kv";

export { DRILL_KINDS };
export type { Drill, DrillKind, PlanWeek, TrainingPlan } from "./trainingPlanTypes";


const DRILLS_KEY = "drills";
const PLANS_KEY = "training_plans";
// the photos and PDFs coaches add to drills, keyed "<drill id>:<file id>" —
// apart from the drills, so reading the library never loads them
const FILES_KEY = "drill_files";

// how big an added file may be (the photo is shrunk on the phone first)
export const UPLOAD_LIMITS = {
  image: { bytes: 700 * 1024, types: ["image/jpeg", "image/png", "image/webp"] },
  pdf: { bytes: 1024 * 1024, types: ["application/pdf"] },
} as const;

function text(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function list(value: unknown, maxItems: number, maxLength: number): string[] {
  const items = Array.isArray(value) ? value : String(value ?? "").split("\n");
  return items
    .map((item) => text(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function isDrillTopic(topic: string): topic is DrillTopic {
  return DRILL_TOPICS.some((t) => t.slug === topic);
}

function isDrillKind(kind: string): kind is DrillKind {
  return DRILL_KINDS.some((k) => k.slug === kind);
}

/** Only http(s) links are kept, so a stored link can always be opened safely. */
function link(value: unknown): string {
  const url = text(value, 500);
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
  } catch {
    return "";
  }
}

/** Tidy a drill as sent from the page (or read back from storage). */
export function cleanDrill(raw: Partial<Drill> & Record<string, unknown>): Drill {
  const kind = text(raw.kind, 20);
  const topic = text(raw.topic, 20);
  const minutes = Math.round(Number(raw.minutes) || 0);
  return {
    id: text(raw.id, 64) || crypto.randomUUID(),
    title: text(raw.title, 120),
    kind: isDrillKind(kind) ? kind : "technical",
    topic: isDrillTopic(topic) ? topic : "",
    ageGroup: bandOf(text(raw.ageGroup, 40)),
    minutes: Math.min(Math.max(minutes, 0), 180),
    players: text(raw.players, 40),
    equipment: text(raw.equipment, 500),
    setup: text(raw.setup, 3000),
    howItWorks: text(raw.howItWorks, 3000),
    coachingPoints: list(raw.coachingPoints, 20, 300),
    progressions: list(raw.progressions, 20, 300),
    videoUrl: link(raw.videoUrl),
    // files and builtIn only ever come from lib/builtInDrills.ts (see listDrills)
    files: [],
    // read back from storage; saveDrill keeps what's stored, whatever is sent
    uploads: cleanUploads(raw.uploads),
    builtIn: false,
    updatedAt: text(raw.updatedAt, 40),
  };
}

function cleanUploads(value: unknown): DrillUpload[] {
  return (Array.isArray(value) ? value : [])
    .map((u) => ({
      id: text(u?.id, 64),
      label: text(u?.label, 80) || "File",
      type: u?.type === "pdf" ? ("pdf" as const) : ("image" as const),
    }))
    .filter((u) => u.id)
    .slice(0, MAX_DRILL_UPLOADS);
}

function cleanPlan(team: string, raw: Partial<TrainingPlan>): TrainingPlan {
  const weeks = Array.isArray(raw.weeks) ? raw.weeks : [];
  return {
    team,
    title: text(raw.title, 120),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.startDate ?? ""))
      ? String(raw.startDate)
      : "",
    weeks: weeks.slice(0, 60).map((w) => {
      const drillIds = (Array.isArray(w?.drillIds) ? w.drillIds : [])
        .map((id) => text(id, 64))
        .filter(Boolean)
        .slice(0, 20);
      return {
        id: text(w?.id, 64) || crypto.randomUUID(),
        theme: text(w?.theme, 120),
        drillIds,
        doneIds: (Array.isArray(w?.doneIds) ? w.doneIds : [])
          .map((id) => text(id, 64))
          .filter((id) => drillIds.includes(id)),
      };
    }),
    hiddenFromPlayers: raw.hiddenFromPlayers === true,
    updatedAt: text(raw.updatedAt, 40),
  };
}

function parse<T>(value: unknown): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

function emptyPlan(team: string): TrainingPlan {
  return { team, title: "", startDate: "", weeks: [], hiddenFromPlayers: false, updatedAt: "" };
}

export function isBuiltInDrill(id: string): boolean {
  return BUILT_IN_DRILLS.some((d) => d.id === id);
}

/**
 * The library: the built-in drills, then everything coaches have added. A
 * built-in drill a coach has edited reads back as their copy, keeping its files.
 */
export async function listDrills(): Promise<Drill[]> {
  const kv = await getKv();
  const all = kv ? await kv.hgetall<Record<string, unknown>>(DRILLS_KEY) : null;
  const stored = new Map(
    Object.values(all ?? {}).map((value) => {
      const drill = cleanDrill(parse(value));
      return [drill.id, drill] as const;
    })
  );
  const builtIn = BUILT_IN_DRILLS.map((d) => {
    const edited = stored.get(d.id);
    stored.delete(d.id);
    return edited ? { ...edited, files: d.files, builtIn: true } : { ...d, uploads: d.uploads ?? [] };
  });
  return [...builtIn, ...stored.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/** Every team's plan — a team with nothing saved yet gets an empty one. */
export async function listPlans(): Promise<TrainingPlan[]> {
  const kv = await getKv();
  const all = kv ? await kv.hgetall<Record<string, unknown>>(PLANS_KEY) : null;
  return (await getTeams()).map((t) => {
    const stored = all?.[t.slug];
    return stored == null ? emptyPlan(t.slug) : cleanPlan(t.slug, parse(stored));
  });
}

/** Add a drill, or replace the one with the same id. */
export async function saveDrill(raw: Partial<Drill> & Record<string, unknown>): Promise<Drill> {
  const drill = cleanDrill({ ...raw, updatedAt: new Date().toISOString() });
  const kv = await getKv();
  // its photos and PDFs are changed only by addDrillUpload / removeDrillUpload
  if (kv) {
    await changeClubField(DRILLS_KEY, drill.id, (stored) => {
      drill.uploads = drillFrom(drill.id, stored)?.uploads ?? [];
      return JSON.stringify(drill);
    });
  }
  // an edited built-in drill keeps its files, as listDrills reads it back
  const builtIn = BUILT_IN_DRILLS.find((d) => d.id === drill.id);
  return builtIn ? { ...drill, files: builtIn.files, builtIn: true } : drill;
}

/** A drill as stored — or, for a built-in drill not yet edited, as it ships. */
async function storedDrill(id: string): Promise<Drill | null> {
  const kv = await getKv();
  return drillFrom(id, kv ? await kv.hget<unknown>(DRILLS_KEY, id) : null);
}

function drillFrom(id: string, raw: unknown): Drill | null {
  if (raw) return cleanDrill(parse(raw));
  const builtIn = BUILT_IN_DRILLS.find((d) => d.id === id);
  return builtIn ? { ...builtIn, uploads: builtIn.uploads ?? [] } : null;
}

const asListed = (drill: Drill): Drill => {
  const builtIn = BUILT_IN_DRILLS.find((d) => d.id === drill.id);
  return builtIn ? { ...drill, files: builtIn.files, builtIn: true } : drill;
};

/** Change a drill's list of photos and PDFs as it's stored now (lib/atomic.ts); null leaves it, as does a drill that's gone. */
async function changeUploads(drillId: string, change: (uploads: DrillUpload[]) => DrillUpload[] | null): Promise<Drill | null> {
  const done: { drill: Drill | null } = { drill: null };
  await changeClubField(DRILLS_KEY, drillId, (stored) => {
    const drill = drillFrom(drillId, stored);
    const uploads = drill && change(drill.uploads);
    done.drill = drill && uploads ? { ...drill, files: [], builtIn: false, uploads, updatedAt: new Date().toISOString() } : null;
    return done.drill ? JSON.stringify(done.drill) : undefined;
  });
  return done.drill;
}

/**
 * Add a photo or PDF to a drill. `data` is the file, base64; it has been
 * checked for type and size by the caller (see UPLOAD_LIMITS).
 */
export async function addDrillUpload(
  drillId: string,
  file: { label: string; type: DrillUpload["type"]; mime: string; data: string }
): Promise<Drill> {
  const kv = await getKv();
  if (!kv) throw new Error("Storage isn't set up");
  const drill = await storedDrill(drillId);
  if (!drill) throw new Error("That drill isn't in the library");
  if (drill.uploads.length >= MAX_DRILL_UPLOADS) {
    throw new Error(`A drill can have ${MAX_DRILL_UPLOADS} photos or PDFs — remove one first`);
  }
  const upload: DrillUpload = { id: crypto.randomUUID(), label: text(file.label, 80) || "File", type: file.type };
  await kv.hset(FILES_KEY, { [`${drillId}:${upload.id}`]: JSON.stringify({ mime: file.mime, data: file.data }) });
  const saved = await changeUploads(drillId, (uploads) => (uploads.length < MAX_DRILL_UPLOADS ? [...uploads, upload] : null));
  if (!saved) {
    // the drill went, or filled up, while the file was being stored
    await kv.hdel(FILES_KEY, `${drillId}:${upload.id}`);
    throw new Error("That didn't save — refresh and try again");
  }
  return asListed(saved);
}

/** Take a photo or PDF off a drill. */
export async function removeDrillUpload(drillId: string, uploadId: string): Promise<Drill> {
  const kv = await getKv();
  if (!kv) throw new Error("Storage isn't set up");
  const saved = await changeUploads(drillId, (uploads) => uploads.filter((u) => u.id !== uploadId));
  if (!saved) throw new Error("That drill isn't in the library");
  await kv.hdel(FILES_KEY, `${drillId}:${uploadId}`);
  return asListed(saved);
}

/** One of a drill's photos or PDFs, if the drill still has it. */
export async function getDrillUpload(drillId: string, uploadId: string): Promise<{ upload: DrillUpload; mime: string; data: string } | null> {
  const kv = await getKv();
  const drill = await storedDrill(drillId);
  const upload = drill?.uploads.find((u) => u.id === uploadId);
  if (!kv || !upload) return null;
  const raw = await kv.hget<unknown>(FILES_KEY, `${drillId}:${uploadId}`);
  if (!raw) return null;
  const { mime, data } = parse<{ mime: string; data: string }>(raw);
  return { upload, mime, data };
}

/**
 * Remove a drill from the library and from every week that used it, so no
 * plan is left pointing at a drill that isn't there.
 */
export async function deleteDrill(id: string): Promise<TrainingPlan[]> {
  const kv = await getKv();
  if (!kv) return listPlans();
  const uploads = (await storedDrill(id))?.uploads ?? [];
  if (uploads.length) await kv.hdel(FILES_KEY, ...uploads.map((u) => `${id}:${u.id}`));
  await kv.hdel(DRILLS_KEY, id);
  for (const { team } of (await listPlans()).filter((p) => p.weeks.some((w) => w.drillIds.includes(id)))) {
    await changePlan(team, (plan) => ({
      ...plan,
      weeks: plan.weeks.map((w) => ({ ...w, drillIds: w.drillIds.filter((d) => d !== id) })),
      updatedAt: new Date().toISOString(),
    }));
  }
  return listPlans();
}

/** Change a team's plan as it's stored now (lib/atomic.ts); null leaves it. The plan saved, or null. */
async function changePlan(team: string, change: (plan: TrainingPlan) => TrainingPlan | null): Promise<TrainingPlan | null> {
  const done: { plan: TrainingPlan | null } = { plan: null };
  await changeClubField(PLANS_KEY, team, (stored) => {
    done.plan = change(stored === null ? emptyPlan(team) : cleanPlan(team, parse(stored)));
    return done.plan ? JSON.stringify(done.plan) : undefined;
  });
  return done.plan;
}

/** Replace a team's whole plan with the one sent from the page. */
export async function savePlan(
  team: string,
  raw: Partial<TrainingPlan>
): Promise<TrainingPlan> {
  const weeks = (Array.isArray(raw.weeks) ? raw.weeks : []).filter((w) => w && typeof w === "object");
  // Ticks are kept from what's stored, not taken from the page: a coach saving
  // a plan they opened earlier mustn't undo ticks made since on another phone.
  const merged = (stored: TrainingPlan) => {
    const ticks = new Map(stored.weeks.map((w) => [w.id, w.doneIds]));
    return cleanPlan(team, {
      ...raw,
      weeks: weeks.map((w) => ({ ...w, doneIds: ticks.get(w.id) ?? [] })),
      hiddenFromPlayers: stored.hiddenFromPlayers,
      updatedAt: new Date().toISOString(),
    });
  };
  return (await changePlan(team, merged)) ?? merged(emptyPlan(team));
}

/**
 * Tick a drill in one of a team's weeks as done (or untick it). Saved straight
 * away, separately from the rest of the plan, so every coach sees it.
 */
export async function tickDrill(
  team: string,
  weekId: string,
  drillId: string,
  done: boolean
): Promise<TrainingPlan | null> {
  return changePlan(team, (plan) => {
    const week = plan.weeks.find((w) => w.id === weekId);
    if (!week || !week.drillIds.includes(drillId)) return null;
    week.doneIds = done
      ? [...new Set([...week.doneIds, drillId])]
      : week.doneIds.filter((id) => id !== drillId);
    return plan;
  });
}

/** Show or hide the next session's topic and drills from a team's players and families. Saved straight away, like a tick. */
export async function setHiddenFromPlayers(team: string, hidden: boolean): Promise<TrainingPlan | null> {
  return changePlan(team, (plan) => ({ ...plan, hiddenFromPlayers: hidden }));
}
