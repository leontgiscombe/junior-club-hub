// Android's Digital Asset Links file, served at /.well-known/assetlinks.json on
// the platform's address and every club's (proxy.ts rewrites it here): the
// Google Play app's counterpart of app/api/apple-app-site-association. It tells
// Android the app (ios-app/android) belongs with this site, so passkeys
// (fingerprint / face sign-in, opening Finances) work inside the app — they're
// made for the root domain (lib/passkeys.ts). Set ANDROID_PACKAGE_NAME (e.g.
// uk.co.grassrootsclubhub.app) and ANDROID_CERT_SHA256 (the SHA-256 fingerprints
// of the keys the app is signed with, comma-separated: Play Console → Test and
// release → App integrity) where the site's hosted; until both are, there's
// nothing to serve.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** "AB:CD:…" — 32 bytes, as Play Console shows them, or without the colons. */
const fingerprint = (raw: string): string | null => {
  const hex = raw.replace(/[\s:]/g, "").toUpperCase();
  return /^[0-9A-F]{64}$/.test(hex) ? hex.match(/../g)!.join(":") : null;
};

export function GET() {
  const pkg = (process.env.ANDROID_PACKAGE_NAME ?? "").trim();
  const prints = (process.env.ANDROID_CERT_SHA256 ?? "").split(",").map(fingerprint).filter((f): f is string => !!f);
  if (!pkg || !prints.length) return NextResponse.json({ error: "Not set up" }, { status: 404 });
  return NextResponse.json(
    [
      {
        relation: ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"],
        target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: prints },
      },
    ],
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
