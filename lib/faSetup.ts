// How each team's league takes its results (lib/faResult.ts, FaSetup), one
// record a team, shared by its coaches. Kept apart from the club's settings
// because those go out with pages anyone can open, and this holds the number
// Full-Time texts from and the team's code. Server only.
import { changeClubField } from "./atomic";
import { cleanFaSetup, type FaSetup } from "./faResult";
import { getKv } from "./kv";

export const FA_SETUP_KEY = "fa_setup";

const parse = (v: unknown): FaSetup | null => {
  try {
    return cleanFaSetup(typeof v === "string" ? JSON.parse(v) : v);
  } catch {
    return null;
  }
};

/** Every team's, by slug; a team not set up yet isn't there. */
export async function listFaSetups(): Promise<Record<string, FaSetup>> {
  const all = await (await getKv())?.hgetall<Record<string, unknown>>(FA_SETUP_KEY);
  const out: Record<string, FaSetup> = {};
  for (const [team, v] of Object.entries(all ?? {})) {
    const setup = parse(v);
    if (setup) out[team] = setup;
  }
  return out;
}

export const saveFaSetup = (team: string, setup: FaSetup): Promise<boolean> =>
  changeClubField(FA_SETUP_KEY, team, () => JSON.stringify(setup));
