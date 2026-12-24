// Changing a stored record without losing anyone else's change. Reading a
// record, changing it and writing it back lets two people saving at the same
// moment overwrite each other, though both are told it saved. Here the
// database only takes the new copy if the record is still the one it was made
// from; if it isn't, the change is made again to the newer copy. Server only.
import { kvCall } from "./access";
import { getKv, keyPrefix } from "./kv";
import { requireTenant } from "./tenant";

/** One player's tally to move by `delta`, in the same step as the record that earned it. */
export type TallyChange = { playerId: string; stat: string; delta: number };

/**
 * What to do with a record, given how it's stored now (null: there's none):
 * the new copy, null to remove it, or undefined to leave it alone. It can be
 * asked more than once, so it works from what it's given each time.
 */
type Change = (stored: string | null) => Result | Promise<Result>;
type Result = string | null | undefined | { value: string | null; tallies: TallyChange[] };

// ARGV: field ("" for a plain key), the copy the change was made from, the new
// copy ("" is none, for both), then player id, stat, delta for each tally
const SWAP = `
local field = ARGV[1]
local now
if field == '' then now = redis.call('GET', KEYS[1]) else now = redis.call('HGET', KEYS[1], field) end
if (now or '') ~= ARGV[2] then return {0, now or ''} end
if field == '' then
  if ARGV[3] == '' then redis.call('DEL', KEYS[1]) else redis.call('SET', KEYS[1], ARGV[3]) end
else
  if ARGV[3] == '' then redis.call('HDEL', KEYS[1], field) else redis.call('HSET', KEYS[1], field, ARGV[3]) end
end
for i = 4, #ARGV, 3 do
  local stored = redis.call('HGET', KEYS[2], ARGV[i])
  if stored then
    local player = cjson.decode(stored)
    player[ARGV[i + 1]] = math.max(0, math.floor((tonumber(player[ARGV[i + 1]]) or 0) + tonumber(ARGV[i + 2])))
    redis.call('HSET', KEYS[2], ARGV[i], cjson.encode(player))
  end
end
return {1, ''}
`;

// far more people than could be saving one record at once
const MAX_TRIES = 200;

async function swap(key: string, field: string, change: Change, tallyKey = key): Promise<boolean> {
  let stored = (await kvCall<string | null>(field ? ["HGET", key, field] : ["GET", key])) || null;
  for (let i = 0; i < MAX_TRIES; i++) {
    const result = await change(stored);
    if (result === undefined) return false;
    const { value, tallies } = result && typeof result === "object" ? result : { value: result, tallies: [] };
    const [saved, now] = await kvCall<[number, string]>([
      "EVAL", SWAP, 2, key, tallyKey, field, stored ?? "", value ?? "",
      ...tallies.flatMap((t) => [t.playerId, t.stat, t.delta]),
    ]);
    if (saved === 1) return true;
    stored = now || null;
  }
  throw new Error("Too many people are changing this at once — try again");
}

/** Change one entry of a hash, by its full key. False if the change left it alone. */
export async function changeField(key: string, field: string, change: Change): Promise<boolean> {
  // "" would mean a plain key: there's never an entry by that name
  if (!field) return false;
  return swap(key, field, change);
}

/** Change a plain record (one with no expiry), by its full key. */
export const changeValue = (key: string, change: Change): Promise<boolean> => swap(key, "", change);

/**
 * The same, for one of the request's club's own records, by its name in the
 * club's database (lib/kv.ts). `tallyKey` is where the squad's tallies are kept.
 * False if storage isn't set up.
 */
export async function changeClubField(key: string, field: string, change: Change, tallyKey?: string): Promise<boolean> {
  if (!field || !(await getKv())) return false;
  const prefix = keyPrefix(await requireTenant());
  return swap(prefix + key, field, change, prefix + (tallyKey ?? key));
}
