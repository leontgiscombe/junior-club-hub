// Nightly backups: a copy of everything in the database, kept for 7 days. Each
// key is copied to "backup:<date>:<key>" in the backup database — a second
// Upstash database if BACKUP_KV_REST_API_URL and BACKUP_KV_REST_API_TOKEN are
// set (best: it survives the main one), otherwise the main database itself
// (still covers a club's data being deleted or overwritten by mistake). Every
// copy expires on its own after 8 days. Server only.
import { kvCredentials } from "./kv";
import { reclaimCode } from "./members";

type Creds = { url: string; token: string };
type Cmd = (string | number)[];

const KEEP_DAYS = 7;
const EXPIRE_SECONDS = (KEEP_DAYS + 1) * 24 * 3600;
// what isn't worth keeping: older backups and short-lived counters and links
const SKIP =
  /^(backup:|platform:(reset:|reset-requests:|signup-ip:|lookup-ip:|admin-fail:|coach-fail:|join-ip:|join-email:|signin-ip:|signin-email:|login:|login-email:|session:|webauthn:|passkey-ip:))/;
// keep each request well under Upstash's size limit
const MAX_BATCH_BYTES = 700 * 1024;

export function backupCredentials(): Creds | null {
  const url = (process.env.BACKUP_KV_REST_API_URL ?? "").trim();
  const token = (process.env.BACKUP_KV_REST_API_TOKEN ?? "").trim();
  return url && token ? { url, token } : kvCredentials();
}
export const separateBackupDb = () =>
  !!(process.env.BACKUP_KV_REST_API_URL?.trim() && process.env.BACKUP_KV_REST_API_TOKEN?.trim());

async function call<T = unknown>(creds: Creds, cmd: Cmd): Promise<T> {
  const res = await fetch(creds.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${creds.token}`, "content-type": "application/json" },
    body: JSON.stringify(cmd),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`database ${res.status}`);
  return ((await res.json()) as { result: T }).result;
}

async function pipeline(creds: Creds, cmds: Cmd[]): Promise<unknown[]> {
  if (!cmds.length) return [];
  const res = await fetch(`${creds.url.replace(/\/+$/, "")}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${creds.token}`, "content-type": "application/json" },
    body: JSON.stringify(cmds),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`database ${res.status}`);
  const out = (await res.json()) as { result?: unknown; error?: string }[];
  const failed = out.find((r) => r.error);
  if (failed) throw new Error(failed.error);
  return out.map((r) => r.result);
}

/**
 * Sends writes in batches small enough for one request each, as they come, so
 * only one batch is ever held in memory.
 */
function writer(creds: Creds) {
  let batch: Cmd[] = [];
  let size = 0;
  const flush = async () => {
    const cmds = batch;
    batch = [];
    size = 0;
    await pipeline(creds, cmds);
  };
  return {
    async add(cmd: Cmd): Promise<void> {
      const bytes = bytesOf(cmd);
      if (batch.length && (size + bytes > MAX_BATCH_BYTES || batch.length >= 200)) await flush();
      batch.push(cmd);
      size += bytes;
    },
    flush,
  };
}

const bytesOf = (values: (string | number)[]) => values.reduce<number>((n, v) => n + Buffer.byteLength(String(v)) + 4, 0);

async function scanKeys(creds: Creds, match: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor = "0";
  do {
    const [next, found] = await call<[string, string[]]>(creds, ["SCAN", cursor, "MATCH", match, "COUNT", 1000]);
    keys.push(...found);
    cursor = String(next);
  } while (cursor !== "0");
  return keys;
}

// Each key's type and size, and for a hash its fields and their sizes: what it
// takes to read them a little at a time.
const SIZES = `
local out = {}
for i, key in ipairs(KEYS) do
  local type = redis.call('TYPE', key).ok
  local parts = {}
  if type == 'hash' then
    for _, field in ipairs(redis.call('HKEYS', key)) do
      parts[#parts + 1] = field
      parts[#parts + 1] = #field + redis.call('HSTRLEN', key, field)
    end
  elseif type == 'list' then
    local bytes = 0
    local items = redis.call('LRANGE', key, 0, -1)
    for _, item in ipairs(items) do bytes = bytes + #item end
    parts = {bytes, #items}
  elseif type == 'string' then
    parts[1] = redis.call('STRLEN', key)
  end
  out[i] = {type, parts}
end
return out
`;

/** `items` in runs of no more than MAX_BATCH_BYTES each (one bigger than that goes on its own). */
function* runs<T>(items: T[], size: (item: T) => number): Generator<T[]> {
  let run: T[] = [];
  let bytes = 0;
  for (const item of items) {
    const n = size(item);
    if (run.length && (bytes + n > MAX_BATCH_BYTES || run.length >= 200)) {
      yield run;
      run = [];
      bytes = 0;
    }
    run.push(item);
    bytes += n;
  }
  if (run.length) yield run;
}

const LIST_PAGE = 100;

/**
 * Copy `keys` from one database to the other, each as `rename(key)` (with an
 * expiry, if given), replacing what's there. It goes a batch at a time: reading
 * the whole database first would need more memory than the server has once
 * clubs have added enough photos.
 */
async function copyKeys(from: Creds, to: Creds, keys: string[], rename: (k: string) => string, expire?: number): Promise<void> {
  const out = writer(to);
  const started = new Set<string>();
  /** Writes part of a key. The first part goes over what was there, and has its expiry set straight away, so a copy that stops half way still goes. */
  const write = async (cmd: Cmd) => {
    const key = String(cmd[1]);
    const first = !started.has(key);
    started.add(key);
    if (first) await out.add(["DEL", key]);
    await out.add(cmd);
    if (first && expire) await out.add(["EXPIRE", key, expire]);
  };
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    const sizes = await call<[string, (string | number)[]][]>(from, ["EVAL", SIZES, chunk.length, ...chunk]);
    // what to read, how big the answer will be, and how to write it (nothing, if it went meanwhile)
    const reads: { cmd: Cmd; bytes: number; written: (answer: unknown) => Cmd | null }[] = [];
    chunk.forEach((key, j) => {
      const [type, parts] = sizes[j];
      const to = rename(key);
      const all = (name: string) => (answer: unknown) => ((answer as string[]).length ? [name, to, ...(answer as string[])] : null);
      if (type === "string") {
        reads.push({ cmd: ["GET", key], bytes: Number(parts[0]), written: (value) => (typeof value === "string" ? ["SET", to, value] : null) });
      } else if (type === "hash") {
        const fields = Array.from({ length: parts.length / 2 }, (_, n) => ({ name: String(parts[n * 2]), bytes: Number(parts[n * 2 + 1]) }));
        for (const run of runs(fields, (f) => f.bytes)) {
          const names = run.map((f) => f.name);
          reads.push({
            cmd: ["HMGET", key, ...names],
            bytes: run.reduce((n, f) => n + f.bytes, 0),
            written: (answer) => all("HSET")(names.flatMap((name, n) => ((answer as unknown[])[n] === null ? [] : [name, (answer as string[])[n]]))),
          });
        }
      } else if (type === "list") {
        const [bytes, length] = parts.map(Number);
        // a long one in pages, each counted as a batch of its own
        const page = bytes <= MAX_BATCH_BYTES ? length : LIST_PAGE;
        for (let at = 0; at < length; at += page) {
          reads.push({ cmd: ["LRANGE", key, at, at + page - 1], bytes: Math.min(bytes, MAX_BATCH_BYTES), written: all("RPUSH") });
        }
      } else if (type === "set") {
        reads.push({ cmd: ["SMEMBERS", key], bytes: MAX_BATCH_BYTES, written: all("SADD") });
      }
    });
    for (const run of runs(reads, (r) => r.bytes)) {
      const answers = await pipeline(from, run.map((r) => r.cmd));
      for (const [n, { written }] of run.entries()) {
        const cmd = written(answers[n]);
        if (cmd) await write(cmd);
      }
    }
  }
  await out.flush();
}

const today = () => new Date().toISOString().slice(0, 10);
const metaKey = (date: string) => `backup:${date}:_meta`;

/** Back up the whole database for today. */
export async function runBackup(): Promise<{ date: string; keys: number; separate: boolean }> {
  const from = kvCredentials();
  const to = backupCredentials();
  if (!from || !to) throw new Error("Storage isn't set up");
  const date = today();
  const keys = (await scanKeys(from, "*")).filter((k) => !SKIP.test(k));
  await copyKeys(from, to, keys, (k) => `backup:${date}:${k}`, EXPIRE_SECONDS);
  await call(to, ["SET", metaKey(date), JSON.stringify({ at: new Date().toISOString(), keys: keys.length }), "EX", EXPIRE_SECONDS]);
  return { date, keys: keys.length, separate: separateBackupDb() };
}

/** The backups there are, newest first. */
export async function listBackups(): Promise<{ date: string; at: string; keys: number }[]> {
  const to = backupCredentials();
  if (!to) return [];
  const dates = Array.from({ length: KEEP_DAYS + 1 }, (_, i) =>
    new Date(Date.now() - i * 24 * 3600 * 1000).toISOString().slice(0, 10),
  );
  const metas = (await pipeline(to, dates.map((d) => ["GET", metaKey(d)]))) as (string | null)[];
  return dates.flatMap((date, i) => {
    if (typeof metas[i] !== "string") return [];
    const m = JSON.parse(metas[i]!) as { at: string; keys: number };
    return [{ date, at: m.at, keys: m.keys }];
  });
}

/**
 * Put one club back as it was in the backup on `date`: its sign-in record and
 * all its data (anything it has now is replaced). Works for a deleted club too.
 * Returns how many records were restored, or null if the backup doesn't have it.
 */
export async function restoreClub(id: string, date: string): Promise<number | null> {
  const main = kvCredentials();
  const backup = backupCredentials();
  if (!main || !backup) throw new Error("Storage isn't set up");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const record = await call<string | null>(backup, ["HGET", `backup:${date}:platform:tenants`, id]);
  if (!record) return null;
  const prefix = `backup:${date}:`;
  const saved = await scanKeys(backup, `${prefix}t:${id}:*`);
  const current = await scanKeys(main, `t:${id}:*`);
  // what the backup has goes over what's there, then anything newer goes: if
  // this stops half way nothing is lost that the backup doesn't still have
  await copyKeys(backup, main, saved, (k) => k.slice(prefix.length));
  const kept = new Set(saved.map((k) => k.slice(prefix.length)));
  const newer = current.filter((k) => !kept.has(k));
  for (let i = 0; i < newer.length; i += 200) await call(main, ["DEL", ...newer.slice(i, i + 200)]);
  await call(main, ["HSET", "platform:tenants", id, record]);
  // its join code works again (unless another club has had it since)
  await reclaimCode(id);
  return saved.length;
}
