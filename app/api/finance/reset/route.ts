// A coach resetting a team's Financial Admin password from Coach Admin →
// Settings — club admins only. The new login record is made in the
// coach's browser:
//   - with the team's recovery code, it locks the same data key with the new
//     password, so the team's records are kept (keep: true);
//   - without it, there's no way to open the old records, so they're deleted
//     and the team starts again (keep: false).
//   POST ?id=team  { auth, keep }   (header x-admin-key)
import { NextRequest, NextResponse } from "next/server";
import { isClubAdmin } from "@/lib/adminAuth";
import { financeConfigured, financeKeys, redis } from "@/lib/financeStorage";
import { getClub, isTeam } from "@/lib/settings";
import { requireTenant } from "@/lib/tenant";
import { cleanAuth, type Auth } from "@/lib/financeAuth";
import { clearDevices } from "@/lib/financeDevices";
import { jsonBody } from "@/lib/body";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await isClubAdmin(req.headers.get("x-admin-key") ?? ""))) {
    return NextResponse.json({ error: "Only a club admin can reset a team's Finances password" }, { status: 403 });
  }
  if (!(await getClub()).features.financialAdmin) return NextResponse.json({ error: "Finances is switched off" }, { status: 400 });
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!(await isTeam(id))) return NextResponse.json({ error: "unknown team" }, { status: 400 });
  if (!financeConfigured()) return NextResponse.json({ error: "storage not configured" }, { status: 503 });
  const body = (await jsonBody(req)) as { auth?: Record<string, unknown>; keep?: unknown } | null;
  const auth = cleanAuth(body?.auth);
  // the new record must be complete: a data key, a write token and a recovery code
  if (!auth?.wrapPass || !auth.writeHash || !auth.wrapRec) {
    return NextResponse.json({ error: "bad login record" }, { status: 400 });
  }
  const keys = financeKeys(await requireTenant());
  try {
    if (body?.keep === true) {
      // keeping the data means keeping the recovery lock it was opened with
      const raw = await redis(["GET", keys.auth(id)]);
      const current = typeof raw === "string" ? (JSON.parse(raw) as Auth) : null;
      if (!current?.wrapRec || current.recSalt !== auth.recSalt || current.wrapRec.ct !== auth.wrapRec.ct) {
        return NextResponse.json({ error: "This team has no recovery code to reset with" }, { status: 409 });
      }
      await redis(["SET", keys.auth(id), JSON.stringify(auth)]);
    } else {
      await redis(["DEL", keys.data(id)]);
      await redis(["SET", keys.auth(id), JSON.stringify(auth)]);
      // a fresh start has a new data key, so devices that held the old one can't open it
      await clearDevices(await requireTenant(), id);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
