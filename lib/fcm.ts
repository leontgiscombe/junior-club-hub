// Native alerts on the Google Play app (ios-app/android), through Firebase Cloud
// Messaging: the Android counterpart of lib/apns.ts. Set FCM_SERVICE_ACCOUNT to
// the contents of a Firebase service account's JSON key (Firebase console →
// Project settings → Service accounts → Generate new private key) where the
// site's hosted. Server only.
import { createPrivateKey, sign } from "crypto";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

function account(): ServiceAccount | null {
  const raw = (process.env.FCM_SERVICE_ACCOUNT ?? "").trim();
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!a.project_id || !a.client_email || !a.private_key) return null;
    return { project_id: a.project_id, client_email: a.client_email, private_key: a.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export const fcmConfigured = () => !!account();

/** A registration token as the app sends it. */
export const isFcmToken = (t: unknown): t is string => typeof t === "string" && /^[\w:-]{100,4096}$/.test(t);

// Google's sign-in token for sending, fetched again after 50 minutes (it lasts an hour)
let access: { token: string; at: number } | null = null;
async function bearer(a: ServiceAccount): Promise<string> {
  if (access && Date.now() - access.at < 50 * 60 * 1000) return access.token;
  const b64 = (v: object | Buffer) => Buffer.from(v instanceof Buffer ? v : JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    iss: a.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat,
    exp: iat + 3600,
  };
  const body = `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}`;
  const signature = sign("sha256", Buffer.from(body), createPrivateKey(a.private_key));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${body}.${b64(signature)}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !data.access_token) throw new Error(`Google sign-in refused (${res.status} ${data.error ?? ""})`.trim());
  access = { token: data.access_token, at: Date.now() };
  return access.token;
}

/**
 * Send one alert. "sent"; "gone" when the phone has turned alerts off or
 * removed the app (drop its token); otherwise why it failed.
 */
export async function sendFcm(token: string, message: { title: string; body: string; url: string }): Promise<string> {
  const a = account();
  if (!a) return "not set up";
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(a.project_id)}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${await bearer(a)}`, "content-type": "application/json" },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: message.title, body: message.body },
          // the page to open when it's tapped (lib/nativePush.ts, onAlertTapped)
          data: { url: message.url },
          android: { priority: "HIGH", notification: { sound: "default" } },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return "sent";
    const err = (await res.json().catch(() => ({}))) as {
      error?: { status?: string; message?: string; details?: { errorCode?: string }[] };
    };
    const code = err.error?.details?.find((d) => d.errorCode)?.errorCode ?? err.error?.status ?? "";
    // the app's gone from the phone, or the token was never one of ours
    if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH") return "gone";
    if (code === "INVALID_ARGUMENT" && /registration token/i.test(err.error?.message ?? "")) return "gone";
    if (res.status === 401) access = null;
    return `${res.status} ${code}`.trim();
  } catch (e) {
    return e instanceof Error ? e.message : "no answer";
  }
}
