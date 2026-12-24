// The App Store app has been opened (public/app-feel.js): its phone's count of
// alerts for the icon's red number starts again from nothing (lib/apns.ts).
// The Google Play app calls this too: Android keeps its own count, so there's
// nothing to reset for it.
//   POST { token } -> { ok }
// No account needed: the token is the phone's own, and this only resets a count.
import { NextRequest, NextResponse } from "next/server";
import { clearBadge, isApnsToken } from "@/lib/apns";
import { isFcmToken } from "@/lib/fcm";
import { jsonBody } from "@/lib/body";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await jsonBody(req)) as { token?: unknown } | null;
  if (isFcmToken(body?.token) && !isApnsToken(body?.token)) return NextResponse.json({ ok: true });
  if (!isApnsToken(body?.token)) return NextResponse.json({ error: "That phone's token isn't right" }, { status: 400 });
  await clearBadge(body.token).catch(() => {});
  return NextResponse.json({ ok: true });
}
